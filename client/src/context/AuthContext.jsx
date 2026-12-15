// Authentication state — held in memory only.
//
// The session itself lives in the backend's HttpOnly cookie; this context
// only mirrors { user, loading } derived from GET /api/auth/me. No JWT is
// ever stored in JavaScript (nothing in localStorage/sessionStorage), so
// page scripts cannot read the token.
//
// - On mount: loading=true while /me restores the session (survives page
//   refresh). A 401 simply means "signed out" (user=null); other errors
//   (e.g. backend down) are treated as signed out too, but surfaced via
//   `authError` so the UI can explain instead of looping.
// - login/register: call the API (which sets the cookie), then store the
//   returned safe user. If the session later expires, the next /me or any
//   protected call returns 401 and the app must clear state —
//   `handleUnauthorized` is exposed for that, and ProtectedRoute enforces
//   the redirect purely from { user, loading }.
// - logout: tells the backend to revoke + clear the cookie, then clears
//   local state. Even if the request fails, local state is cleared so the
//   user is never stuck "half logged in" in the UI.

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { authApi } from '../services/api';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [authError, setAuthError] = useState('');
  const cancelledRef = useRef(false);

  useEffect(() => {
    cancelledRef.current = false;

    (async () => {
      try {
        const currentUser = await authApi.me();
        if (cancelledRef.current) return;
        setUser(currentUser);
        setAuthError('');
      } catch (err) {
        if (cancelledRef.current) return;
        // Backend unreachable etc. — treat as signed out, but explain why.
        setUser(null);
        setAuthError(err && err.message ? err.message : 'Could not verify your session.');
      } finally {
        if (!cancelledRef.current) {
          setLoading(false);
        }
      }
    })();

    return () => {
      cancelledRef.current = true;
    };
  }, []);

  const login = useCallback(async ({ email, password }) => {
    const loggedInUser = await authApi.login({ email, password });
    setUser(loggedInUser);
    setAuthError('');
    return loggedInUser;
  }, []);

  const register = useCallback(async ({ email, password }) => {
    const registeredUser = await authApi.register({ email, password });
    setUser(registeredUser);
    setAuthError('');
    return registeredUser;
  }, []);

  const logout = useCallback(async () => {
    try {
      await authApi.logout();
    } catch {
      // Best effort: the cookie may already be gone/expired. Clear local
      // state regardless so the UI returns to the signed-out view.
    } finally {
      setUser(null);
      setAuthError('');
    }
  }, []);

  // Call from anywhere that observes a 401 (expired/revoked session) to drop
  // the stale in-memory user; ProtectedRoute then redirects to /login.
  const handleUnauthorized = useCallback(() => {
    setUser(null);
  }, []);

  const value = useMemo(
    () => ({
      user,
      loading,
      authError,
      isAuthenticated: Boolean(user),
      login,
      register,
      logout,
      handleUnauthorized,
    }),
    [user, loading, authError, login, register, logout, handleUnauthorized]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside <AuthProvider>');
  }
  return ctx;
}

export default AuthContext;
