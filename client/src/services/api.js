// Central API service for the frontend.
//
// - Every request goes to a relative '/api/...' path, so in development the
//   existing Vite proxy forwards it to the Express backend with cookies
//   staying same-site. No backend URL is hardcoded here.
// - credentials: 'include' on every call so the browser sends and stores the
//   HttpOnly session cookie. The JWT itself is never touched by JavaScript,
//   never stored in localStorage/sessionStorage, and no secret exists here.
// - Consistent error handling: non-2xx responses throw an Error carrying the
//   server's message (and .status / .errors when present), so pages simply
//   catch and display err.message. Network failures become a friendly Error.
// - Auth responses are normalized to the safe user shape returned by the
//   backend ({ id, email, createdAt }); passwordHash can never appear here
//   because the backend never sends it.

const resolveErrorMessage = (data, status) => {
  if (data && typeof data.message === 'string' && data.message.trim() !== '') {
    return data.message;
  }
  if (data && Array.isArray(data.errors) && data.errors.length > 0) {
    return data.errors.map((e) => e.message).join(', ');
  }
  return `Request failed (${status})`;
};

const apiRequest = async (path, options = {}) => {
  const { method = 'GET', body, headers = {} } = options;

  const requestInit = {
    method,
    credentials: 'include',
    headers: { ...headers },
  };

  if (body !== undefined) {
    requestInit.headers['Content-Type'] = 'application/json';
    requestInit.body = JSON.stringify(body);
  }

  let response;
  try {
    response = await fetch(path, requestInit);
  } catch (networkError) {
    const err = new Error('Cannot reach the server. Please check your connection and try again.');
    err.status = 0;
    err.cause = networkError;
    throw err;
  }

  const data = await response.json().catch(() => null);

  if (!response.ok) {
    const err = new Error(resolveErrorMessage(data, response.status));
    err.status = response.status;
    if (data && Array.isArray(data.errors)) {
      err.errors = data.errors;
    }
    throw err;
  }

  return data;
};

// Returns the safe user object from an auth payload ({ user }), or null.
const extractUser = (data) => (data && data.user ? data.user : null);

export const api = {
  get(path) {
    return apiRequest(path, { method: 'GET' });
  },

  post(path, body) {
    return apiRequest(path, { method: 'POST', body });
  },

  put(path, body) {
    return apiRequest(path, { method: 'PUT', body });
  },

  patch(path, body) {
    return apiRequest(path, { method: 'PATCH', body });
  },

  // DELETE sends no body by default; pass one only if a route ever needs it.
  delete(path, body) {
    return apiRequest(path, { method: 'DELETE', body });
  },
};

export const authApi = {
  // GET /api/auth/me — restore session from the HttpOnly cookie.
  // Returns the safe user, or null when there is no valid session (401).
  // Network/server errors propagate so callers can distinguish "signed out"
  // from "backend unreachable".
  async me() {
    try {
      const data = await apiRequest('/api/auth/me', { method: 'GET' });
      return extractUser(data);
    } catch (err) {
      if (err && err.status === 401) {
        return null;
      }
      throw err;
    }
  },

  // POST /api/auth/register { email, password } -> { user } + sets cookie.
  async register({ email, password }) {
    const data = await apiRequest('/api/auth/register', {
      method: 'POST',
      body: { email, password },
    });
    return extractUser(data);
  },

  // POST /api/auth/login { email, password } -> { user } + sets cookie.
  async login({ email, password }) {
    const data = await apiRequest('/api/auth/login', {
      method: 'POST',
      body: { email, password },
    });
    return extractUser(data);
  },

  // POST /api/auth/logout (protected, POST-only) -> clears cookie server-side.
  async logout() {
    await apiRequest('/api/auth/logout', { method: 'POST' });
  },
};

export default api;
