// Pure unit tests for utils/urlSafety (Phase 3, Task 5c8ec327).
// Zero network: every DNS outcome uses an injected fake lookup, and IP
// literals must never reach the lookup at all (asserted with a bomb lookup).
// These tests define the creation-time safety contract; the Phase 4 fetcher
// must reuse this module and re-validate on every connection.

const {
  parseUrlSafety,
  assertPublicHostname,
  isPublicIp,
  ipv6ToBytes,
} = require('../src/utils/urlSafety');

const PUBLIC_V4 = '93.184.216.34'; // example.com's well-known public address

// Fake lookups -------------------------------------------------------------
const lookupPublic = async () => [PUBLIC_V4];
const lookupV6Public = async () => ['2606:2800:220:1:248:1893:25c8:1946'];
const lookupMixed = async () => [PUBLIC_V4, '10.0.0.5'];
const lookupPrivateOnly = async () => ['192.168.1.1'];
const lookupEmpty = async () => [];
const lookupError = async () => {
  throw new Error('ENOTFOUND');
};
const lookupHang = () => new Promise(() => {}); // never settles
const lookupMixedTypes = async () => [PUBLIC_V4, 12345]; // non-string entry
const lookupBomb = async () => {
  throw new Error('lookup must not be called for IP literals');
};

// Helper: full pipeline the way the validateEndpointUrl middleware will run.
// NOTE: spread parsed FIRST, then ok/stage — spreading {ok:true} last would
// silently mask a failure (a real bug caught by this suite's own tests).
const checkUrl = async (input, lookupFn = lookupPublic) => {
  const parsed = parseUrlSafety(input);
  if (!parsed.ok) return { ...parsed, ok: false, stage: 'parse' };
  if (parsed.isIpLiteral) return { ...parsed, ok: true, stage: 'ip-literal' };
  const dnsResult = await assertPublicHostname(parsed.hostname, lookupFn);
  return dnsResult.ok
    ? { ...parsed, ok: true, stage: 'dns', addresses: dnsResult.addresses }
    : { ...parsed, ok: false, stage: 'dns', reason: dnsResult.reason };
};

// ---------------------------------------------------------------------------
describe('isPublicIp — IPv4 boundary table', () => {
  const cases = [
    // [ip, expectedPublic]
    ['8.8.8.8', true],
    ['1.1.1.1', true],
    ['93.184.216.34', true],
    ['172.15.0.1', true], // just below 172.16/12
    ['172.32.0.1', true], // just above 172.31/12
    ['100.63.255.255', true], // just below CGNAT 100.64/10
    ['192.167.0.1', true], // just below 192.168/16
    ['198.17.0.1', true], // just below 198.18/15
    ['223.255.255.255', true], // just below 224/4
    ['9.255.255.255', true], // just below 10/8
    ['11.0.0.0', true],
    ['126.255.255.255', true], // just below 127/8
    ['128.0.0.0', true],
    ['169.253.0.1', true], // just below link-local
    ['0.0.0.0', false],
    ['0.1.2.3', false], // 0/8
    ['10.0.0.1', false],
    ['10.255.255.255', false],
    ['100.64.0.1', false], // CGNAT start
    ['100.127.255.255', false], // CGNAT end
    ['127.0.0.1', false],
    ['127.255.255.255', false],
    ['169.254.0.1', false],
    ['169.254.169.254', false], // cloud metadata
    ['172.16.0.1', false],
    ['172.31.255.255', false],
    ['192.0.0.1', false],
    ['192.0.2.1', false], // TEST-NET-1
    ['192.88.99.5', false], // 6to4 relay block
    ['192.168.0.1', false],
    ['198.18.0.1', false],
    ['198.19.255.255', false],
    ['198.51.100.1', false], // TEST-NET-2
    ['203.0.113.1', false], // TEST-NET-3
    ['224.0.0.1', false], // multicast
    ['239.255.255.255', false],
    ['240.0.0.1', false], // reserved
    ['255.255.255.255', false],
  ];

  test.each(cases)('isPublicIp(%s) === %s', (ip, expected) => {
    expect(isPublicIp(ip)).toBe(expected);
  });
});

