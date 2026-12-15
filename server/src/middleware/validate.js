// Runs express-validator chains and, on failure, returns one uniform 400
// ({ success: false, errors: [{ field, message }], message }) before the
// controller runs. Only field names and messages are exposed — never the
// submitted values. On success the controller reads sanitized values via
// matchedData(req), so raw req.body objects are never queried with.
const { validationResult } = require('express-validator');

const validate = (chains) => async (req, res, next) => {
  try {
    for (const chain of chains) {
      // eslint-disable-next-line no-await-in-loop
      await chain.run(req);
    }
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({
        success: false,
        message: 'Validation failed',
        errors: errors.array().map((e) => ({ field: e.path, message: e.msg })),
      });
    }
    return next();
  } catch (err) {
    return next(err);
  }
};

module.exports = validate;
