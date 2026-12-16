// Auth routes, mounted at /api/auth in app.js.
// Mutating routes enforce the allowed browser origin before rate limiting.
const express = require('express');
const { rateLimit, ipKeyGenerator } = require('express-rate-limit');
const { body } = require('express-validator');

const authController = require('../controllers/authController');
const validate = require('../middleware/validate');
const { protect, requireAllowedOrigin } = require('../middleware/auth');
const { verifyTurnstile } = require('../middleware/verifyTurnstile');

const router = express.Router();
const isTest = process.env.NODE_ENV === 'test';

// Registration is public but protected by Turnstile in production and a
// per-IP rate limit. Login counts failures only and keys by IP + normalized
// email, so one visitor cannot lock out another user on a shared network.
const registerLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: isTest ? 1000 : 10,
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
    return \`\${ipKeyGenerator(req.ip)}:\${email}\`;
  },
  message: { success: false, message: 'Too many login attempts. Try again later.' },
});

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

router.post(
  '/register',
  requireAllowedOrigin,
  registerLimiter,
  validate(registerChains),
  verifyTurnstile,
  authController.register
);
router.post('/login', requireAllowedOrigin, loginLimiter, validate(loginChains), authController.login);
router.get('/me', protect, authController.getMe);
router.post('/logout', requireAllowedOrigin, protect, authController.logout);

module.exports = router;
