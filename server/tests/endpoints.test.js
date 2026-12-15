// Phase 3 endpoints API test suite (Jest + Supertest).
//
// Safety: tests/setup.js forces NODE_ENV=test, injects a throwaway
// JWT_SECRET, and rewrites MONGODB_URI to the *_test database (hard-asserted
// in setup.js + globalSetup.js). The real api_sentinel database is never
// touched. Tests use real HTTP + real login cookies, unique emails/URLs,
// and wipe users/endpoints/checks/incidents after every test, so they are
// order-independent and fully repeatable.
//
// DNS in tests: the main app wires the production (real) lookup, so happy
// paths use public IP literals (never reach DNS). Hostname/DNS behaviour is
// covered by urlSafety.test.js (pure) plus one ephemeral-router test here
// with an injected fake lookup proving mixed answers fail closed over HTTP.

const express = require('express');
const mongoose = require('mongoose');
const request = require('supertest');
const { body } = require('express-validator');

const app = require('../src/app');
const User = require('../src/models/User');
const Endpoint = require('../src/models/Endpoint');
const CheckResult = require('../src/models/CheckResult');
const Incident = require('../src/models/Incident');
const validate = require('../src/middleware/validate');
const { protect } = require('../src/middleware/auth');
const { createValidateEndpointUrl, normalizeEndpointUrl, GENERIC_URL_MESSAGE } = require('../src/middleware/validateEndpointUrl');

const PASSWORD = 'correct-horse-1';
const SAFE_KEYS = ['createdAt', 'currentStatus', 'id', 'intervalMinutes', 'isActive', 'method', 'name', 'owner', 'timeoutMs', 'updatedAt', 'url'];

let counter = 0;
const uniqueEmail = (label = 'user') => {
  counter += 1;
  return `${label}-${Date.now()}-${counter}@example.com`;
};
// Public IP literals only: deterministic, no DNS in the test environment.
const publicUrl = () => {
  counter += 1;
  return `https://8.8.${(counter % 200) + 1}.${(counter % 250) + 1}/health-${counter}`;
};

const registerAgent = async (label) => {
  const agent = request.agent(app);
  const email = uniqueEmail(label);
  const res = await agent.post('/api/auth/register').send({ email, password: PASSWORD });
  expect(res.status).toBe(201);
  return { agent, email };
};

const expectSafeShape = (endpoint) => {
  expect(Object.keys(endpoint).sort()).toEqual(SAFE_KEYS);
  expect(typeof endpoint.id).toBe('string');
  expect(typeof endpoint.owner).toBe('string');
  expect(endpoint).not.toHaveProperty('__v');
};

const cleanup = async () => {
  await Promise.all([
    Endpoint.deleteMany({}),
    CheckResult.deleteMany({}),
    Incident.deleteMany({}),
    User.deleteMany({}),
  ]);
};

beforeAll(async () => {
  await mongoose.connect(process.env.MONGODB_URI);
  await User.init();
  await Endpoint.init();
});

afterEach(cleanup);

afterAll(async () => {
  await cleanup();
  await mongoose.disconnect();
});

