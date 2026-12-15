// Password input with a Show/Hide toggle (button, keyboard accessible,
// aria-pressed + aria-controls so its state is announced correctly).
// Composes TextField so validation/error presentation stays identical.
import { useState } from 'react';
import TextField from './TextField';

export default function PasswordField({
  label = 'Password',
  name = 'password',
  value,
  onChange,
  onBlur,
  placeholder = '',
  autoComplete = 'current-password',
  error = '',
  hint = '',
  required = false,
  disabled = false,
}) {
  const [visible, setVisible] = useState(false);

  const toggle = (
    <button
      type="button"
      className="password-toggle"
      onClick={() => setVisible((v) => !v)}
      aria-pressed={visible}
      aria-label={visible ? 'Hide password' : 'Show password'}
      disabled={disabled}
    >
      {visible ? 'Hide' : 'Show'}
    </button>
  );

  return (
    <TextField
      label={label}
      name={name}
      type={visible ? 'text' : 'password'}
      value={value}
      onChange={onChange}
      onBlur={onBlur}
      placeholder={placeholder}
      autoComplete={autoComplete}
      error={error}
      hint={hint}
      required={required}
      disabled={disabled}
      trailing={toggle}
    />
  );
}