describe('isPublicIp — IPv6 (incl. Node URL serialization traps)', () => {
  const cases = [
    ['2606:2800:220:1:248:1893:25c8:1946', true], // public (example.com AAAA)
    ['2001:4860:4860::8888', true], // Google DNS
    ['::1', false], // loopback
    ['::', false], // unspecified
    ['fe80::1', false], // link-local
    ['fe9f::1', false], // fe80::/10 upper edge (fe80..febf)
    ['fec0::1', true], // just outside fe80::/10 — deprecated site-local, treated public here
    ['fc00::1', false], // unique-local
    ['fd12:3456::1', false],
    ['ff02::1', false], // multicast
    ['2001:db8::1', false], // documentation
    ['2001:db8:ffff::1', false],
    // IPv4-embedding forms (WHATWG serializes ::ffff:127.0.0.1 as ::ffff:7f00:1):
    ['::ffff:7f00:1', false], // v4-mapped 127.0.0.1
    ['::ffff:808:808', true], // v4-mapped 8.8.8.8
    ['::ffff:c0a8:101', false], // v4-mapped 192.168.1.1
    ['::7f00:1', false], // v4-compatible 127.0.0.1
    ['::808:808', true], // v4-compatible 8.8.8.8
    ['64:ff9b::a9fe:a9fe', false], // NAT64 embedding 169.254.169.254
    ['64:ff9b::808:808', true], // NAT64 embedding 8.8.8.8
    ['2002:7f00:0001::1', false], // 6to4 embedding 127.0.0.1
    ['2002:808:808::1', true], // 6to4 embedding 8.8.8.8
    // Bracketed input must classify identically:
    ['[::1]', false],
    ['[2606:2800:220:1:248:1893:25c8:1946]', true],
    // Zone IDs are never public targets:
    ['fe80::1%eth0', false],
    // Garbage is not public:
    ['not-an-ip', false],
    ['', false],
    ['999.1.1.1', false],
    ['1.2.3', false],
  ];

  test.each(cases)('isPublicIp(%s) === %s', (ip, expected) => {
    expect(isPublicIp(ip)).toBe(expected);
  });

  test('ipv6ToBytes expands the serialized mapped form to 16 bytes', () => {
    const bytes = ipv6ToBytes('::ffff:7f00:1');
    expect(bytes).toHaveLength(16);
    expect(bytes.slice(12)).toEqual([127, 0, 0, 1]);
    expect(ipv6ToBytes('[::1]')[15]).toBe(1);
    expect(ipv6ToBytes('fe80::1')[0]).toBe(0xfe);
  });
});

// ---------------------------------------------------------------------------
describe('parseUrlSafety — accepted URLs and normalization', () => {
  const accepted = [
    // [input, expectedNormalizedUrl, expectedHostname, expectedPort]
    ['https://example.com/health', 'https://example.com/health', 'example.com', null],
    ['http://EXAMPLE.COM/Path', 'http://example.com/Path', 'example.com', null],
    ['https://example.com:443/health', 'https://example.com/health', 'example.com', null],
    ['http://example.com:80/health', 'http://example.com/health', 'example.com', null],
    ['https://example.com:8443/health', 'https://example.com:8443/health', 'example.com', 8443],
    ['http://api.example.com:8080/v1/status?ok=1', 'http://api.example.com:8080/v1/status?ok=1', 'api.example.com', 8080],
    ['https://example.com./health', 'https://example.com/health', 'example.com', null], // trailing dot stripped
    ['https://example.com/health#frag', 'https://example.com/health', 'example.com', null], // fragment dropped
    ['https://sub.domain.example.co.uk/a/b?x=1&y=2', 'https://sub.domain.example.co.uk/a/b?x=1&y=2', 'sub.domain.example.co.uk', null],
    ['http://8.8.8.8/health', 'http://8.8.8.8/health', '8.8.8.8', null],
    ['http://[2606:2800:220:1:248:1893:25c8:1946]/health', 'http://[2606:2800:220:1:248:1893:25c8:1946]/health', '2606:2800:220:1:248:1893:25c8:1946', null],
    ['  https://example.com/health  ', 'https://example.com/health', 'example.com', null], // trimmed
  ];

  test.each(accepted)('accepts %s', (input, normalizedUrl, hostname, port) => {
    const result = parseUrlSafety(input);
    expect(result.ok).toBe(true);
    expect(result.normalizedUrl).toBe(normalizedUrl);
    expect(result.hostname).toBe(hostname);
    expect(result.port).toBe(port);
  });

  test('custom ports 8080/8443/8888/3000 are allowed', () => {
    for (const port of [3000, 8080, 8443, 8888, 9000]) {
      expect(parseUrlSafety(`https://example.com:${port}/`).ok).toBe(true);
    }
  });
});