// ---------------------------------------------------------------------------
describe('POST /api/endpoints (create)', () => {
  it('creates with defaults: 201, safe shape, normalized URL, unknown status, active', async () => {
    const { agent } = await registerAgent('maker');
    const res = await agent
      .post('/api/endpoints')
      .send({ name: 'Main API', url: 'HTTPS://8.8.8.8:443/Health#section' });

    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);
    expectSafeShape(res.body.endpoint);
    expect(res.body.endpoint.method).toBe('GET');
    expect(res.body.endpoint.intervalMinutes).toBe(5);
    expect(res.body.endpoint.timeoutMs).toBe(10000);
    expect(res.body.endpoint.isActive).toBe(true);
    expect(res.body.endpoint.currentStatus).toBe('unknown');
    // Host lowercased, default port dropped, fragment dropped, path case kept.
    expect(res.body.endpoint.url).toBe('https://8.8.8.8/Health');
  });

  it('stores explicit enum values (HEAD, 15 min, 30 s)', async () => {
    const { agent } = await registerAgent('enums');
    const url = publicUrl();
    const res = await agent
      .post('/api/endpoints')
      .send({ name: 'Ping', url, method: 'HEAD', intervalMinutes: 15, timeoutMs: 30000 });

    expect(res.status).toBe(201);
    expect(res.body.endpoint).toMatchObject({ method: 'HEAD', intervalMinutes: 15, timeoutMs: 30000, url });
  });

  it('ignores mass-assignment: owner/currentStatus/isActive/_id are server-controlled', async () => {
    const a = await registerAgent('victim-a');
    const b = await registerAgent('victim-b');
    const bUserId = (await User.findOne({ email: b.email }))._id.toString();
    const aUserId = (await User.findOne({ email: a.email }))._id.toString();

    const res = await a.agent.post('/api/endpoints').send({
      name: 'Sneaky',
      url: publicUrl(),
      owner: bUserId,
      currentStatus: 'up',
      isActive: false,
      _id: '64b64c0000000000000000aa',
      __v: 42,
    });

    expect(res.status).toBe(201);
    expect(res.body.endpoint.owner).toBe(aUserId);
    expect(res.body.endpoint.currentStatus).toBe('unknown');
    expect(res.body.endpoint.isActive).toBe(true);
    expect(res.body.endpoint.id).not.toBe('64b64c0000000000000000aa');
  });

  it('enforces the 25-per-account quota (409), and a delete frees a slot', async () => {
    const { agent, email } = await registerAgent('quota');
    const ownerId = (await User.findOne({ email }))._id;
    const bulk = Array.from({ length: 25 }, (_, i) => ({
      owner: ownerId,
      name: `seed-${i}`,
      url: publicUrl(),
    }));
    await Endpoint.insertMany(bulk);

    const over = await agent.post('/api/endpoints').send({ name: 'one too many', url: publicUrl() });
    expect(over.status).toBe(409);
    expect(over.body).toEqual({ success: false, message: 'Endpoint limit reached' });

    const one = await Endpoint.findOne({ owner: ownerId });
    const del = await agent.delete(`/api/endpoints/${one._id}`);
    expect(del.status).toBe(200);

    const fits = await agent.post('/api/endpoints').send({ name: 'fits now', url: publicUrl() });
    expect(fits.status).toBe(201);
  });
});

