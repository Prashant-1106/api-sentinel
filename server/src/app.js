// Express application setup.
// index.js loads environment variables, connects MongoDB, and starts listening;
// this module only builds and exports the app so tests (supertest) can import
// it without starting a server.
const cookieParser = require('cookie-parser');
const cors = require('cors');
const express = require('express');
const path = require('node:path');
const helmet = require('helmet');
const { rateLimit } = require('express-rate-limit');

const healthRoute = require('./routes/health');
const authRoute = require('./routes/auth');
const endpointsRoute = require('./routes/endpoints');
const dashboardRoute = require('./routes/dashboard');
const errorHandler = require('./middleware/errorHandler');

// The placeholder shipped in .env.example. A real secret must be generated
// locally (e.g. `openssl rand -hex 32`) and never committed to git.
const PLACEHOLDER_JWT_SECRET = 'change_this_to_a_long_random_string';

const assertJwtSecret = () => {
  const secret = process.env.JWT_SECRET;
  const isProduction = process.env.NODE_ENV === 'production';

  if (!secret) {
    throw new Error('JWT_SECRET is not set. Generate one (openssl rand -hex 32) and put it in server/.env.');
  }

  if (isProduction && (secret === PLACEHOLDER_JWT_SECRET || secret.length < 32)) {
    throw new Error(
      'JWT_SECRET is missing, too short, or still the public example placeholder. ' +
        'Generate a real secret before running in production.'
    );
  }

  if (!isProduction && secret === PLACEHOLDER_JWT_SECRET) {
    console.warn(
      'WARNING: JWT_SECRET is still the public example placeholder from .env.example. ' +
        'Tokens signed with it can be forged by anyone who has seen this repo. ' +
        'Generate a real one with: openssl rand -hex 32'
    );
  }
};

assertJwtSecret();

const app = express();

// Behind a hosting platform proxy, trust exactly one hop so rate limiting sees
// the real client IP without letting clients spoof X-Forwarded-For locally.
if (process.env.NODE_ENV === 'production') {
  app.set('trust proxy', 1);
}

app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        "script-src": ["'self'", "https://challenges.cloudflare.com"],
        "frame-src": ["'self'", "https://challenges.cloudflare.com"],
      },
    },
  })
);

// Explicit origin (never '*') with credentials so the browser accepts the
// HttpOnly auth cookie.
const clientOrigin = process.env.CLIENT_URL || 'http://localhost:5173';
if (process.env.NODE_ENV === 'production') {
  const origin = new URL(clientOrigin);
  if (origin.protocol !== 'https:' || origin.origin !== clientOrigin) {
    throw new Error('Production CLIENT_URL must be an exact HTTPS origin');
  }
}
app.use(
  cors({
    origin: clientOrigin,
    credentials: true,
  })
);

// Small JSON limit: auth payloads are tiny, and this caps body-parsing abuse.
app.use(express.json({ limit: '10kb' }));

// Parses the Cookie header so auth middleware can read the session cookie.
app.use(cookieParser());

// Basic protection; stricter per-route limits live on the auth routes.
const limiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: process.env.NODE_ENV === 'test' ? 10000 : 100,
  standardHeaders: true,
  legacyHeaders: false,
});
app.use('/api', limiter);

app.use('/api/health', healthRoute);
app.use('/api/auth', authRoute);
app.use('/api/endpoints', endpointsRoute);
app.use('/api/dashboard', dashboardRoute);

// Serve the built React app from the same HTTPS origin as the API.
if (process.env.NODE_ENV === 'production') {
  const clientDist = path.resolve(__dirname, '../../client/dist');
  app.use('/api', (_req, res) => res.status(404).json({ success: false, message: 'API route not found' }));
  app.use(express.static(clientDist));
  app.get(['/', '/login', '/register', '/endpoints'], (_req, res, next) => {
    res.sendFile(path.join(clientDist, 'index.html'), (err) => { if (err) next(err); });
  });
}

app.use(errorHandler);

module.exports = app;
