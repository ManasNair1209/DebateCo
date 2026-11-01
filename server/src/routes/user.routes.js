/**
 * DebateCo - User Routes
 *
 * GET  /api/user/profile  - Full profile + stats
 * GET  /api/user/stats    - Debate stats
 * DELETE /api/user/account - Delete account + all data
 */
const express = require('express');
const router = express.Router();
const { requireAuth } = require('../middleware/auth');
const { getDb } = require('../config/firebase');
const { FieldValue } = require('firebase-admin/firestore');

router.get('/profile', requireAuth, async (req, res, next) => {
  try {
    const db = getDb();
    const userSnap = await db.collection('users').doc(req.user.uid).get();
    if (!userSnap.exists) return res.status(404).json({ error: 'USER_NOT_FOUND' });
    const userData = userSnap.data();
    res.json({
      user: {
        ...userData,
        uid: req.user.uid,
        createdAt: userData.createdAt?.toDate?.()?.toISOString() || null,
        lastLogin: userData.lastLogin?.toDate?.()?.toISOString() || null,
      }
    });
  } catch (err) { next(err); }
});

router.get('/stats', requireAuth, async (req, res, next) => {
  try {
    const db = getDb();
    const sessionsSnap = await db.collection('sessions')
      .where('userId', '==', req.user.uid)
      .where('status', '==', 'ENDED')
      .get();

    let proWins = 0, conWins = 0, draws = 0, totalRoundsDebated = 0;
    sessionsSnap.docs.forEach(d => {
      const data = d.data();
      if (data.deleted || !Number.isFinite(data.finalProScore) || !Number.isFinite(data.finalConScore)) return;
      if (data.finalProScore > data.finalConScore) proWins++;
      else if (data.finalProScore < data.finalConScore) conWins++;
      else draws++;
      totalRoundsDebated += (data.currentRound || 0);
    });

    res.json({
      stats: {
        totalDebates: proWins + conWins + draws,
        proWins,
        conWins,
        draws,
        totalRoundsDebated,
      }
    });
  } catch (err) { next(err); }
});

router.delete('/account', requireAuth, async (req, res, next) => {
  try {
    const db = getDb();
    const uid = req.user.uid;

    // Soft-delete all sessions
    const sessionsSnap = await db.collection('sessions').where('userId', '==', uid).get();
    const batch = db.batch();
    sessionsSnap.docs.forEach(d => {
      batch.update(d.ref, { deleted: true, deletedAt: FieldValue.serverTimestamp() });
    });

    // Delete user document
    batch.delete(db.collection('users').doc(uid));
    await batch.commit();

    res.json({ success: true, message: 'Account and all associated data deleted.' });
  } catch (err) { next(err); }
});

module.exports = router;
