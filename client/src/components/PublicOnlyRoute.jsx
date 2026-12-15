// Guards authentication pages (/login, /register).
//
// - While the session is being restored (loading), renders `fallback`
//   instead of flashing the form at an already signed-in user.
// - Signed in: redirects away from the auth page — to the originally
//   intended destination when present (location.state.from, set by
//   ProtectedRoute), otherwise to the dashboard ('/'). `replace` keeps the
//   auth page out of the back-button history.
// - Signed out: renders the auth page.
import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';

const resolveSafeDestination = (from) => {
  const pathname = from && typeof from.pathname === 'string' ? from.pathname : null;
  if (!pathname || pathname === '/login' || pathname === '/register') {
    return '/';
  }
  if (from.search) return `${pathname}${from.search}`;
  return pathname;
};

export default function PublicOnlyRoute({ children, fallback = null }) {
  const { user, loading } = useAuth();
  const location = useLocation();

  if (loading) {
    return fallback;
  }

  if (user) {
    const destination = resolveSafeDestination(location.state && location.state.from);
    return <Navigate to={destination} replace />;
  }

  return children;
}
