// Public registration page with Cloudflare Turnstile verification in production.
// Local development and automated tests continue to work without Turnstile keys.

import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import AuthLayout from '../components/AuthLayout';
import FormError from '../components/FormError';
import PasswordField from '../components/PasswordField';
import SubmitButton from '../components/SubmitButton';
import TextField from '../components/TextField';
import TurnstileWidget from '../components/TurnstileWidget';
import { useAuth } from '../context/AuthContext';
import {
  serverFieldErrors,
  validateConfirmPassword,
  validateEmail,
  validateName,
  validateRegisterPassword,
} from '../utils/validation';

const TURNSTILE_SITE_KEY = import.meta.env.VITE_TURNSTILE_SITE_KEY || '';
const TURNSTILE_REQUIRED = import.meta.env.PROD;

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
  const [turnstileToken, setTurnstileToken] = useState('');
  const [turnstileResetKey, setTurnstileResetKey] = useState(0);

  const turnstileConfigured = !TURNSTILE_REQUIRED || Boolean(TURNSTILE_SITE_KEY);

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
    if (!validateAll()) return;

    if (!turnstileConfigured) {
      setFormError('Registration security verification is not configured. Please try again later.');
      return;
    }
    if (TURNSTILE_REQUIRED && !turnstileToken) {
      setFormError('Complete the security check before creating your account.');
      return;
    }

    setSubmitting(true);
    try {
      await register({
        email: email.trim(),
        password,
        turnstileToken: turnstileToken || undefined,
      });
      navigate('/', { replace: true });
    } catch (err) {
      const mapped = serverFieldErrors(err);
      if (Object.keys(mapped).length > 0) {
        setFieldErrors((prev) => ({ ...prev, ...mapped }));
      }
      setFormError(err && err.message ? err.message : 'Registration failed. Please try again.');
      if (TURNSTILE_REQUIRED) {
        setTurnstileToken('');
        setTurnstileResetKey((value) => value + 1);
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleTurnstileError = () => {
    setTurnstileToken('');
    setFormError('The security check could not load. Refresh the page and try again.');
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
      <FormError
        message={
          formError ||
          (!turnstileConfigured
            ? 'Registration security verification is not configured. Please try again later.'
            : submitting ? '' : authError)
        }
      />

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

        {TURNSTILE_REQUIRED && TURNSTILE_SITE_KEY ? (
          <div className="turnstile-section">
            <TurnstileWidget
              siteKey={TURNSTILE_SITE_KEY}
              onToken={setTurnstileToken}
              onError={handleTurnstileError}
              resetKey={turnstileResetKey}
            />
            <p className="field-hint">Complete the security check to create your account.</p>
          </div>
        ) : null}

        <SubmitButton
          loading={submitting}
          disabled={!turnstileConfigured || (TURNSTILE_REQUIRED && !turnstileToken)}
        >
          {submitting ? 'Creating account…' : 'Create account'}
        </SubmitButton>
      </form>
    </AuthLayout>
  );
}
