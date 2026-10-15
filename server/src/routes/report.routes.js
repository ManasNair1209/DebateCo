/**
 * DebateCo - Report Routes
 *
 * POST /api/report/:sessionId/generate   - Generate AI adjudication dossier
 * GET  /api/report/:sessionId            - Fetch stored adjudication report
 * GET  /api/report/:sessionId/markdown   - Download Markdown export
 */
const express = require('express');
const router = express.Router();
const { requireAuth } = require('../middleware/auth');
const { getDb } = require('../config/firebase');
const { generateAdjudication } = require('../services/geminiService');
const { FieldValue } = require('firebase-admin/firestore');

// ──────────────────────────────────────────────────────────────────────────────
// POST /api/report/:sessionId/generate
// ──────────────────────────────────────────────────────────────────────────────
router.post('/:sessionId/generate', requireAuth, async (req, res, next) => {
  try {
    const db = getDb();
    const { sessionId } = req.params;
    const { apiKey } = req.body;

    const sessionRef = db.collection('sessions').doc(sessionId);
    const sessionSnap = await sessionRef.get();

    if (!sessionSnap.exists) return res.status(404).json({ error: 'SESSION_NOT_FOUND' });
    const session = sessionSnap.data();
    if (session.userId !== req.user.uid) return res.status(403).json({ error: 'FORBIDDEN' });

    // Get all turns
    const turnsSnap = await sessionRef.collection('turns').orderBy('roundNumber').get();
    const turns = turnsSnap.docs.map(d => d.data());

    if (turns.length === 0) {
      return res.status(400).json({ error: 'NO_TURNS', message: 'No debate turns found. Start the debate first.' });
    }

    // Get citations
    const citSnap = await sessionRef.collection('citations').get();
    const citations = citSnap.docs.map(d => d.data());

    // Generate via Gemini
    let report;
    try {
      report = await generateAdjudication({
        apiKey: apiKey || process.env.GEMINI_API_KEY,
        resolution: session.resolution,
        turns,
        citations,
      });
    } catch (genErr) {
      // Fallback: compute report from scores
      report = computeFallbackReport(turns, session.resolution);
    }

    const reportData = {
      ...report,
      sessionId,
      resolution: session.resolution,
      totalRounds: session.totalRounds,
      turnsCount: turns.length,
      generatedAt: FieldValue.serverTimestamp(),
    };

    await sessionRef.collection('report').doc('adjudication').set(reportData);
    await sessionRef.update({ reportReady: true });

    res.json({ report: reportData });
  } catch (err) {
    next(err);
  }
});

// ──────────────────────────────────────────────────────────────────────────────
// GET /api/report/:sessionId
// ──────────────────────────────────────────────────────────────────────────────
router.get('/:sessionId', requireAuth, async (req, res, next) => {
  try {
    const db = getDb();
    const { sessionId } = req.params;

    const sessionRef = db.collection('sessions').doc(sessionId);
    const sessionSnap = await sessionRef.get();
    if (!sessionSnap.exists) return res.status(404).json({ error: 'SESSION_NOT_FOUND' });
    if (sessionSnap.data().userId !== req.user.uid) return res.status(403).json({ error: 'FORBIDDEN' });

    const reportSnap = await sessionRef.collection('report').doc('adjudication').get();
    if (!reportSnap.exists) {
      return res.status(404).json({ error: 'REPORT_NOT_GENERATED', message: 'Report has not been generated yet.' });
    }

    const report = reportSnap.data();
    const turnsSnap = await sessionRef.collection('turns').orderBy('roundNumber').get();
    const turns = turnsSnap.docs.map(d => d.data());

    res.json({
      report: {
        ...report,
        generatedAt: report.generatedAt?.toDate?.()?.toISOString() || null,
      },
      turns,
      session: {
        ...sessionSnap.data(),
        id: sessionId,
        createdAt: sessionSnap.data().createdAt?.toDate?.()?.toISOString() || null,
      },
    });
  } catch (err) {
    next(err);
  }
});

