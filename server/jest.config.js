// Jest configuration for the server workspace.
// - setupFiles runs tests/setup.js before app modules load (env + test DB
//   guard). globalSetup runs once before all suites and asserts the target
//   database name ends in _test before anything connects.
// - Serial execution (the CLI flag in the test script) keeps the shared
//   test database deterministic; each test still cleans up after itself and
//   uses unique emails.
// - The generous timeout covers bcrypt cost-12 hashing (the slowest part)
//   without hiding genuinely hung tests.
module.exports = {
  testEnvironment: 'node',
  rootDir: '.',
  roots: ['<rootDir>/tests'],
  setupFiles: ['<rootDir>/tests/setup.js'],
  globalSetup: '<rootDir>/tests/globalSetup.js',
  testTimeout: 30000,
};
