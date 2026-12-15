// Phase 2 authentication test suite (Jest + Supertest).
//
// Safety: tests/setup.js forces NODE_ENV=test, injects a throwaway
// JWT_SECRET, and rewrites MONGODB_URI to a *_test database (hard-asserted
// in setup.js and globalSetup.js). The real api_sentinel database is never
// connected to. Each test cleans up its own users and uses unique emails,
// so tests are independent of execution order and fully repeatable.
//
// Real HTTP is exercised throughout: status codes, JSON bodies, and the
// actual Set-Cookie headers (HttpOnly session cookie, clearing behaviour).

const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const request = require('supertest');

const app = require('../src/app');
const User = require('../src/models/User');
const { TOKEN_COOKIE_NAME } = require('../src/utils/generateToken');

const PASSWORD = 'correct-horse-1';
let emailCounter = 0;

// Unique email per test so tests never depend on execution order.
const uniqueEmail = (label = 'user') => {
  emailCounter += 1;
  return `${label}-${Date.now()}-${emailCounter}@example.com`;
};

// Extracts the cookie value for `token` from a response's Set-Cookie array.
const tokenFromResponse = (res) => {
  const cookies = res.headers['set-cookie'] || [];
  const cookie = cookies.find((c) => c.startsWith(`${TOKEN_COOKIE_NAME}=`));
  if (!cookie) return null;
  const match = cookie.match(new RegExp(`^${TOKEN_COOKIE_NAME}=([^;]*)`));
  return match ? match[1] : null;
};

// Asserts NO password hash material appears anywhere in a response body.
const expectNoPasswordLeak = (res) => {
  const text = JSON.stringify(res.body);
  expect(text).not.toContain('passwordHash');
  expect(text).not.toContain('$2a$');
  expect(text).not.toContain('$2b$');
  expect(text).not.toContain(PASSWORD);
};

beforeAll(async () => {
  await mongoose.connect(process.env.MONGODB_URI);
  // Ensure the unique email index exists before asserting duplicate behaviour.
  await User.init();
});

afterEach(async () => {
  // Per-test cleanup: remove anything this test created.
  await User.deleteMany({});
});

afterAll(async () => {
  await User.deleteMany({});
  await mongoose.disconnect();
});

describe('GET /api/health', () => {
  it('returns 200 with the backend running message', async () => {
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.message).toBe('API Sentinel backend is running');
    expect(res.body.timestamp).toBeDefined();
  });
});

