// Jest setup (runs before each test file's modules load, via setupFiles).
// Responsibilities:
// 1. Load server/.env so MONGODB_URI is available — but NEVER print secrets.
// 2. Force NODE_ENV=test (raised rate limits in app.js / routes/auth.js).
// 3. Inject a throwaway JWT_SECRET *before* app.js is required, so the
//    app's startup guard sees a valid test secret and the real one is never
//    used to mint test tokens.
// 4. Rewrite the database name to a dedicated *_test database and HARD-ASSERT
//    the suffix. If this assertion fails, the suite aborts before connecting
//    or deleting anything — the real api_sentinel database cannot be wiped
//    by a misconfigured environment.
const path = require('path');

require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

process.env.NODE_ENV = 'test';

// Throwaway secret used only by tests. Deliberately NOT the placeholder (the
// production guard would refuse it) and NOT the real .env secret.
process.env.JWT_SECRET = 'test-only-jwt-secret-for-local-jest-runs-0123456789abcdef';

const assertTestDatabaseName = (uri) => {
  if (!uri || typeof uri !== 'string') {
    throw new Error('MONGODB_URI is not set. Copy server/.env.example to server/.env first.');
  }
  const url = new URL(uri);
  const currentDb = url.pathname.replace(/^\//, '');
  const testDb = currentDb.endsWith('_test') ? currentDb : `${currentDb || 'api_sentinel'}_test`;
  if (!testDb.endsWith('_test')) {
    throw new Error(`Refusing to run tests against non-test database "${testDb}".`);
  }
  url.pathname = `/${testDb}`;
  return url.toString();
};

process.env.MONGODB_URI = assertTestDatabaseName(process.env.MONGODB_URI);
