// One endpoint card in the management list.
//
// Shows name, URL (truncated, full in title), method chip, honest status
// chip ("Unknown — not checked yet" until Phase 4), interval/timeout
// summary, and monitoring on/off state. Actions:
// - Edit (swaps the form into edit mode with this endpoint prefilled).
// - Enable / Disable — sends the absolute next state via endpointsApi.setEndpointActive.
// - Delete (asks for confirmation; sends DELETE).
// Per-action busy states are tracked locally; server field errors and form
// errors surface in the page-level banner via onSubmit/onAction props.

import { useState } from 'react';

const STATUS_STYLES = {
  up: 'chip chip-status-up',
  down: 'chip chip-status-down',
  unknown: 'chip chip-status-unknown',
};

export default function EndpointCard({
  endpoint,
  busy,
  onEdit,
  onToggle,
  onDelete,
  onCheck,
  onHistory,
  onIncidents,
}) {
  const [actionBusy, setActionBusy] = useState(null);
  const id = endpoint.id;
  const isBusy = busy || actionBusy !== null;
  const [latest, setLatest] = useState(null);
  const [history, setHistory] = useState(null);
  const [checkError, setCheckError] = useState('');
  const [incidents, setIncidents] = useState(null);
  const toggleIncidents = async () => {
    if (incidents !== null) { setIncidents(null); return; }
    setActionBusy('incidents');
    setCheckError('');
    try { setIncidents(await onIncidents(id)); }
    catch (err) { setCheckError(err.message || 'Could not load incidents'); }
    finally { setActionBusy(null); }
  };
  const checkNow = async () => {
    setActionBusy('check');
    setCheckError('');
    try {
      const result = await onCheck(id);
      setLatest(result);
      if (history !== null) setHistory(await onHistory(id));
      if (incidents !== null) setIncidents(await onIncidents(id));
    } catch (err) { setCheckError(err.message || 'Check failed'); }
    finally { setActionBusy(null); }
  };
  const toggleHistory = async () => {
    if (history !== null) { setHistory(null); return; }
    setActionBusy('history');
    setCheckError('');
    try {
      const results = await onHistory(id);
      setHistory(results);
      setLatest(results[0] || null);
    } catch (err) { setCheckError(err.message || 'Could not load history'); }
    finally { setActionBusy(null); }
  };

  const run = async (action) => {
    try {
      await action();
    } catch {
      // The service rethrows with .status; the page catches 401s and
      // surfaces other errors in its banner. Silent catch here keeps the
      // card's own action busy-state logic simple.
    } finally {
      setActionBusy(null);
    }
  };

  return (
    <article className="endpoint-card">
      <div className="endpoint-card-header">
        <h3 className="endpoint-card-name" title={endpoint.name}>
          {endpoint.name}
        </h3>
        <span className={STATUS_STYLES[endpoint.currentStatus] || STATUS_STYLES.unknown}>{endpoint.currentStatus}</span>
      </div>

      <p className="endpoint-card-url" title={endpoint.url}>
        {endpoint.url}
      </p>
      <p className="endpoint-card-meta">
        <span className="chip">{endpoint.method}</span>
        <span className="endpoint-card-meta-text">
          Every {endpoint.intervalMinutes} minute{endpoint.intervalMinutes !== 1 ? 's' : ''} · timeout{' '}
          {endpoint.timeoutMs / 1000} second{endpoint.timeoutMs !== 1000 ? 's' : ''}
        </span>
      </p>
      <p className="endpoint-card-meta">
        <span className={endpoint.isActive ? 'pill pill-on' : 'pill pill-off'}>
          {endpoint.isActive ? 'Monitoring on' : 'Monitoring off'}
        </span>
      </p>

      {latest && <p className="endpoint-card-meta" role="status">
        Last loaded check: {latest.outcome} · HTTP {latest.statusCode ?? '—'} · {latest.latencyMs == null ? '—' : `${latest.latencyMs} ms`}
      </p>}
      {checkError && <p className="form-error" role="alert">{checkError}</p>}
      <div className="endpoint-card-actions">
        <button type="button" className="submit-button primary small" onClick={checkNow} disabled={isBusy || !endpoint.isActive}>
          {actionBusy === 'check' ? 'Checking…' : 'Check Now'}
        </button>
        <button type="button" className="submit-button ghost small" onClick={toggleHistory} disabled={isBusy}>
          {actionBusy === 'history' ? 'Loading…' : history === null ? 'History' : 'Hide history'}
        </button>
        <button type="button" className="submit-button ghost small" onClick={toggleIncidents} disabled={isBusy}>
          {actionBusy === 'incidents' ? 'Loading…' : incidents === null ? 'Incidents' : 'Hide incidents'}
        </button>
        <button
          type="button"
          className="submit-button ghost small"
          onClick={() => onEdit(endpoint)}
          disabled={isBusy}
        >
          Edit
        </button>
        <button
          type="button"
          className={`submit-button ghost small${endpoint.isActive ? ' warning' : ''}`}
          onClick={() => run(() => onToggle(endpoint.id, !endpoint.isActive))}
          disabled={isBusy}
        >
          {actionBusy === 'toggle' ? '…' : endpoint.isActive ? 'Disable' : 'Enable'}
        </button>
        <button
          type="button"
          className="submit-button ghost small danger"
          onClick={() => run(() => onDelete(id))}
          disabled={isBusy}
        >
          {actionBusy === 'delete' ? '…' : 'Delete'}
        </button>
      </div>
      {history !== null && <section aria-label="Check history" style={{ marginTop: '1rem' }}>
        <h4>Recent checks</h4>
        {history.length === 0 ? <p>No checks recorded yet.</p> : <ul>
          {history.map((item) => <li key={item.id} style={{ marginBottom: '0.5rem' }}>
            {new Date(item.checkedAt).toLocaleString()} · {item.source} · {item.outcome} · HTTP {item.statusCode ?? '—'} · {item.latencyMs == null ? '—' : `${item.latencyMs} ms`}
          </li>)}
        </ul>}
      </section>}
      {incidents !== null && <section aria-label="Incident history" style={{ marginTop: '1rem' }}>
        <h4>Recent incidents</h4>
        {incidents.length === 0 ? <p>No incidents recorded.</p> : <ul>
          {incidents.map((item) => <li key={item.id} style={{ marginBottom: '0.5rem' }}>
            <span className={item.status === 'open' ? 'chip chip-status-down' : 'chip chip-status-up'}>{item.status}</span>{' '}
            {item.reason} · Started {new Date(item.startedAt).toLocaleString()}
            {item.resolvedAt && ` · Recovered ${new Date(item.resolvedAt).toLocaleString()}`}
          </li>)}
        </ul>}
      </section>}
    </article>
  );
}
