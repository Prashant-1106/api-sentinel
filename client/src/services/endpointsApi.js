// Endpoint-specific API calls, all built on the shared credentialed service.
// Errors propagate with `.status` so pages can route 401s to
// AuthContext.handleUnauthorized() (session expired / revoked).
import { api } from './api';

// Returns { endpoints: [...] } -> unwrapped array.
export const listEndpoints = () => api.get('/api/endpoints').then((data) => data.endpoints || []);

// POST { name, url, method?, intervalMinutes?, timeoutMs? } -> { endpoint }.
// Creates the HttpOnly session cookie server-side (already set); no token is
// ever touched by JavaScript.
export const createEndpoint = (payload) =>
  api.post('/api/endpoints', payload).then((data) => data.endpoint);

// GET /api/endpoints/:id -> { endpoint }.
export const getEndpoint = (id) => api.get(`/api/endpoints/${id}`).then((data) => data.endpoint);

// PUT /api/endpoints/:id — full replace of editable fields.
export const updateEndpoint = (id, payload) =>
  api.put(`/api/endpoints/${id}`, payload).then((data) => data.endpoint);

// PATCH /api/endpoints/:id/active { isActive } — absolute on/off set.
export const setEndpointActive = (id, isActive) =>
  api.patch(`/api/endpoints/${id}/active`, { isActive }).then((data) => data.endpoint);

// DELETE /api/endpoints/:id.
export const deleteEndpoint = (id) => api.delete(`/api/endpoints/${id}`);

export const checkEndpoint = (id) => api.post(`/api/endpoints/${id}/check`, {});
export const listChecks = (id) => api.get(`/api/endpoints/${id}/checks`).then((data) => data.checks || []);
export const listIncidents = (id) => api.get(`/api/endpoints/${id}/incidents`).then((data) => data.incidents || []);
export default { listEndpoints, createEndpoint, getEndpoint, updateEndpoint, deleteEndpoint, setEndpointActive, checkEndpoint, listChecks, listIncidents };
