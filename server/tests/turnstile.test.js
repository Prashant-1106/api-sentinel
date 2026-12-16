const {
  verifyTurnstile,
  verifyTurnstileToken,
} = require('../src/middleware/verifyTurnstile');

const SITEVERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';

const response = (payload, ok = true) => ({
  ok,
  json: async () => payload,
});

describe('verifyTurnstileToken', () => {
  test('sends the secret, token and client IP to Siteverify; accepts matching hostname and action', async () => {
    const fetchImpl = jest.fn().mockResolvedValue(response({
      success: true,
      hostname: 'api-sentinel-4xys.onrender.com',
      action: 'register',
    }));

    await expect(verifyTurnstileToken({
      token: 'one-time-token',
      secret: 'server-only-secret',
      expectedHostname: 'api-sentinel-4xys.onrender.com',
      remoteIp: '203.0.113.10',
      fetchImpl,
    })).resolves.toBe(true);

    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [url, options] = fetchImpl.mock.calls[0];
    expect(url).toBe(SITEVERIFY_URL);
    expect(options.method).toBe('POST');
    const form = new URLSearchParams(options.body);
    expect(form.get('secret')).toBe('server-only-secret');
    expect(form.get('response')).toBe('one-time-token');
    expect(form.get('remoteip')).toBe('203.0.113.10');
  });

  test.each([
    [{ success: false, hostname: 'api-sentinel-4xys.onrender.com', action: 'register' }],
    [{ success: true, hostname: 'evil.example', action: 'register' }],
    [{ success: true, hostname: 'api-sentinel-4xys.onrender.com', action: 'login' }],
    [{ success: true, hostname: 'api-sentinel-4xys.onrender.com' }],
  ])('rejects unsuccessful, wrong-host, or wrong-action Siteverify responses', async (payload) => {
    const fetchImpl = jest.fn().mockResolvedValue(response(payload));
    await expect(verifyTurnstileToken({
      token: 'one-time-token',
      secret: 'server-only-secret',
      expectedHostname: 'api-sentinel-4xys.onrender.com',
      fetchImpl,
    })).resolves.toBe(false);
  });

  test('fails closed when the token, secret, hostname or fetch implementation is missing', async () => {
    await expect(verifyTurnstileToken({ token: '', secret: 'secret', expectedHostname: 'example.com' }))
      .resolves.toBe(false);
    await expect(verifyTurnstileToken({ token: 'token', secret: '', expectedHostname: 'example.com' }))
      .resolves.toBe(false);
    await expect(verifyTurnstileToken({ token: 'token', secret: 'secret', expectedHostname: '' }))
      .resolves.toBe(false);
    await expect(verifyTurnstileToken({
      token: 'token', secret: 'secret', expectedHostname: 'example.com', fetchImpl: null,
    })).resolves.toBe(false);
  });

  test('rejects an oversized token without calling Siteverify', async () => {
    const fetchImpl = jest.fn();
    await expect(verifyTurnstileToken({
      token: 'x'.repeat(2049),
      secret: 'secret',
      expectedHostname: 'example.com',
      fetchImpl,
    })).resolves.toBe(false);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  test('treats Siteverify service failures as unavailable', async () => {
    const fetchImpl = jest.fn().mockResolvedValue(response({}, false));
    await expect(verifyTurnstileToken({
      token: 'token',
      secret: 'secret',
      expectedHostname: 'example.com',
      fetchImpl,
    })).rejects.toThrow('Turnstile verification service unavailable');
  });

  test('propagates network failures for the middleware to fail closed', async () => {
    const fetchImpl = jest.fn().mockRejectedValue(new Error('network down'));
    await expect(verifyTurnstileToken({
      token: 'token',
      secret: 'secret',
      expectedHostname: 'example.com',
      fetchImpl,
    })).rejects.toThrow('network down');
  });
});

describe('verifyTurnstile middleware', () => {
  const originalEnv = {};
  const originalFetch = global.fetch;

  beforeEach(() => {
    for (const key of ['NODE_ENV', 'TURNSTILE_SECRET_KEY', 'TURNSTILE_EXPECTED_HOSTNAME']) {
      originalEnv[key] = process.env[key];
    }
    process.env.NODE_ENV = 'production';
    process.env.TURNSTILE_SECRET_KEY = 'server-only-secret';
    process.env.TURNSTILE_EXPECTED_HOSTNAME = 'api-sentinel-4xys.onrender.com';
  });

  afterEach(() => {
    for (const key of ['NODE_ENV', 'TURNSTILE_SECRET_KEY', 'TURNSTILE_EXPECTED_HOSTNAME']) {
      if (originalEnv[key] === undefined) delete process.env[key];
      else process.env[key] = originalEnv[key];
    }
    global.fetch = originalFetch;
    jest.clearAllMocks();
  });

  const makeResponse = () => ({
    status: jest.fn(function status(code) { this.statusCode = code; return this; }),
    json: jest.fn(function json(body) { this.body = body; return this; }),
  });

  test('allows a valid production token', async () => {
    global.fetch = jest.fn().mockResolvedValue(response({
      success: true,
      hostname: 'api-sentinel-4xys.onrender.com',
      action: 'register',
    }));
    const res = makeResponse();
    const next = jest.fn();

    await verifyTurnstile({ body: { turnstileToken: 'valid-token' }, ip: '203.0.113.10' }, res, next);

    expect(next).toHaveBeenCalledTimes(1);
    expect(res.status).not.toHaveBeenCalled();
  });

  test('rejects missing tokens', async () => {
    const res = makeResponse();
    const next = jest.fn();
    await verifyTurnstile({ body: {} }, res, next);
    expect(res.status).toHaveBeenCalledWith(403);
    expect(next).not.toHaveBeenCalled();
  });

  test('fails closed when production secrets are missing', async () => {
    delete process.env.TURNSTILE_SECRET_KEY;
    const res = makeResponse();
    const next = jest.fn();
    await verifyTurnstile({ body: { turnstileToken: 'token' } }, res, next);
    expect(res.status).toHaveBeenCalledWith(503);
    expect(next).not.toHaveBeenCalled();
  });

  test('rejects an invalid Siteverify result', async () => {
    global.fetch = jest.fn().mockResolvedValue(response({ success: false }));
    const res = makeResponse();
    const next = jest.fn();
    await verifyTurnstile({ body: { turnstileToken: 'invalid-token' } }, res, next);
    expect(res.status).toHaveBeenCalledWith(403);
    expect(next).not.toHaveBeenCalled();
  });

  test('skips Turnstile outside production', async () => {
    process.env.NODE_ENV = 'test';
    const res = makeResponse();
    const next = jest.fn();
    await verifyTurnstile({ body: {} }, res, next);
    expect(next).toHaveBeenCalledTimes(1);
    expect(res.status).not.toHaveBeenCalled();
  });
});
