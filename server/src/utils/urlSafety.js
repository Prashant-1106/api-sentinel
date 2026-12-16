// URL safety classification for monitored endpoints (SSRF protection).
//
// Phase 3 makes NO outbound requests. This module decides, at creation time,
// whether a user-supplied URL is safe to *store* for later monitoring:
//
//   parseUrlSafety(input)                  -> synchronous shape/IP/port rules
//   assertPublicHostname(host, lookupFn?)  -> DNS: every answer must be public
//
// PHASE 4 FETCHER CONTRACT (mandatory — a hostname safe today can resolve to
// a private address tomorrow; TTL-0 rebinding is trivial for an attacker):
//   1. On EVERY connection (including every redirect hop, same-host or not):
//      parse with parseUrlSafety, re-resolve, re-validate every answer with
//      the classifier, then pin the connection to a validated IP.
//   2. Never fetch by hostname (no fetch(url)/axios.get(url)): connect to the
//      pinned IP, send the original Host header, and use the original
//      hostname as TLS servername with certificate verification ON.
//   3. Any redirect (max 5): re-run the FULL parseUrlSafety + DNS validation
//      on the Location before following it. Only http/https.
//   4. Abort at the endpoint timeout and cap response bytes read (slow-drip
//      bodies must not hold a check open).
//
// Reason codes are for server-side logging only. Callers must surface ONE
// generic message to users so this endpoint cannot be used as an oracle
// into the server's resolver or network view.
const dns = require('dns').promises;
const net = require('net');

const MAX_URL_LENGTH = 2048;
const DNS_TIMEOUT_MS = 4000;
const DEMO_URLS = new Set([
  'https://example.com/',
  'https://jsonplaceholder.typicode.com/posts/1',
  'https://httpbin.org/status/200',
  'https://httpbin.org/status/503',
]);

// Port 0 plus well-known sensitive service ports. Any other port (8080,
// 8443, custom API ports, ...) is allowed: monitoring targets are arbitrary
// public APIs, and a port scan of already-public hosts is bounded by the
// per-account endpoint cap and Phase 4 concurrency limits.
const BLOCKED_PORTS = new Set([
  0, 21, 22, 23, 25, 53, 69, 110, 111, 135, 139, 143, 179,
  389, 445, 465, 587, 636, 993, 995, 2049, 2375, 2376, 3306,
  3389, 5432, 5900, 5985, 5986, 6379, 9200, 9300, 11211,
  27017, 27018,
]);

const fail = (reason) => ({ ok: false, reason });

// ---------------------------------------------------------------------------
// Byte-wise IP classification
// ---------------------------------------------------------------------------

// IPv4 -> unsigned 32-bit integer via explicit octet math (no string tricks).
const ipv4ToInt = (value) => {
  const parts = String(value).split('.');
  if (parts.length !== 4) return null;
  let result = 0;
  for (const part of parts) {
    if (!/^\d+$/.test(part)) return null;
    const octet = Number(part);
    if (octet > 255) return null;
    result = result * 256 + octet;
  }
  return result;
};

// [networkInt, prefixBits] pairs that must never be monitored.
const BLOCKED_IPV4_RANGES = [
  ['0.0.0.0', 8], // "this network" / unspecified source
  ['10.0.0.0', 8], // private
  ['100.64.0.0', 10], // CGNAT shared address space
  ['127.0.0.0', 8], // loopback
  ['169.254.0.0', 16], // link-local (incl. cloud metadata 169.254.169.254)
  ['172.16.0.0', 12], // private
  ['192.0.0.0', 24], // IETF protocol assignments
  ['192.0.2.0', 24], // TEST-NET-1 documentation
  ['192.88.99.0', 24], // 6to4 relay (deprecated)
  ['192.168.0.0', 16], // private
  ['198.18.0.0', 15], // benchmarking
  ['198.51.100.0', 24], // TEST-NET-2 documentation
  ['203.0.113.0', 24], // TEST-NET-3 documentation
  ['224.0.0.0', 4], // multicast
  ['240.0.0.0', 4], // reserved / broadcast 255.255.255.255
].map(([network, bits]) => ({ network: ipv4ToInt(network), bits }));

const isBlockedIpv4Int = (ipInt) => {
  for (const { network, bits } of BLOCKED_IPV4_RANGES) {
    const mask = bits === 0 ? 0 : (0xffffffff << (32 - bits)) >>> 0;
    if (((ipInt & mask) >>> 0) === ((network & mask) >>> 0)) {
      return true;
    }
  }
  return false;
};