describe('POST /api/auth/register', () => {
  it('registers a user: 201, safe user only, HttpOnly cookie set', async () => {
    const email = uniqueEmail();
    const res = await request(app).post('/api/auth/register').send({ email, password: PASSWORD });

    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);
    expect(Object.keys(res.body.user).sort()).toEqual(['createdAt', 'email', 'id']);
    expect(res.body.user.email).toBe(email);
    expectNoPasswordLeak(res);

    const cookies = res.headers['set-cookie'] || [];
    const cookie = cookies.find((c) => c.startsWith(`${TOKEN_COOKIE_NAME}=`));
    expect(cookie).toBeDefined();
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/Path=\//i);
    expect(cookie).toMatch(/SameSite=Lax/i);
    // Secure must be absent outside production (NODE_ENV=test here).
    expect(cookie).not.toMatch(/;\s*Secure/i);
    expect(tokenFromResponse(res)).toBeTruthy();
  });

  it('normalizes email (trim + lowercase) in response and storage', async () => {
    const res = await request(app)
      .post('/api/auth/register')
      .send({ email: '  Mixed.Case@Example.COM ', password: PASSWORD });

    expect(res.status).toBe(201);
    expect(res.body.user.email).toBe('mixed.case@example.com');

    const stored = await User.findOne({ email: 'mixed.case@example.com' });
    expect(stored).not.toBeNull();
  });

  it('stores only a bcrypt hash (cost 12) that verifies — never the plain password', async () => {
    const email = uniqueEmail();
    await request(app).post('/api/auth/register').send({ email, password: PASSWORD });

    const user = await User.findOne({ email }).select('+passwordHash');
    expect(user).not.toBeNull();
    expect(user.passwordHash).toMatch(/^\$2[aby]\$12\$/);
    expect(user.passwordHash).not.toBe(PASSWORD);
    expect(user.passwordHash).not.toContain(PASSWORD);
    await expect(bcrypt.compare(PASSWORD, user.passwordHash)).resolves.toBe(true);
    await expect(bcrypt.compare('not-the-password', user.passwordHash)).resolves.toBe(false);
  });

  it('rejects duplicate email with 409 — including case/space variants', async () => {
    const email = uniqueEmail('dup');
    const first = await request(app).post('/api/auth/register').send({ email, password: PASSWORD });
    expect(first.status).toBe(201);

    const exact = await request(app).post('/api/auth/register').send({ email, password: PASSWORD });
    expect(exact.status).toBe(409);
    expect(exact.body.success).toBe(false);
    expectNoPasswordLeak(exact);

    const variant = await request(app)
      .post('/api/auth/register')
      .send({ email: `  ${email.toUpperCase()} `, password: PASSWORD });
    expect(variant.status).toBe(409);
  });

  it('ignores mass-assignment attempts (tokenVersion / role stay server-controlled)', async () => {
    const email = uniqueEmail('mallory');
    const res = await request(app)
      .post('/api/auth/register')
      .send({ email, password: PASSWORD, tokenVersion: 99, role: 'admin' });

    expect(res.status).toBe(201);
    expect(res.body.user.tokenVersion).toBeUndefined();

    const stored = await User.findOne({ email });
    expect(stored.tokenVersion).toBe(0);
    expect(stored.role).toBeUndefined();
  });

  it.each([
    ['invalid email format', { email: 'not-an-email', password: PASSWORD }, 'email'],
    ['missing email', { password: PASSWORD }, 'email'],
    ['password shorter than 8 characters', { email: uniqueEmail(), password: 'short' }, 'password'],
    ['password longer than 72 bytes', { email: uniqueEmail(), password: 'p'.repeat(80) }, 'password'],
    ['missing password', { email: uniqueEmail() }, 'password'],
    ['object-shaped email (NoSQL injection attempt)', { email: { $gt: '' }, password: PASSWORD }, 'email'],
    ['numeric password', { email: uniqueEmail(), password: 12345678 }, 'password'],
  ])('validation: %s -> 400 with field error', async (_label, payload, field) => {
    const res = await request(app).post('/api/auth/register').send(payload);
    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
    expect(Array.isArray(res.body.errors)).toBe(true);
    expect(res.body.errors.some((e) => e.field === field)).toBe(true);
    // Submitted values are never echoed back.
    expect(JSON.stringify(res.body)).not.toContain(PASSWORD);
  });
});

describe('POST /api/auth/login', () => {
  it('logs in with correct credentials: 200, safe user, session cookie', async () => {
    const email = uniqueEmail();
    await request(app).post('/api/auth/register').send({ email, password: PASSWORD });

    const res = await request(app).post('/api/auth/login').send({ email, password: PASSWORD });
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.user.email).toBe(email);
    expectNoPasswordLeak(res);

    const cookie = (res.headers['set-cookie'] || []).find((c) => c.startsWith(`${TOKEN_COOKIE_NAME}=`));
    expect(cookie).toBeDefined();
    expect(cookie).toMatch(/HttpOnly/i);
    expect(tokenFromResponse(res)).toBeTruthy();
  });

  it('normalizes email on login (case/space variants still match)', async () => {
    const email = uniqueEmail('case');
    await request(app).post('/api/auth/register').send({ email, password: PASSWORD });

    const res = await request(app)
      .post('/api/auth/login')
      .send({ email: `  ${email.toUpperCase()} `, password: PASSWORD });
    expect(res.status).toBe(200);
    expect(res.body.user.email).toBe(email);
  });

  it('rejects a wrong password with the generic 401', async () => {
    const email = uniqueEmail();
    await request(app).post('/api/auth/register').send({ email, password: PASSWORD });

    const res = await request(app).post('/api/auth/login').send({ email, password: 'wrong-password-1' });
    expect(res.status).toBe(401);
    expect(res.body).toEqual({ success: false, message: 'Invalid email or password' });
    expectNoPasswordLeak(res);
  });

  it('rejects an unknown email with the identical generic 401 (no enumeration)', async () => {
    const email = uniqueEmail();
    await request(app).post('/api/auth/register').send({ email, password: PASSWORD });

    const wrongPassword = await request(app)
      .post('/api/auth/login')
      .send({ email, password: 'wrong-password-1' });
    const unknownEmail = await request(app)
      .post('/api/auth/login')
      .send({ email: uniqueEmail('ghost'), password: 'wrong-password-1' });

    expect(unknownEmail.status).toBe(401);
    expect(unknownEmail.body).toEqual(wrongPassword.body);
    expect(unknownEmail.body.message).toBe('Invalid email or password');
  });

  it('validation: malformed login payloads -> 400, never 500', async () => {
    const badEmail = await request(app).post('/api/auth/login').send({ email: 'nope', password: PASSWORD });
    expect(badEmail.status).toBe(400);

    const objectEmail = await request(app).post('/api/auth/login').send({ email: { $gt: '' }, password: PASSWORD });
    expect(objectEmail.status).toBe(400);

    const emptyPassword = await request(app).post('/api/auth/login').send({ email: uniqueEmail(), password: '' });
    expect(emptyPassword.status).toBe(400);
  });
});

