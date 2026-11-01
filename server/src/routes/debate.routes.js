/**
 * DebateCo - Debate Routes
 *
 * POST   /api/debate/validate-key          - Test a Gemini API key
 * POST   /api/debate/research              - Live evidence research for a motion
 * GET    /api/debate/history               - Get user's past sessions
 * POST   /api/debate/create                - Create new session (researches evidence)
 * GET    /api/debate/:id                   - Get session details + turns
 * POST   /api/debate/:id/turn              - Generate + persist the next speech (client-paced)
 * POST   /api/debate/:id/turn/stream       - Same, as Server-Sent Events with live drafts
 * POST   /api/debate/:id/start             - Start the autonomous headless engine
 * PATCH  /api/debate/:id/pause             - Pause
 * PATCH  /api/debate/:id/resume            - Resume
 * POST   /api/debate/:id/end               - Force-end the debate
 * POST   /api/debate/:id/poi               - Inject a Point of Information
 * DELETE /api/debate/:id                   - Delete a session
 */
const express = require('express');
const rateLimit = require('express-rate-limit');
const { v4: uuidv4 } = require('uuid');
const { FieldValue } = require('firebase-admin/firestore');
const { requireAuth } = require('../middleware/auth');
const { getDb } = require('../config/firebase');
const { validateApiKey, researchDebateEvidence, getCore } = require('../services/geminiService');
const {
  startDebateEngine, stopEngine, produceNextTurn, isOrphaned,
} = require('../services/debateEngine');

const router = express.Router();

// ──────────────────────────────────────────────────────────────────────────────
// Rate limits (applied after auth so they key on the user, not the proxy IP)
// ──────────────────────────────────────────────────────────────────────────────
const perUser = (windowMs, max, message) => rateLimit({
  windowMs,
  max,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => req.user?.uid || 'anonymous',
  message: { error: 'RATE_LIMIT', message },
});
const aiLimiter = perUser(10 * 60 * 1000, 30, 'Too many AI requests. Please slow down.');
const turnLimiter = perUser(10 * 60 * 1000, 150, 'Too many turn requests. Please slow down.');
const startLimiter = perUser(60 * 60 * 1000, 20, 'Too many debates started. Try again later.');

// ──────────────────────────────────────────────────────────────────────────────
// Helpers
// ──────────────────────────────────────────────────────────────────────────────
const httpError = (status, code, message) => Object.assign(new Error(message), { status, code });

/** Optional per-request Gemini key: validated shape, never persisted or logged. */
function readApiKey(body) {
  const key = body?.apiKey;
  if (key == null || key === '') return null;
  if (typeof key !== 'string' || key.length > 200) throw httpError(400, 'INVALID_API_KEY', 'apiKey must be a string.');
  return key.trim();
}

/** Loads a session and enforces ownership; deleted sessions behave as missing. */
async function loadOwnedSession(req) {
  const ref = getDb().collection('sessions').doc(req.params.id);
  const snap = await ref.get();
  if (!snap.exists || snap.data().deleted) throw httpError(404, 'SESSION_NOT_FOUND', 'Session not found.');
  const session = snap.data();
  if (session.userId !== req.user.uid) throw httpError(403, 'FORBIDDEN', 'You do not own this session.');
  return { ref, session };
}

const iso = (v) => v?.toDate?.()?.toISOString?.() || (typeof v === 'string' ? v : null);

/** Client-supplied citations are never trusted as "grounded"; only server research can earn that. */
async function sanitizeClientCitations(list) {
  const { normalizeCitation } = await getCore();
  return list.slice(0, 8)
    .filter((c) => c && typeof c === 'object' && c.title && c.quote)
    .map((c, i) => {
      const n = normalizeCitation({ ...c, quoteCheck: null, verification: c.verification === 'curated' ? 'curated' : 'unverified' }, i);
      const safeUrl = /^https?:\/\//i.test(n.url) ? n.url.slice(0, 500) : '';
      return {
        ...n,
        id: `ref-${i + 1}`,
        tag: `Ref #${i + 1}`,
        title: n.title.slice(0, 300),
        author: n.author.slice(0, 300),
        source: n.source.slice(0, 300),
        quote: n.quote.slice(0, 600),
        url: safeUrl,
      };
    });
}

