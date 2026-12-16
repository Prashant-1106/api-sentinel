jest.mock('../src/models/Endpoint', () => ({ findOne: jest.fn() }));
jest.mock('../src/models/CheckResult', () => ({ create: jest.fn() }));
jest.mock('../src/models/Incident', () => ({ updateOne: jest.fn(), updateMany: jest.fn() }));
jest.mock('../src/services/monitorService', () => ({ runCheck: jest.fn() }));
const Endpoint = require('../src/models/Endpoint');
const CheckResult = require('../src/models/CheckResult');
const Incident = require('../src/models/Incident');
const { runCheck } = require('../src/services/monitorService');
const { performCheck, acquireEndpoint, isDue } = require('../src/services/checkCoordinator');
let endpoint;
beforeEach(() => {
  jest.resetAllMocks();
  endpoint = { _id: 'e1', owner: 'u1', isActive: true, intervalMinutes: 5, nextCheckAt: null, save: jest.fn().mockResolvedValue(undefined) };
  Endpoint.findOne.mockResolvedValue(endpoint);
  CheckResult.create.mockImplementation(async (value) => value);
  runCheck.mockResolvedValue({ outcome: 'success', statusCode: 200, latencyMs: 20 });
});
test('scheduled success saves history, next due time and resolves incidents', async () => {
  const { check } = await performCheck('e1', { source: 'scheduled' });
  expect(check.source).toBe('scheduled');
  expect(endpoint.currentStatus).toBe('up');
  expect(endpoint.nextCheckAt.getTime() - check.checkedAt.getTime()).toBe(300000);
  expect(Incident.updateMany).toHaveBeenCalledWith({ endpoint: 'e1', owner: 'u1', status: 'open' }, { $set: { status: 'resolved', resolvedAt: check.checkedAt } });
});
test('manual failure opens or retains one incident with an upsert', async () => {
  runCheck.mockResolvedValue({ outcome: 'failure', statusCode: 503 });
  const { check } = await performCheck('e1', { owner: 'u1' });
  expect(Endpoint.findOne).toHaveBeenCalledWith({ _id: 'e1', owner: 'u1' });
  expect(check.source).toBe('manual');
  expect(endpoint.currentStatus).toBe('down');
  expect(Incident.updateOne).toHaveBeenCalledWith({ endpoint: 'e1', owner: 'u1', status: 'open' }, { $setOnInsert: expect.objectContaining({ reason: 'HTTP 503' }) }, { upsert: true });
});
test('scheduled check skips disabled monitor', async () => {
  endpoint.isActive = false;
  expect(await performCheck('e1', { source: 'scheduled' })).toBeNull();
  expect(runCheck).not.toHaveBeenCalled();
});
test('scheduled check skips monitor not yet due', async () => {
  endpoint.nextCheckAt = new Date(Date.now() + 60000);
  expect(isDue(endpoint)).toBe(false);
  expect(await performCheck('e1', { source: 'scheduled' })).toBeNull();
  expect(runCheck).not.toHaveBeenCalled();
});
test('manual check rejects inaccessible endpoint', async () => {
  Endpoint.findOne.mockResolvedValue(null);
  await expect(performCheck('e1', { owner: 'u2' })).rejects.toHaveProperty('status', 404);
  expect(runCheck).not.toHaveBeenCalled();
});
test('shared lock prevents overlap with mutation', async () => {
  const release = acquireEndpoint('e1');
  try { await expect(performCheck('e1', { owner: 'u1' })).rejects.toHaveProperty('status', 409); }
  finally { release(); }
  expect(runCheck).not.toHaveBeenCalled();
});
test('global check limit is shared', async () => {
  const releases = ['a', 'b', 'c', 'd'].map((id) => acquireEndpoint(id, true));
  try { await expect(performCheck('e1', { source: 'scheduled' })).rejects.toHaveProperty('status', 429); }
  finally { releases.forEach((release) => release()); }
});
test('unsafe scheduled target records generic failure without retrying immediately', async () => {
  runCheck.mockRejectedValue(Object.assign(new Error('unsafe'), { failClosed: true }));
  const { check } = await performCheck('e1', { source: 'scheduled' });
  expect(check.outcome).toBe('error');
  expect(check.errorMessage).toBe('Target could not be safely checked');
  expect(endpoint.currentStatus).toBe('down');
  expect(isDue(endpoint)).toBe(false);
});
test('failed manual safety validation releases the lock', async () => {
  runCheck.mockRejectedValueOnce(Object.assign(new Error('unsafe'), { failClosed: true }));
  await expect(performCheck('e1', { owner: 'u1' })).rejects.toHaveProperty('status', 400);
  expect(CheckResult.create).not.toHaveBeenCalled();
  await expect(performCheck('e1', { owner: 'u1' })).resolves.toBeDefined();
});
