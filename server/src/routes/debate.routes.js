/**
 * DebateCo - Debate Routes
 *
 * POST   /api/debate/validate-key          - Test a Gemini API key
 * POST   /api/debate/create                - Create new session
 * GET    /api/debate/:id                   - Get session details
 * POST   /api/debate/:id/start             - Start the AI debate engine
 * PATCH  /api/debate/:id/pause             - Pause running debate
 * PATCH  /api/debate/:id/resume            - Resume paused debate
 * POST   /api/debate/:id/end               - Force-end the debate
 * POST   /api/debate/:id/poi               - Inject Point of Information
 * GET    /api/debate/history               - Get user's past sessions
 * DELETE /api/debate/:id                   - Delete a session
 */
const express = require('express');
const router = express.Router();
const { requireAuth } = require('../middleware/auth');
const { getDb } = require('../config/firebase');
const { validateApiKey, researchDebateEvidence } = require('../services/geminiService');
const {
  startDebateEngine,
  pauseEngine,
  resumeEngine,
  stopEngine,
} = require('../services/debateEngine');
const { FieldValue } = require('firebase-admin/firestore');
const { v4: uuidv4 } = require('uuid');

// ──────────────────────────────────────────────────────────────────────────────
// POST /api/debate/validate-key
// ──────────────────────────────────────────────────────────────────────────────
router.post('/validate-key', requireAuth, async (req, res, next) => {
  try {
    const { apiKey } = req.body;
    if (!apiKey) return res.status(400).json({ error: 'API key required.' });
    const result = await validateApiKey(apiKey);
    res.json(result);
  } catch (err) {
    next(err);
  }
});

// ──────────────────────────────────────────────────────────────────────────────
// POST /api/debate/research
// Live Internet Evidence Search for a debate motion
// ──────────────────────────────────────────────────────────────────────────────
router.post('/research', requireAuth, async (req, res, next) => {
  try {
    const { resolution, apiKey } = req.body;
    if (!resolution || typeof resolution !== 'string') {
      return res.status(400).json({ error: 'Resolution required.' });
    }
    const citations = await researchDebateEvidence({
      apiKey: apiKey || process.env.GEMINI_API_KEY,
      resolution,
    });
    res.json({ citations });
  } catch (err) {
    next(err);
  }
});

// ──────────────────────────────────────────────────────────────────────────────
// GET /api/debate/history
// (must come before /:id route to avoid conflicts)
// ──────────────────────────────────────────────────────────────────────────────
router.get('/history', requireAuth, async (req, res, next) => {
  try {
    const db = getDb();
    const snap = await db
      .collection('sessions')
      .where('userId', '==', req.user.uid)
      .orderBy('createdAt', 'desc')
      .limit(20)
      .get();

    const sessions = snap.docs.map(d => ({
      id: d.id,
      ...d.data(),
      createdAt: d.data().createdAt?.toDate?.()?.toISOString() || null,
      endedAt: d.data().endedAt?.toDate?.()?.toISOString() || null,
    }));

    res.json({ sessions });
  } catch (err) {
    next(err);
  }
});

// ──────────────────────────────────────────────────────────────────────────────
// POST /api/debate/create
// ──────────────────────────────────────────────────────────────────────────────
router.post('/create', requireAuth, async (req, res, next) => {
  try {
    const {
      resolution,
      totalRounds = 6,
      citations = [],
      presetTopicId = null,
      apiKey = null,
    } = req.body;

    if (!resolution || typeof resolution !== 'string' || resolution.trim().length < 20) {
      return res.status(400).json({
        error: 'INVALID_RESOLUTION',
        message: 'Resolution must be at least 20 characters.',
      });
    }

    let finalCitations = Array.isArray(citations) ? citations : [];
    if (finalCitations.length === 0) {
      try {
        finalCitations = await researchDebateEvidence({
          apiKey: apiKey || process.env.GEMINI_API_KEY,
          resolution,
        });
      } catch (rErr) {
        console.warn('Auto-researching citations on create failed:', rErr.message);
      }
    }

    const db = getDb();
    const sessionId = uuidv4();

    const session = {
      id: sessionId,
      userId: req.user.uid,
      userEmail: req.user.email,
      userName: req.user.name,
      resolution: resolution.trim(),
      totalRounds: Math.min(20, Math.max(2, Number(totalRounds))),
      citations: finalCitations,
      presetTopicId,
      status: 'CONFIGURING',
      currentRound: 0,
      synthesisingRole: null,
      reportReady: false,
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    };

    await db.collection('sessions').doc(sessionId).set(session);

    // Seed citations as subcollection for easy access
    if (finalCitations.length > 0) {
      const batch = db.batch();
      finalCitations.forEach(c => {
        const citRef = db.collection('sessions').doc(sessionId).collection('citations').doc(c.id || uuidv4());
        batch.set(citRef, c);
      });
      await batch.commit();
    }

    // Increment user debate count (using merge: true so new users won't throw NOT_FOUND)
    await db.collection('users').doc(req.user.uid).set({
      totalDebates: FieldValue.increment(1),
    }, { merge: true });

    res.status(201).json({ sessionId, session });
  } catch (err) {
    next(err);
  }
});

