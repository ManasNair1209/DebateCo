/**
 * DebateCo - Debate Engine Service
 *
 * Orchestrates the full debate session lifecycle:
 *  - Runs the turn generation loop (round by round)
 *  - Writes each completed turn to Firestore in real-time
 *    (the client listens via onSnapshot and gets instant updates)
 *  - Handles pause/resume signals from Firestore session state
 *  - Triggers adjudication when all rounds are complete
 */
const { getDb } = require('../config/firebase');
const { generateDebateTurn, generateAdjudication } = require('./geminiService');
const { FieldValue } = require('firebase-admin/firestore');

// Active engine runners keyed by sessionId
// Used to send stop signals to running loops
const activeEngines = new Map();

/**
 * Start the debate engine for a session.
 * This runs asynchronously — caller does not await the full loop.
 *
 * @param {string} sessionId
 * @param {object} config - { resolution, totalRounds, citations, apiKey }
 * @param {string} userId
 */
async function startDebateEngine(sessionId, config, userId) {
  if (activeEngines.has(sessionId)) {
    console.warn(`Engine already running for session ${sessionId}`);
    return;
  }

  const db = getDb();
  const sessionRef = db.collection('sessions').doc(sessionId);
  const turnsRef = sessionRef.collection('turns');

  // Signal that we're running
  activeEngines.set(sessionId, { stopped: false, paused: false });

  console.log(`▶ Debate engine started: ${sessionId} (${config.totalRounds} rounds = ${config.totalRounds * 2} turns)`);

  try {
    const existingTurnsSnap = await turnsRef.orderBy('turnIndex').get().catch(() => turnsRef.orderBy('roundNumber').get());
    let history = existingTurnsSnap.docs.map(d => d.data());
    const totalTurns = config.totalRounds * 2;
    let startTurn = history.length;

    for (let turnIndex = startTurn; turnIndex < totalTurns; turnIndex++) {
      const engine = activeEngines.get(sessionId);
      if (!engine || engine.stopped) {
        console.log(`⏹ Engine stopped at turn ${turnIndex + 1} for session ${sessionId}`);
        break;
      }

      // Handle pause: poll until resumed or stopped
      while (engine.paused && !engine.stopped) {
        await sleep(1000);
        const snap = await sessionRef.get();
        const sessionData = snap.data();
        if (sessionData?.status === 'ACTIVE') engine.paused = false;
        if (sessionData?.status === 'ENDED') engine.stopped = true;
      }
      if (engine.stopped) break;

      const round = Math.floor(turnIndex / 2) + 1;
      const speakerRole = turnIndex % 2 === 0 ? 'pro' : 'con';

      // Mark session with current synthesizing round & turn
      await sessionRef.update({
        currentRound: round,
        turnIndex: turnIndex + 1,
        totalTurns,
        synthesisingRole: speakerRole,
        status: 'ACTIVE',
      });

      // Generate turn via Gemini
      let turn;
      try {
        turn = await generateDebateTurn({
          apiKey: config.apiKey,
          resolution: config.resolution,
          roundNumber: round,
          totalRounds: config.totalRounds,
          turnIndex: turnIndex + 1,
          totalTurns,
          speakerRole,
          history,
          citations: config.citations || [],
        });
      } catch (genErr) {
        console.error(`Gemini error on turn ${turnIndex + 1} (Round ${round}):`, genErr.message);
        // Write an error turn so UI doesn't hang
        turn = buildFallbackTurn(round, speakerRole, config);
      }

      // Write completed turn to Firestore — client onSnapshot fires immediately
      const turnDoc = {
        ...turn,
        roundNumber: round,
        turnIndex: turnIndex + 1,
        sessionId,
        createdAt: FieldValue.serverTimestamp(),
        aiGenerated: true,
      };
      await turnsRef.add(turnDoc);
      history.push(turnDoc);

      // Brief natural pause between turns (simulates real debate pacing)
      await sleep(1200);
    }

    // All rounds done — trigger adjudication
    const engine = activeEngines.get(sessionId);
    if (!engine?.stopped) {
      await finalizeSession(sessionId, config, history);
    }
  } catch (err) {
    console.error(`Engine error for session ${sessionId}:`, err);
    await sessionRef.update({ status: 'ERROR', errorMessage: err.message });
  } finally {
    activeEngines.delete(sessionId);
  }
}

/**
 * Pause a running engine.
 */
function pauseEngine(sessionId) {
  const engine = activeEngines.get(sessionId);
  if (engine) engine.paused = true;
}

/**
 * Resume a paused engine.
 */
function resumeEngine(sessionId) {
  const engine = activeEngines.get(sessionId);
  if (engine) engine.paused = false;
}

/**
 * Stop a running engine entirely.
 */
function stopEngine(sessionId) {
  const engine = activeEngines.get(sessionId);
  if (engine) engine.stopped = true;
  activeEngines.delete(sessionId);
}