describe('parseUrlSafety — rejected URLs (with reason codes)', () => {
  const rejected = [
    // [input, expectedReason]
    ['', 'empty'],
    ['   ', 'empty'],
    [null, 'not-a-string'],
    [undefined, 'not-a-string'],
    [42, 'not-a-string'],
    [{ url: 'https://example.com' }, 'not-a-string'],
    ['not a url', 'unparseable'],
    ['example.com/health', 'unparseable'],
    ['ftp://example.com/file', 'scheme'],
    ['file:///etc/passwd', 'scheme'],
    ['data:text/plain,hi', 'scheme'],
    ['ws://example.com/socket', 'scheme'],
    ['javascript://example.com/%0aalert(1)', 'scheme'],
    ['gopher://example.com/', 'scheme'],
    ['https://user:pass@example.com/', 'credentials-in-url'],
    ['https://user@example.com/', 'credentials-in-url'],
    ['http://localhost/admin', 'blocked-hostname'],
    ['http://localhost./admin', 'blocked-hostname'],
    ['http://api.localhost/admin', 'blocked-hostname'],
    ['http://printer.local/', 'blocked-hostname'],
    ['http://vault.internal/', 'blocked-hostname'],
    ['http://server.corp/', 'blocked-hostname'],
    ['http://intranet/', 'not-fqdn'], // single label
    ['http://example/', 'not-fqdn'],
    ['http://exam_ple.com/', 'not-fqdn'], // underscore
    ['http://-bad.com/', 'not-fqdn'], // leading hyphen label
    ['http://bad-.com/', 'not-fqdn'], // trailing hyphen label
    ['http://example.com../', 'malformed-host'], // double trailing dot
    ['http://2130706433/', 'obfuscated-ip-host'], // 127.0.0.1 as single int
    ['http://0x7f000001/', 'obfuscated-ip-host'],
    ['http://0177.0.0.1/', 'obfuscated-ip-host'], // octal-looking
    ['http://127.0.0.1/', 'non-public-ip-literal'],
    ['http://10.0.0.5/', 'non-public-ip-literal'],
    ['http://172.16.5.4/', 'non-public-ip-literal'],
    ['http://192.168.1.1/', 'non-public-ip-literal'],
    ['http://169.254.169.254/latest/meta-data/', 'non-public-ip-literal'],
    ['http://[::1]/', 'non-public-ip-literal'],
    ['http://[fe80::1]/', 'non-public-ip-literal'],
    ['http://[::ffff:7f00:1]/', 'non-public-ip-literal'],
    ['http://0.0.0.0/', 'non-public-ip-literal'],
    ['https://example.com:22/health', 'blocked-port'],
    ['https://example.com:3306/', 'blocked-port'],
    ['https://example.com:27017/', 'blocked-port'],
    ['https://example.com:0/', 'blocked-port'],
    ['https://example.com:2375/', 'blocked-port'],
  ];

  test.each(rejected)('rejects %j with reason %s', (input, reason) => {
    const result = parseUrlSafety(input);
    expect(result.ok).toBe(false);
    expect(result.reason).toBe(reason);
  });

  test('rejects URLs longer than 2048 chars', () => {
    const long = 'https://example.com/' + 'a'.repeat(2100);
    const result = parseUrlSafety(long);
    expect(result.ok).toBe(false);
    expect(result.reason).toBe('too-long');
  });
});