describe('GET /api/auth/me (protected route)', () => {
  it('returns the safe user when a valid session cookie is presented', async () => {
    const email = uniqueEmail();
    const registerRes = await request(app).post('/api/auth/register').send({ email, password: PASSWORD });
    const cookieHeader = (registerRes.headers['set-cookie'] || []).find((c) =>
      c.startsWith(`${TOKEN_COOKIE_NAME}=`)
    );

    const res = await request(app).get('/api/auth/me').set('Cookie', cookieHeader);
    expect(res.status).toBe(200);
    expect(res.body.user.email).toBe(email);
    expect(Object.keys(res.body.user).sort()).toEqual(['createdAt', 'email', 'id']);
    expectNoPasswordLeak(res);
  });

  it('rejects requests without any cookie (401)', async () => {
    const res = await request(app).get('/api/auth/me');
    expect(res.status).toBe(401);
    expect(res.body.success).toBe(false);
  });

  it('rejects a token signed with the wrong secret (401)', async () => {
    const email = uniqueEmail();
    await request(app).post('/api/auth/register').send({ email, password: PASSWORD });
    const user = await User.findOne({ email });

    const forged = jwt.sign({ sub: String(user._id), tv: 0 }, 'attacker-controlled-secret', {
      algorithm: 'HS256',
      expiresIn: '30d',
    });

    const res = await request(app).get('/api/auth/me').set('Cookie', `${TOKEN_COOKIE_NAME}=${forged}`);
    expect(res.status).toBe(401);
  });

  it('rejects an expired token (401)', async () => {
    const email = uniqueEmail();
    await request(app).post('/api/auth/register').send({ email, password: PASSWORD });
    const user = await User.findOne({ email });

    const expired = jwt.sign({ sub: String(user._id), tv: 0 }, process.env.JWT_SECRET, {
      algorithm: 'HS256',
      expiresIn: '-1s',
    });

    const res = await request(app).get('/api/auth/me').set('Cookie', `${TOKEN_COOKIE_NAME}=${expired}`);
    expect(res.status).toBe(401);
  });

  it('rejects a tampered token (401)', async () => {
    const email = uniqueEmail();
    const registerRes = await request(app).post('/api/auth/register').send({ email, password: PASSWORD });
    const token = tokenFromResponse(registerRes);
    const tampered = token.slice(0, -3) + 'xyz';

    const res = await request(app).get('/api/auth/me').set('Cookie', `${TOKEN_COOKIE_NAME}=${tampered}`);
    expect(res.status).toBe(401);
  });

  it('rejects a token for a non-existent user (401)', async () => {
    const ghostId = new mongoose.Types.ObjectId();
    const ghostToken = jwt.sign({ sub: String(ghostId), tv: 0 }, process.env.JWT_SECRET, {
      algorithm: 'HS256',
      expiresIn: '30d',
    });

    const res = await request(app).get('/api/auth/me').set('Cookie', `${TOKEN_COOKIE_NAME}=${ghostToken}`);
    expect(res.status).toBe(401);
  });

  it('rejects an alg=none forgery (algorithms pinned to HS256)', async () => {
    const email = uniqueEmail();
    await request(app).post('/api/auth/register').send({ email, password: PASSWORD });
    const user = await User.findOne({ email });

    const real = jwt.sign({ sub: String(user._id), tv: 0 }, process.env.JWT_SECRET, {
      algorithm: 'HS256',
      expiresIn: '30d',
    });
    const payloadSegment = real.split('.')[1];
    const noneHeader = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url');
    const forgedNone = `${noneHeader}.${payloadSegment}.`;

    const res = await request(app).get('/api/auth/me').set('Cookie', `${TOKEN_COOKIE_NAME}=${forgedNone}`);
    expect(res.status).toBe(401);
  });
});

