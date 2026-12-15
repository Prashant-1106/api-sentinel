// JWT session tokens for Phase 2 authentication.
// - Signed with HS256 and JWT_SECRET read from the environment on every call
//   (never hardcoded, never cached at module load).
// - Carries the user's tokenVersion so logout can revoke outstanding tokens.
// - Expiry (30 days) and cookie lifetime are defined once, together, so the
//   JWT and the browser cookie can never drift apart.
const jwt = require('jsonwebtoken');

const TOKEN_COOKIE_NAME = 'token';

// 30 days — matches the Phase 2 session-length decision.
const TOKEN_TTL_SECONDS = 30 * 24 * 60 * 60; // 2592000
const TOKEN_TTL = '30d';

const getJwtSecret = () => {
  const secret = process.env.JWT_SECRET;
  if (!secret) {
    // app.js already refuses to boot without a secret; this guards direct
    // utility use from scripts/tests with a clear message instead of a
    // cryptic jsonwebtoken error.
    throw new Error('JWT_SECRET is not set. Put it in server/.env (see .env.example).');
  }
  return secret;
};

// Options shared by every set/clear of the auth cookie so attributes always
// match (browsers only clear a cookie when name/path/domain match).
const cookieOptions = () => ({
  httpOnly: true,
  sameSite: 'lax',
  secure: process.env.NODE_ENV === 'production',
  path: '/',
});

// Signs a session token for a user document ({ _id, tokenVersion }).
// Returns { token, maxAge } so callers can set the cookie with the exact
// same lifetime as the JWT expiry.
const generateToken = (user) => {
  const token = jwt.sign(
    { sub: String(user._id), tv: user.tokenVersion ?? 0 },
    getJwtSecret(),
    { algorithm: 'HS256', expiresIn: TOKEN_TTL }
  );
  return { token, maxAge: TOKEN_TTL_SECONDS * 1000 };
};

// Verifies a token and returns its payload ({ sub, tv, iat, exp }).
// Returns null for anything invalid or expired — callers (auth middleware)
// turn that into a single generic 401 without leaking which check failed.
const verifyToken = (token) => {
  if (!token || typeof token !== 'string') {
    return null;
  }
  try {
    return jwt.verify(token, getJwtSecret(), { algorithms: ['HS256'] });
  } catch {
    // Invalid signature, malformed token, or expired token.
    return null;
  }
};

// Sets the HttpOnly session cookie on a response.
const setTokenCookie = (res, user) => {
  const { token, maxAge } = generateToken(user);
  res.cookie(TOKEN_COOKIE_NAME, token, { ...cookieOptions(), maxAge });
  return token;
};

// Clears the session cookie using matching attributes (no maxAge/expires).
const clearTokenCookie = (res) => {
  res.clearCookie(TOKEN_COOKIE_NAME, cookieOptions());
};

module.exports = {
  TOKEN_COOKIE_NAME,
  TOKEN_TTL_SECONDS,
  generateToken,
  verifyToken,
  setTokenCookie,
  clearTokenCookie,
  cookieOptions,
};
