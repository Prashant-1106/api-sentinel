const { runCheck } = require('../src/services/monitorService');
const endpoint = { url: 'https://example.com/health', method: 'GET', timeoutMs: 5000 };
const dnsLookup = async () => ['93.184.216.34'];

test.each([[200, 'success'], [204, 'success'], [302, 'failure'], [503, 'failure']])('HTTP %i => %s', async (statusCode, outcome) => {
  const transport = jest.fn(async () => ({ statusCode, latencyMs: 20 }));
  const result = await runCheck(endpoint, { dnsLookup, transport });
  expect(result).toEqual({ outcome, statusCode, latencyMs: 20 });
  expect(transport).toHaveBeenCalledTimes(1);
  expect(transport).toHaveBeenCalledWith(expect.objectContaining({ hostname: '93.184.216.34', servername: 'example.com', hostHeader: 'example.com', path: '/health', isTLS: true }));
});

test('unsafe DNS results never reach transport', async () => {
  const transport = jest.fn();
  await expect(runCheck(endpoint, { dnsLookup: async () => ['93.184.216.34', '127.0.0.1'], transport })).rejects.toHaveProperty('failClosed', true);
  expect(transport).not.toHaveBeenCalled();
});

test('unsafe literal is blocked', async () => {
  const transport = jest.fn();
  await expect(runCheck({ ...endpoint, url: 'http://127.0.0.1' }, { dnsLookup, transport })).rejects.toHaveProperty('failClosed', true);
  expect(transport).not.toHaveBeenCalled();
});

test('timeout outcome', async () => {
  const transport = async () => { throw Object.assign(new Error('timeout'), { code: 'ETIMEDOUT' }); };
  expect(await runCheck(endpoint, { dnsLookup, transport })).toEqual({ outcome: 'timeout', errorMessage: 'Check timed out' });
});

test('transport errors are sanitized', async () => {
  const transport = async () => { throw new Error('internal diagnostic'); };
  expect(await runCheck(endpoint, { dnsLookup, transport })).toEqual({ outcome: 'error', errorMessage: 'HTTP request failed' });
});

test('HEAD and custom port preserve request authority', async () => {
  const transport = jest.fn(async () => ({ statusCode: 204, latencyMs: 10 }));
  await runCheck({ ...endpoint, method: 'HEAD', url: 'https://example.com:8443/health?q=1' }, { dnsLookup, transport });
  expect(transport).toHaveBeenCalledWith(expect.objectContaining({ method: 'HEAD', port: 8443, hostHeader: 'example.com:8443', path: '/health?q=1' }));
});
