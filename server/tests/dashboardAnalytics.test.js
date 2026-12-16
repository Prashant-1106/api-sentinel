const { summarize, loadDashboard } = require('../src/services/dashboardAnalytics');
const ep = (_id, isActive, currentStatus) => ({ _id, name: `API ${_id}`, method: 'GET', isActive, currentStatus });

test('counts health independently of enabled state', () => {
  expect(summarize([ep('a',true,'unknown'), ep('b',false,'up'), ep('c',true,'down')]).counts)
    .toEqual({ total:3, active:2, paused:1, up:1, down:1, unknown:1 });
});
test('no checks means unavailable metrics, not fake zero uptime', () => {
  expect(summarize([])).toMatchObject({ uptimePercent:null, averageLatencyMs:null, totalChecks:0 });
});
test('success rate and rounded measured latency', () => {
  expect(summarize([], { stats:[{total:3,successful:2,avgLatency:123.6}] })).toMatchObject({uptimePercent:66.67,averageLatencyMs:124});
});
test('zero success is a valid zero percent', () => {
  expect(summarize([], {stats:[{total:2,successful:0,avgLatency:null}]})).toMatchObject({uptimePercent:0,averageLatencyMs:null});
});
test('incident counts use all grouped records and history names', () => {
  const result = summarize([ep('a',true,'down')], {}, {counts:[{_id:'open',count:2},{_id:'resolved',count:7}], recent:[{_id:'i',endpoint:'a',status:'open'}]});
  expect(result.incidentCounts).toEqual({open:2,resolved:7});
  expect(result.recentIncidents[0]).toMatchObject({id:'i',endpointName:'API a'});
});
test('trend is chronological and recent checks keep newest-first ordering', () => {
  const newest = {_id:'n',endpoint:'a'}, oldest = {_id:'o',endpoint:'a'};
  const result = summarize([ep('a',true,'up')], {trend:[newest,oldest],recent:[newest,oldest]});
  expect(result.trend.map(x=>x.id)).toEqual(['o','n']);
  expect(result.recentChecks.map(x=>x.id)).toEqual(['n','o']);
});
function mockModels(endpoints) {
  const chain = { select: jest.fn().mockReturnThis(), sort: jest.fn().mockReturnThis(), lean: jest.fn().mockResolvedValue(endpoints) };
  const agg = () => ({ aggregate: jest.fn().mockReturnValue({option: jest.fn().mockResolvedValue([{}])}) });
  return { Endpoint:{find:jest.fn().mockReturnValue(chain)}, CheckResult:agg(), Incident:agg() };
}
test('no owned endpoints skips history queries', async () => {
  const models = mockModels([]);
  const result = await loadDashboard('owner', new Date(), models);
  expect(models.Endpoint.find).toHaveBeenCalledWith({owner:'owner'});
  expect(models.CheckResult.aggregate).not.toHaveBeenCalled();
  expect(models.Incident.aggregate).not.toHaveBeenCalled();
  expect(result.counts.total).toBe(0);
});
test('queries scope histories to owned IDs and checks to last 24 hours', async () => {
  const models = mockModels([ep('a',true,'up')]);
  const now = new Date('2026-12-16T00:00:00Z');
  await loadDashboard('owner', now, models);
  expect(models.Endpoint.find).toHaveBeenCalledWith({owner:'owner'});
  expect(models.CheckResult.aggregate.mock.calls[0][0][0]).toEqual({$match:{endpoint:{$in:['a']},checkedAt:{$gte:new Date('2026-12-15T00:00:00Z'),$lte:now}}});
  expect(models.Incident.aggregate.mock.calls[0][0][0]).toEqual({$match:{owner:'owner',endpoint:{$in:['a']}}});
});