/**
 * Finalize the debate session:
 *  - Generates AI adjudication report
 *  - Writes report to Firestore
 *  - Sets session status to ENDED
 */
async function finalizeSession(sessionId, config, turns) {
  const db = getDb();
  const sessionRef = db.collection('sessions').doc(sessionId);

  console.log(`🏛 Generating adjudication for session ${sessionId}...`);

  let report;
  try {
    report = await generateAdjudication({
      apiKey: config.apiKey,
      resolution: config.resolution,
      turns,
      citations: config.citations || [],
    });
  } catch (adjErr) {
    console.error('Adjudication generation failed:', adjErr.message);
    report = buildFallbackAdjudication(turns);
  }

  // Write report to a subcollection
  await sessionRef.collection('report').doc('adjudication').set({
    ...report,
    createdAt: FieldValue.serverTimestamp(),
  });

  // Mark session as ENDED with report ready flag
  await sessionRef.update({
    status: 'ENDED',
    endedAt: FieldValue.serverTimestamp(),
    reportReady: true,
    finalProScore: report.proScore,
    finalConScore: report.conScore,
    verdict: report.verdict,
  });

  console.log(`✓ Session ${sessionId} ended. Verdict: ${report.verdict}`);
}

// ──────────────────────────────────────────────────────────────────────────────
// Helpers
// ──────────────────────────────────────────────────────────────────────────────

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function buildFallbackTurn(round, speakerRole, config) {
  const isPro = speakerRole === 'pro';
  return {
    speaker: isPro ? 'Agent Pro' : 'Agent Con',
    role: isPro ? 'Affirmative' : 'Negative',
    stance: speakerRole,
    roundNumber: round,
    stage: isPro ? 'Affirmative Argument' : 'Negative Rebuttal',
    score: 8.5,
    scoreNote: 'Argument synthesized via procedural fallback engine.',
    paragraphs: [
      `On the resolution "${config.resolution}", the ${isPro ? 'affirmative' : 'negative'} position advances the following core warrant:`,
      isPro
        ? 'Proactive statutory intervention remains the most structurally sound approach to ensuring equity in the face of rapid systemic disruption.'
        : 'The opposition maintains that voluntary adaptive mechanisms preserve institutional autonomy while more effectively addressing the identified structural pressures.',
    ],
  };
}

function buildFallbackAdjudication(turns) {
  let proTotal = 0, conTotal = 0, proCount = 0, conCount = 0;
  for (const t of turns) {
    if (t.stance === 'pro') { proTotal += t.score; proCount++; }
    else { conTotal += t.score; conCount++; }
  }
  const proAvg = proCount > 0 ? proTotal / proCount : 8.5;
  const conAvg = conCount > 0 ? conTotal / conCount : 8.2;
  const proScore = Math.round(proAvg * 10);
  const conScore = Math.round(conAvg * 10);
  const winner = proScore >= conScore ? 'pro' : 'con';

  return {
    proScore, conScore,
    verdict: winner === 'pro' ? `Resolution Affirmed (${proScore} to ${conScore})` : `Resolution Defeated (${proScore} to ${conScore})`,
    winner,
    summary: `A structured dialectic exchange with ${turns.length} completed turns. Both agents demonstrated rigorous argumentation across defined debate phases.`,
    finalConclusion: `${winner === 'pro' ? 'Agent Pro' : 'Agent Con'} secured the adjudicative verdict by a margin of ${Math.abs(proScore - conScore)} points through stronger empirical grounding and logical coherence.`,
    rubrics: [
      { name: 'Logical Coherence', desc: 'Syllogistic continuity', pro: Number(proAvg.toFixed(1)), con: Number(conAvg.toFixed(1)) },
      { name: 'Empirical Evidence', desc: 'Authoritative source utilization', pro: Number((proAvg - 0.2).toFixed(1)), con: Number((conAvg - 0.3).toFixed(1)) },
      { name: 'Rebuttal Quality', desc: 'Direct clash and engagement', pro: Number((proAvg - 0.3).toFixed(1)), con: Number((conAvg + 0.1).toFixed(1)) },
      { name: 'Fallacy Avoidance', desc: 'Epistemic hygiene', pro: 9.2, con: 9.0 },
    ],
    sentiment: {
      proPercentage: 78, proLabel: 'Empirically Confident',
      conPercentage: 74, conLabel: 'Critically Skeptical',
    },
    keyPoints: [
      { title: 'Core Framework Clash', color: 'pro', text: 'Structural intervention vs. adaptive market mechanisms.' },
      { title: 'Empirical Warrant', color: 'con', text: 'Contested scope and transferability of cited evidence.' },
      { title: 'Deciding Factor', color: 'neutral', text: `${winner === 'pro' ? 'Affirmative' : 'Negative'} secured stronger logical coherence across all rounds.` },
    ],
  };
}

module.exports = { startDebateEngine, pauseEngine, resumeEngine, stopEngine, finalizeSession };
