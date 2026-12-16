// Endpoint routes, mounted at /api/endpoints in app.js.
// Order per route: protect (authentication + ownership user) ->
// requireAllowedOrigin (mutations only; CSRF backstop) -> validate(chains)
// -> controller. GETs skip the origin check (safe methods, no state change).
//
// Validation discipline (learned the hard way with express-validator):
// strict TYPE gates run before anything coercive, because validators like
// isInt()/isIn() stringify their input — String([5]) === '5' must never
// pass as a valid interval. Every safety failure on `url` returns the one
// generic message from validateEndpointUrl (no resolver/network oracle).
const express = require('express');
const limiter = require('express-rate-limit');
const rateLimit = limiter.rateLimit || limiter;
const manualCheckLimit = rateLimit({ windowMs: 60000, max: 10, standardHeaders: true, legacyHeaders: false, message: { success: false, message: 'Too many checks. Try again shortly.' } });
const { body, param } = require('express-validator');

const endpointController = require('../controllers/endpointController');
const validate = require('../middleware/validate');
const { protect, requireAllowedOrigin } = require('../middleware/auth');
const { createValidateEndpointUrl, normalizeEndpointUrl } = require('../middleware/validateEndpointUrl');

const router = express.Router();

// Production wiring ALWAYS uses the real DNS lookup. Tests inject fakes by
// mounting their own ephemeral router built from these same chain factories
// — there is no environment-keyed bypass in this file.
const validateEndpointUrl = createValidateEndpointUrl();

// Shared by POST / (create) and PUT /:id (full replace of editable fields).
// Omissions fall back to the Phase 3 defaults via .optional({ values: 'undefined' })
// + .default(...): a field present with the wrong type still fails loudly.
const endpointChains = [
  body('name')
    .isString()
    .withMessage('Name is required')
    .bail()
    .trim()
    .notEmpty()
    .withMessage('Name is required')
    .isLength({ max: 100 })
    .withMessage('Name must be at most 100 characters'),

  body('url')
    .isString()
    .withMessage('URL is required')
    .bail()
    .trim()
    .customSanitizer(normalizeEndpointUrl)
    .custom(validateEndpointUrl),

  body('method')
    .optional({ values: 'undefined' })
    .default('GET')
    .isString()
    .withMessage('Method must be GET or HEAD')
    .bail()
    .isIn(['GET', 'HEAD'])
    .withMessage('Method must be GET or HEAD'),

  body('intervalMinutes')
    .optional({ values: 'undefined' })
    .default(5)
    .custom((value) => typeof value === 'number' && Number.isInteger(value))
    .withMessage('Check interval must be one of 1, 5, 10, 15 minutes')
    .isIn([1, 5, 10, 15])
    .withMessage('Check interval must be one of 1, 5, 10, 15 minutes'),

  body('timeoutMs')
    .optional({ values: 'undefined' })
    .default(10000)
    .custom((value) => typeof value === 'number' && Number.isInteger(value))
    .withMessage('Timeout must be one of 5, 10, 15, 30 seconds')
    .isIn([5000, 10000, 15000, 30000])
    .withMessage('Timeout must be one of 5, 10, 15, 30 seconds'),
];

// Absolute-set toggle: the client sends the desired state, a repeated
// identical request is a no-op rather than a flip back.
const setActiveChains = [
  body('isActive')
    .custom((value) => typeof value === 'boolean')
    .withMessage('isActive must be true or false'),
];

// Validation for GET /:id/checks — lists stored check results.
const checksChain = [
  param('id').isString().withMessage('Endpoint not found'),
];

// Id params: existence/ownership/malformation all collapse to the same
// generic 404 in the controller. The string gate here only keeps matchedData
// clean; findOwnedEndpoint re-checks ObjectId validity before any query.
const idChain = [
  param('id').isString().withMessage('Endpoint not found'),
];

// Manual check: POST /:id/check (mutation, origin checked)
const checkChain = [
  ...idChain,
];

router.post('/', protect, requireAllowedOrigin, validate(endpointChains), endpointController.create);
router.get('/', protect, endpointController.list);
router.get('/:id', protect, validate(idChain), endpointController.getById);
router.put('/:id', protect, requireAllowedOrigin, validate([...idChain, ...endpointChains]), endpointController.update);
router.patch('/:id/active', protect, requireAllowedOrigin, validate([...idChain, ...setActiveChains]), endpointController.setActive);
router.delete('/:id', protect, requireAllowedOrigin, validate(idChain), endpointController.remove);
router.post('/:id/check', protect, requireAllowedOrigin, manualCheckLimit, validate(checkChain), endpointController.check);
router.get('/:id/checks', protect, validate(checksChain), endpointController.listChecks);
router.get('/:id/incidents', protect, validate(idChain), endpointController.listIncidents);

module.exports = router;
