// Application routes.
//
// Tree: BrowserRouter > AuthProvider > Routes.
// - '/'            -> dashboard, protected (redirects to /login when signed
//                     out, preserving the intended destination).
// - '/login'      -> public-only (signed-in users bounce to their intended
//                     destination or the dashboard).
// - '/register'   -> public-only, same guard.
// - anything else  -> dashboard (which then applies its own guard).
//
// Both guards render <RouteLoading/> while the session cookie is being
// verified, so there is no flash of the wrong page on refresh.

import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider } from './context/AuthContext';
import ProtectedRoute from './components/ProtectedRoute';
import PublicOnlyRoute from './components/PublicOnlyRoute';
import LoginPage from './pages/LoginPage';
import RegisterPage from './pages/RegisterPage';
import DashboardPage from './pages/DashboardPage';
import EndpointsPage from './pages/EndpointsPage';

function RouteLoading() {
  return (
    <div className="route-loading" role="status" aria-label="Loading">
      <span className="spinner" aria-hidden="true" />
      <p>Checking your session…</p>
    </div>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <Routes>
          <Route
            path="/"
            element={
              <ProtectedRoute fallback={<RouteLoading />}>
                <DashboardPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/endpoints"
            element={
              <ProtectedRoute fallback={<RouteLoading />}>
                <EndpointsPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/login"
            element={
              <PublicOnlyRoute fallback={<RouteLoading />}>
                <LoginPage />
              </PublicOnlyRoute>
            }
          />
          <Route
            path="/register"
            element={
              <PublicOnlyRoute fallback={<RouteLoading />}>
                <RegisterPage />
              </PublicOnlyRoute>
            }
          />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </AuthProvider>
    </BrowserRouter>
  );
}
