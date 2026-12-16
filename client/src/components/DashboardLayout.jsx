// Authenticated app shell: sidebar + main content.
//
// - Sidebar: API Sentinel branding, primary navigation (Overview only for
//   now — endpoint/incident sections arrive with their phases and must not
//   be faked), account block (email, member-since), and logout.
// - Logout asks AuthContext to revoke the session server-side; ProtectedRoute
//   then redirects to /login automatically because `user` becomes null.
// - On narrow screens the sidebar collapses to a top bar with the same
//   controls (see main.css); no separate mobile menu is needed yet.

import { NavLink, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';

const formatMemberSince = (value) => {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
};

// Derives a friendly display name from the account email (the backend does
// not store a name in Phase 2): "ada.lovelace@x.com" -> "Ada Lovelace".
const displayNameFromEmail = (email) => {
  if (!email) return 'there';
  const local = email.split('@')[0] || '';
  const cleaned = local.replace(/[._-]+/g, ' ').trim();
  if (!cleaned) return email;
  return cleaned.replace(/\b\w/g, (c) => c.toUpperCase());
};

export default function DashboardLayout({ children }) {
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  const handleLogout = async () => {
    await logout();
    navigate('/login', { replace: true });
  };

  const name = displayNameFromEmail(user && user.email);

  return (
    <div className="dashboard-shell">
      <aside className="sidebar">
        <div className="sidebar-brand">
          <span className="brand-mark" aria-hidden="true">AS</span>
          <span className="sidebar-brand-text">
            <span className="brand-name">API Sentinel</span>
            <span className="sidebar-brand-tag">Monitoring</span>
          </span>
        </div>

        <nav className="sidebar-nav" aria-label="Primary">
          <NavLink
            to="/"
            end
            className={({ isActive }) => `sidebar-link${isActive ? ' sidebar-link-active' : ''}`}
          >
            Overview
          </NavLink>
          <NavLink
            to="/endpoints"
            className={({ isActive }) => `sidebar-link${isActive ? ' sidebar-link-active' : ''}`}
          >
            Endpoints
          </NavLink>
          <span className="sidebar-link sidebar-link-disabled" aria-disabled="true" title="Coming in a later phase">
            Incidents
          </span>
        </nav>

        <div className="sidebar-account">
          <p className="sidebar-account-name">{name}</p>
          <p className="sidebar-account-email">{user ? user.email : ''}</p>
          <p className="sidebar-account-meta">
            Member since {formatMemberSince(user && user.createdAt)}
          </p>
          <button type="button" className="logout-button" onClick={handleLogout}>
            Log out
          </button>
        </div>
      </aside>

      <main className="dashboard-main">{children}</main>
    </div>
  );
}
