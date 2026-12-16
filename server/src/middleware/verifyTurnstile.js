// Fail-closed Cloudflare Turnstile verification for public registration.
// The public site key is used by the browser; the secret stays on the server.
// Tokens are single-use and short-lived, so every registration is verified
// with Siteverify immediately before the controller creates the account.
const SITEVERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';
const EXPECTED_ACTION = 'register';

const getExpectedHostname = () => {
  const configured = process.env.TURNSTILE_EXPECTED_HOSTNAME;
  if (configured) return configured.trim().toLowerCase();

  const origin = process.env.CLIENT_URL || process.env.RENDER_EXTERNAL_URL;
  try {
    return new URL(origin).hostname.toLowerCase();
  } catch {
    return '';
  }
};

const verifyTurnstileToken = async ({
  token,
  secret = process.env.TURNSTILE_SECRET_KEY,
  expectedHostname = getExpectedHostname(),
  remoteIp,
  fetchImpl = global.fetch,
} = {}) => {
  if (
    !secret ||
    !expectedHostname ||
    typeof token !== 'string' ||
    token.length === 0 ||
    token.length > 2048 ||
    typeof fetchImpl !== 'function'
  ) {
    return false;
  }

  const form = new URLSearchParams({ secret, response: token });
  if (remoteIp) form.set('remoteip', remoteIp);

  const response = await fetchImpl(SITEVERIFY_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: form.toString(),
    signal: AbortSignal.timeout(5000),
  });

  if (!response || !response.ok) {
    throw new Error('Turnstile verification service unavailable');
  }

  const result = await response.json();
  return (
    result?.success === true &&
    typeof result.hostname === 'string' &&
    result.hostname.toLowerCase() === expectedHostname.toLowerCase() &&
    result.action === EXPECTED_ACTION
  );
};

const verifyTurnstile = async (req, res, next) => {
  // Local development and automated tests do not need Cloudflare credentials.
  if (process.env.NODE_ENV !== 'production') return next();

  const secret = process.env.TURNSTILE_SECRET_KEY;
  const expectedHostname = getExpectedHostname();

  // Fail closed: production registration stays unavailable until both keys
  // and the expected public hostname are configured in the hosting service.
  if (!secret || !expectedHostname) {
    return res.status(503).json({
      success: false,
      message: 'Registration verification is temporarily unavailable.',
    });
  }

  const token = req.body && req.body.turnstileToken;
  if (typeof token !== 'string' || token.length === 0 || token.length > 2048) {
    return res.status(403).json({
      success: false,
      message: 'Please complete the security check and try again.',
    });
  }

  try {
    const valid = await verifyTurnstileToken({
      token,
      secret,
      expectedHostname,
      remoteIp: req.ip,
    });

    if (!valid) {
      return res.status(403).json({
        success: false,
        message: 'Security verification failed. Please try again.',
      });
    }

    return next();
  } catch {
    return res.status(503).json({
      success: false,
      message: 'Registration verification is temporarily unavailable.',
    });
  }
};

module.exports = { verifyTurnstile, verifyTurnstileToken, getExpectedHostname };
