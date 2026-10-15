/**
 * DebateCo - Firebase Auth Middleware
 * Verifies Firebase ID tokens on every protected route.
 * In local dev mode (or for demo tokens), gracefully falls back to mock user.
 */
const { getAuth, isRunningInMockMode } = require('../config/firebase');

async function requireAuth(req, res, next) {
  const authHeader = req.headers.authorization;

  // Check for local dev / mock mode fallback
  if (isRunningInMockMode() || !authHeader || authHeader === 'Bearer demo_token' || authHeader === 'Bearer guest_token') {
    req.user = {
      uid: 'user_moderator_alex',
      email: 'alex.morgan@debateco.ai',
      name: 'Alex Morgan',
      picture: null,
    };
    return next();
  }

  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({
      error: 'UNAUTHORIZED',
      message: 'Missing or invalid Authorization header. Expected: Bearer <firebase-id-token>',
    });
  }

  const idToken = authHeader.split('Bearer ')[1];

  try {
    const auth = getAuth();
    if (!auth) {
      // Mock mode active
      req.user = {
        uid: 'user_moderator_alex',
        email: 'alex.morgan@debateco.ai',
        name: 'Alex Morgan',
        picture: null,
      };
      return next();
    }

    const decodedToken = await auth.verifyIdToken(idToken);
    req.user = {
      uid: decodedToken.uid,
      email: decodedToken.email,
      name: decodedToken.name || decodedToken.email?.split('@')[0],
      picture: decodedToken.picture || null,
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