// ──────────────────────────────────────────────────────────────────────────────
// Stateless AI helpers
// ──────────────────────────────────────────────────────────────────────────────
router.post('/validate-key', requireAuth, aiLimiter, async (req, res, next) => {
  try {
    const apiKey = readApiKey(req.body);
    if (!apiKey) return res.status(400).json({ error: 'API key required.' });
    res.json(await validateApiKey(apiKey));
  } catch (err) { next(err); }
});

router.post('/research', requireAuth, aiLimiter, async (req, res, next) => {
  try {
    const { resolution } = req.body;
    if (typeof resolution !== 'string' || resolution.trim().length < 10 || resolution.length > 600) {
      return res.status(400).json({ error: 'INVALID_RESOLUTION', message: 'Resolution must be 10-600 characters.' });
    }
    res.json({ citations: await researchDebateEvidence({ apiKey: readApiKey(req.body), resolution: resolution.trim() }) });
  } catch (err) { next(err); }
});

// ──────────────────────────────────────────────────────────────────────────────
// History (must come before /:id)
// ──────────────────────────────────────────────────────────────────────────────
router.get('/history', requireAuth, async (req, res, next) => {
  try {
    const snap = await getDb().collection('sessions')
      .where('userId', '==', req.user.uid)
      .orderBy('createdAt', 'desc')
      .limit(30)
      .get();

    const sessions = snap.docs
      .map((d) => d.data())
      .filter((s) => !s.deleted)
      .map(({ citations, ...s }) => ({ ...s, createdAt: iso(s.createdAt), endedAt: iso(s.endedAt), updatedAt: iso(s.updatedAt), engineHeartbeat: undefined, startedAt: iso(s.startedAt) }));
    res.json({ sessions });
  } catch (err) { next(err); }
});

// ──────────────────────────────────────────────────────────────────────────────
// Create
// ──────────────────────────────────────────────────────────────────────────────
router.post('/create', requireAuth, startLimiter, async (req, res, next) => {
  try {
    const { resolution, totalRounds = 4, citations = [], presetTopicId = null } = req.body;
    const apiKey = readApiKey(req.body);

    if (typeof resolution !== 'string' || resolution.trim().length < 20 || resolution.length > 600) {
      return res.status(400).json({ error: 'INVALID_RESOLUTION', message: 'Resolution must be 20-600 characters.' });
    }

    let finalCitations = Array.isArray(citations) ? await sanitizeClientCitations(citations) : [];
    let researched = finalCitations.length > 0;
    let researchStatus = researched ? 'ok' : 'empty';
    if (finalCitations.length === 0) {
      try {
        finalCitations = await researchDebateEvidence({ apiKey, resolution: resolution.trim() });
        researched = true;
        researchStatus = finalCitations.length ? 'ok' : 'empty';
      } catch (err) {
        researchStatus = 'failed';
        if (err.code === 'INVALID_API_KEY') return res.status(400).json({ error: err.code, message: err.message });
        console.warn('Evidence research on create failed (will retry on first turn):', err.message);
      }
    }

    const db = getDb();
    const sessionId = uuidv4();
    const session = {
      id: sessionId,
      userId: req.user.uid,
      userEmail: req.user.email || null,
      userName: req.user.name || null,
      resolution: resolution.trim(),
      totalRounds: Math.min(12, Math.max(2, Math.round(Number(totalRounds)) || 4)),
      citations: finalCitations,
      evidenceResearched: researched,
      researchAttempts: researched ? 0 : 1,
      presetTopicId: typeof presetTopicId === 'string' ? presetTopicId.slice(0, 64) : null,
      status: 'CONFIGURING',
      currentRound: 0,
      synthesisingRole: null,
      reportReady: false,
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    };
    await db.collection('sessions').doc(sessionId).set(session);

    if (finalCitations.length > 0) {
      const batch = db.batch();
      finalCitations.forEach((c) => batch.set(db.collection('sessions').doc(sessionId).collection('citations').doc(c.id), c));
      await batch.commit();
    }
    await db.collection('users').doc(req.user.uid).set({ totalDebates: FieldValue.increment(1) }, { merge: true });

    res.status(201).json({ sessionId, researchStatus, session: { ...session, createdAt: undefined, updatedAt: undefined } });
  } catch (err) { next(err); }
});

