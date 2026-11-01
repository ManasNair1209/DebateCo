/**
 * DebateCo - Report Routes
 *
 * POST /api/report/:sessionId/generate   - Generate (or regenerate) the adjudication dossier
 * GET  /api/report/:sessionId            - Fetch stored adjudication report + transcript
 * GET  /api/report/:sessionId/markdown   - Download Markdown export
 */
const crypto = require('crypto');
const express = require('express');
const rateLimit = require('express-rate-limit');
const { requireAuth } = require('../middleware/auth');
const { getDb } = require('../config/firebase');
const { finalizeSession } = require('../services/debateEngine');

const router = express.Router();

const reportLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => req.user?.uid || 'anonymous',
  message: { error: 'RATE_LIMIT', message: 'Too many report requests. Please slow down.' },
});

const iso = (v) => v?.toDate?.()?.toISOString?.() || (typeof v === 'string' ? v : null);

async function loadOwned(req, res) {
  const ref = getDb().collection('sessions').doc(req.params.sessionId);
  const snap = await ref.get();
  if (!snap.exists || snap.data().deleted) { res.status(404).json({ error: 'SESSION_NOT_FOUND' }); return null; }
  if (snap.data().userId !== req.user.uid) { res.status(403).json({ error: 'FORBIDDEN' }); return null; }
  return { ref, session: snap.data() };
}

async function loadTurns(ref) {
  const snap = await ref.collection('turns').orderBy('turnIndex').get();
  return snap.docs.map((d) => { const { createdAt, ...t } = d.data(); return t; }); // eslint-disable-line no-unused-vars
}

async function loadCitations(ref) {
  const snap = await ref.collection('citations').get();
  return snap.docs.map((d) => d.data()).sort((a, b) => String(a.id).localeCompare(String(b.id), undefined, { numeric: true }));
}

// ──────────────────────────────────────────────────────────────────────────────
router.post('/:sessionId/generate', requireAuth, reportLimiter, async (req, res, next) => {
  try {
    const owned = await loadOwned(req, res);
    if (!owned) return;
    const apiKey = typeof req.body?.apiKey === 'string' && req.body.apiKey.length <= 200 ? req.body.apiKey.trim() : null;
    const report = await finalizeSession(req.params.sessionId, { apiKey: apiKey || process.env.GEMINI_API_KEY });
    res.json({ report });
  } catch (err) { next(err); }
});

// ──────────────────────────────────────────────────────────────────────────────
router.get('/:sessionId', requireAuth, async (req, res, next) => {
  try {
    const owned = await loadOwned(req, res);
    if (!owned) return;
    const reportSnap = await owned.ref.collection('report').doc('adjudication').get();
    if (!reportSnap.exists) {
      return res.status(404).json({ error: 'REPORT_NOT_GENERATED', message: 'Report has not been generated yet.' });
    }
    const report = reportSnap.data();
    res.json({
      report: { ...report, generatedAt: iso(report.generatedAt) },
      turns: await loadTurns(owned.ref),
      citations: await loadCitations(owned.ref),
      session: { ...owned.session, id: req.params.sessionId, createdAt: iso(owned.session.createdAt), engineHeartbeat: undefined },
    });
  } catch (err) { next(err); }
});

// ──────────────────────────────────────────────────────────────────────────────
router.get('/:sessionId/markdown', requireAuth, async (req, res, next) => {
  try {
    const owned = await loadOwned(req, res);
    if (!owned) return;
    const reportSnap = await owned.ref.collection('report').doc('adjudication').get();
    const markdown = buildMarkdown({
      session: owned.session,
      report: reportSnap.exists ? reportSnap.data() : null,
      turns: await loadTurns(owned.ref),
      citations: await loadCitations(owned.ref),
      sessionId: req.params.sessionId,
    });
    res.setHeader('Content-Type', 'text/markdown; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="DebateCo-Report-${req.params.sessionId.slice(0, 8)}.md"`);
    res.send(markdown);
  } catch (err) { next(err); }
});

// ──────────────────────────────────────────────────────────────────────────────
// Public share links: an unguessable token exposes a read-only replay (no user data).
router.post('/:sessionId/share', requireAuth, async (req, res, next) => {
  try {
    const owned = await loadOwned(req, res);
    if (!owned) return;
    if (owned.session.status !== 'ENDED') {
      return res.status(409).json({ error: 'NOT_FINISHED', message: 'Finish the debate before sharing it.' });
    }
    const shareToken = owned.session.shareToken || crypto.randomBytes(12).toString('base64url');
    await owned.ref.update({ shared: true, shareToken });
    res.json({ shared: true, shareToken, path: `/r/${shareToken}` });
  } catch (err) { next(err); }
});

router.delete('/:sessionId/share', requireAuth, async (req, res, next) => {
  try {
    const owned = await loadOwned(req, res);
    if (!owned) return;
    await owned.ref.update({ shared: false });
    res.json({ shared: false });
  } catch (err) { next(err); }
});

// ──────────────────────────────────────────────────────────────────────────────
const VERIFICATION_LABEL = {
  grounded: 'Retrieved via Google Search grounding',
  curated: 'Curated reference — verify at source',
  unverified: 'Unverified — check the source before relying on it',
};

function buildMarkdown({ session, report, turns, citations, sessionId }) {
  const date = new Date().toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });
  const verdict = report ? `**${report.verdict}**

- Agent Pro (Affirmative): **${report.proScore}/100**
- Agent Con (Negative): **${report.conScore}/100**
- Method: ${report.method === 'ai' ? `AI adjudicator (${report.modelUsed || 'Gemini'})` : 'Heuristic (metrics only)'}

### Summary
${report.summary}

### Final Conclusion
${report.finalConclusion}

### Evaluation Rubrics
| Criteria | Agent Pro | Agent Con |
|----------|-----------|-----------|
${(report.rubrics || []).map((r) => `| ${r.name} | ${r.pro}/10 | ${r.con}/10 |`).join('\n')}

### Key Clashes
${(report.keyPoints || []).map((kp) => `- **${kp.title}:** ${kp.text}`).join('\n')}` : '_Report not yet generated._';

  const transcript = turns.map((t) => `### Round ${t.roundNumber}: ${t.speaker} — ${t.stage}
*Quality index ${t.score}/10 — ${t.scoreNote}*

${(t.paragraphs || []).join('\n\n')}`).join('\n\n---\n\n');

  const docket = citations.length
    ? citations.map((c) => `- **${c.tag}** ${c.title} — ${c.author}, ${c.source}. *${VERIFICATION_LABEL[c.verification] || VERIFICATION_LABEL.unverified}.*${c.quoteCheck?.status === 'confirmed' ? ' *Quote confirmed on the source page.*' : ''} ${c.url ? `<${c.url}>` : ''}`).join('\n')
    : '_No external evidence was used._';

  return `# DebateCo — Adjudication & Debate Report

**Session ID:** ${sessionId}
**Date:** ${date}
**Resolution:** ${session.resolution}
**Speeches:** ${turns.length} of ${session.totalRounds * 2}

---

## Adjudication Verdict

${verdict}

---

## Evidence Docket

${docket}

---

## Debate Transcript

${transcript}

---
*Generated by DebateCo Dialectic Systems*
`;
}

module.exports = router;
