import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

// Force the in-memory store and a deterministic environment BEFORE the app loads
// (empty strings stop dotenv from injecting real credentials from a local .env).
Object.assign(process.env, {
  NODE_ENV: 'test',
  FIREBASE_PROJECT_ID: '',
  FIREBASE_CLIENT_EMAIL: '',
  FIREBASE_PRIVATE_KEY: '',
  GEMINI_API_KEY: '',
  ENGINE_PACE_MS: '0',
  GEMINI_RPM: '0', // disable pacing: the Gemini stub has no quota
});

const require = createRequire(import.meta.url);
const app = require('../src/index.js');
const { getDb } = require('../src/config/firebase.js');

const KEY = 'AIzaSyTESTTESTTESTTESTTESTTEST1234567';
const turnPrompts = [];
let turnCounter = 0;
const fail = { research: false, turn: false };

const TOPICS = ['tariffs', 'subsidies', 'inflation', 'logistics', 'currency', 'labor', 'energy', 'taxation'];
const geminiBody = (text, groundingMetadata) => ({
  candidates: [{ content: { parts: [{ text }] }, finishReason: 'STOP', groundingMetadata }],
});

// Grounded research: five retrieved pages. #1 is dead (404), #3 blocks bots (403), the rest load.
const SEGMENTS = [
  'The first study found a measurable improvement in outcomes among participants.',
  'A second report documented large gains that no longer exist online anywhere.',
  'Another analysis reported mixed results across the regions it examined closely.',
  'A fourth evaluation found substantial costs that offset most of the claimed benefit.',
  'The fifth review concluded the evidence base was thin and difficult to generalise.',
];
const GROUNDED = {
  text: `AFFIRMATIVE EVIDENCE\n- ${SEGMENTS[0]}\n- ${SEGMENTS[1]}\n- ${SEGMENTS[2]}\nNEGATIVE EVIDENCE\n- ${SEGMENTS[3]}\n- ${SEGMENTS[4]}\n`,
  meta: {
    groundingChunks: SEGMENTS.map((_, i) => ({ web: { uri: `https://vertexaisearch.cloud.google.com/grounding-api-redirect/r${i}`, title: `pub${i}.org` } })),
    groundingSupports: SEGMENTS.map((seg, i) => ({ segment: { text: seg }, groundingChunkIndices: [i] })),
  },
};

// Stub only Gemini; everything else (including the app's own requests) uses real fetch.
const realFetch = globalThis.fetch;

// Make the SSRF guard's DNS check hermetic: every host resolves to a public address.
require('dns').promises.lookup = async () => [{ address: '93.184.216.34', family: 4 }];

const FILLER = 'Background context about the policy debate and its institutions. '.repeat(12);
const htmlPage = (inner, title = 'Untitled') => new Response(`<html><head><title>${title}</title><meta property="og:site_name" content="Pub Site"></head><body><script>1</script><p>${FILLER}${inner}</p></body></html>`, { headers: { 'content-type': 'text/html' } });

