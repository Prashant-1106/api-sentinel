// Endpoints management page: list, create, edit, toggle, delete.
//
// Uses the existing endpointsApi service (credentialed, HttpOnly cookie
// authentication). All state is local to this page; no new global store.
// 401 responses from the API are routed to handleUnauthorized() so the
// existing ProtectedRoute redirects to /login.
import { useState, useEffect } from 'react';
import { NavLink } from 'react-router-dom';
import DashboardLayout from '../components/DashboardLayout';
import EndpointForm from '../components/EndpointForm';
import EndpointCard from '../components/EndpointCard';
import { useAuth } from '../context/AuthContext';
import { listEndpoints, createEndpoint, updateEndpoint, setEndpointActive, deleteEndpoint, checkEndpoint, listChecks, listIncidents } from '../services/endpointsApi';

export default function EndpointsPage() {
  const { user, handleUnauthorized } = useAuth();
  const [endpoints, setEndpoints] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState(null); // null = create mode
  const [actionBusy, setActionBusy] = useState(null);
  const [formError, setFormError] = useState('');

  const load = async () => {
    try {
      setLoadError('');
      const data = await listEndpoints();
      setEndpoints(data);
    } catch (err) {
      if (err && err.status === 401) {
        handleUnauthorized();
        return;
      }
      setLoadError(err && err.message ? err.message : 'Could not load endpoints.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, [handleUnauthorized]);

  const handleCreate = async (payload) => {
    setActionBusy('create');
    setFormError('');
    try {
      const created = await createEndpoint(payload);
      setEndpoints([created, ...endpoints]);
      setFormOpen(false);
      setEditingId(null);
    } catch (err) {
      if (err && err.status === 401) {
        handleUnauthorized();
        return;
      }
      throw err;
    } finally {
      setActionBusy(null);
    }
  };

  const handleEdit = async (payload) => {
    if (editingId === null) return;
    setActionBusy('edit');
    setFormError('');
    try {
      const updated = await updateEndpoint(editingId, payload);
      setEndpoints(endpoints.map((e) => (e.id === editingId ? updated : e)));
      setFormOpen(false);
      setEditingId(null);
    } catch (err) {
      if (err && err.status === 401) {
        handleUnauthorized();
        return;
      }
      throw err;
    } finally {
      setActionBusy(null);
    }
  };

  const handleToggle = async (id, nextIsActive) => {
    setActionBusy('toggle:' + id);
    try {
      const updated = await setEndpointActive(id, nextIsActive);
      setEndpoints(endpoints.map((e) => (e.id === id ? updated : e)));
    } catch (err) {
      if (err && err.status === 401) {
        handleUnauthorized();
        return;
      }
      throw err;
    } finally {
      setActionBusy(null);
    }
  };

  const handleDelete = async (id) => {
    if (!window.confirm('Delete this endpoint? This cannot be undone.')) {
      return;
    }
    setActionBusy('delete');
    try {
      await deleteEndpoint(id);
      setEndpoints(endpoints.filter((e) => e.id !== id));
    } catch (err) {
      if (err && err.status === 401) {
        handleUnauthorized();
        return;
      }
      throw err;
    } finally {
      setActionBusy(null);
    }
  };

  const handleCheck = async (id) => {
    setActionBusy('check:' + id);
    setFormError('');
    try {
      const result = await checkEndpoint(id);
      setEndpoints((items) => items.map((e) => e.id === id ? result.endpoint : e));
      return result.check;
    } catch (err) {
      if (err.status === 401) handleUnauthorized();
      else setFormError(err.message || 'Check failed');
      throw err;
    } finally { setActionBusy(null); }
  };
  const handleHistory = async (id) => {
    try { return await listChecks(id); }
    catch (err) {
      if (err.status === 401) handleUnauthorized();
      else setFormError(err.message || 'History could not be loaded');
      throw err;
    }
  };

  const handleIncidents = async (id) => {
    try { return await listIncidents(id); }
    catch (err) {
      if (err.status === 401) handleUnauthorized();
      else setFormError(err.message || 'Incidents could not be loaded');
      throw err;
    }
  };

  const formEndpoint = editingId ? endpoints.find((e) => e.id === editingId) || null : null;

  if (loading) {
    return (
      <DashboardLayout>
        <div className="page-loading" role="status" aria-label="Loading endpoints">
          <span className="spinner" aria-hidden="true" />
          <p>Loading endpoints…</p>
        </div>
      </DashboardLayout>
    );
  }

  return (
    <DashboardLayout>
      <header className="page-header">
        <h1 className="page-title">Endpoints</h1>
        <NavLink to="/" className="submit-button ghost">
          Back to Overview
        </NavLink>
      </header>

      {loadError ? (
        <div className="form-error" role="alert">
          {loadError}
          <button type="button" className="submit-button ghost small" onClick={load} style={{ marginLeft: '0.5rem' }}>
            Retry
          </button>
        </div>
      ) : null}

      <section className="endpoints-toolbar">
        <button type="button" className="submit-button primary" onClick={() => { setFormOpen((v) => !v); setEditingId(null); }}>
          Add endpoint
        </button>
        <button type="button" className="submit-button ghost" onClick={load} disabled={actionBusy !== null}>Refresh status</button>
      </section>

      {formOpen && (
        <EndpointForm
          endpoint={formEndpoint}
          onSubmit={editingId ? handleEdit : handleCreate}
          onCancel={() => { setFormOpen(false); setEditingId(null); }}
        />
      )}

      {endpoints.length === 0 ? (
        <section className="panel empty-state" aria-label="Endpoints">
          <h2 className="panel-title">No endpoints yet</h2>
          <p className="panel-text">
            Click <strong>Add endpoint</strong> to start monitoring an API.
          </p>
        </section>
      ) : (
        <section className="endpoints-grid" aria-label="Your endpoints">
          {endpoints.map((ep) => (
            <EndpointCard
              key={ep.id}
              endpoint={ep}
              busy={actionBusy !== null}
              onEdit={(endpoint) => { setEditingId(endpoint.id); setFormOpen(true); setFormError(''); }}
              onToggle={handleToggle}
              onDelete={handleDelete}
              onCheck={handleCheck}
              onHistory={handleHistory}
              onIncidents={handleIncidents}
            />
          ))}
        </section>
      )}

      {formError && <div className="form-error" role="alert">{formError}</div>}
    </DashboardLayout>
  );
}
