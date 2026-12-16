// Endpoint controllers: create, list, getById, update, remove, setActive.
//
// Security invariants:
// - Ownership is structural: EVERY query is scoped { owner: req.userDoc._id }
//   (single-document ops add _id), so another user's endpoint, a missing id,
//   and a malformed id are indistinguishable — all return the same generic
//   404 'Endpoint not found'. Malformed ids short-circuit before any query,
//   so they can never surface as a 500 CastError.
// - Controllers read ONLY matchedData(req) (validated + normalized fields).
//   owner, _id, currentStatus, and isActive can never be client-assigned:
//   owner always comes from the session, currentStatus is forced 'unknown'
//   at creation and stays server-managed, isActive is set only by the
//   dedicated PATCH /:id/active endpoint (absolute set, idempotent).
// - Updates go through document.save() so schema validators and the
//   updatedAt pre-save hook always run — no findOneAndUpdate bypass.
// - Delete cascades to CheckResult/Incident rows for the endpoint. In
//   Phase 3 those collections are still empty (monitoring arrives in
//   Phase 4), but history can never orphan.
// - Responses carry only the toSafeEndpoint whitelist; __v never leaves.
const mongoose = require('mongoose');
const { matchedData } = require('express-validator');

const Endpoint = require('../models/Endpoint');
const CheckResult = require('../models/CheckResult');
const Incident = require('../models/Incident');
const toSafeEndpoint = require('../utils/toSafeEndpoint');
const { performCheck, acquireEndpoint } = require('../services/checkCoordinator');

const toSafeCheckResult = (result) => ({
  id: result._id.toString(),
  endpoint: result.endpoint.toString(),
  outcome: result.outcome,
  statusCode: result.statusCode ?? null,
  latencyMs: result.latencyMs ?? null,
  errorMessage: result.errorMessage ?? null,
  checkedAt: result.checkedAt,
  source: result.source,
});

const MAX_ENDPOINTS_PER_USER = process.env.NODE_ENV === 'production' ? 5 : 25;
const LIST_LIMIT = 100;

const httpError = (status, message) => {
  const err = new Error(message);
  err.status = status;
  return err;
};

const notFound = () => httpError(404, 'Endpoint not found');

// Loads the caller's own endpoint or throws the one generic 404 used for
// missing, foreign, and malformed ids alike.
const findOwnedEndpoint = async (req) => {
  const { id } = req.params;
  if (typeof id !== 'string' || !mongoose.Types.ObjectId.isValid(id)) {
    throw notFound();
  }
  const endpoint = await Endpoint.findOne({ _id: id, owner: req.userDoc._id });
  if (!endpoint) {
    throw notFound();
  }
  return endpoint;
};

// POST /api/endpoints { name, url, method?, intervalMinutes?, timeoutMs? }
const create = async (req, res, next) => {
  try {
    const data = matchedData(req);

    const count = await Endpoint.countDocuments({ owner: req.userDoc._id });
    if (count >= MAX_ENDPOINTS_PER_USER) {
      return next(httpError(409, 'Endpoint limit reached'));
    }

    const endpoint = await Endpoint.create({
      owner: req.userDoc._id,
      name: data.name,
      url: data.url,
      method: data.method ?? 'GET',
      intervalMinutes: data.intervalMinutes ?? 5,
      timeoutMs: data.timeoutMs ?? 10000,
      isActive: true,
      currentStatus: 'unknown',
    });

    return res.status(201).json({
      success: true,
      message: 'Endpoint created',
      endpoint: toSafeEndpoint(endpoint),
    });
  } catch (err) {
    return next(err);
  }
};

// GET /api/endpoints — caller's endpoints only, newest first.
const list = async (req, res, next) => {
  try {
    const endpoints = await Endpoint.find({ owner: req.userDoc._id })
      .sort({ createdAt: -1 })
      .limit(LIST_LIMIT);

    return res.status(200).json({
      success: true,
      endpoints: endpoints.map(toSafeEndpoint),
    });
  } catch (err) {
    return next(err);
  }
};

// GET /api/endpoints/:id
const getById = async (req, res, next) => {
  try {
    const endpoint = await findOwnedEndpoint(req);
    return res.status(200).json({ success: true, endpoint: toSafeEndpoint(endpoint) });
  } catch (err) {
    return next(err);
  }
};

