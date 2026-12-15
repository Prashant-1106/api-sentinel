// Centralized error handler.
// Keeps Phase 1 consistent: future controllers pass errors here with
// next(error) instead of formatting responses repeatedly.
// eslint-disable-next-line no-unused-vars
const errorHandler = (err, req, res, next) => {
  console.error(err);
  const status = err.status || 500;
  res.status(status).json({ success: false, message: err.message || 'Internal Server Error' });
};

module.exports = errorHandler;