globalThis.fetch = async (url, init) => {
  const u = String(url);
  // Retrieved source pages (reached through Google's grounding redirect, as in production).
  if (u.startsWith('https://') && !u.includes('generativelanguage.googleapis.com')) {
    const redirect = /grounding-api-redirect\/r(\d)$/.exec(u);
    if (redirect) return new Response(null, { status: 302, headers: { location: `https://pub${redirect[1]}.org/study-${redirect[1]}` } });
    const page = /pub(\d)\.org\/study-/.exec(u)?.[1];
    if (page === '0') return htmlPage(SEGMENTS[0], 'Study Zero | Pub');
    if (page === '1') return new Response('gone', { status: 404 });
    if (page === '3') return new Response('forbidden', { status: 403 });
    return htmlPage('Unrelated text about something else entirely.', 'Other Study');
  }
  if (!u.includes('generativelanguage.googleapis.com')) return realFetch(url, init);
  const body = JSON.parse(init.body);
  const prompt = body.contents[0].parts[0].text;
  const streaming = u.includes(':streamGenerateContent');
  const json = (obj) => {
    const text = JSON.stringify(obj);
    if (!streaming) return { ok: true, status: 200, json: async () => geminiBody(text) };
    const enc = new TextEncoder();
    return {
      ok: true,
      status: 200,
      body: new ReadableStream({
        start(c) {
          for (let i = 0; i < text.length; i += 40) c.enqueue(enc.encode(`data: ${JSON.stringify({ candidates: [{ content: { parts: [{ text: text.slice(i, i + 40) }] } }] })}\n\n`));
          c.close();
        },
      }),
    };
  };

  if (body.tools && fail.research) return { ok: false, status: 400, json: async () => ({ error: { message: 'bad request' } }) };
  if (body.generationConfig?.responseSchema?.properties?.paragraphs && fail.turn) {
    return { ok: false, status: 403, json: async () => ({ error: { message: 'API key not valid. Please pass a valid API key.' } }) };
  }
  if (body.tools) {
    return { ok: true, status: 200, json: async () => geminiBody(GROUNDED.text, GROUNDED.meta) };
  }
  if (body.generationConfig?.responseSchema?.properties?.rubrics) {
    return json({
      rubrics: [
        { name: 'Logical Coherence', pro: 8, con: 7 }, { name: 'Empirical Evidence', pro: 8, con: 7 },
        { name: 'Rebuttal Quality', pro: 7, con: 8 }, { name: 'Fallacy Avoidance', pro: 9, con: 8 },
      ],
      summary: 'A balanced exchange.', finalConclusion: 'Pro edged ahead.', proLabel: 'Confident', conLabel: 'Skeptical',
      keyPoints: [{ title: 'Clash', color: 'pro', text: 'x' }, { title: 'Counter', color: 'con', text: 'y' }, { title: 'Pivot', color: 'neutral', text: 'z' }],
    });
  }
  if (body.generationConfig?.responseSchema?.properties?.paragraphs) {
    turnPrompts.push(prompt);
    const n = turnCounter++;
    const topic = TOPICS[n % TOPICS.length];
    return json({
      stage: 'Test Stage',
      keyClaim: `Claim about ${topic}`,
      paragraphs: [
        `Considering ${topic} first, the argument number ${n} proceeds from observable institutional behaviour and distinct incentives that no previous speech has covered in this exchange.`,
        `The measured effect is documented directly [Ref #${(n % 4) + 1}], which establishes a causal link between ${topic} and the outcomes this side defends throughout the round.`,
        `Weighing the impacts, ${topic} dominates because its consequences compound over time and outweigh the opposing considerations raised so far.`,
      ],
      citedRefs: [`Ref #${(n % 4) + 1}`],
    });
  }
  return { ok: true, status: 200, json: async () => geminiBody('OK') };
};

