// Centralized error handler.
// Controllers pass expected failures here with next(err) (err.status +
// err.message) instead of formatting responses repeatedly.
// Hardening:
// - MongoDB duplicate-key errors map to a GENERIC 409 ('Resource already
//   exists'). The auth controller converts its own 11000s into the specific
//   'An account with this email already exists' message before they arrive
//   here, so registration behavior is unchanged; any other unique collision
//   must not reveal which collection/field was involved.
// - Mongoose ValidationError maps to a generic 400 and CastError to a
//   generic 404 — a schema slip (e.g. an enum value slipping past route
//   validation) must never surface as a detailed 500 or a schema oracle.
// - Unexpected 500s never echo internal error messages outside development
//   (raw messages can leak query/token internals and act as error oracles).
// eslint-disable-next-line no-unused-vars
const errorHandler = (err, req, res, next) => {
  if (err && err.code === 11000) {
    return res.status(409).json({ success: false, message: 'Resource already exists' });
  }

  if (err && err.name === 'ValidationError') {
    return res.status(400).json({ success: false, message: 'Validation failed' });
  }

  if (err && err.name === 'CastError') {
    return res.status(404).json({ success: false, message: 'Not found' });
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