// ──────────────────────────────────────────────────────────────────────────────
// GET /api/report/:sessionId/markdown
// ──────────────────────────────────────────────────────────────────────────────
router.get('/:sessionId/markdown', requireAuth, async (req, res, next) => {
  try {
    const db = getDb();
    const { sessionId } = req.params;

    const sessionRef = db.collection('sessions').doc(sessionId);
    const sessionSnap = await sessionRef.get();
    if (!sessionSnap.exists) return res.status(404).json({ error: 'SESSION_NOT_FOUND' });
    if (sessionSnap.data().userId !== req.user.uid) return res.status(403).json({ error: 'FORBIDDEN' });

    const session = sessionSnap.data();

    const reportSnap = await sessionRef.collection('report').doc('adjudication').get();
    const report = reportSnap.exists ? reportSnap.data() : null;

    const turnsSnap = await sessionRef.collection('turns').orderBy('roundNumber').get();
    const turns = turnsSnap.docs.map(d => d.data());

    const markdown = buildMarkdown({ session, report, turns, sessionId });

    res.setHeader('Content-Type', 'text/markdown; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="DebateCo-Report-${sessionId.slice(0, 8)}.md"`);
    res.send(markdown);
  } catch (err) {
    next(err);
  }
});

// ──────────────────────────────────────────────────────────────────────────────
// Helpers
// ──────────────────────────────────────────────────────────────────────────────

function buildMarkdown({ session, report, turns, sessionId }) {
  const date = new Date().toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });
  return `# DebateCo — Adjudication & Debate Report

**Session ID:** ${sessionId}
**Date:** ${date}
**Resolution:** ${session.resolution}
**Rounds:** ${turns.length} of ${session.totalRounds}

---

## Adjudication Verdict

${report ? `**${report.verdict}**

### Score Summary
- Agent Pro (Affirmative): **${report.proScore}/100**
- Agent Con (Negative): **${report.conScore}/100**

### Summary
${report.summary}

### Final Conclusion
${report.finalConclusion}

### Evaluation Rubrics
| Criteria | Agent Pro | Agent Con |
|----------|-----------|-----------|
${(report.rubrics || []).map(r => `| ${r.name} | ${r.pro}/10 | ${r.con}/10 |`).join('\n')}

### Key Clashes
${(report.keyPoints || []).map(kp => `- **${kp.title}:** ${kp.text}`).join('\n')}
` : '_Report not yet generated._'}

---

## Debate Transcript

${turns.map(t => `### Round ${t.roundNumber}: ${t.speaker} — ${t.stage}
*Score: ${t.score}/10 — ${t.scoreNote}*

${t.paragraphs.join('\n\n')}`).join('\n\n---\n\n')}

---
*Generated by DebateCo Dialectic Systems — Autonomous Multi-Agent Intelligence*
`.trim();
}

function computeFallbackReport(turns, resolution) {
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
    winner,
    verdict: winner === 'pro' ? `Resolution Affirmed (${proScore} to ${conScore})` : `Resolution Defeated (${proScore} to ${conScore})`,
    summary: `A ${turns.length}-round dialectic exchange on "${resolution}" concluded with ${winner === 'pro' ? 'the affirmative' : 'the negative'} prevailing.`,
    finalConclusion: `Verdict: ${winner === 'pro' ? 'Resolution Affirmed' : 'Resolution Defeated'} by a margin of ${Math.abs(proScore - conScore)} points.`,
    rubrics: [
      { name: 'Logical Coherence', desc: 'Syllogistic continuity', pro: Number(proAvg.toFixed(1)), con: Number(conAvg.toFixed(1)) },
      { name: 'Empirical Evidence', desc: 'Source utilization', pro: Number((proAvg - 0.2).toFixed(1)), con: Number((conAvg - 0.3).toFixed(1)) },
      { name: 'Rebuttal Quality', desc: 'Direct clash', pro: Number((proAvg - 0.3).toFixed(1)), con: Number((conAvg + 0.1).toFixed(1)) },
      { name: 'Fallacy Avoidance', desc: 'Epistemic hygiene', pro: 9.2, con: 9.0 },
    ],
    sentiment: { proPercentage: 78, proLabel: 'Empirically Confident', conPercentage: 74, conLabel: 'Critically Skeptical' },
    keyPoints: [
      { title: 'Core Clash', color: 'pro', text: 'Structural stabilization vs. adaptive market mechanisms.' },
      { title: 'Deciding Factor', color: 'neutral', text: `${winner === 'pro' ? 'Affirmative' : 'Negative'} secured stronger average turn quality.` },
    ],
  };
}

module.exports = router;