// ---------------------------------------------------------------------------
describe('assertPublicHostname — DNS outcomes (injected lookups, no network)', () => {
  test('all-public A answers pass', async () => {
    const result = await assertPublicHostname('example.com', lookupPublic);
    expect(result.ok).toBe(true);
    expect(result.addresses).toEqual([PUBLIC_V4]);
  });

  test('public AAAA answer passes', async () => {
    const result = await assertPublicHostname('example.com', lookupV6Public);
    expect(result.ok).toBe(true);
  });

  test('mixed public+private answers are rejected', async () => {
    const result = await assertPublicHostname('example.com', lookupMixed);
    expect(result.ok).toBe(false);
    expect(result.reason).toBe('dns-non-public');
  });

  test('private-only answers are rejected', async () => {
    const result = await assertPublicHostname('example.com', lookupPrivateOnly);
    expect(result.ok).toBe(false);
    expect(result.reason).toBe('dns-non-public');
  });

  test('empty answer fails closed', async () => {
    const result = await assertPublicHostname('example.com', lookupEmpty);
    expect(result.ok).toBe(false);
    expect(result.reason).toBe('dns-empty');
  });

  test('resolver error fails closed', async () => {
    const result = await assertPublicHostname('example.com', lookupError);
    expect(result.ok).toBe(false);
    expect(result.reason).toBe('dns-error');
  });

  test('non-string address entries fail closed', async () => {
    const result = await assertPublicHostname('example.com', lookupMixedTypes);
    expect(result.ok).toBe(false);
    expect(result.reason).toBe('dns-non-public');
  });

  test('hanging resolver times out fail-closed (short injected timeout)', async () => {
    const started = Date.now();
    const result = await assertPublicHostname('example.com', lookupHang, 50);
    expect(result.ok).toBe(false);
    expect(result.reason).toBe('dns-timeout');
    expect(Date.now() - started).toBeLessThan(2000);
  });

  test('IP literals are classified without calling lookup', async () => {
    const bad = await assertPublicHostname('127.0.0.1', lookupBomb);
    expect(bad.ok).toBe(false);
    const good = await assertPublicHostname('8.8.8.8', lookupBomb);
    expect(good.ok).toBe(true);
    expect(good.addresses).toEqual(['8.8.8.8']);
  });

  test('missing hostname fails closed', async () => {
    expect((await assertPublicHostname('', lookupPublic)).ok).toBe(false);
    expect((await assertPublicHostname(undefined, lookupPublic)).ok).toBe(false);
  });
});

// ---------------------------------------------------------------------------
describe('full pipeline (parse + DNS) — the middleware contract', () => {
  test('public hostname + public DNS passes end to end', async () => {
    const result = await checkUrl('https://example.com/health');
    expect(result.ok).toBe(true);
    expect(result.normalizedUrl).toBe('https://example.com/health');
  });

  test('public IP literal passes without any DNS lookup', async () => {
    const result = await checkUrl('http://8.8.8.8/health', lookupBomb);
    expect(result.ok).toBe(true);
    expect(result.stage).toBe('ip-literal');
  });

  test('rebinding-style hostname resolving private is rejected at DNS stage', async () => {
    const result = await checkUrl('https://rebind.example.com/', lookupPrivateOnly);
    expect(result.ok).toBe(false);
    expect(result.stage).toBe('dns');
    expect(result.reason).toBe('dns-non-public');
  });

  test('every failure stage is a clean rejection (no throw)', async () => {
    const inputs = [
      'ftp://example.com/',
      'http://127.0.0.1/',
      'http://localhost/',
      'https://example.com:22/',
      'https://user:pass@example.com/',
    ];
    for (const input of inputs) {
      const result = await checkUrl(input);
      expect(result.ok).toBe(false);
      expect(typeof result.reason).toBe('string');
    }
  });
});