// ──────────────────────────────────────────────────────────────────────────────
// GET /api/debate/:id
// ──────────────────────────────────────────────────────────────────────────────
router.get('/:id', requireAuth, async (req, res, next) => {
  try {
    const db = getDb();
    const sessionRef = db.collection('sessions').doc(req.params.id);
    const sessionSnap = await sessionRef.get();

    if (!sessionSnap.exists) {
      return res.status(404).json({ error: 'SESSION_NOT_FOUND' });
    }

    const session = sessionSnap.data();
    if (session.userId !== req.user.uid) {
      return res.status(403).json({ error: 'FORBIDDEN', message: 'You do not own this session.' });
    }

    // Also fetch turns
    const turnsSnap = await sessionRef.collection('turns').orderBy('roundNumber').get();
    const turns = turnsSnap.docs.map(d => d.data());

    res.json({
      session: {
        ...session,
        id: sessionSnap.id,
        createdAt: session.createdAt?.toDate?.()?.toISOString() || null,
      },
      turns,
    });
  } catch (err) {
    next(err);
  }
});

// ──────────────────────────────────────────────────────────────────────────────
// POST /api/debate/:id/start
// Kicks off the async debate engine (does not block — returns immediately)
// ──────────────────────────────────────────────────────────────────────────────
router.post('/:id/start', requireAuth, async (req, res, next) => {
  try {
    const { apiKey } = req.body;
    const db = getDb();
    const sessionRef = db.collection('sessions').doc(req.params.id);
    const sessionSnap = await sessionRef.get();

    if (!sessionSnap.exists) return res.status(404).json({ error: 'SESSION_NOT_FOUND' });
    const session = sessionSnap.data();
    if (session.userId !== req.user.uid) return res.status(403).json({ error: 'FORBIDDEN' });
    if (session.status === 'ACTIVE') return res.status(409).json({ error: 'ALREADY_RUNNING' });
    if (session.status === 'ENDED') return res.status(409).json({ error: 'SESSION_ENDED' });

    // Fetch citations
    const citSnap = await sessionRef.collection('citations').get();
    const citations = citSnap.docs.map(d => d.data());

    await sessionRef.update({ status: 'ACTIVE', startedAt: FieldValue.serverTimestamp() });

    // Fire and forget — engine runs asynchronously, writes to Firestore
    startDebateEngine(
      req.params.id,
      {
        resolution: session.resolution,
        totalRounds: session.totalRounds,
        citations,
        apiKey: apiKey || process.env.GEMINI_API_KEY,
      },
      req.user.uid
    ).catch(err => console.error(`Engine crashed for ${req.params.id}:`, err));

    res.json({ success: true, message: 'Debate engine started. Listen to Firestore for live turns.' });
  } catch (err) {
    next(err);
  }
});

// ──────────────────────────────────────────────────────────────────────────────
// PATCH /api/debate/:id/pause
// ──────────────────────────────────────────────────────────────────────────────
router.patch('/:id/pause', requireAuth, async (req, res, next) => {
  try {
    const db = getDb();
    await db.collection('sessions').doc(req.params.id).update({ status: 'PAUSED' });
    pauseEngine(req.params.id);
    res.json({ success: true, status: 'PAUSED' });
  } catch (err) {
    next(err);
  }
});

// ──────────────────────────────────────────────────────────────────────────────
// PATCH /api/debate/:id/resume
// ──────────────────────────────────────────────────────────────────────────────
router.patch('/:id/resume', requireAuth, async (req, res, next) => {
  try {
    const db = getDb();
    await db.collection('sessions').doc(req.params.id).update({ status: 'ACTIVE' });
    resumeEngine(req.params.id);
    res.json({ success: true, status: 'ACTIVE' });
  } catch (err) {
    next(err);
  }
});

// ──────────────────────────────────────────────────────────────────────────────
// POST /api/debate/:id/end
// ──────────────────────────────────────────────────────────────────────────────
router.post('/:id/end', requireAuth, async (req, res, next) => {
  try {
    const db = getDb();
    stopEngine(req.params.id);
    await db.collection('sessions').doc(req.params.id).update({
      status: 'ENDED',
      endedAt: FieldValue.serverTimestamp(),
    });
    res.json({ success: true, status: 'ENDED' });
  } catch (err) {
    next(err);
  }
});

// ──────────────────────────────────────────────────────────────────────────────
// POST /api/debate/:id/poi
// Inject a Moderator Point of Information mid-debate
// ──────────────────────────────────────────────────────────────────────────────
router.post('/:id/poi', requireAuth, async (req, res, next) => {
  try {
    const { message } = req.body;
    if (!message?.trim()) return res.status(400).json({ error: 'Message required.' });

    const db = getDb();
    const sessionRef = db.collection('sessions').doc(req.params.id);
    const sessionSnap = await sessionRef.get();
    if (!sessionSnap.exists) return res.status(404).json({ error: 'SESSION_NOT_FOUND' });

    const currentRound = sessionSnap.data().currentRound || 0;

    await sessionRef.collection('interventions').add({
      userId: req.user.uid,
      userName: req.user.name,
      message: message.trim(),
      roundAt: currentRound,
      createdAt: FieldValue.serverTimestamp(),
    });

    res.status(201).json({ success: true, message: 'POI injected.' });
  } catch (err) {
    next(err);
  }
});

// ──────────────────────────────────────────────────────────────────────────────
// DELETE /api/debate/:id
// ──────────────────────────────────────────────────────────────────────────────
router.delete('/:id', requireAuth, async (req, res, next) => {
  try {
    const db = getDb();
    const sessionRef = db.collection('sessions').doc(req.params.id);
    const sessionSnap = await sessionRef.get();
    if (!sessionSnap.exists) return res.status(404).json({ error: 'SESSION_NOT_FOUND' });
    if (sessionSnap.data().userId !== req.user.uid) return res.status(403).json({ error: 'FORBIDDEN' });

    stopEngine(req.params.id);
    // Soft delete
    await sessionRef.update({ deleted: true, deletedAt: FieldValue.serverTimestamp() });
    await db.collection('users').doc(req.user.uid).set({
      totalDebates: FieldValue.increment(-1),
    }, { merge: true });

    res.json({ success: true });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