// ──────────────────────────────────────────────────────────────────────────────
// Read
// ──────────────────────────────────────────────────────────────────────────────
router.get('/:id', requireAuth, async (req, res, next) => {
  try {
    const { ref, session } = await loadOwnedSession(req);
    const turnsSnap = await ref.collection('turns').orderBy('turnIndex').get();
    const turns = turnsSnap.docs.map((d) => {
      const { createdAt, ...t } = d.data(); // eslint-disable-line no-unused-vars
      return t;
    });
    res.json({
      session: { ...session, id: ref.id, createdAt: iso(session.createdAt), endedAt: iso(session.endedAt), updatedAt: iso(session.updatedAt), startedAt: iso(session.startedAt), engineHeartbeat: undefined },
      turns,
    });
  } catch (err) { next(err); }
});

// ──────────────────────────────────────────────────────────────────────────────
// Client-paced turn generation
// ──────────────────────────────────────────────────────────────────────────────
router.post('/:id/turn', requireAuth, turnLimiter, async (req, res, next) => {
  try {
    const apiKey = readApiKey(req.body);
    const { session } = await loadOwnedSession(req);
    if (session.status === 'ENDED') throw httpError(409, 'SESSION_ENDED', 'This debate has already ended.');
    res.json(await produceNextTurn({ sessionId: req.params.id, apiKey: apiKey || process.env.GEMINI_API_KEY }));
  } catch (err) { next(err); }
});

// Same pipeline as /turn, delivered as Server-Sent Events so the arena can show the speech
// being written. Events: `draft` ({paragraphs}), `turn` (final result), `error`.
router.post('/:id/turn/stream', requireAuth, turnLimiter, async (req, res) => {
  let streaming = false;
  const send = (event, data) => res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  try {
    const apiKey = readApiKey(req.body);
    const { session } = await loadOwnedSession(req);
    if (session.status === 'ENDED') throw httpError(409, 'SESSION_ENDED', 'This debate has already ended.');

    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform', // no-transform keeps compression from buffering the stream
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    streaming = true;
    send('open', { ok: true });

    let last = 0;
    const result = await produceNextTurn({
      sessionId: req.params.id,
      apiKey: apiKey || process.env.GEMINI_API_KEY,
      onDraft: (paragraphs) => {
        const now = Date.now();
        if (now - last < 60) return; // cap event rate
        last = now;
        send('draft', { paragraphs });
      },
    });
    send('turn', result);
  } catch (err) {
    const status = err.status || 500;
    const payload = { code: err.code || 'INTERNAL_SERVER_ERROR', message: status < 500 || process.env.NODE_ENV !== 'production' ? err.message : 'An unexpected error occurred.', status };
    if (streaming) send('error', payload);
    else res.status(status).json({ error: payload.code, message: payload.message });
  } finally {
    if (streaming) res.end();
  }
});

