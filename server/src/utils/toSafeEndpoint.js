// Whitelists the endpoint fields that may leave the server.
// Every endpoints API response goes through this (mirrors toSafeUser) so
// internal fields such as __v can never leak, and the client always receives
// the same stable shape: { id, owner, name, url, method, intervalMinutes,
// timeoutMs, isActive, currentStatus, createdAt, updatedAt }.
const toSafeEndpoint = (endpoint) => {
  if (!endpoint) {
    return null;
  }
  return {
    id: String(endpoint._id ?? endpoint.id),
    owner: endpoint.owner ? String(endpoint.owner) : endpoint.owner,
    name: endpoint.name,
    url: endpoint.url,
    method: endpoint.method,
    intervalMinutes: endpoint.intervalMinutes,
    timeoutMs: endpoint.timeoutMs,
    isActive: endpoint.isActive,
    currentStatus: endpoint.currentStatus,
    createdAt: endpoint.createdAt,
    updatedAt: endpoint.updatedAt,
  };
};

module.exports = toSafeEndpoint;