// Expand IPv6 (optional brackets, optional ::, optional embedded IPv4 tail)
// into 16 bytes, or return null when unparseable. Handles the serialized
// forms Node's URL parser produces, e.g. ::ffff:127.0.0.1 -> [::ffff:7f00:1].
const ipv6ToBytes = (raw) => {
  let value = String(raw).trim();
  if (value.startsWith('[') && value.endsWith(']')) {
    value = value.slice(1, -1);
  }
  if (value.includes('%')) return null; // zone IDs are never public targets
  if (net.isIP(value) !== 6) return null;

  const dbl = value.indexOf('::');
  let head = dbl === -1 ? value : value.slice(0, dbl);
  let tail = dbl === -1 ? '' : value.slice(dbl + 2);
  const headParts = head === '' ? [] : head.split(':');
  const tailParts = tail === '' ? [] : tail.split(':');

  // Embedded IPv4 tail (a.b.c.d) counts as two 16-bit groups.
  const last = (dbl === -1 ? headParts : tailParts).pop();
  let embedded = null;
  if (last && last.includes('.')) {
    embedded = ipv4ToInt(last);
    if (embedded === null) return null;
  } else if (last !== undefined) {
    (dbl === -1 ? headParts : tailParts).push(last);
  }

  const missing = 8 - headParts.length - tailParts.length - (embedded === null ? 0 : 2);
  if (missing < 0) return null;
  if (dbl === -1 && missing !== 0) return null;

  const groups = [];
  const pushGroups = (parts) => {
    for (const part of parts) {
      const n = parseInt(part, 16);
      if (Number.isNaN(n) || n > 0xffff) throw new Error('bad group');
      groups.push(n);
    }
  };
  try {
    pushGroups(headParts);
    for (let i = 0; i < missing; i += 1) groups.push(0);
    pushGroups(tailParts);
  } catch {
    return null;
  }
  if (embedded !== null) {
    groups.push(Math.floor(embedded / 65536), embedded % 65536);
  }
  if (groups.length !== 8) return null;

  const bytes = [];
  for (const group of groups) {
    bytes.push(Math.floor(group / 256), group % 256);
  }
  return bytes;
};

const bytesToIpv4Int = (bytes, offset) =>
  bytes[offset] * 16777216 +
  bytes[offset + 1] * 65536 +
  bytes[offset + 2] * 256 +
  bytes[offset + 3];

const ipv6MatchesPrefix = (bytes, prefixBytes, prefixBits) => {
  const fullBytes = Math.floor(prefixBits / 8);
  for (let i = 0; i < fullBytes; i += 1) {
    if (bytes[i] !== prefixBytes[i]) return false;
  }
  const remainingBits = prefixBits % 8;
  if (remainingBits === 0) return true;
  const mask = (0xff << (8 - remainingBits)) & 0xff;
  return (bytes[fullBytes] & mask) === (prefixBytes[fullBytes] & mask);
};

const BLOCKED_IPV6_PREFIXES = [
  [[0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], 128], // :: unspecified
  [[0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1], 128], // ::1 loopback
  [[0xfe, 0x80], 10], // fe80::/10 link-local
  [[0xfc], 7], // fc00::/7 unique-local
  [[0xff], 8], // ff00::/8 multicast
  [[0x20, 0x01, 0x0d, 0xb8], 32], // 2001:db8::/32 documentation
].map(([prefix, bits]) => ({ prefix, bits }));

const isBlockedIpv6Bytes = (bytes) => {
  // Unwrap embedded IPv4 forms and apply the IPv4 rules to the last 32 bits:
  // ::ffff:0:0/96 (v4-mapped), ::/96 (v4-compatible), 64:ff9b::/96 (NAT64),
  // 2002::/16 (6to4).
  const first80Zero = bytes.slice(0, 10).every((b) => b === 0);
  // NOTE: 6to4 (2002::/16) embeds the IPv4 in bytes 2-5 — groups 1-2, NOT
  // the last 32 bits. Only the mapped/compatible/NAT64 forms embed at the end.
  // (::ffff:0:0/96 mapped, or ::/96 compatible with groups 5-6 zero.
  //  Parentheses matter: && binds tighter than ?:.)
  const isMappedOrCompatible =
    first80Zero &&
    ((bytes[10] === 0xff && bytes[11] === 0xff) || (bytes[10] === 0 && bytes[11] === 0));
  const isNat64 =
    bytes[0] === 0x00 && bytes[1] === 0x64 && bytes[2] === 0xff && bytes[3] === 0x9b &&
    bytes.slice(4, 12).every((b) => b === 0);
  const is6to4 = bytes[0] === 0x20 && bytes[1] === 0x02;
  if (isMappedOrCompatible || isNat64) {
    if (isBlockedIpv4Int(bytesToIpv4Int(bytes, 12))) return true;
  }
  if (is6to4 && isBlockedIpv4Int(bytesToIpv4Int(bytes, 2))) return true;

  for (const { prefix, bits } of BLOCKED_IPV6_PREFIXES) {
    if (ipv6MatchesPrefix(bytes, prefix, bits)) return true;
  }
  return false;
};

