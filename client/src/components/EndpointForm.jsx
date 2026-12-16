// Shared create / edit endpoint form.
//
// Fields: name, URL, method (GET / HEAD), check interval (1 / 5 / 10 / 15
// minutes), request timeout (5 / 10 / 15 / 30 seconds). Defaults are GET /
// 5 minutes / 10 seconds, matching the backend. Client validation mirrors
// the server rules; server field errors map inline via serverFieldErrors.
// Submits with credentials so the HttpOnly session cookie travels with the
// request. Never touches JWT material — authentication is cookie-only.
import { useState } from 'react';
import TextField from './TextField';
import SubmitButton from './SubmitButton';
import FormError from './FormError';
import { serverFieldErrors } from '../utils/validation';

const METHOD_CHOICES = ['GET', 'HEAD'];
const INTERVAL_CHOICES = [1, 5, 10, 15]; // minutes
const TIMEOUT_CHOICES = [5, 10, 15, 30]; // seconds

const defaults = {
  method: 'GET',
  intervalMinutes: 5,
  timeoutMs: 10000,
};

const validate = (values) => {
  const errors = {};
  const name = (values.name || '').trim();
  if (!name) errors.name = 'Name is required.';
  else if (name.length > 100) errors.name = 'Name must be at most 100 characters.';

  const url = (values.url || '').trim();
  if (!url) errors.url = 'API URL is required.';
  else {
    try {
      const parsed = new URL(url);
      if (!/^https?:$/i.test(parsed.protocol)) errors.url = 'URL must use http:// or https://.';
      if (!parsed.hostname || parsed.hostname.includes('localhost') || parsed.hostname.endsWith('.local'))
        errors.url = 'Please provide a public http(s) URL.';
    } catch {
      errors.url = 'Please enter a valid URL.';
    }
  }
  if (!METHOD_CHOICES.includes(values.method)) errors.method = 'Method must be GET or HEAD.';
  if (!INTERVAL_CHOICES.includes(values.intervalMinutes)) errors.intervalMinutes = 'Pick a valid check interval.';
  if (!TIMEOUT_CHOICES.includes(values.timeoutMs / 1000)) errors.timeoutMs = 'Pick a valid request timeout.';

  return errors;
};

const choiceLabel = (value) => (typeof value === 'number' ? String(value) : value);

export default function EndpointForm({ endpoint: initialEndpoint, onSubmit, onCancel }) {
  const [values, setValues] = useState({
    name: (initialEndpoint && initialEndpoint.name) || '',
    url: (initialEndpoint && initialEndpoint.url) || '',
    method: (initialEndpoint && initialEndpoint.method) || defaults.method,
    intervalMinutes: (initialEndpoint && initialEndpoint.intervalMinutes) || defaults.intervalMinutes,
    timeoutMs: (initialEndpoint && initialEndpoint.timeoutMs) || defaults.timeoutMs,
  });
  const [fieldErrors, setFieldErrors] = useState({});
  const [formError, setFormError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (event) => {
    event.preventDefault();
    setFormError('');

    const errors = validate(values);
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) {
      return;
    }

    setSubmitting(true);
    try {
      await onSubmit({
        name: values.name.trim(),
        url: values.url.trim(),
        method: values.method,
        intervalMinutes: values.intervalMinutes,
        timeoutMs: values.timeoutMs,
      });
    } catch (err) {
      const mapped = serverFieldErrors(err);
      if (Object.keys(mapped).length > 0) {
        setFieldErrors((prev) => ({ ...prev, ...mapped }));
      } else {
        setFormError(err && err.message ? err.message : 'Could not save endpoint. Please try again.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const isEdit = Boolean(initialEndpoint && initialEndpoint.id);

  return (
    <form className="endpoint-form" onSubmit={handleSubmit} noValidate>
      <h2 className="endpoint-form-title">{isEdit ? 'Edit endpoint' : 'Add endpoint'}</h2>

      <FormError message={formError} />

      <TextField
        label="Monitor name"
        name="name"
        autoComplete="off"
        placeholder="API Sentinel backend"
        value={values.name}
        onChange={(e) => {
          setValues({ ...values, name: e.target.value });
          if (fieldErrors.name) setFieldErrors({ ...fieldErrors, name: '' });
        }}
        error={fieldErrors.name || ''}
        required
        disabled={submitting}
      />

      <TextField
        label="API URL"
        name="url"
        type="url"
        inputMode="url"
        autoComplete="off"
        placeholder="https://api.example.com/health"
        value={values.url}
        onChange={(e) => {
          setValues({ ...values, url: e.target.value });
          if (fieldErrors.url) setFieldErrors({ ...fieldErrors, url: '' });
        }}
        error={fieldErrors.url || ''}
        required
        disabled={submitting}
      />

      <div className="field">
        <label className="field-label">HTTP method</label>
        <select
          className="field-select"
          value={values.method}
          onChange={(e) => setValues({ ...values, method: e.target.value })}
          disabled={submitting}
        >
          {METHOD_CHOICES.map((m) => (
            <option key={m} value={m}>
              {m}
            </option>
          ))}
        </select>
      </div>

      <div className="field">
        <label className="field-label">Check interval</label>
        <select
          className="field-select"
          value={values.intervalMinutes}
          onChange={(e) =>
            setValues({ ...values, intervalMinutes: Number(e.target.value) })
          }
          disabled={submitting}
        >
          {INTERVAL_CHOICES.map((m) => (
            <option key={m} value={m}>
              Every {choiceLabel(m)} minute{m !== 1 ? 's' : ''}
            </option>
          ))}
        </select>
      </div>

      <div className="field">
        <label className="field-label">Request timeout</label>
        <select
          className="field-select"
          value={values.timeoutMs}
          onChange={(e) =>
            setValues({ ...values, timeoutMs: Number(e.target.value) })
          }
          disabled={submitting}
        >
          {TIMEOUT_CHOICES.map((s) => (
            <option key={s} value={s * 1000}>
              {choiceLabel(s)} second{s !== 1 ? 's' : ''}
            </option>
          ))}
        </select>
      </div>

      <div className="endpoint-form-actions">
        <button type="button" className="submit-button ghost" onClick={onCancel} disabled={submitting}>
          Cancel
        </button>
        <SubmitButton loading={submitting} disabled={submitting}>
          {submitting ? 'Saving…' : isEdit ? 'Save changes' : 'Add endpoint'}
        </SubmitButton>
      </div>
    </form>
  );
}
