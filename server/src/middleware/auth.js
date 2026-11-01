/**
 * DebateCo - Firebase Auth Middleware
 *
 * Verifies Firebase ID tokens on every protected route.
 * The local-dev mock user exists ONLY when Firebase credentials are absent AND
 * NODE_ENV is not "production". A missing/blank Authorization header is never
 * treated as authenticated when real auth is configured.
 */
const { getAuth, isRunningInMockMode } = require('../config/firebase');

const MOCK_USER = Object.freeze({
  uid: 'user_moderator_alex',
  email: 'alex.morgan@debateco.ai',
  name: 'Alex Morgan',
  picture: null,
});

async function requireAuth(req, res, next) {
  let mock;
  try {
    mock = isRunningInMockMode();
  } catch (err) {
    console.error(`[AUTH] ${err.message}`);
    return res.status(503).json({ error: 'AUTH_UNAVAILABLE', message: 'Authentication is not configured on this server.' });
  }
  if (mock) {
    if (process.env.NODE_ENV === 'production') {
      return res.status(503).json({ error: 'AUTH_UNAVAILABLE', message: 'Authentication is not configured on this server.' });
    }
    req.user = { ...MOCK_USER };
    return next();
  }

  const authHeader = req.headers.authorization || '';
  if (!authHeader.startsWith('Bearer ') || authHeader.length < 20) {
    return res.status(401).json({
      error: 'UNAUTHORIZED',
      message: 'Missing or invalid Authorization header. Expected: Bearer <Firebase ID token>',
    });
  }

  try {
    const decoded = await getAuth().verifyIdToken(authHeader.slice('Bearer '.length));
    req.user = {
      uid: decoded.uid,
      email: decoded.email,
      name: decoded.name || decoded.email?.split('@')[0],
      picture: decoded.picture || null,
    };
    next();
  } catch (err) {
    const isExpired = err.code === 'auth/id-token-expired';
    return res.status(401).json({
      error: isExpired ? 'TOKEN_EXPIRED' : 'INVALID_TOKEN',
      message: isExpired
        ? 'Firebase ID token has expired. Please refresh and retry.'
        : 'Invalid Firebase ID token.',
    });
  }
}

module.exports = { requireAuth };
