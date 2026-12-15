// Guards a route behind authentication.
//
// - While the session is being restored (loading), renders `fallback`
//   instead of flashing the login page or protected content.
// - Signed out: redirects to /login with `replace`, preserving the intended
//   destination in location.state.from so a successful login can return
//   the user there (Task 6 reads it).
// - Signed in: renders the protected element.
//
// Render-prop / children forms are both supported; with React Router v6
// the usual use is <ProtectedRoute><DashboardPage /></ProtectedRoute>
// nested inside a <Route element={...}>.
import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';

export default function ProtectedRoute({ children, fallback = null }) {
  const { user, loading } = useAuth();
  const location = useLocation();

  if (loading) {
    return fallback;
  }

  if (!user) {
    return <Navigate to="/login" replace state={{ from: location }} />;
  }

  return children;
}
