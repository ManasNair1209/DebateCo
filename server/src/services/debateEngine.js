/**
 * DebateCo - Debate Engine Service
 *
 * One turn pipeline (`produceNextTurn`) serves two drivers:
 *  - the client-paced arena, which calls POST /api/debate/:id/turn per speech
 *  - the autonomous headless loop (`startDebateEngine`) used by POST /:id/start
 *
 * Every turn is persisted to Firestore (so transcripts, history and reports are
 * real), moderator POIs are consumed exactly once, and the debate is finalised
 * through a single idempotent `finalizeSession`.
 */
const { getDb } = require('../config/firebase');
const { FieldValue } = require('firebase-admin/firestore');
const {
  generateDebateTurn, generateAdjudication, researchDebateEvidence,
} = require('./geminiService');

// Headless loops currently running in this process, keyed by sessionId.
const activeEngines = new Map();
// Sessions with a turn being generated right now (prevents double-generation).
const generating = new Set();

const HEARTBEAT_STALE_MS = 90 * 1000;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const clean = (obj) => JSON.parse(JSON.stringify(obj)); // Firestore rejects `undefined`

function toMillis(value) {
  if (!value) return 0;
  if (typeof value.toMillis === 'function') return value.toMillis();
  if (typeof value.toDate === 'function') return value.toDate().getTime();
  return new Date(value).getTime() || 0;
}

// ──────────────────────────────────────────────────────────────────────────────
// Shared helpers
// ──────────────────────────────────────────────────────────────────────────────

async function loadTurns(sessionRef) {
  const snap = await sessionRef.collection('turns').orderBy('turnIndex').get();
  return snap.docs.map((d) => d.data());
}

async function loadCitations(sessionRef) {
  const snap = await sessionRef.collection('citations').get();
  return snap.docs.map((d) => d.data()).sort((a, b) => String(a.id).localeCompare(String(b.id), undefined, { numeric: true }));
}

async function saveCitations(sessionRef, citations) {
  const db = getDb();
  const batch = db.batch();
  citations.forEach((c) => batch.set(sessionRef.collection('citations').doc(c.id), clean(c)));
  await batch.commit();
  await sessionRef.update({ citations: clean(citations), evidenceResearched: true });
}

const MAX_RESEARCH_ATTEMPTS = 2;

/**
 * Researches evidence once per session; safe to call repeatedly. Never fabricates filler.
 * A transient failure is retried on a later turn; after MAX_RESEARCH_ATTEMPTS the session proceeds without sources.
 */
async function ensureCitations(sessionRef, session, apiKey) {
  const existing = await loadCitations(sessionRef);
  if (existing.length > 0 || session.evidenceResearched) return existing;
  try {
    const citations = await researchDebateEvidence({ apiKey, resolution: session.resolution });
    if (citations.length > 0) await saveCitations(sessionRef, citations);
    else await sessionRef.update({ evidenceResearched: true }); // searched successfully, nothing credible found
    return citations;
  } catch (err) {
    if (err.code === 'INVALID_API_KEY') throw err;
    console.warn(`Evidence research unavailable for ${sessionRef.id}: ${err.message}`);
    const attempts = (session.researchAttempts || 0) + 1;
    await sessionRef.update({ researchAttempts: attempts, evidenceResearched: attempts >= MAX_RESEARCH_ATTEMPTS });
    return [];
  }
}

/** Unconsumed moderator POIs (newest last). Marked consumed only after the speech is saved. */
async function pendingInterventions(sessionRef) {
  const snap = await sessionRef.collection('interventions').orderBy('createdAt').get().catch(() => ({ docs: [] }));
  const docs = snap.docs.filter((d) => !d.data().consumed).slice(-3);
  return { docs, text: docs.length ? docs.map((d) => String(d.data().message).slice(0, 300)).join(' | ') : null };
}

// ──────────────────────────────────────────────────────────────────────────────
// The turn pipeline
// ──────────────────────────────────────────────────────────────────────────────

/**
 * Generates and persists the next turn.
 * @returns {{ turn: object|null, done: boolean, turnIndex: number, totalTurns: number }}
 */