// PUT /api/endpoints/:id — full replace of the editable fields only.
const update = async (req, res, next) => {
  let release;
  try {
    const owned = await findOwnedEndpoint(req);
    release = acquireEndpoint(owned._id);
    const endpoint = await findOwnedEndpoint(req);
    const data = matchedData(req);

    if (endpoint.url !== data.url || endpoint.method !== (data.method ?? 'GET')) {
      endpoint.currentStatus = 'unknown';
    }
    endpoint.nextCheckAt = null;
    endpoint.name = data.name;
    endpoint.url = data.url;
    endpoint.method = data.method ?? 'GET';
    endpoint.intervalMinutes = data.intervalMinutes ?? 5;
    endpoint.timeoutMs = data.timeoutMs ?? 10000;
    await endpoint.save();

    return res.status(200).json({
      success: true,
      message: 'Endpoint updated',
      endpoint: toSafeEndpoint(endpoint),
    });
  } catch (err) {
    return next(err);
  } finally { if (release) release(); }
};

// PATCH /api/endpoints/:id/active { isActive } — absolute set (idempotent).
const setActive = async (req, res, next) => {
  let release;
  try {
    const owned = await findOwnedEndpoint(req);
    release = acquireEndpoint(owned._id);
    const endpoint = await findOwnedEndpoint(req);
    const { isActive } = matchedData(req);

    if (isActive && !endpoint.isActive) endpoint.nextCheckAt = null;
    endpoint.isActive = isActive;
    await endpoint.save();

    return res.status(200).json({
      success: true,
      message: isActive ? 'Monitoring enabled' : 'Monitoring disabled',
      endpoint: toSafeEndpoint(endpoint),
    });
  } catch (err) {
    return next(err);
  } finally { if (release) release(); }
};

// DELETE /api/endpoints/:id — removes the endpoint and its future history.
const remove = async (req, res, next) => {
  let release;
  try {
    const owned = await findOwnedEndpoint(req);
    release = acquireEndpoint(owned._id);
    const endpoint = await findOwnedEndpoint(req);

    await CheckResult.deleteMany({ endpoint: endpoint._id });
    await Incident.deleteMany({ endpoint: endpoint._id });
    await endpoint.deleteOne();

    return res.status(200).json({ success: true, message: 'Endpoint deleted' });
  } catch (err) {
    return next(err);
  } finally { if (release) release(); }
};

// The shared coordinator handles persistence, scheduling, and incident transitions.
const check = async (req, res, next) => {
  try {
    const owned = await findOwnedEndpoint(req);
    const { endpoint, check: saved } = await performCheck(owned._id, { source: 'manual', owner: req.userDoc._id });
    return res.status(201).json({
      success: true,
      message: saved.outcome === 'success' ? 'Check completed: up' : 'Check completed: down',
      endpoint: toSafeEndpoint(endpoint),
      check: toSafeCheckResult(saved),
    });
  } catch (err) { return next(err); }
};

// GET /:id/checks — the caller's endpoint's check history, newest first.
const listChecks = async (req, res, next) => {
  try {
    const endpoint = await findOwnedEndpoint(req);
    const checks = await CheckResult.find({
      endpoint: endpoint._id
    })
      .sort({ checkedAt: -1 })
      .limit(100);
    return res.status(200).json({
      success: true,
      checks: checks.map(toSafeCheckResult),
    });
  } catch (err) {
    return next(err);
  }
};

// Owner-scoped incident history, newest first.
const listIncidents = async (req, res, next) => {
  try {
    const endpoint = await findOwnedEndpoint(req);
    const incidents = await Incident.find({ endpoint: endpoint._id, owner: req.userDoc._id }).sort({ startedAt: -1 }).limit(100);
    return res.json({ success: true, incidents: incidents.map((item) => ({
      id: item._id.toString(), status: item.status, reason: item.reason,
      startedAt: item.startedAt, resolvedAt: item.resolvedAt,
    })) });
  } catch (err) { return next(err); }
};

module.exports = { create, list, getById, update, setActive, remove, check, listChecks, listIncidents };
