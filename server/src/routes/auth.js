// Auth routes, mounted at /api/auth in app.js.
// Order per mutating route: CSRF origin check -> strict rate limit ->
// validation -> controller. /me and /logout additionally require protect.
const express = require('express');
const { rateLimit, ipKeyGenerator } = require('express-rate-limit');
const { body } = require('express-validator');

const authController = require('../controllers/authController');
const validate = require('../middleware/validate');
const { protect, requireAllowedOrigin } = require('../middleware/auth');

const router = express.Router();

const isTest = process.env.NODE_ENV === 'test';

// Strict limits scoped to credential endpoints only (NOT /me or /logout, so
// session checks on page loads never consume the login budget).
// Login keys by IP + normalized email and counts failures only, so an
// attacker cannot lock a victim out from a shared network. Register keys by
// IP. Both are raised under NODE_ENV=test so the suite never flakes on 429s.
const registerLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: isTest ? 1000 : 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: 'Too many registration attempts. Try again later.' },
});

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: isTest ? 1000 : 10,
  standardHeaders: true,
  legacyHeaders: false,
  skipSuccessfulRequests: true,
  keyGenerator: (req) => {
    const email =
      req.body && typeof req.body.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    return `${ipKeyGenerator(req.ip)}:${email}`;
  },
  message: { success: false, message: 'Too many login attempts. Try again later.' },
});

// Registration: valid email; password string of 8-72 BYTES (72 is bcrypt's
// effective limit, so longer distinct passwords are never silently equal).
const registerChains = [
  body('email')
    .isString()
    .withMessage('Email is required')
    .bail()
    .trim()
    .normalizeEmail()
    .isEmail()
    .withMessage('Please provide a valid email address'),
  body('password')
    .isString()
    .withMessage('Password is required')
    .bail()
    .isLength({ min: 8 })
    .withMessage('Password must be at least 8 characters')
    .custom((value) => Buffer.byteLength(value, 'utf8') <= 72)
    .withMessage('Password must be at most 72 bytes'),
];

// Login: valid email; non-empty string password (length policy is enforced
// at registration; login must not leak which rule failed).
const loginChains = [
  body('email')
    .isString()
    .withMessage('Email is required')
    .bail()
    .trim()
    .normalizeEmail()
    .isEmail()
    .withMessage('Please provide a valid email address'),
  body('password').isString().withMessage('Password is required').bail().notEmpty().withMessage('Password is required'),
];

const restrictDemoRegistration = (_req, res, next) => {
  if (process.env.NODE_ENV === 'production') {
    return res.status(403).json({ success: false, message: 'Public registration is disabled in the hosted demo. Use your supplied reviewer account.' });
  }
  next();
};
router.post('/register', requireAllowedOrigin, restrictDemoRegistration, registerLimiter, validate(registerChains), authController.register);
router.post('/login', requireAllowedOrigin, loginLimiter, validate(loginChains), authController.login);
router.get('/me', protect, authController.getMe);
router.post('/logout', requireAllowedOrigin, protect, authController.logout);

module.exports = router;
