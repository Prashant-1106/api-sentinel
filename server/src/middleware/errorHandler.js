// Centralized error handler.
// Controllers pass expected failures here with next(err) (err.status +
// err.message) instead of formatting responses repeatedly.
// Hardening: MongoDB duplicate-key errors are mapped to a generic 409, and
// unexpected 500s never echo internal error messages outside development
// (raw messages can leak query/token internals and act as error oracles).
// eslint-disable-next-line no-unused-vars
const errorHandler = (err, req, res, next) => {
  if (err && err.code === 11000) {
    return res.status(409).json({ success: false, message: 'An account with this email already exists' });
  }

  const status = err.status || 500;

  if (status >= 500) {
    console.error(err);
    const message =
      process.env.NODE_ENV === 'production'
        ? 'Internal Server Error'
        : err.message || 'Internal Server Error';
    return res.status(status).json({ success: false, message });
  }

  return res.status(status).json({ success: false, message: err.message });
};

module.exports = errorHandler;