// ──────────────────────────────────────────────────────────────────────────────
// Autonomous headless engine
// ──────────────────────────────────────────────────────────────────────────────
router.post('/:id/start', requireAuth, startLimiter, async (req, res, next) => {
  try {
    const apiKey = readApiKey(req.body);
    const { ref, session } = await loadOwnedSession(req);
    if (session.status === 'ENDED') throw httpError(409, 'SESSION_ENDED', 'This debate has already ended.');
    if (session.status === 'ACTIVE' && !isOrphaned(session, req.params.id)) {
      throw httpError(409, 'ALREADY_RUNNING', 'This debate is already running.');
    }

    await ref.update({ status: 'ACTIVE', startedAt: session.startedAt || FieldValue.serverTimestamp(), engineHeartbeat: FieldValue.serverTimestamp(), errorMessage: null });

    // Fire and forget: the loop persists every turn to Firestore.
    startDebateEngine(req.params.id, { apiKey: apiKey || process.env.GEMINI_API_KEY })
      .catch((err) => console.error(`Engine crashed for ${req.params.id}:`, err));

    res.json({ success: true, message: 'Debate engine started. Listen to Firestore for live turns.' });
  } catch (err) { next(err); }
});

async function setStatus(req, res, next, status, allowedFrom) {
  try {
    const { ref, session } = await loadOwnedSession(req);
    if (!allowedFrom.includes(session.status)) {
      throw httpError(409, 'INVALID_STATE', `Cannot move a ${session.status} session to ${status}.`);
    }
    await ref.update({ status, updatedAt: FieldValue.serverTimestamp() });
    res.json({ success: true, status });
  } catch (err) { next(err); }
}

router.patch('/:id/pause', requireAuth, (req, res, next) => setStatus(req, res, next, 'PAUSED', ['ACTIVE', 'CONFIGURING']));
router.patch('/:id/resume', requireAuth, (req, res, next) => setStatus(req, res, next, 'ACTIVE', ['PAUSED']));

router.post('/:id/end', requireAuth, async (req, res, next) => {
  try {
    const { ref, session } = await loadOwnedSession(req);
    stopEngine(req.params.id);
    if (session.status !== 'ENDED') {
      await ref.update({ status: 'ENDED', endedAt: FieldValue.serverTimestamp() });
    }
    res.json({ success: true, status: 'ENDED' });
  } catch (err) { next(err); }
});

// ──────────────────────────────────────────────────────────────────────────────
// Moderator Point of Information (consumed by the next generated speech)
// ──────────────────────────────────────────────────────────────────────────────
router.post('/:id/poi', requireAuth, turnLimiter, async (req, res, next) => {
  try {
    const message = typeof req.body?.message === 'string' ? req.body.message.trim() : '';
    if (!message) return res.status(400).json({ error: 'INVALID_POI', message: 'Message required.' });
    if (message.length > 500) return res.status(400).json({ error: 'INVALID_POI', message: 'POI must be 500 characters or fewer.' });

    const { ref, session } = await loadOwnedSession(req);
    if (session.status === 'ENDED') throw httpError(409, 'SESSION_ENDED', 'This debate has already ended.');

    await ref.collection('interventions').add({
      userId: req.user.uid,
      userName: req.user.name || null,
      message,
      roundAt: session.currentRound || 0,
      consumed: false,
      createdAt: FieldValue.serverTimestamp(),
    });
    res.status(201).json({ success: true, message: 'POI queued for the next speech.' });
  } catch (err) { next(err); }
});

// ──────────────────────────────────────────────────────────────────────────────
// Delete (soft)
// ──────────────────────────────────────────────────────────────────────────────
router.delete('/:id', requireAuth, async (req, res, next) => {
  try {
    const { ref } = await loadOwnedSession(req);
    stopEngine(req.params.id);
    await ref.update({ deleted: true, deletedAt: FieldValue.serverTimestamp() });
    await getDb().collection('users').doc(req.user.uid).set({ totalDebates: FieldValue.increment(-1) }, { merge: true });
    res.json({ success: true });
  } catch (err) { next(err); }
});

module.exports = router;