// ---------------------------------------------------------------------------
describe('validation matrix -> 400 (never 500, nothing stored)', () => {
  const badCreates = [
    ['missing name', { url: publicUrl() }],
    ['empty/blank name', { name: '   ', url: publicUrl() }],
    ['name over 100 chars', { name: 'n'.repeat(101), url: publicUrl() }],
    ['non-string name', { name: 42, url: publicUrl() }],
    ['missing url', { name: 'x' }],
    ['non-string url', { name: 'x', url: 42 }],
    ['object url (injection shape)', { name: 'x', url: { $gt: '' } }],
    ['lowercase method get', { name: 'x', url: publicUrl(), method: 'get' }],
    ['method POST', { name: 'x', url: publicUrl(), method: 'POST' }],
    ['interval 2 (not in list)', { name: 'x', url: publicUrl(), intervalMinutes: 2 }],
    ['interval 7 (not in list)', { name: 'x', url: publicUrl(), intervalMinutes: 7 }],
    ['interval 0', { name: 'x', url: publicUrl(), intervalMinutes: 0 }],
    ['interval as string "5"', { name: 'x', url: publicUrl(), intervalMinutes: '5' }],
    ['interval float 5.5', { name: 'x', url: publicUrl(), intervalMinutes: 5.5 }],
    ['interval array [5]', { name: 'x', url: publicUrl(), intervalMinutes: [5] }],
    ['interval boolean true', { name: 'x', url: publicUrl(), intervalMinutes: true }],
    ['timeout 7000 (not in list)', { name: 'x', url: publicUrl(), timeoutMs: 7000 }],
    ['timeout as string', { name: 'x', url: publicUrl(), timeoutMs: '10000' }],
    ['timeout float', { name: 'x', url: publicUrl(), timeoutMs: 10000.5 }],
    ['timeout array', { name: 'x', url: publicUrl(), timeoutMs: [10000] }],
    ['timeout 100 (legacy free-range value)', { name: 'x', url: publicUrl(), timeoutMs: 100 }],
  ];

  test.each(badCreates)('rejects %s with 400', async (_label, payload) => {
    const { agent } = await registerAgent('badcreate');
    const res = await agent.post('/api/endpoints').send(payload);
    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
    expect((await Endpoint.countDocuments()).toString()).toBe('0');
  });

  const badUrls = [
    ['ftp scheme', 'ftp://8.8.8.8/file'],
    ['file scheme', 'file:///etc/passwd'],
    ['credentials in url', 'https://user:pass@8.8.8.8/'],
    ['localhost', 'http://localhost/admin'],
    ['localhost subdomain', 'http://api.localhost/'],
    ['loopback literal', 'http://127.0.0.1/admin'],
    ['private 10.x', 'http://10.0.0.5/'],
    ['private 172.16.x', 'http://172.16.5.4/'],
    ['private 192.168.x', 'http://192.168.1.1/'],
    ['link-local metadata', 'http://169.254.169.254/latest/meta-data/'],
    ['ipv6 loopback', 'http://[::1]/'],
    ['ipv6 mapped loopback', 'http://[::ffff:7f00:1]/'],
    ['obfuscated single-int IP', 'http://2130706433/'],
    ['blocked port 22', 'https://8.8.8.8:22/'],
    ['blocked port 27017', 'https://8.8.8.8:27017/'],
    ['single-label host', 'http://intranet/'],
    ['unparseable', 'not a url'],
  ];

  test.each(badUrls)('rejects unsafe url (%s) with the one generic message', async (_label, url) => {
    const { agent } = await registerAgent('badurl');
    const res = await agent.post('/api/endpoints').send({ name: 'x', url });
    expect(res.status).toBe(400);
    const urlErrors = (res.body.errors || []).filter((e) => e.field === 'url');
    expect(urlErrors).toHaveLength(1);
    expect(urlErrors[0].message).toBe(GENERIC_URL_MESSAGE);
    expect((await Endpoint.countDocuments()).toString()).toBe('0');
  });
});