// True when the address is a public unicast IP. Accepts bracketed IPv6
// ("[::1]") as well as bare forms — net.isIP rejects brackets, but
// ipv6ToBytes strips them, so classification stays consistent everywhere.
const isPublicIp = (value) => {
  if (typeof value !== 'string') return false;
  const bare = value.startsWith('[') && value.endsWith(']') ? value.slice(1, -1) : value;
  const kind = net.isIP(bare);
  if (kind === 4) {
    const ipInt = ipv4ToInt(bare);
    return ipInt !== null && !isBlockedIpv4Int(ipInt);
  }
  if (kind === 6) {
    const bytes = ipv6ToBytes(bare);
    return bytes !== null && !isBlockedIpv6Bytes(bytes);
  }
  return false;
};

// ---------------------------------------------------------------------------
// Hostname / obfuscated-IP shaping (synchronous, before any DNS)
// ---------------------------------------------------------------------------

// Obfuscated numeric IPv4 hosts that URL parsers (or other clients) might
// interpret as IPs: single decimal integer, hex, leading-zero octal parts.
const looksObfuscatedNumericHost = (hostname) => {
  if (/^\d+$/.test(hostname)) return true; // 2130706433
  if (/^0x[0-9a-f]+$/i.test(hostname)) return true; // 0x7f000001
  const parts = hostname.split('.');
  if (parts.length === 4 && parts.every((p) => /^\d+$/.test(p))) {
    return parts.some((p) => p.length > 1 && p.startsWith('0')); // 0177.0.0.1
  }
  return false;
};

// FQDN shape: labels of [a-z0-9-], at least one dot, no leading/trailing
// hyphen per label, total <= 253. Rejects single-label intranet names,
// mDNS .local, .internal, underscores, and percent-encoded hosts.
const isValidFqdn = (hostname) => {
  if (hostname.length === 0 || hostname.length > 253) return false;
  if (!hostname.includes('.')) return false;
  const labels = hostname.split('.');
  return labels.every((label) =>
    /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(label) && label.length <= 63
  );
};

// Unrealistic/never-public suffixes, checked AFTER stripping one trailing dot.
const hasBlockedSuffix = (hostname) => {
  if (hostname === 'localhost') return true;
  const suffixes = ['.localhost', '.local', '.internal', '.intranet', '.home', '.corp', '.lan'];
  return suffixes.some((suffix) => hostname.endsWith(suffix));
};

// ---------------------------------------------------------------------------
// parseUrlSafety
// ---------------------------------------------------------------------------

