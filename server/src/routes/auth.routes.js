/**
 * DebateCo - Auth Routes
 * GET /api/auth/me  - Get current user profile (creates user doc if first login)
 * POST /api/auth/logout - Explicit logout signal
 */
const express = require('express');
const router = express.Router();
const { requireAuth } = require('../middleware/auth');
const { getDb } = require('../config/firebase');
const { FieldValue } = require('firebase-admin/firestore');

/**
 * GET /api/auth/me
 * Verifies the Firebase token and upserts user profile in Firestore.
 * Returns the user's profile + stats.
 */
router.get('/me', requireAuth, async (req, res, next) => {
  try {
    const db = getDb();
    const { uid, email, name, picture } = req.user;
    const userRef = db.collection('users').doc(uid);
    const userSnap = await userRef.get();

    if (!userSnap.exists) {
      // First login — create user document
      const newUser = {
        uid,
        email: email || null,
        name: name || email?.split('@')[0] || 'User',
        avatarUrl: picture || null,
        role: 'MODERATOR',
        createdAt: FieldValue.serverTimestamp(),
        lastLogin: FieldValue.serverTimestamp(),
        totalDebates: 0,
        totalCitations: 0,
      };
      await userRef.set(newUser);
      return res.status(201).json({ user: { ...newUser, uid } });
    }

    // Existing user — update lastLogin
    await userRef.update({ lastLogin: FieldValue.serverTimestamp() });
    const userData = userSnap.data();

    res.json({ user: { ...userData, uid } });
  } catch (err) {
    next(err);
  }
});

/**
 * POST /api/auth/logout
 * Signals server-side cleanup if needed (future: invalidate refresh tokens)
 */
router.post('/logout', requireAuth, async (req, res) => {
  // Firebase tokens are stateless; logout is handled client-side via firebase.auth().signOut()
  // This endpoint exists for future server-side session cleanup (e.g., Redis invalidation)
  res.json({ success: true, message: 'Session cleared. Sign out complete.' });
});

/**
 * PATCH /api/auth/profile
 * Update user display name
 */
router.patch('/profile', requireAuth, async (req, res, next) => {
  try {
    const db = getDb();
    const { name } = req.body;
    if (!name || typeof name !== 'string' || name.trim().length < 2) {
      return res.status(400).json({ error: 'INVALID_INPUT', message: 'Name must be at least 2 characters.' });
    }
    await db.collection('users').doc(req.user.uid).update({
      name: name.trim(),
      updatedAt: FieldValue.serverTimestamp(),
    });
    res.json({ success: true, name: name.trim() });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
