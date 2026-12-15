// Accessible labelled text input with inline error text.
//
// - htmlFor/id wiring ties the <label> to the input.
// - aria-describedby points at the hint/error node; aria-invalid flags bad
//   input for assistive tech.
// - Error text renders only when `error` is a non-empty string.
import { useId } from 'react';

export default function TextField({
  label,
  name,
  type = 'text',
  value,
  onChange,
  onBlur,
  placeholder = '',
  autoComplete,
  error = '',
  hint = '',
  required = false,
  disabled = false,
  inputMode,
  trailing,
}) {
  const reactId = useId().replace(/:/g, '');
  const inputId = name ? `${name}-${reactId}` : `field-${reactId}`;
  const describedById = `${inputId}-description`;
  const hasDescription = Boolean(error || hint);

  return (
    <div className="field">
      <label className="field-label" htmlFor={inputId}>
        {label}
        {required ? <span className="field-required" aria-hidden="true"> *</span> : null}
      </label>

      <div className="field-control">
        <input
          id={inputId}
          name={name}
          className={`field-input${error ? ' field-input-invalid' : ''}`}
          type={type}
          value={value}
          onChange={onChange}
          onBlur={onBlur}
          placeholder={placeholder}
          autoComplete={autoComplete}
          required={required}
          disabled={disabled}
          inputMode={inputMode}
          aria-invalid={error ? true : undefined}
          aria-describedby={hasDescription ? describedById : undefined}
        />
        {trailing ? <div className="field-trailing">{trailing}</div> : null}
      </div>

      {hasDescription ? (
        <p
          id={describedById}
          className={error ? 'field-error' : 'field-hint'}
          role={error ? 'alert' : undefined}
        >
          {error || hint}
        </p>
      ) : null}
    </div>
  );
}