describe('POST /api/auth/logout + token revocation', () => {
  it('logs out: 200, cookie cleared (empty value, expired, HttpOnly)', async () => {
    const email = uniqueEmail();
    const registerRes = await request(app).post('/api/auth/register').send({ email, password: PASSWORD });
    const cookieHeader = (registerRes.headers['set-cookie'] || []).find((c) =>
      c.startsWith(`${TOKEN_COOKIE_NAME}=`)
    );

    const res = await request(app).post('/api/auth/logout').set('Cookie', cookieHeader);
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);

    const cleared = (res.headers['set-cookie'] || []).find((c) => c.startsWith(`${TOKEN_COOKIE_NAME}=`));
    expect(cleared).toBeDefined();
    expect(cleared).toMatch(new RegExp(`^${TOKEN_COOKIE_NAME}=;`));
    expect(cleared).toMatch(/Expires=Thu, 01 Jan 1970/i);
    expect(cleared).toMatch(/HttpOnly/i);
  });

  it('revokes previously issued tokens: captured cookie -> 401 after logout', async () => {
    const email = uniqueEmail();
    const registerRes = await request(app).post('/api/auth/register').send({ email, password: PASSWORD });
    const capturedCookie = (registerRes.headers['set-cookie'] || []).find((c) =>
      c.startsWith(`${TOKEN_COOKIE_NAME}=`)
    );

    // Sanity: works before logout.
    const before = await request(app).get('/api/auth/me').set('Cookie', capturedCookie);
    expect(before.status).toBe(200);

    const logoutRes = await request(app).post('/api/auth/logout').set('Cookie', capturedCookie);
    expect(logoutRes.status).toBe(200);

    // The very same captured cookie value must now be rejected.
    const after = await request(app).get('/api/auth/me').set('Cookie', capturedCookie);
    expect(after.status).toBe(401);

    const stored = await User.findOne({ email });
    expect(stored.tokenVersion).toBe(1);
  });

  it('allows a fresh login after logout (new token works, old stays revoked)', async () => {
    const email = uniqueEmail();
    const registerRes = await request(app).post('/api/auth/register').send({ email, password: PASSWORD });
    const oldCookie = (registerRes.headers['set-cookie'] || []).find((c) =>
      c.startsWith(`${TOKEN_COOKIE_NAME}=`)
    );

    await request(app).post('/api/auth/logout').set('Cookie', oldCookie);

    const loginRes = await request(app).post('/api/auth/login').send({ email, password: PASSWORD });
    expect(loginRes.status).toBe(200);
    const newCookie = (loginRes.headers['set-cookie'] || []).find((c) =>
      c.startsWith(`${TOKEN_COOKIE_NAME}=`)
    );
    expect(newCookie).toBeDefined();
    expect(tokenFromResponse(loginRes)).not.toBe(tokenFromResponse(registerRes));

    const me = await request(app).get('/api/auth/me').set('Cookie', newCookie);
    expect(me.status).toBe(200);

    const oldMe = await request(app).get('/api/auth/me').set('Cookie', oldCookie);
    expect(oldMe.status).toBe(401);
  });

  it('rejects logout without a session (401)', async () => {
    const res = await request(app).post('/api/auth/logout');
    expect(res.status).toBe(401);
  });
});

