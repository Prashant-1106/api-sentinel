// Manual monitoring: validated DNS, pinned IPv4, bounded response and deadline.
const http = require('node:http');
const https = require('node:https');
const net = require('node:net');
const { parseUrlSafety, assertPublicHostname } = require('../utils/urlSafety');
const MAX_RESPONSE_BYTES = 1024 * 1024;

const failClosed = (message) => Object.assign(new Error(message), { failClosed: true });
const timeoutError = () => Object.assign(new Error('Check timed out'), { code: 'ETIMEDOUT' });

const defaultTransport = ({ hostname, port, path, method, isTLS, servername, hostHeader, timeoutMs }) =>
  new Promise((resolve, reject) => {
    const start = Date.now();
    let req, timer, settled = false;
    const finish = (err, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (err) {
        reject(err);
        if (req) req.destroy();
      } else resolve(value);
    };
    const options = {
      hostname, port, path, method, agent: false,
      headers: { Host: hostHeader || servername, 'Accept-Encoding': 'identity', 'User-Agent': 'API-Sentinel-Assessment-Demo/1.0' },
    };
    if (isTLS) {
      options.rejectUnauthorized = true;
      if (!net.isIP(servername)) options.servername = servername;
    }
    timer = setTimeout(() => finish(timeoutError()), timeoutMs);
    try {
      req = (isTLS ? https : http).request(options, (res) => {
        let bytes = 0;
        res.on('error', (err) => finish(err));
        res.on('aborted', () => finish(new Error('Response aborted')));
        res.on('close', () => {
          if (!res.complete) finish(new Error('Response closed early'));
        });
        res.on('data', (chunk) => {
          bytes += chunk.length;
          if (bytes > MAX_RESPONSE_BYTES) finish(new Error('Response too large'));
        });
        res.on('end', () => finish(null, { statusCode: res.statusCode, latencyMs: Date.now() - start }));
      });
      req.on('error', (err) => finish(err));
      req.end();
    } catch (err) { finish(err); }
  });

const runCheck = async (endpoint, { dnsLookup, transport = defaultTransport } = {}) => {
  const start = Date.now();
  const parsed = parseUrlSafety(endpoint.url);
  if (!parsed.ok || !['GET', 'HEAD'].includes(endpoint.method)) throw failClosed('Unsafe endpoint');
  if (![5000, 10000, 15000, 30000].includes(endpoint.timeoutMs)) throw failClosed('Invalid timeout');
  const url = new URL(parsed.normalizedUrl);
  const dnsResult = await assertPublicHostname(parsed.hostname, dnsLookup, Math.min(4000, endpoint.timeoutMs));
  if (!dnsResult.ok) throw failClosed('DNS validation failed');
  // Deliberately restrict actual connections to public IPv4 for this version.
  const ip = dnsResult.addresses.find((address) => net.isIP(address) === 4);
  if (!ip) throw failClosed('No supported public IPv4 address');
  const remaining = endpoint.timeoutMs - (Date.now() - start);
  if (remaining <= 0) return { outcome: 'timeout', errorMessage: 'Check timed out' };
  let timer;
  try {
    const result = await Promise.race([
      Promise.resolve().then(() => transport({
        hostname: ip,
        port: parsed.port ?? (url.protocol === 'https:' ? 443 : 80),
        path: url.pathname + url.search,
        method: endpoint.method,
        isTLS: url.protocol === 'https:',
        servername: parsed.hostname,
        hostHeader: url.host,
        timeoutMs: remaining,
      })),
      new Promise((_, reject) => { timer = setTimeout(() => reject(timeoutError()), remaining); }),
    ]);
    return {
      outcome: result.statusCode >= 200 && result.statusCode < 300 ? 'success' : 'failure',
      statusCode: result.statusCode,
      latencyMs: result.latencyMs,
    };
  } catch (err) {
    const timedOut = err?.code === 'ETIMEDOUT' || err?.name === 'AbortError';
    return { outcome: timedOut ? 'timeout' : 'error', errorMessage: timedOut ? 'Check timed out' : 'HTTP request failed' };
  } finally { clearTimeout(timer); }
};
module.exports = { runCheck, defaultTransport, MAX_RESPONSE_BYTES };
