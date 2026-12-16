// Shared single-process coordination for manual and scheduled checks.
const Endpoint = require('../models/Endpoint');
const CheckResult = require('../models/CheckResult');
const Incident = require('../models/Incident');
const { runCheck } = require('./monitorService');

const MAX_CONCURRENT_CHECKS = 4;
const locks = new Set();
let runningChecks = 0;
const httpError = (status, message) => Object.assign(new Error(message), { status });

function acquireEndpoint(id, isCheck = false) {
  const key = String(id);
  if (locks.has(key)) throw httpError(409, 'This endpoint is busy; try again shortly');
  if (isCheck && runningChecks >= MAX_CONCURRENT_CHECKS) throw httpError(429, 'Monitoring is busy; try again shortly');
  locks.add(key);
  if (isCheck) runningChecks += 1;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    locks.delete(key);
    if (isCheck) runningChecks -= 1;
  };
}

function isDue(endpoint, now = new Date()) {
  return endpoint.isActive && (!endpoint.nextCheckAt || new Date(endpoint.nextCheckAt).getTime() <= now.getTime());
}

function incidentReason(result) {
  if (result.outcome === 'timeout') return 'Check timed out';
  if (result.outcome === 'failure') return `HTTP ${result.statusCode}`;
  return 'Monitoring request failed';
}

async function syncIncident(endpoint, result, checkedAt) {
  const filter = { endpoint: endpoint._id, owner: endpoint.owner, status: 'open' };
  if (result.outcome === 'success') {
    await Incident.updateMany(filter, { $set: { status: 'resolved', resolvedAt: checkedAt } });
  } else {
    await Incident.updateOne(filter, {
      $setOnInsert: { endpoint: endpoint._id, owner: endpoint.owner, status: 'open', reason: incidentReason(result), startedAt: checkedAt, resolvedAt: null },
    }, { upsert: true });
  }
}

async function performCheck(id, { source = 'manual', owner } = {}) {
  if (!['manual', 'scheduled'].includes(source)) throw new Error('Invalid check source');
  if (source === 'manual' && !owner) throw httpError(404, 'Endpoint not found');
  const release = acquireEndpoint(id, true);
  try {
    // Re-read under the lock so scheduler candidates cannot become stale.
    const query = { _id: id };
    if (owner) query.owner = owner;
    const endpoint = await Endpoint.findOne(query);
    if (!endpoint) throw httpError(404, 'Endpoint not found');
    if (!endpoint.isActive) {
      if (source === 'scheduled') return null;
      throw httpError(409, 'Enable monitoring before checking');
    }
    if (source === 'scheduled' && !isDue(endpoint)) return null;
    let result;
    try {
      result = await runCheck(endpoint);
    } catch (err) {
      if (!err.failClosed) throw err;
      if (source === 'manual') throw httpError(400, 'This endpoint cannot be checked: its URL is not safe to monitor.');
      // Record a generic failed check without contacting an unsafe target.
      result = { outcome: 'error', errorMessage: 'Target could not be safely checked' };
    }
    const checkedAt = new Date();
    const check = await CheckResult.create({ endpoint: endpoint._id, ...result, checkedAt, source });
    endpoint.currentStatus = result.outcome === 'success' ? 'up' : 'down';
    endpoint.nextCheckAt = new Date(checkedAt.getTime() + endpoint.intervalMinutes * 60000);
    await endpoint.save();
    await syncIncident(endpoint, result, checkedAt);
    return { endpoint, check };
  } finally { release(); }
}

module.exports = { performCheck, acquireEndpoint, isDue, syncIncident, MAX_CONCURRENT_CHECKS };