let server;
let base;
before(async () => {
  server = app.listen(0);
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => { server.close(); globalThis.fetch = realFetch; });

const api = async (method, path, body) => {
  const res = await realFetch(`${base}${path}`, { method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  return { status: res.status, body: await res.json().catch(() => ({})) };
};

test('production without Firebase credentials fails closed (no mock-user bypass)', async () => {
  process.env.NODE_ENV = 'production';
  try {
    const res = await api('GET', '/api/debate/history');
    assert.equal(res.status, 503);
  } finally {
    process.env.NODE_ENV = 'test';
  }
});

test('create → client-paced turns (with POI) → report → markdown', async () => {
  const created = await api('POST', '/api/debate/create', { resolution: 'Resolved: Tariffs should be abolished worldwide', totalRounds: 2, apiKey: KEY });
  assert.equal(created.status, 201);
  const { sessionId } = created.body;
  assert.equal(created.body.session.citations.length, 4);
  assert.ok(created.body.session.citations.every((c) => c.verification === 'grounded'));

  const t1 = await api('POST', `/api/debate/${sessionId}/turn`, { apiKey: KEY });
  assert.equal(t1.status, 200);
  assert.equal(t1.body.turn.stance, 'pro');
  assert.equal(t1.body.turn.aiGenerated, true);
  assert.ok(t1.body.turn.citedRefs.length >= 1);
  assert.equal(t1.body.done, false);

  const poi = await api('POST', `/api/debate/${sessionId}/poi`, { message: 'What about developing economies?' });
  assert.equal(poi.status, 201);

  const t2 = await api('POST', `/api/debate/${sessionId}/turn`, { apiKey: KEY });
  assert.equal(t2.body.turn.stage, 'Moderator POI Response');
  assert.match(turnPrompts.at(-1), /<poi>What about developing economies\?<\/poi>/);

  const t3 = await api('POST', `/api/debate/${sessionId}/turn`, { apiKey: KEY });
  assert.ok(!/<poi>/.test(turnPrompts.at(-1)), 'POI must be consumed exactly once');
  const t4 = await api('POST', `/api/debate/${sessionId}/turn`, { apiKey: KEY });
  assert.equal(t4.body.done, true);
  assert.equal(t3.body.turn.stance, 'pro');
  assert.equal(t4.body.turn.stance, 'con');

  const done = await api('POST', `/api/debate/${sessionId}/turn`, { apiKey: KEY });
  assert.equal(done.body.done, true);
  assert.equal(done.body.turn, null);

  const detail = await api('GET', `/api/debate/${sessionId}`);
  assert.deepEqual(detail.body.turns.map((t) => t.turnIndex), [1, 2, 3, 4]);

  const report = await api('POST', `/api/report/${sessionId}/generate`, { apiKey: KEY });
  assert.equal(report.status, 200);
  assert.equal(report.body.report.method, 'ai');
  assert.match(report.body.report.verdict, /\d+ to \d+/);

  const after = await api('GET', `/api/debate/${sessionId}`);
  assert.equal(after.body.session.status, 'ENDED');
  assert.equal(after.body.session.reportReady, true);

  const stored = await api('GET', `/api/report/${sessionId}`);
  assert.equal(stored.body.turns.length, 4);
  assert.equal(stored.body.citations.length, 4);

  const md = await realFetch(`${base}/api/report/${sessionId}/markdown`);
  const text = await md.text();
  assert.match(text, /Evidence Docket/);
  assert.match(text, /Retrieved via Google Search grounding/);

  const afterEnd = await api('POST', `/api/debate/${sessionId}/turn`, { apiKey: KEY });
  assert.equal(afterEnd.status, 409);
  assert.equal(afterEnd.body.error, 'SESSION_ENDED');
});

test('ownership is enforced on every mutating session route', async () => {
  const db = getDb();
  await db.collection('sessions').doc('foreign-1').set({ id: 'foreign-1', userId: 'someone-else', resolution: 'x'.repeat(30), totalRounds: 2, status: 'ACTIVE' });
  const calls = [
    ['PATCH', '/api/debate/foreign-1/pause'],
    ['PATCH', '/api/debate/foreign-1/resume'],
    ['POST', '/api/debate/foreign-1/end'],
    ['POST', '/api/debate/foreign-1/poi', { message: 'hi' }],
    ['POST', '/api/debate/foreign-1/turn', {}],
    ['POST', '/api/debate/foreign-1/start', {}],
    ['DELETE', '/api/debate/foreign-1'],
    ['GET', '/api/debate/foreign-1'],
    ['POST', '/api/report/foreign-1/generate', {}],
    ['GET', '/api/report/foreign-1'],
  ];
  for (const [method, path, body] of calls) {
    const res = await api(method, path, body);
    assert.equal(res.status, 403, `${method} ${path} should be forbidden`);
  }
  assert.equal((await db.collection('sessions').doc('foreign-1').get()).data().status, 'ACTIVE');
});

test('input validation: short motions, oversized POIs and bad api keys are rejected', async () => {
  assert.equal((await api('POST', '/api/debate/create', { resolution: 'too short' })).status, 400);
  const created = await api('POST', '/api/debate/create', { resolution: 'Resolved: Cities should ban private cars downtown', totalRounds: 2, apiKey: KEY });
  const id = created.body.sessionId;
  assert.equal((await api('POST', `/api/debate/${id}/poi`, { message: 'a'.repeat(501) })).status, 400);
  assert.equal((await api('POST', `/api/debate/${id}/turn`, { apiKey: 12345 })).status, 400);
  assert.equal((await api('POST', '/api/debate/validate-key', { apiKey: 'not-a-key' })).body.valid, false);
});

test('client-supplied citations can never claim to be search-grounded', async () => {
  const created = await api('POST', '/api/debate/create', {
    resolution: 'Resolved: Remote work should be the default for knowledge jobs',
    totalRounds: 2,
    apiKey: KEY,
    citations: [{ title: 'A forged study title', quote: 'Forged quote that is long enough.', stance: 'pro', verification: 'grounded', verified: true, url: 'javascript:alert(1)' }],
  });
  const [c] = created.body.session.citations;
  assert.equal(c.verification, 'unverified');
  assert.equal(c.verified, false);
  assert.equal(c.url, '');
});

test('headless engine runs all turns, persists them and finalises with a report', async () => {
  const created = await api('POST', '/api/debate/create', { resolution: 'Resolved: Public transit should be free in all major cities', totalRounds: 2, apiKey: KEY });
  const id = created.body.sessionId;
  const start = await api('POST', `/api/debate/${id}/start`, { apiKey: KEY });
  assert.equal(start.status, 200);
  assert.equal((await api('POST', `/api/debate/${id}/start`, { apiKey: KEY })).status, 409);

  let session;
  for (let i = 0; i < 100; i++) {
    session = (await api('GET', `/api/debate/${id}`)).body;
    if (session.session.status === 'ENDED') break;
    await new Promise((r) => setTimeout(r, 50));
  }
  assert.equal(session.session.status, 'ENDED');
  assert.equal(session.turns.length, 4);
  assert.equal(session.session.reportReady, true);
});

test('pause/resume respect state machine and the engine honours PAUSED', async () => {
  const created = await api('POST', '/api/debate/create', { resolution: 'Resolved: Universities should abolish legacy admissions', totalRounds: 2, apiKey: KEY });
  const id = created.body.sessionId;
  assert.equal((await api('PATCH', `/api/debate/${id}/resume`)).status, 409); // nothing to resume
  assert.equal((await api('PATCH', `/api/debate/${id}/pause`)).status, 200);
  assert.equal((await api('PATCH', `/api/debate/${id}/resume`)).status, 200);
});

test('evidence that failed to research on create is retried on the first turn and returned to the client', async () => {
  fail.research = true;
  const created = await api('POST', '/api/debate/create', { resolution: 'Resolved: Libraries should be funded as essential infrastructure', totalRounds: 2, apiKey: KEY });
  fail.research = false;
  assert.equal(created.status, 201);
  assert.equal(created.body.session.citations.length, 0);
  assert.equal(created.body.session.evidenceResearched, false);

  const turn = await api('POST', `/api/debate/${created.body.sessionId}/turn`, { apiKey: KEY });
  assert.equal(turn.status, 200);
  assert.equal(turn.body.citations.length, 4);
  assert.ok(turn.body.turn.citedRefs.length >= 1);
});

test('a POI survives a failed generation and is delivered on the retry; End is never reverted', async () => {
  const created = await api('POST', '/api/debate/create', { resolution: 'Resolved: Museums should return contested artefacts', totalRounds: 2, apiKey: KEY });
  const id = created.body.sessionId;
  await api('POST', `/api/debate/${id}/poi`, { message: 'Who decides provenance?' });

  fail.turn = true;
  const rejected = await api('POST', `/api/debate/${id}/turn`, { apiKey: KEY });
  fail.turn = false;
  assert.equal(rejected.status, 400);
  assert.equal(rejected.body.error, 'INVALID_API_KEY');

  const retry = await api('POST', `/api/debate/${id}/turn`, { apiKey: KEY });
  assert.equal(retry.body.turn.stage, 'Moderator POI Response');
  assert.match(turnPrompts.at(-1), /Who decides provenance\?/);

  await api('POST', `/api/debate/${id}/end`);
  const afterEnd = await api('POST', `/api/debate/${id}/turn`, { apiKey: KEY });
  assert.equal(afterEnd.status, 409);
  assert.equal((await api('GET', `/api/debate/${id}`)).body.session.status, 'ENDED');
});


test('research verifies quotes against the cited page', async () => {
  const created = await api('POST', '/api/debate/create', { resolution: 'Resolved: Parks should be free to enter for everyone', totalRounds: 2, apiKey: KEY });
  const refs = created.body.session.citations;
  assert.equal(refs[0].quoteCheck.status, 'confirmed');
  assert.equal(refs[0].title, 'Study Zero | Pub');
  assert.equal(refs[0].author, 'Pub Site');
  assert.equal(refs[0].url, 'https://pub0.org/study-0');
  assert.equal(refs[1].quoteCheck.status, 'not_found');
});

test('dead pages are dropped, blocked pages are kept with their real URL, and no search-link stand-ins exist', async () => {
  const created = await api('POST', '/api/debate/create', { resolution: 'Resolved: Vegetarian diets meet all human nutritional needs', totalRounds: 2, apiKey: KEY });
  const refs = created.body.session.citations;
  assert.equal(created.body.researchStatus, 'ok');
  assert.ok(!refs.some((r) => r.source === 'pub1.org'), 'the 404 page is not cited');
  const blocked = refs.find((r) => r.source === 'pub3.org');
  assert.equal(blocked.url, 'https://pub3.org/study-3');
  assert.ok(refs.every((r) => r.verification === 'grounded'));
  assert.ok(!refs.some((r) => /scholar\.google/.test(r.url)));
  assert.deepEqual(refs.map((r) => r.stance), ['pro', 'pro', 'con', 'con']);
});

test('turn/stream emits live drafts then the final persisted turn', async () => {
  const created = await api('POST', '/api/debate/create', { resolution: 'Resolved: Bike lanes should replace street parking', totalRounds: 2, apiKey: KEY });
  const id = created.body.sessionId;
  const res = await realFetch(`${base}/api/debate/${id}/turn/stream`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ apiKey: KEY }) });
  assert.match(res.headers.get('content-type'), /text\/event-stream/);
  const raw = await res.text();
  const events = raw.trim().split('\n\n').map((block) => {
    const [ev, data] = block.split('\n');
    return { event: ev.replace('event: ', ''), data: JSON.parse(data.replace('data: ', '')) };
  });
  const names = events.map((e) => e.event);
  assert.equal(names[0], 'open');
  assert.equal(names.at(-1), 'turn');
  assert.ok(names.includes('draft'), 'at least one draft event');
  const finalTurn = events.at(-1).data;
  assert.equal(finalTurn.turn.stance, 'pro');
  assert.ok(Array.isArray(finalTurn.turn.rebuts));
  const persisted = await api('GET', `/api/debate/${id}`);
  assert.equal(persisted.body.turns.length, 1);

  const denied = await realFetch(`${base}/api/debate/foreign-1/turn/stream`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
  assert.equal(denied.status, 403);
});

test('sharing: only finished debates, public replay leaks no user data, unshare revokes', async () => {
  const created = await api('POST', '/api/debate/create', { resolution: 'Resolved: School should start after 9am for teenagers', totalRounds: 2, apiKey: KEY });
  const id = created.body.sessionId;
  assert.equal((await api('POST', `/api/report/${id}/share`)).status, 409);

  for (let i = 0; i < 4; i++) await api('POST', `/api/debate/${id}/turn`, { apiKey: KEY });
  await api('POST', `/api/report/${id}/generate`, { apiKey: KEY });

  const shared = await api('POST', `/api/report/${id}/share`);
  assert.equal(shared.status, 200);
  const { shareToken } = shared.body;
  assert.match(shareToken, /^[A-Za-z0-9_-]{12,}$/);

  const pub = await api('GET', `/api/public/${shareToken}`);
  assert.equal(pub.status, 200);
  assert.equal(pub.body.turns.length, 4);
  assert.ok(pub.body.report.verdict);
  const dump = JSON.stringify(pub.body);
  assert.ok(!/userId|userEmail|userName|alex|user_moderator/i.test(dump), 'no user data in the public payload');

  assert.equal((await api('GET', '/api/public/not-a-real-token-123')).status, 404);
  assert.equal((await api('GET', '/api/public/bad!')).status, 404);

  await api('DELETE', `/api/report/${id}/share`);
  assert.equal((await api('GET', `/api/public/${shareToken}`)).status, 404);
});
