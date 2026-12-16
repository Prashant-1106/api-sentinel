// Read-only owner-scoped analytics; no network checks are triggered here.
const Endpoint = require('../models/Endpoint');
const CheckResult = require('../models/CheckResult');
const Incident = require('../models/Incident');
const DAY_MS = 86400000;

function summarize(endpoints, checks = {}, incidents = {}) {
  const counts = { total: endpoints.length, active: 0, paused: 0, up: 0, down: 0, unknown: 0 };
  for (const e of endpoints) {
    counts[e.isActive ? 'active' : 'paused']++;
    const status = ['up', 'down'].includes(e.currentStatus) ? e.currentStatus : 'unknown';
    counts[status]++;
  }
  const stats = checks.stats?.[0] || {};
  const totalChecks = stats.total || 0;
  const successfulChecks = stats.successful || 0;
  const incidentCounts = { open: 0, resolved: 0 };
  for (const row of incidents.counts || []) {
    if (['open', 'resolved'].includes(row._id)) incidentCounts[row._id] = row.count;
  }
  const names = new Map(endpoints.map(e => [String(e._id), e.name]));
  const decorate = row => ({ ...row, id: String(row._id), endpoint: String(row.endpoint), endpointName: names.get(String(row.endpoint)) || 'Endpoint' });
  return {
    counts, totalChecks, successfulChecks,
    uptimePercent: totalChecks ? Math.round(successfulChecks / totalChecks * 10000) / 100 : null,
    averageLatencyMs: Number.isFinite(stats.avgLatency) ? Math.round(stats.avgLatency) : null,
    incidentCounts,
    recentChecks: (checks.recent || []).map(decorate),
    trend: (checks.trend || []).map(decorate).reverse(),
    recentIncidents: (incidents.recent || []).map(decorate),
    endpoints: endpoints.slice(0, 8).map(e => ({ id: String(e._id), name: e.name, method: e.method, currentStatus: e.currentStatus, isActive: e.isActive })),
  };
}

async function loadDashboard(owner, now = new Date(), models = { Endpoint, CheckResult, Incident }) {
  const endpoints = await models.Endpoint.find({ owner }).select('name method currentStatus isActive').sort({ createdAt: -1 }).lean();
  const ids = endpoints.map(e => e._id);
  if (!ids.length) return { ...summarize([]), windowHours: 24, generatedAt: now };
  const [checks, incidents] = await Promise.all([
    models.CheckResult.aggregate([
      { $match: { endpoint: { $in: ids }, checkedAt: { $gte: new Date(now.getTime() - DAY_MS), $lte: now } } },
      { $facet: {
        stats: [{ $group: { _id: null, total: { $sum: 1 }, successful: { $sum: { $cond: [{ $eq: ['$outcome', 'success'] }, 1, 0] } }, avgLatency: { $avg: '$latencyMs' } } }],
        recent: [{ $sort: { checkedAt: -1, _id: -1 } }, { $limit: 20 }, { $project: { endpoint: 1, outcome: 1, statusCode: 1, latencyMs: 1, source: 1, checkedAt: 1 } }],
        trend: [{ $match: { latencyMs: { $type: 'number', $gte: 0 } } }, { $sort: { checkedAt: -1, _id: -1 } }, { $limit: 30 }, { $project: { endpoint: 1, latencyMs: 1, checkedAt: 1 } }],
      } },
    ]).option({ maxTimeMS: 5000 }),
    models.Incident.aggregate([
      { $match: { owner, endpoint: { $in: ids } } },
      { $facet: {
        counts: [{ $group: { _id: '$status', count: { $sum: 1 } } }],
        recent: [{ $sort: { startedAt: -1, _id: -1 } }, { $limit: 50 }, { $project: { endpoint: 1, reason: 1, status: 1, startedAt: 1, resolvedAt: 1 } }],
      } },
    ]).option({ maxTimeMS: 5000 }),
  ]);
  return { ...summarize(endpoints, checks[0], incidents[0]), windowHours: 24, generatedAt: now };
}
module.exports = { summarize, loadDashboard };
