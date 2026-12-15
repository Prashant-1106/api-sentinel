// Authentication controllers: register, login, getMe, logout.
// Security invariants:
// - Passwords are only ever stored as bcrypt hashes (cost 12); the plain
//   password is never saved, logged, or returned.
// - Responses contain only the whitelisted safe user (utils/toSafeUser);
//   passwordHash never leaves the server.
// - Login failures are a single generic 401, and unknown-email attempts run
//   a same-cost dummy bcrypt comparison so timing does not reveal whether
//   an account exists.
// - Register picks fields explicitly ({ email, passwordHash }) — the request
//   body is never spread into the model, so clients cannot assign fields
//   like tokenVersion (or any future role/admin flag).
// - Logout bumps tokenVersion, revoking every outstanding token including
//   the one presented, then clears the cookie.
const bcrypt = require('bcryptjs');
const { matchedData } = require('express-validator');

const User = require('../models/User');
const toSafeUser = require('../utils/toSafeUser');
const { setTokenCookie, clearTokenCookie } = require('../utils/generateToken');

const BCRYPT_ROUNDS = 12;

// Precomputed once at module load (cost 12, same as real hashes). Used only
// to keep unknown-email login timing indistinguishable from wrong-password.
// Its plaintext is irrelevant and never stored anywhere.
const DUMMY_PASSWORD_HASH = bcrypt.hashSync('api-sentinel-timing-equalizer', BCRYPT_ROUNDS);

const httpError = (status, message) => {
  const err = new Error(message);
  err.status = status;
  return err;
};

const respondWithSession = (res, statusCode, user, message) => {
  setTokenCookie(res, user);
  return res.status(statusCode).json({ success: true, message, user: toSafeUser(user) });
};

// POST /api/auth/register { email, password }
const register = async (req, res, next) => {
  try {
    const { email, password } = matchedData(req);

    const existing = await User.findOne({ email });
    if (existing) {
      return next(httpError(409, 'An account with this email already exists'));
    }

    const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);
    let user;
    try {
      user = await User.create({ email, passwordHash });
    } catch (err) {
      // Race backstop: another request registered the same email between the
      // check above and the insert (unique index violation).
      if (err && err.code === 11000) {
        return next(httpError(409, 'An account with this email already exists'));
      }
      throw err;
    }

    return respondWithSession(res, 201, user, 'Registration successful');
  } catch (err) {
    return next(err);
  }
};

// POST /api/auth/login { email, password }
const login = async (req, res, next) => {
  try {
    const { email, password } = matchedData(req);

    // The only query in the codebase that selects the hash back.
    const user = await User.findOne({ email }).select('+passwordHash');

    if (!user) {
      await bcrypt.compare(password, DUMMY_PASSWORD_HASH);
      return next(httpError(401, 'Invalid email or password'));
    }

    const passwordMatches = await bcrypt.compare(password, user.passwordHash);
    if (!passwordMatches) {
      return next(httpError(401, 'Invalid email or password'));
    }

    return respondWithSession(res, 200, user, 'Login successful');
  } catch (err) {
    return next(err);
  }
};

// GET /api/auth/me (protected — req.user is set by auth middleware)
const getMe = (req, res) => {
  return res.status(200).json({ success: true, user: req.user });
};

// POST /api/auth/logout (protected)
const logout = async (req, res, next) => {
  try {
    // Revoke all outstanding tokens for this user, including the presented
    // one. protect() will now reject any cookie minted before this bump.
    await User.findByIdAndUpdate(req.userDoc._id, { $inc: { tokenVersion: 1 } });
    clearTokenCookie(res);
    return res.status(200).json({ success: true, message: 'Logged out successfully' });
  } catch (err) {
    return next(err);
  }
};

module.exports = { register, login, getMe, logout };