async function produceNextTurn({ sessionId, apiKey, onDraft = null }) {
  if (generating.has(sessionId)) {
    throw Object.assign(new Error('A turn is already being generated for this session.'), { status: 409, code: 'TURN_IN_PROGRESS' });
  }
  generating.add(sessionId);
  try {
    const sessionRef = getDb().collection('sessions').doc(sessionId);
    const snap = await sessionRef.get();
    if (!snap.exists || snap.data().deleted) {
      throw Object.assign(new Error('Session not found.'), { status: 404, code: 'SESSION_NOT_FOUND' });
    }
    const session = snap.data();
    const totalTurns = session.totalRounds * 2;
    const history = await loadTurns(sessionRef);

    if (history.length >= totalTurns) return { turn: null, citations: [], done: true, turnIndex: history.length, totalTurns };
    if (session.status === 'ENDED') {
      throw Object.assign(new Error('This debate has already ended.'), { status: 409, code: 'SESSION_ENDED' });
    }

    const citations = await ensureCitations(sessionRef, session, apiKey);
    const index = history.length; // 0-based
    const roundNumber = Math.floor(index / 2) + 1;
    const speakerRole = index % 2 === 0 ? 'pro' : 'con';
    const { docs: poiDocs, text: poi } = await pendingInterventions(sessionRef);

    // Research can take a while: re-check state so a concurrent End/Delete is never reverted,
    // and a concurrent Pause is never overwritten with ACTIVE.
    const fresh = (await sessionRef.get()).data();
    if (!fresh || fresh.deleted) throw Object.assign(new Error('Session not found.'), { status: 404, code: 'SESSION_NOT_FOUND' });
    if (fresh.status === 'ENDED') throw Object.assign(new Error('This debate has already ended.'), { status: 409, code: 'SESSION_ENDED' });
    await sessionRef.update({
      ...(fresh.status === 'PAUSED' ? {} : { status: 'ACTIVE' }),
      currentRound: roundNumber,
      turnIndex: index + 1,
      totalTurns,
      synthesisingRole: speakerRole,
      engineHeartbeat: FieldValue.serverTimestamp(),
    });

    const generated = await generateDebateTurn({
      apiKey,
      resolution: session.resolution,
      roundNumber,
      totalRounds: session.totalRounds,
      speakerRole,
      history,
      citations,
      poi,
      onDraft,
    });

    // clean() strips `undefined`; the server-timestamp sentinel must be added afterwards.
    const turn = { ...clean({ ...generated, roundNumber, turnIndex: index + 1, sessionId }), createdAt: FieldValue.serverTimestamp() };
    // Deterministic doc id makes a retried request idempotent instead of duplicating the speech.
    await sessionRef.collection('turns').doc(`turn-${String(index + 1).padStart(3, '0')}`).set(turn);
    await Promise.all(poiDocs.map((d) => d.ref.update({ consumed: true, consumedAtTurn: index + 1 })));
    await sessionRef.update({ synthesisingRole: null });

    const { createdAt, ...publicTurn } = turn; // eslint-disable-line no-unused-vars
    return { turn: publicTurn, citations, done: index + 1 >= totalTurns, turnIndex: index + 1, totalTurns };
  } finally {
    generating.delete(sessionId);
  }
}

// ──────────────────────────────────────────────────────────────────────────────
// Finalisation
// ──────────────────────────────────────────────────────────────────────────────

/**
 * Generates the adjudication, stores it, and marks the session ENDED.
 * Idempotent: regenerates the report each call but never double-counts.
 */
async function finalizeSession(sessionId, { apiKey } = {}) {
  const sessionRef = getDb().collection('sessions').doc(sessionId);
  const snap = await sessionRef.get();
  if (!snap.exists) throw Object.assign(new Error('Session not found.'), { status: 404, code: 'SESSION_NOT_FOUND' });
  const session = snap.data();

  const turns = await loadTurns(sessionRef);
  if (turns.length === 0) {
    throw Object.assign(new Error('No debate turns found. Start the debate first.'), { status: 400, code: 'NO_TURNS' });
  }
  const citations = await loadCitations(sessionRef);
  const report = await generateAdjudication({ apiKey, resolution: session.resolution, turns, citations });

  const reportDoc = {
    ...clean({
      ...report,
      sessionId,
      resolution: session.resolution,
      totalRounds: session.totalRounds,
      turnsCount: turns.length,
    }),
    generatedAt: FieldValue.serverTimestamp(),
  };
  await sessionRef.collection('report').doc('adjudication').set(reportDoc);
  await sessionRef.update({
    status: 'ENDED',
    endedAt: session.endedAt || FieldValue.serverTimestamp(),
    reportReady: true,
    finalProScore: report.proScore,
    finalConScore: report.conScore,
    winner: report.winner,
    verdict: report.verdict,
  });
  return report;
}

// ──────────────────────────────────────────────────────────────────────────────
// Headless autonomous loop
// ──────────────────────────────────────────────────────────────────────────────

/** True when a session marked ACTIVE has no live engine behind it (e.g. after a restart). */
function isOrphaned(session, sessionId) {
  if (activeEngines.has(sessionId) || generating.has(sessionId)) return false;
  return Date.now() - toMillis(session.engineHeartbeat) > HEARTBEAT_STALE_MS;
}

async function startDebateEngine(sessionId, config) {
  if (activeEngines.has(sessionId)) {
    console.warn(`Engine already running for session ${sessionId}`);
    return;
  }
  const state = { stopped: false };
  activeEngines.set(sessionId, state);
  const sessionRef = getDb().collection('sessions').doc(sessionId);
  console.log(`▶ Debate engine started: ${sessionId}`);

  try {
    // Pacing between speeches so a watching client can read along.
    const paceMs = Number(process.env.ENGINE_PACE_MS ?? 1500);
    for (;;) {
      if (state.stopped) break;
      const status = (await sessionRef.get()).data()?.status;
      if (status === 'ENDED') break;
      if (status === 'PAUSED') { await sleep(1000); continue; }

      const result = await produceNextTurn({ sessionId, apiKey: config.apiKey });
      if (result.done) break;
      await sleep(paceMs);
    }
    if (!state.stopped) await finalizeSession(sessionId, { apiKey: config.apiKey });
  } catch (err) {
    console.error(`Engine error for session ${sessionId}:`, err.message);
    await sessionRef.update({ status: 'ERROR', errorMessage: String(err.message).slice(0, 300) }).catch(() => {});
  } finally {
    activeEngines.delete(sessionId);
  }
}

function stopEngine(sessionId) {
  const engine = activeEngines.get(sessionId);
  if (engine) engine.stopped = true;
}

function stopAllEngines() {
  for (const engine of activeEngines.values()) engine.stopped = true;
}

module.exports = {
  startDebateEngine,
  stopEngine,
  stopAllEngines,
  produceNextTurn,
  finalizeSession,
  isOrphaned,
  ensureCitations,
};