// Synchronous validation + normalization. Returns either:
//   { ok: true, normalizedUrl, hostname, port, isIpLiteral }
// or { ok: false, reason } with an internal reason code (log-only).
const parseUrlSafety = (input) => {
  if (typeof input !== 'string') return fail('not-a-string');
  const raw = input.trim();
  if (!raw) return fail('empty');
  if (raw.length > MAX_URL_LENGTH) return fail('too-long');

  let url;
  try {
    url = new URL(raw);
  } catch {
    return fail('unparseable');
  }

  if (url.protocol !== 'http:' && url.protocol !== 'https:') return fail('scheme');
  if (url.username || url.password) return fail('credentials-in-url');

  // WHATWG URL keeps brackets on IPv6 hostnames: http://[::1]/ -> "[::1]".
  let hostname = url.hostname;
  const isBracketedIpv6 = hostname.startsWith('[') && hostname.endsWith(']');
  if (isBracketedIpv6) hostname = hostname.slice(1, -1);
  if (!hostname) return fail('missing-host');

  // Strip ONE trailing dot before all checks (and store the stripped form):
  // "example.com." and "localhost." must not slip past name rules.
  let strippedTrailingDot = false;
  if (!isBracketedIpv6 && hostname.endsWith('.')) {
    hostname = hostname.slice(0, -1);
    strippedTrailingDot = true;
    if (!hostname || hostname.endsWith('.')) return fail('malformed-host');
  }

  // Obfuscation is checked on the RAW authority host text, before WHATWG
  // canonicalization hides it: the parser turns 2130706433 / 0x7f000001 /
  // 0177.0.0.1 into plain 127.0.0.1, so url.hostname can no longer tell an
  // obfuscated spelling from an honest dotted quad. Extract the raw host
  // from the input authority [userinfo@]host[:port] and reject numeric
  // disguises there. Honest dotted quads (incl. public ones) are untouched:
  // "8.8.8.8" has no leading zeros and is not a single integer/hex host.
  if (!isBracketedIpv6) {
    const authorityMatch = raw.match(/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\/(?:[^@\/?#]*@)?([^\/?#:@[\]]+)/);
    const rawHost = authorityMatch ? authorityMatch[1] : '';
    if (rawHost && looksObfuscatedNumericHost(rawHost)) {
      return fail('obfuscated-ip-host');
    }
  }

  const ipKind = net.isIP(hostname);
  const isIpLiteral = ipKind !== 0;

  if (!isIpLiteral) {
    if (hasBlockedSuffix(hostname)) return fail('blocked-hostname');
    if (!isValidFqdn(hostname)) return fail('not-fqdn');
  } else if (!isPublicIp(hostname)) {
    return fail('non-public-ip-literal');
  }

  // Port policy: the URL parser drops default ports (80/http, 443/https), so
  // an empty port means the scheme default, which is always allowed.
  let port = null;
  if (url.port !== '') {
    port = Number(url.port);
    if (!Number.isInteger(port) || port < 0 || port > 65535) return fail('bad-port');
    if (BLOCKED_PORTS.has(port)) return fail('blocked-port');
  }

  // Normalize: rebuild from parsed parts so only the WHATWG serialization
  // (lowercase host, default port dropped, punycode) is ever stored — never
  // the raw user input, which other HTTP clients might parse differently.
  // The fragment is never sent to a server, so it is dropped entirely.
  url.hostname = strippedTrailingDot ? hostname : url.hostname;
  url.hash = '';
  const normalizedUrl = url.href;
  if (normalizedUrl.length > MAX_URL_LENGTH) return fail('normalized-too-long');
  // Public assessment demo: exact HTTPS targets only, in both URL validation
  // and the outbound check service. Development keeps its original policy.
  if (process.env.NODE_ENV === 'production' && !DEMO_URLS.has(normalizedUrl)) {
    return fail('demo-target-not-allowed');
  }

  return { ok: true, normalizedUrl, hostname, port, isIpLiteral };
};

// ---------------------------------------------------------------------------
// DNS validation (creation-time; injectable for tests)
// ---------------------------------------------------------------------------

const defaultLookup = (hostname) =>
  dns.lookup(hostname, { all: true, verbatim: true }).then((addresses) =>
    addresses.map((entry) => entry.address)
  );

// Fail-closed: every resolved address must exist and be public. Any DNS
// error, timeout, empty answer, unclassifiable address, or non-public
// address rejects. lookupFn(hostname) -> Promise<string[]>.
const assertPublicHostname = async (hostname, lookupFn = defaultLookup, timeoutMs = DNS_TIMEOUT_MS) => {
  if (typeof hostname !== 'string' || !hostname) return fail('missing-host');

  // IP literals are classified synchronously by parseUrlSafety and must
  // never reach DNS (or an injected/stubbed lookup).
  if (net.isIP(hostname) !== 0) {
    return isPublicIp(hostname) ? { ok: true, addresses: [hostname] } : fail('non-public-ip-literal');
  }

  let lookupPromise;
  try {
    lookupPromise = Promise.resolve(lookupFn(hostname));
  } catch {
    return fail('dns-error');
  }

  let timer;
  const timeoutPromise = new Promise((resolve) => {
    timer = setTimeout(() => resolve('__timeout__'), timeoutMs);
    if (typeof timer.unref === 'function') timer.unref();
  });

  let result;
  try {
    result = await Promise.race([lookupPromise, timeoutPromise]);
  } catch {
    clearTimeout(timer);
    return fail('dns-error');
  }
  clearTimeout(timer);

  if (result === '__timeout__') return fail('dns-timeout');
  if (!Array.isArray(result) || result.length === 0) return fail('dns-empty');

  for (const address of result) {
    if (typeof address !== 'string' || !isPublicIp(address)) {
      return fail('dns-non-public');
    }
  }
  return { ok: true, addresses: result };
};

module.exports = {
  MAX_URL_LENGTH,
  DNS_TIMEOUT_MS,
  BLOCKED_PORTS,
  parseUrlSafety,
  assertPublicHostname,
  isPublicIp,
  // Exported for unit tests / Phase 4 reuse:
  ipv4ToInt,
  ipv6ToBytes,
  isBlockedIpv4Int,
  isBlockedIpv6Bytes,
};
