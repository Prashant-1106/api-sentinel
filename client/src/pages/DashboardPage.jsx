// Dashboard overview (protected).
//
// Honesty rule for Phase 2: there are no monitoring APIs yet (endpoints,
// checks, and incidents arrive in later phases), so every count below is a
// real 0 and the page shows a proper empty state — no invented data, no
// placeholder numbers dressed up as results.
//
// The one live signal is the Phase 1 backend health check, now routed
// through the shared api.get() service instead of a one-off fetch. A 401
// here (session expired mid-visit) clears auth state via
// handleUnauthorized(), and ProtectedRoute handles the redirect.

import { useEffect, useState } from 'react';
import DashboardLayout from '../components/DashboardLayout';
import { api } from '../services/api';
import { useAuth } from '../context/AuthContext';

const displayNameFromEmail = (email) => {
  if (!email) return 'there';
  const local = email.split('@')[0] || '';
  const cleaned = local.replace(/[._-]+/g, ' ').trim();
  if (!cleaned) return email;
  return cleaned.replace(/\b\w/g, (c) => c.toUpperCase());
};

const STAT_CARDS = [
  { label: 'Monitors', hint: 'Endpoints you are tracking' },
  { label: 'Up', hint: 'Healthy at last check' },
  { label: 'Down', hint: 'Failing at last check' },
  { label: 'Open incidents', hint: 'Unresolved outages' },
];

export default function DashboardPage() {
  const { user, handleUnauthorized } = useAuth();
  const [backendStatus, setBackendStatus] = useState('Checking…');
  const [backendError, setBackendError] = useState('');

  useEffect(() => {
    let cancelled = false;

    (async () => {
      try {
        const data = await api.get('/api/health');
        if (cancelled) return;
        setBackendStatus((data && data.message) || 'Backend is running');
        setBackendError('');
      } catch (err) {
        if (cancelled) return;
        if (err && err.status === 401) {
          handleUnauthorized();
          return;
        }
        setBackendStatus('Backend not reachable');
        setBackendError(err && err.message ? err.message : 'Unknown error');
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [handleUnauthorized]);

  const firstName = displayNameFromEmail(user && user.email).split(' ')[0];

  return (
    <DashboardLayout>
      <header className="dashboard-header">
        <h1 className="dashboard-title">Welcome back, {firstName}</h1>
        <p className="dashboard-subtitle">
          Signed in as {user ? user.email : ''}. Your overview will come alive once endpoints are
          connected.
        </p>
      </header>

      <section className="stat-grid" aria-label="Monitoring summary">
        {STAT_CARDS.map((card) => (
          <article key={card.label} className="stat-card">
            <p className="stat-label">{card.label}</p>
            <p className="stat-value">0</p>
            <p className="stat-hint">{card.hint}</p>
          </article>
        ))}
      </section>

      <section className="panel empty-state" aria-label="Endpoints">
        <h2 className="panel-title">No endpoints yet</h2>
        <p className="panel-text">
          You haven&apos;t added anything to monitor. Endpoint management, scheduled checks, and
          incident detection arrive in the next phases — until then, this space stays honestly
          empty.
        </p>
      </section>

      <section className="panel" aria-label="System status">
        <h2 className="panel-title">System status</h2>
        <p className="panel-text">
          <strong>Backend:</strong> {backendStatus}
        </p>
        {backendError ? <p className="panel-text panel-error">{backendError}</p> : null}
        <p className="panel-text">
          Authentication is active: sessions ride in an HttpOnly cookie and refreshes keep you
          signed in.
        </p>
      </section>
    </DashboardLayout>
  );
}