describe('CSRF origin guard (requireAllowedOrigin)', () => {
  const EVIL_ORIGIN = 'https://evil.example.com';

  it('rejects login from a disallowed Origin (403)', async () => {
    const res = await request(app)
      .post('/api/auth/login')
      .set('Origin', EVIL_ORIGIN)
      .send({ email: uniqueEmail(), password: PASSWORD });
    expect(res.status).toBe(403);
    expect(res.body.success).toBe(false);
  });

  it('rejects register from a disallowed Origin (403) and creates nothing', async () => {
    const email = uniqueEmail('csrf');
    const res = await request(app)
      .post('/api/auth/register')
      .set('Origin', EVIL_ORIGIN)
      .send({ email, password: PASSWORD });
    expect(res.status).toBe(403);

    const stored = await User.findOne({ email });
    expect(stored).toBeNull();
  });

  it('rejects logout from a disallowed Origin (403) even with a valid cookie', async () => {
    const email = uniqueEmail();
    const registerRes = await request(app).post('/api/auth/register').send({ email, password: PASSWORD });
    const cookieHeader = (registerRes.headers['set-cookie'] || []).find((c) =>
      c.startsWith(`${TOKEN_COOKIE_NAME}=`)
    );

    const res = await request(app)
      .post('/api/auth/logout')
      .set('Origin', EVIL_ORIGIN)
      .set('Cookie', cookieHeader);
    expect(res.status).toBe(403);

    // Origin check runs before protect/logout logic: session NOT revoked.
    const me = await request(app).get('/api/auth/me').set('Cookie', cookieHeader);
    expect(me.status).toBe(200);
  });

  it('allows mutating requests from the configured client origin', async () => {
    const email = uniqueEmail();
    const res = await request(app)
      .post('/api/auth/register')
      .set('Origin', process.env.CLIENT_URL || 'http://localhost:5173')
      .send({ email, password: PASSWORD });
    expect(res.status).toBe(201);
  });
});

describe('session persistence via cookie agent', () => {
  it('keeps the session across requests and ends it on logout', async () => {
    const email = uniqueEmail();
    const agent = request.agent(app);

    const registerRes = await agent.post('/api/auth/register').send({ email, password: PASSWORD });
    expect(registerRes.status).toBe(201);

    const me = await agent.get('/api/auth/me');
    expect(me.status).toBe(200);
    expect(me.body.user.email).toBe(email);

    const logoutRes = await agent.post('/api/auth/logout');
    expect(logoutRes.status).toBe(200);

    const afterLogout = await agent.get('/api/auth/me');
    expect(afterLogout.status).toBe(401);
  });
});

describe('passwordHash is never exposed', () => {
  it('appears in no auth response body (register/login/me/errors)', async () => {
    const email = uniqueEmail();
    const responses = [];

    responses.push(
      await request(app).post('/api/auth/register').send({ email, password: PASSWORD })
    );
    responses.push(await request(app).post('/api/auth/register').send({ email, password: PASSWORD }));
    responses.push(await request(app).post('/api/auth/login').send({ email, password: PASSWORD }));
    responses.push(await request(app).post('/api/auth/login').send({ email, password: 'wrong-password-1' }));

    const cookieHeader = (responses[0].headers['set-cookie'] || []).find((c) =>
      c.startsWith(`${TOKEN_COOKIE_NAME}=`)
    );
    responses.push(await request(app).get('/api/auth/me').set('Cookie', cookieHeader));
    responses.push(await request(app).get('/api/auth/me'));

    for (const res of responses) {
      expectNoPasswordLeak(res);
      if (res.body && res.body.user) {
        expect(Object.keys(res.body.user).sort()).toEqual(['createdAt', 'email', 'id']);
      }
    }
  });

  it('normal queries never return the hash (select:false), login query opts in', async () => {
    const email = uniqueEmail();
    await request(app).post('/api/auth/register').send({ email, password: PASSWORD });

    const normal = await User.findOne({ email });
    expect(normal.passwordHash).toBeUndefined();

    const withHash = await User.findOne({ email }).select('+passwordHash');
    expect(withHash.passwordHash).toMatch(/^\$2[aby]\$12\$/);
  });
});
