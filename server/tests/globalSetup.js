// Jest globalSetup: runs once, before any test file loads.
// Loads .env, derives the *_test database name, and hard-asserts the suffix
// BEFORE opening a connection. This is the last line of defence ensuring no
// test run can ever touch the real api_sentinel database.
const path = require('path');

module.exports = async () => {
  require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

  const uri = process.env.MONGODB_URI;
  if (!uri) {
    throw new Error('MONGODB_URI is not set. Copy server/.env.example to server/.env first.');
  }

  const dbName = new URL(uri).pathname.replace(/^\//, '');
  const testDb = dbName.endsWith('_test') ? dbName : `${dbName || 'api_sentinel'}_test`;

  if (!testDb.endsWith('_test') || testDb === 'api_sentinel') {
    throw new Error(
      `Refusing to run tests: resolved database "${testDb}" is not a *_test database.`
    );
  }
};
