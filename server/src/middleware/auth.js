// Authentication middleware.
// - protect: verifies the HttpOnly session cookie, loads the user, and
//   checks the token's tokenVersion against the database (logout bumps that
//   version, which revokes every outstanding token). Attaches the safe user
//   as req.user. Every failure returns the same generic 401 and clears the
//   cookie, so responses never reveal which check failed.
// - requireAllowedOrigin: CSRF backstop for cookie-authenticated mutating
//   requests. Browsers always send Origin on POST; if it is present and does
//   not match the configured client origin the request is rejected. Requests
//   without an Origin header (tests, curl, server-to-server) are allowed,
//   since they cannot be confused-browser requests.
const mongoose = require('mongoose');

const User = require('../models/User');
const toSafeUser = require('../utils/toSafeUser');
const { TOKEN_COOKIE_NAME, verifyToken, clearTokenCookie } = require('../utils/generateToken');

const unauthorized = (res) => {
  clearTokenCookie(res);
  return res.status(401).json({ success: false, message: 'Not authorized' });
};

const protect = async (req, res, next) => {
  try {
    const token = req.cookies ? req.cookies[TOKEN_COOKIE_NAME] : undefined;
    const payload = verifyToken(token);
    if (!payload || !payload.sub || !mongoose.Types.ObjectId.isValid(payload.sub)) {
      return unauthorized(res);
    }

    // passwordHash is select:false, so this query never returns it. By
    // default tokenVersion IS selected, which is exactly what we check.
    const user = await User.findById(payload.sub);
    if (!user || (payload.tv ?? 0) !== user.tokenVersion) {
      return unauthorized(res);
    }

    req.user = toSafeUser(user);
    req.userDoc = user;
    return next();
  } catch (err) {
    return next(err);
  }
};

const requireAllowedOrigin = (req, res, next) => {
  if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') {
    return next();
  }
  const origin = req.get('origin');
  if (!origin) {
    return next();
  }
  const allowedOrigin = process.env.CLIENT_URL || 'http://localhost:5173';
  if (origin !== allowedOrigin) {
    return res.status(403).json({ success: false, message: 'Origin not allowed' });
  }
  return next();
};

module.exports = { protect, requireAllowedOrigin };
