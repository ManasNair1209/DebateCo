/**
 * Agent quality eval. Runs full debates through the real pipeline and reports
 * measurable quality + quota cost, so prompt/model changes can be judged on numbers.
 *
 *   GEMINI_API_KEY=AIza... npm run eval                 # 2 motions x 2 rounds
 *   GEMINI_API_KEY=AIza... npm run eval -- --rounds 3 --motions 3
 *
 * Quota use per motion ≈ 1 research + 2*rounds speeches (+ repair retries) + 1 judge.
 * Exits non-zero if any quality gate fails, so it can run in CI against a test key.
 */
import * as core from '../src/ai/core.mjs';

const arg = (name, dflt) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? Number(process.argv[i + 1]) : dflt;
};
const ROUNDS = arg('rounds', 2);
const MOTION_COUNT = arg('motions', 2);
const RPM = Number(process.env.GEMINI_RPM ?? 9);

const MOTIONS = [
  'Resolved: Universal Basic Income is essential to mitigate AI-driven economic displacement',
  'Resolved: Cities should ban private cars from downtown cores',
  'Resolved: Remote work should be the default for knowledge jobs',
  'Resolved: Nuclear power should be expanded to meet climate targets',
].slice(0, MOTION_COUNT);

const key = process.env.GEMINI_API_KEY;
if (!key) {
  console.error('Set GEMINI_API_KEY to run the eval.');
  process.exit(2);
}

const stats = { calls: 0, status429: 0, errors: 0 };
const countingFetch = async (url, init) => {
  stats.calls++;
  const res = await fetch(url, init);
  if (res.status === 429) stats.status429++;
  if (!res.ok && res.status !== 429) stats.errors++;
  return res;
};

const client = core.createGeminiClient({
  apiKey: key,
  fetchImpl: countingFetch,
  minIntervalMs: core.intervalForRpm(RPM),
  ...(process.env.GEMINI_API_BASE && { baseUrl: process.env.GEMINI_API_BASE }),
});
const models = core.resolveModels(process.env.GEMINI_MODEL);
const pct = (n, d) => (d ? Math.round((100 * n) / d) : 0);
const avg = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);

const rows = [];
for (const resolution of MOTIONS) {
  const t0 = Date.now();
  const callsBefore = stats.calls;
  let citations = [];
  try {
    citations = await core.researchEvidence({ client, resolution, models });
  } catch (err) {
    console.warn(`research failed: ${err.message}`);
  }

  const turns = [];
  for (let i = 0; i < ROUNDS * 2; i++) {
    const args = { resolution, roundNumber: Math.floor(i / 2) + 1, totalRounds: ROUNDS, speakerRole: i % 2 === 0 ? 'pro' : 'con', history: turns, citations };
    try {
      turns.push(await core.generateTurn({ client, models, ...args }));
    } catch (err) {
      console.warn(`turn ${i + 1} fell back to template: ${err.message}`);
      turns.push(core.synthesizeOfflineTurn(args));
    }
  }

  const adj = await core.adjudicate({ client, models, resolution, turns, citations }).catch(() => core.buildFallbackAdjudication(turns, resolution));
  const ai = turns.filter((t) => t.aiGenerated);
  rows.push({
    resolution,
    seconds: Math.round((Date.now() - t0) / 1000),
    calls: stats.calls - callsBefore,
    sources: citations.length,
    grounded: citations.filter((c) => c.verification === 'grounded').length,
    aiRate: pct(ai.length, turns.length),
    cleanFirstPass: pct(ai.filter((t) => t.attempts === 1 && !t.citationInjected).length, ai.length),
    injected: pct(ai.filter((t) => t.citationInjected).length, ai.length),
    cited: pct(turns.filter((t) => t.citedRefs.length > 0).length, turns.length),
    novelty: Number(avg(turns.map((t) => t.metrics.novelty)).toFixed(2)),
    clash: Number(avg(turns.filter((t) => t.metrics.clash != null).map((t) => t.metrics.clash)).toFixed(2)),
    words: Math.round(avg(turns.map((t) => t.metrics.words))),
    judge: adj.method,
    verdict: adj.verdict,
    margin: Math.abs(adj.proScore - adj.conScore),
  });
}

console.table(rows.map(({ resolution, ...r }) => ({ motion: resolution.slice(10, 48), ...r })));
console.log(`Total calls: ${stats.calls} | 429s: ${stats.status429} | other errors: ${stats.errors} | models: ${models.join(' → ')}`);

const gates = [
  ['AI-generated speeches ≥ 90%', rows.every((r) => r.aiRate >= 90)],
  ['Evidence found for every motion', rows.every((r) => r.sources > 0)],
  ['At least one source search-grounded per motion', rows.every((r) => r.grounded > 0)],
  ['Every speech cites evidence', rows.every((r) => r.cited === 100)],
  ['Injected-citation fallback ≤ 25%', rows.every((r) => r.injected <= 25)],
  ['Average novelty ≥ 0.6', rows.every((r) => r.novelty >= 0.6)],
  ['AI judge produced the verdict', rows.every((r) => r.judge === 'ai')],
  ['Speech length 40–130 words on average', rows.every((r) => r.words >= 40 && r.words <= 130)],
];
for (const [name, ok] of gates) console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}`);
process.exit(gates.every(([, ok]) => ok) ? 0 : 1);
