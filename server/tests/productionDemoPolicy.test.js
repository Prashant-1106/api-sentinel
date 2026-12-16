const { parseUrlSafety } = require('../src/utils/urlSafety');
const saved = process.env.NODE_ENV;
beforeEach(() => { process.env.NODE_ENV = 'production'; });
afterEach(() => { if (saved === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = saved; });
test.each([
  'https://example.com',
  'https://jsonplaceholder.typicode.com/posts/1',
  'https://httpbin.org/status/200',
  'https://httpbin.org/status/503',
])('allows approved demo target %s', (url) => {
  expect(parseUrlSafety(url).ok).toBe(true);
});
test.each([
  'https://example.com/other',
  'https://example.com/?arbitrary=1',
  'http://example.com/',
  'https://example.com:8443/',
  'https://www.example.com/',
  'https://127.0.0.1/',
])('rejects non-approved target %s', (url) => {
  expect(parseUrlSafety(url).ok).toBe(false);
});
test('development keeps original URL policy', () => {
  process.env.NODE_ENV = 'development';
  expect(parseUrlSafety('https://example.com/other').ok).toBe(true);
});
