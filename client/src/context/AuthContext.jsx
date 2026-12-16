// Authentication state — held in memory only.
// The backend's HttpOnly cookie is the actual session; this context stores
// only the safe user object returned by the API.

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
        setUser(null);
        setAuthError(err && err.message ? err.message : 'Could not verify your session.');
      } finally {
        if (!cancelledRef.current) setLoading(false);
      }
    })();
    return () => { cancelledRef.current = true; };
  }, []);

  const login = useCallback(async ({ email, password }) => {
    const loggedInUser = await authApi.login({ email, password });
    setUser(loggedInUser);
    setAuthError('');
    return loggedInUser;
  }, []);

  const register = useCallback(async ({ email, password, turnstileToken }) => {
    const registeredUser = await authApi.register({ email, password, turnstileToken });
    setUser(registeredUser);
    setAuthError('');
    return registeredUser;
  }, []);

  const logout = useCallback(async () => {
    try {
      await authApi.logout();
    } catch {
      // Best effort: clear local state even if the cookie already expired.
    } finally {
      setUser(null);
      setAuthError('');
    }
  }, []);

  const handleUnauthorized = useCallback(() => setUser(null), []);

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
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>');
  return ctx;
}

export default AuthContext;
