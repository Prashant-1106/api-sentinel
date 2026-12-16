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
}) {
  const [actionBusy, setActionBusy] = useState(null);
  const id = endpoint.id;
  const isBusy = busy || actionBusy === 'delete';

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
          {endpoint.timeoutMs / 1000} second{endpoint.timeoutMs !== 5000 ? 's' : ''}
        </span>
      </p>
      <p className="endpoint-card-meta">
        <span className={endpoint.isActive ? 'pill pill-on' : 'pill pill-off'}>
          {endpoint.isActive ? 'Monitoring on' : 'Monitoring off'}
        </span>
      </p>

      <div className="endpoint-card-actions">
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
    </article>
  );
}
