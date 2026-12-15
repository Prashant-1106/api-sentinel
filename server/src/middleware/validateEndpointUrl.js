// Endpoint URL safety check as an express-validator custom validator.
//
// Factory: createValidateEndpointUrl(lookupFn?) returns an async
// (value, { req }) => true function suitable for body('url').custom(...).
//
//   - Runs parseUrlSafety (scheme/credentials/host/port/shape rules), then,
//     for hostnames only, assertPublicHostname (every DNS answer public).
//   - IP literals never reach DNS. Production wiring MUST use the default
//     parameter (the real lookup); tests inject fakes explicitly. There is
//     deliberately NO environment variable or NODE_ENV keyed skip anywhere.
//   - EVERY safety failure throws the same generic message, so the API
//     cannot be used as an oracle into the server's resolver/network view.
//     The internal reason code + hostname + user id may be logged
//     server-side; the full URL is NEVER logged (it can embed tokens).
//
// On success the custom validator returns true; the separate customSanitizer
// (normalizeEndpointUrl) rewrites req.body.url to the normalized form so
// matchedData — and therefore the stored document — only ever carries the
// canonical URL, never the raw user input.
const { parseUrlSafety, assertPublicHostname } = require('../utils/urlSafety');

const GENERIC_URL_MESSAGE = 'Please provide a valid public http(s) URL.';

const logRejection = (req, reason, hostname) => {
  const userId = req && req.user ? req.user.id : undefined;
  console.warn(
    `endpoint url rejected (reason=${reason}, host=${hostname || 'unknown'}, user=${userId || 'anonymous'})`
  );
};

const createValidateEndpointUrl = (lookupFn) => async (value, { req } = {}) => {
  const parsed = parseUrlSafety(value);
  if (!parsed.ok) {
    logRejection(req, parsed.reason, undefined);
    throw new Error(GENERIC_URL_MESSAGE);
  }

  if (!parsed.isIpLiteral) {
    const dnsResult = await assertPublicHostname(parsed.hostname, lookupFn);
    if (!dnsResult.ok) {
      logRejection(req, dnsResult.reason, parsed.hostname);
      throw new Error(GENERIC_URL_MESSAGE);
    }
  }

  return true;
};

// customSanitizer: replace the submitted URL with its normalized form.
// Runs before the custom validator in the chain; on unparseable/missing
// input it returns the value unchanged so the validator produces the
// (generic) field error instead of crashing here.
const normalizeEndpointUrl = (value) => {
  if (typeof value !== 'string') return value;
  const parsed = parseUrlSafety(value.trim());
  return parsed.ok ? parsed.normalizedUrl : value;
};

module.exports = {
  createValidateEndpointUrl,
  normalizeEndpointUrl,
  GENERIC_URL_MESSAGE,
};
