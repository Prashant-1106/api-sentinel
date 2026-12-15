// Client-side validation helpers shared by the auth pages.
// These mirror the server rules (valid email; password >= 8 characters and
// <= 72 bytes) so users get instant feedback — but the server remains the
// source of truth, and its errors are still displayed when they occur.
// Validators return an error string, or '' when valid.

export const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const validateEmail = (value) => {
  const email = (value || '').trim();
  if (!email) return 'Email is required.';
  if (!EMAIL_PATTERN.test(email)) return 'Please enter a valid email address.';
  return '';
};

export const validateLoginPassword = (value) => {
  if (!value) return 'Password is required.';
  return '';
};

export const validateRegisterPassword = (value) => {
  if (!value) return 'Password is required.';
  if (value.length < 8) return 'Password must be at least 8 characters.';
  if (new TextEncoder().encode(value).length > 72) return 'Password must be at most 72 bytes.';
  return '';
};

export const validateName = (value) => {
  const name = (value || '').trim();
  if (!name) return 'Name is required.';
  if (name.length < 2) return 'Please enter your full name.';
  return '';
};

export const validateConfirmPassword = (password, confirmPassword) => {
  if (!confirmPassword) return 'Please confirm your password.';
  if (confirmPassword !== password) return 'Passwords do not match.';
  return '';
};

// Maps a server validation error (err.errors: [{ field, message }]) onto a
// { field: message } object for inline display. Returns {} when absent.
export const serverFieldErrors = (err) => {
  if (!err || !Array.isArray(err.errors)) {
    return {};
  }
  return err.errors.reduce((acc, item) => {
    if (item && item.field && item.message) {
      acc[item.field] = item.message;
    }
    return acc;
  }, {});
};