// ---------------------------------------------------------------------------
describe('GET /api/endpoints (list, ownership)', () => {
  it('returns only the caller’s endpoints, newest first, active and inactive alike', async () => {
    const a = await registerAgent('list-a');
    const b = await registerAgent('list-b');

    const first = await a.agent.post('/api/endpoints').send({ name: 'first', url: publicUrl() });
    const second = await a.agent.post('/api/endpoints').send({ name: 'second', url: publicUrl() });
    await b.agent.post('/api/endpoints').send({ name: 'b-only', url: publicUrl() });
    await a.agent.patch(`/api/endpoints/${first.body.endpoint.id}/active`).send({ isActive: false });

    const listA = await a.agent.get('/api/endpoints');
    expect(listA.status).toBe(200);
    expect(listA.body.endpoints.map((e) => e.name)).toEqual(['second', 'first']);
    expect(listA.body.endpoints.every((e) => e.owner === first.body.endpoint.owner)).toBe(true);
    expect(listA.body.endpoints.find((e) => e.id === first.body.endpoint.id).isActive).toBe(false);
    listA.body.endpoints.forEach(expectSafeShape);

    const listB = await b.agent.get('/api/endpoints');
    expect(listB.body.endpoints.map((e) => e.name)).toEqual(['b-only']);
  });

  it('empty list for a fresh account (dashboard counts source)', async () => {
    const { agent } = await registerAgent('fresh');
    const res = await agent.get('/api/endpoints');
    expect(res.status).toBe(200);
    expect(res.body.endpoints).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
describe('GET /api/endpoints/:id, PUT, PATCH, DELETE', () => {
  it('getById returns the caller’s endpoint', async () => {
    const { agent } = await registerAgent('owner');
    const created = await agent.post('/api/endpoints').send({ name: 'Mine', url: publicUrl() });
    const res = await agent.get(`/api/endpoints/${created.body.endpoint.id}`);
    expect(res.status).toBe(200);
    expect(res.body.endpoint.id).toBe(created.body.endpoint.id);
    expectSafeShape(res.body.endpoint);
  });

  it('foreign access is indistinguishable from missing (identical generic 404 on every verb)', async () => {
    const a = await registerAgent('real-owner');
    const b = await registerAgent('outsider');
    const created = await a.agent.post('/api/endpoints').send({ name: 'Secret', url: publicUrl() });
    const id = created.body.endpoint.id;
    const missingId = new mongoose.Types.ObjectId().toString();

    const attempts = [
      ['get', `/api/endpoints/${id}`, undefined],
      ['put', `/api/endpoints/${id}`, { name: 'Hacked', url: publicUrl() }],
      ['patch', `/api/endpoints/${id}/active`, { isActive: false }],
      ['delete', `/api/endpoints/${id}`, undefined],
    ];
    for (const [verb, path, payload] of attempts) {
      const foreign = payload === undefined ? await b.agent[verb](path) : await b.agent[verb](path).send(payload);
      const missingPath = path.replace(id, missingId);
      const missing = payload === undefined ? await a.agent[verb](missingPath) : await a.agent[verb](missingPath).send(payload);
      expect(foreign.status).toBe(404);
      expect(foreign.body).toEqual({ success: false, message: 'Endpoint not found' });
      expect(missing.status).toBe(404);
      expect(missing.body).toEqual(foreign.body);
    }

    // Untouched by every foreign attempt.
    const intact = await Endpoint.findById(id);
    expect(intact.name).toBe('Secret');
    expect(intact.isActive).toBe(true);
  });

  it('malformed ids yield the same generic 404, never 500', async () => {
    const { agent } = await registerAgent('ids');
    const malformed = ['abc', '123', 'not-an-object-id', '{}'];
    for (const bad of malformed) {
      const res = await agent.get(`/api/endpoints/${bad}`);
      expect(res.status).toBe(404);
      expect(res.body.message).toBe('Endpoint not found');
    }
    const putRes = await agent.put('/api/endpoints/abc').send({ name: 'x', url: publicUrl() });
    expect(putRes.status).toBe(404);
    const delRes = await agent.delete('/api/endpoints/abc');
    expect(delRes.status).toBe(404);
  });

  it('PUT replaces editable fields, bumps updatedAt, and cannot move owner/status/isActive', async () => {
    const a = await registerAgent('put-a');
    const b = await registerAgent('put-b');
    const created = await a.agent.post('/api/endpoints').send({ name: 'Before', url: publicUrl() });
    const id = created.body.endpoint.id;
    const before = (await Endpoint.findById(id)).updatedAt.getTime();
    await new Promise((resolve) => setTimeout(resolve, 15));

    const res = await a.agent.put(`/api/endpoints/${id}`).send({
      name: 'After',
      url: publicUrl(),
      method: 'HEAD',
      intervalMinutes: 10,
      timeoutMs: 5000,
      owner: (await User.findOne({ email: b.email }))._id.toString(),
      currentStatus: 'down',
      isActive: false,
    });

    expect(res.status).toBe(200);
    expect(res.body.endpoint).toMatchObject({
      name: 'After',
      method: 'HEAD',
      intervalMinutes: 10,
      timeoutMs: 5000,
      currentStatus: 'unknown',
      isActive: true,
    });
    expect(res.body.endpoint.owner).toBe(created.body.endpoint.owner);
    expect(new Date(res.body.endpoint.updatedAt).getTime()).toBeGreaterThan(before);
  });

  it('PUT with an invalid enum -> 400 and no change', async () => {
    const { agent } = await registerAgent('putbad');
    const created = await agent.post('/api/endpoints').send({ name: 'Keep', url: publicUrl() });
    const res = await agent
      .put(`/api/endpoints/${created.body.endpoint.id}`)
      .send({ name: 'Keep', url: publicUrl(), intervalMinutes: 3 });
    expect(res.status).toBe(400);
    expect((await Endpoint.findById(created.body.endpoint.id)).name).toBe('Keep');
  });

  it('PATCH /active is an absolute set: idempotent, both directions', async () => {
    const { agent } = await registerAgent('toggle');
    const created = await agent.post('/api/endpoints').send({ name: 'T', url: publicUrl() });
    const id = created.body.endpoint.id;

    const off1 = await agent.patch(`/api/endpoints/${id}/active`).send({ isActive: false });
    expect(off1.status).toBe(200);
    expect(off1.body.endpoint.isActive).toBe(false);

    const off2 = await agent.patch(`/api/endpoints/${id}/active`).send({ isActive: false });
    expect(off2.body.endpoint.isActive).toBe(false);

    const on = await agent.patch(`/api/endpoints/${id}/active`).send({ isActive: true });
    expect(on.body.endpoint.isActive).toBe(true);
  });

  it.each([
    ['string "false"', { isActive: 'false' }],
    ['number 0', { isActive: 0 }],
    ['null', { isActive: null }],
    ['missing field', {}],
    ['array', { isActive: [false] }],
  ])('PATCH rejects non-boolean isActive (%s) with 400', async (_label, payload) => {
    const { agent } = await registerAgent('togglebad');
    const created = await agent.post('/api/endpoints').send({ name: 'T', url: publicUrl() });
    const res = await agent.patch(`/api/endpoints/${created.body.endpoint.id}/active`).send(payload);
    expect(res.status).toBe(400);
    expect((await Endpoint.findById(created.body.endpoint.id)).isActive).toBe(true);
  });

  it('DELETE removes the endpoint and cascades only its own checks/incidents', async () => {
    const { agent, email } = await registerAgent('deleter');
    const ownerId = (await User.findOne({ email }))._id;
    const target = await agent.post('/api/endpoints').send({ name: 'Doomed', url: publicUrl() });
    const survivor = await agent.post('/api/endpoints').send({ name: 'Survivor', url: publicUrl() });
    const doomedId = target.body.endpoint.id;
    const survivorId = survivor.body.endpoint.id;

    await CheckResult.create({ endpoint: doomedId, outcome: 'failure', source: 'scheduled' });
    await Incident.create({ endpoint: doomedId, owner: ownerId, reason: 'seeded' });
    await CheckResult.create({ endpoint: survivorId, outcome: 'success', source: 'scheduled' });

    const res = await agent.delete(`/api/endpoints/${doomedId}`);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ success: true, message: 'Endpoint deleted' });

    expect(await Endpoint.findById(doomedId)).toBeNull();
    expect(await CheckResult.countDocuments({ endpoint: doomedId })).toBe(0);
    expect(await Incident.countDocuments({ endpoint: doomedId })).toBe(0);
    expect(await CheckResult.countDocuments({ endpoint: survivorId })).toBe(1);
    expect(await Endpoint.findById(survivorId)).not.toBeNull();

    const gone = await agent.get(`/api/endpoints/${doomedId}`);
    expect(gone.status).toBe(404);
  });
});

// ---------------------------------------------------------------------------
describe('authentication and CSRF', () => {
  it('every route requires authentication (401 without a cookie)', async () => {
    const { agent } = await registerAgent('guarded');
    const created = await agent.post('/api/endpoints').send({ name: 'G', url: publicUrl() });
    const id = created.body.endpoint.id;

    const calls = [
      ['post', '/api/endpoints', { name: 'x', url: publicUrl() }],
      ['get', '/api/endpoints', undefined],
      ['get', `/api/endpoints/${id}`, undefined],
      ['put', `/api/endpoints/${id}`, { name: 'x', url: publicUrl() }],
      ['patch', `/api/endpoints/${id}/active`, { isActive: false }],
      ['delete', `/api/endpoints/${id}`, undefined],
    ];
    for (const [verb, path, payload] of calls) {
      const res = payload === undefined ? await request(app)[verb](path) : await request(app)[verb](path).send(payload);
      expect(res.status).toBe(401);
    }
  });

  it('rejects mutations from a disallowed Origin (403); safe reads unaffected', async () => {
    const { agent } = await registerAgent('csrf');
    const created = await agent.post('/api/endpoints').send({ name: 'C', url: publicUrl() });
    const id = created.body.endpoint.id;
    const evil = { Origin: 'https://evil.example.com' };

    expect((await agent.post('/api/endpoints').set(evil).send({ name: 'x', url: publicUrl() })).status).toBe(403);
    expect((await agent.put(`/api/endpoints/${id}`).set(evil).send({ name: 'x', url: publicUrl() })).status).toBe(403);
    expect((await agent.patch(`/api/endpoints/${id}/active`).set(evil).send({ isActive: false })).status).toBe(403);
    expect((await agent.delete(`/api/endpoints/${id}`).set(evil)).status).toBe(403);

    // The 403s happened before any controller logic: nothing changed.
    const intact = await Endpoint.findById(id);
    expect(intact.name).toBe('C');
    expect(intact.isActive).toBe(true);

    const read = await agent.get('/api/endpoints').set(evil);
    expect(read.status).toBe(200);
  });
});

// ---------------------------------------------------------------------------
describe('DNS safety over HTTP (ephemeral app, injected lookups)', () => {
  // The ephemeral app must mirror the real app's cookie parsing, or
  // protect() sees no session cookie (a 401 would masquerade as a pass).
  const cookieParser = require('cookie-parser');
  const buildApp = (lookupFn) => {
    const ephemeral = express();
    ephemeral.use(express.json());
    ephemeral.use(cookieParser());
    ephemeral.post(
      '/test/check',
      protect,
      validate([
        body('url').isString().bail().customSanitizer(normalizeEndpointUrl).custom(createValidateEndpointUrl(lookupFn)),
      ]),
      (req, res) => res.status(200).json({ success: true })
    );
    ephemeral.use((err, req, res, next) => res.status(err.status || 500).json({ success: false, message: err.message }));
    return ephemeral;
  };

  // Supertest agents are bound to one app, so each ephemeral check gets a
  // fresh agent against its own app, logged in with a real registration.
  const registerOn = async (ephemeralApp, label) => {
    const agent = request.agent(ephemeralApp);
    const res = await agent.post('/api/auth/register').send({ email: uniqueEmail(label), password: PASSWORD });
    // The ephemeral app has no auth routes; register through the real app
    // instead and replay the cookie, since both share secret + DB.
    if (res.status !== 201) {
      const real = await request(app).post('/api/auth/register').send({ email: uniqueEmail(label), password: PASSWORD });
      expect(real.status).toBe(201);
      const cookie = (real.headers['set-cookie'] || []).find((c) => c.startsWith('token='));
      agent.set('Cookie', cookie.split(';')[0]);
    }
    return agent;
  };

  it('hostname resolving to mixed public+private answers is rejected fail-closed', async () => {
    const mixedApp = buildApp(async () => ['93.184.216.34', '10.0.0.5']);
    const agent = await registerOn(mixedApp, 'dnsmixed');

    const res = await agent.post('/test/check').send({ url: 'https://sneaky.example.com/health' });
    expect(res.status).toBe(400);
    const urlErrors = (res.body.errors || []).filter((e) => e.field === 'url');
    expect(urlErrors[0].message).toBe(GENERIC_URL_MESSAGE);
  });

  it('hostname resolving only to public answers passes', async () => {
    const goodApp = buildApp(async () => ['93.184.216.34']);
    const agent = await registerOn(goodApp, 'dnsgood');

    const res = await agent.post('/test/check').send({ url: 'https://good.example.com/health' });
    expect(res.status).toBe(200);
  });

  it('resolver failure fails closed over HTTP', async () => {
    const failApp = buildApp(async () => { throw new Error('ENOTFOUND'); });
    const agent = await registerOn(failApp, 'dnsfail');

    const res = await agent.post('/test/check').send({ url: 'https://nope.example.com/' });
    expect(res.status).toBe(400);
  });
});
