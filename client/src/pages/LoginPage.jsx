// Login page.
// - Client validation on blur/submit; server errors shown inline (field
//   errors) and as a banner (credentials/network).
// - On success the AuthContext stores the safe user; we then navigate to
//   the originally intended destination (state.from set by ProtectedRoute)
//   or the dashboard. PublicOnlyRoute already redirected signed-in users
//   away from here, so this page only renders when signed out.
// - `authError` from the context (e.g. backend unreachable during session
//   restore) is shown above the form.

import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import AuthLayout from '../components/AuthLayout';
import FormError from '../components/FormError';
import PasswordField from '../components/PasswordField';
import SubmitButton from '../components/SubmitButton';
import TextField from '../components/TextField';
import { useAuth } from '../context/AuthContext';
import { serverFieldErrors, validateEmail, validateLoginPassword } from '../utils/validation';

const resolvePostLoginDestination = (from) => {
  const pathname = from && typeof from.pathname === 'string' ? from.pathname : null;
  if (!pathname || pathname === '/login' || pathname === '/register') {
    return '/';
  }
  if (from.search) return `${pathname}${from.search}`;
  return pathname;
};

export default function LoginPage() {
  const { login, authError } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fieldErrors, setFieldErrors] = useState({});
  const [formError, setFormError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const destination = resolvePostLoginDestination(location.state && location.state.from);

  const handleEmailBlur = () => {
    setFieldErrors((prev) => ({ ...prev, email: validateEmail(email) }));
  };

  const handlePasswordBlur = () => {
    setFieldErrors((prev) => ({ ...prev, password: validateLoginPassword(password) }));
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    setFormError('');

    const errors = {
      email: validateEmail(email),
      password: validateLoginPassword(password),
    };
    setFieldErrors(errors);
    if (errors.email || errors.password) {
      return;
    }

    setSubmitting(true);
    try {
      await login({ email: email.trim(), password });
      navigate(destination, { replace: true });
    } catch (err) {
      const mapped = serverFieldErrors(err);
      if (Object.keys(mapped).length > 0) {
        setFieldErrors((prev) => ({ ...prev, ...mapped }));
      }
      setFormError(err && err.message ? err.message : 'Login failed. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthLayout
      title="Welcome back"
      subtitle="Sign in to monitor the health of your APIs."
      footer={
        <p>
          Don&apos;t have an account? <Link to="/register">Create one</Link>
        </p>
      }
    >
      <FormError message={formError || (submitting ? '' : authError)} />

      <form className="auth-form" onSubmit={handleSubmit} noValidate>
        <TextField
          label="Email"
          name="email"
          type="email"
          inputMode="email"
          autoComplete="email"
          placeholder="you@example.com"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          onBlur={handleEmailBlur}
          error={fieldErrors.email || ''}
          required
          disabled={submitting}
        />

        <PasswordField
          label="Password"
          name="password"
          autoComplete="current-password"
          placeholder="Enter your password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          onBlur={handlePasswordBlur}
          error={fieldErrors.password || ''}
          required
          disabled={submitting}
        />

        <SubmitButton loading={submitting}>
          {submitting ? 'Signing in…' : 'Sign in'}
        </SubmitButton>
      </form>
    </AuthLayout>
  );
}
