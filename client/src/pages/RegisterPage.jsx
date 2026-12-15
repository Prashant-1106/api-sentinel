// Registration page.
// - Fields: name, email, password, confirm password — all validated
//   client-side on blur/submit, with server field errors mapped inline.
// - IMPORTANT (Phase 2 scope): the name is collected for display only. The
//   backend account is email + password (see User model / POST
//   /api/auth/register), so `name` is never sent to the API and never
//   persisted — persisting names needs a backend change in a later phase.
// - On success the AuthContext register() stores the safe user (the backend
//   also sets the session cookie) and we navigate to the dashboard.

import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import AuthLayout from '../components/AuthLayout';
import FormError from '../components/FormError';
import PasswordField from '../components/PasswordField';
import SubmitButton from '../components/SubmitButton';
import TextField from '../components/TextField';
import { useAuth } from '../context/AuthContext';
import {
  serverFieldErrors,
  validateConfirmPassword,
  validateEmail,
  validateName,
  validateRegisterPassword,
} from '../utils/validation';

export default function RegisterPage() {
  const { register, authError } = useAuth();
  const navigate = useNavigate();

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [fieldErrors, setFieldErrors] = useState({});
  const [formError, setFormError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const touch = (field, value) => {
    setFieldErrors((prev) => ({ ...prev, [field]: value }));
  };

  const validateAll = () => {
    const errors = {
      name: validateName(name),
      email: validateEmail(email),
      password: validateRegisterPassword(password),
      confirmPassword: validateConfirmPassword(password, confirmPassword),
    };
    setFieldErrors(errors);
    return !errors.name && !errors.email && !errors.password && !errors.confirmPassword;
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    setFormError('');
    if (!validateAll()) {
      return;
    }

    setSubmitting(true);
    try {
      // Deliberately only email + password: the backend account model has
      // no name field in Phase 2 (name above is display-only).
      await register({ email: email.trim(), password });
      navigate('/', { replace: true });
    } catch (err) {
      const mapped = serverFieldErrors(err);
      if (Object.keys(mapped).length > 0) {
        setFieldErrors((prev) => ({ ...prev, ...mapped }));
      }
      setFormError(err && err.message ? err.message : 'Registration failed. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthLayout
      title="Create your account"
      subtitle="Start monitoring your APIs in minutes."
      footer={
        <p>
          Already have an account? <Link to="/login">Sign in</Link>
        </p>
      }
    >
      <FormError message={formError || (submitting ? '' : authError)} />

      <form className="auth-form" onSubmit={handleSubmit} noValidate>
        <TextField
          label="Full name"
          name="name"
          type="text"
          autoComplete="name"
          placeholder="Ada Lovelace"
          value={name}
          onChange={(e) => setName(e.target.value)}
          onBlur={() => touch('name', validateName(name))}
          error={fieldErrors.name || ''}
          required
          disabled={submitting}
        />

        <TextField
          label="Email"
          name="email"
          type="email"
          inputMode="email"
          autoComplete="email"
          placeholder="you@example.com"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          onBlur={() => touch('email', validateEmail(email))}
          error={fieldErrors.email || ''}
          required
          disabled={submitting}
        />

        <PasswordField
          label="Password"
          name="password"
          autoComplete="new-password"
          placeholder="At least 8 characters"
          value={password}
          onChange={(e) => {
            setPassword(e.target.value);
            // Keep the confirmation error honest while typing a new password.
            if (confirmPassword) {
              touch('confirmPassword', validateConfirmPassword(e.target.value, confirmPassword));
            }
          }}
          onBlur={() => touch('password', validateRegisterPassword(password))}
          error={fieldErrors.password || ''}
          required
          disabled={submitting}
        />

        <PasswordField
          label="Confirm password"
          name="confirmPassword"
          autoComplete="new-password"
          placeholder="Re-enter your password"
          value={confirmPassword}
          onChange={(e) => setConfirmPassword(e.target.value)}
          onBlur={() => touch('confirmPassword', validateConfirmPassword(password, confirmPassword))}
          error={fieldErrors.confirmPassword || ''}
          required
          disabled={submitting}
        />

        <SubmitButton loading={submitting}>
          {submitting ? 'Creating account…' : 'Create account'}
        </SubmitButton>
      </form>
    </AuthLayout>
  );
}
