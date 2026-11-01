/**
 * DebateCo - Public Routes (no authentication)
 *
 * GET /api/public/:token  - Read-only replay of a debate its owner chose to share.
 * Only the debate content is exposed: no user id, name or e-mail, and no API keys.
 */
const express = require('express');
const rateLimit = require('express-rate-limit');
const { getDb } = require('../config/firebase');

const router = express.Router();

const publicLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  max: 120,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'RATE_LIMIT', message: 'Too many requests. Please slow down.' },
});

const iso = (v) => v?.toDate?.()?.toISOString?.() || (typeof v === 'string' ? v : null);

router.get('/:token', publicLimiter, async (req, res, next) => {
  try {
    const token = req.params.token;
    if (!/^[A-Za-z0-9_-]{12,64}$/.test(token)) return res.status(404).json({ error: 'NOT_FOUND', message: 'Shared debate not found.' });

    const snap = await getDb().collection('sessions').where('shareToken', '==', token).limit(1).get();
    const doc = snap.docs[0];
    const session = doc?.data();
    if (!doc || !session.shared || session.deleted) {
      return res.status(404).json({ error: 'NOT_FOUND', message: 'Shared debate not found.' });
    }

    const ref = doc.ref;
    const [turnsSnap, citSnap, reportSnap] = await Promise.all([
      ref.collection('turns').orderBy('turnIndex').get(),
      ref.collection('citations').get(),
      ref.collection('report').doc('adjudication').get(),
    ]);
    const report = reportSnap.exists ? reportSnap.data() : null;

    res.set('Cache-Control', 'public, max-age=60');
    res.json({
      resolution: session.resolution,
      totalRounds: session.totalRounds,
      createdAt: iso(session.createdAt),
      turns: turnsSnap.docs.map((d) => { const { createdAt, sessionId, ...t } = d.data(); return t; }), // eslint-disable-line no-unused-vars
      citations: citSnap.docs.map((d) => d.data()).sort((a, b) => String(a.id).localeCompare(String(b.id), undefined, { numeric: true })),
      report: report && { ...report, sessionId: undefined, generatedAt: iso(report.generatedAt) },
    });
  } catch (err) { next(err); }
});

module.exports = router;
