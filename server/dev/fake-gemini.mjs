/**
 * Local fake of the Gemini generateContent API for offline UI/E2E work.
 *
 *   node dev/fake-gemini.mjs            # listens on :4999
 *   GEMINI_API_BASE=http://localhost:4999/v1beta/models npm run dev
 *
 * It returns schema-conformant research, turns and adjudications so the whole
 * pipeline (grounding badges, citations, POIs, scoring, report) can be exercised
 * without a real API key.
 */
import http from 'node:http';

const PORT = Number(process.env.FAKE_GEMINI_PORT || 4999);
const TOPICS = ['wage effects', 'fiscal costs', 'administrative burden', 'labor participation', 'inflation pressure', 'regional disparities', 'implementation speed', 'public trust'];
let n = 0;

let streaming = false;

const reply = (res, text, groundingMetadata = {}) => {
  if (streaming) {
    // Server-Sent Events, a few characters at a time, to exercise live drafts.
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    let i = 0;
    const timer = setInterval(() => {
      if (i >= text.length) {
        res.write(`data: ${JSON.stringify({ candidates: [{ content: { parts: [{ text: '' }] }, finishReason: 'STOP' }] })}\n\n`);
        clearInterval(timer);
        return res.end();
      }
      res.write(`data: ${JSON.stringify({ candidates: [{ content: { parts: [{ text: text.slice(i, i + 18) }] } }] })}\n\n`);
      i += 18;
    }, 35);
    return undefined;
  }
  res.writeHead(200, { 'Content-Type': 'application/json' });
  return res.end(JSON.stringify({ candidates: [{ content: { parts: [{ text }] }, finishReason: 'STOP', groundingMetadata }] }));
};

http.createServer((req, res) => {
  let raw = '';
  req.on('data', (c) => { raw += c; });
  req.on('end', () => {
    streaming = (req.url || '').includes('streamGenerateContent');
    const body = JSON.parse(raw || '{}');
    const prompt = body.contents?.[0]?.parts?.[0]?.text || '';
    const props = body.generationConfig?.responseSchema?.properties;

    if (body.tools) {
      const findings = [
        ['pro', 'nber.org', 'A large trial reported that recipients sustained labour participation over two years.'],
        ['pro', 'oecd.org', 'Cross-country data link the policy to measurable gains in household stability.'],
        ['pro', 'who.int', 'Health surveys associate the programme with lower reported stress among participants.'],
        ['con', 'brookings.edu', 'Fiscal modelling suggests the costs would exceed projections without offsetting taxes.'],
        ['con', 'worldbank.org', 'Implementation reviews found administrative capacity limited the intended benefits.'],
        ['con', 'imf.org', 'Macroeconomic simulations show upward inflation pressure under universal payments.'],
      ];
      const section = (stance) => findings.filter((f) => f[0] === stance).map((f) => `- ${f[2]}`).join('\n');
      const text = `AFFIRMATIVE EVIDENCE\n${section('pro')}\nNEGATIVE EVIDENCE\n${section('con')}\n`;
      return reply(res, text, {
        groundingChunks: findings.map((f, i) => ({ web: { uri: `https://vertexaisearch.cloud.google.com/grounding-api-redirect/dev${i}`, title: f[1] } })),
        groundingSupports: findings.map((f, i) => ({ segment: { text: f[2] }, groundingChunkIndices: [i] })),
      });
    }
    if (props?.rubrics) {
      return reply(res, JSON.stringify({
        rubrics: [
          { name: 'Logical Coherence', pro: 8.4, con: 7.9 }, { name: 'Empirical Evidence', pro: 8.8, con: 8.1 },
          { name: 'Rebuttal Quality', pro: 7.6, con: 8.5 }, { name: 'Fallacy Avoidance', pro: 9.0, con: 8.6 },
        ],
        summary: 'Both sides engaged the core clash directly; the affirmative anchored its case in stronger evidence while the negative landed sharper rebuttals.',
        finalConclusion: 'The affirmative narrowly prevails on evidence quality and consistency, despite the negative\'s strong rebuttal work.',
        proLabel: 'Evidence-led and confident', conLabel: 'Sharp and skeptical',
        keyPoints: [
          { title: 'Evidence quality', color: 'pro', text: 'The affirmative tied each contention to a cited finding.' },
          { title: 'Cost objection', color: 'con', text: 'The negative\'s fiscal critique went largely unanswered.' },
          { title: 'Pivotal moment', color: 'neutral', text: 'The moderator POI forced both sides to address implementation.' },
        ],
      }));
    }
    if (props?.paragraphs) {
      const i = n++;
      const topic = TOPICS[i % TOPICS.length];
      const poi = prompt.match(/<poi>([\s\S]*?)<\/poi>/)?.[1];
      const tag = `[Ref #${(i % 6) + 1}]`;
      return reply(res, JSON.stringify({
        stage: poi ? 'POI Response' : 'Clash',
        keyClaim: `The ${topic} argument decides this round.`,
        paragraphs: [
          `${poi ? `On the moderator's question ("${poi}"), the answer lies in ${topic}. ` : ''}Turning to ${topic}, the opposing case overlooks how institutions actually respond to incentives, and that gap undermines its central premise about this motion.`,
          `The measured evidence is direct ${tag}: observed outcomes shift in the direction this side predicts, which establishes a causal pathway from the policy to ${topic} rather than a mere correlation.`,
          `Weighing the impacts, ${topic} compounds over time and dominates the competing considerations, which is why this contention should decide round ${Math.floor(i / 2) + 1}.`,
        ],
        citedRefs: [`Ref #${(i % 6) + 1}`],
        rebuts: i === 0 ? [] : i % 3 === 2 ? [] : [i],
      }));
    }
    return reply(res, 'OK');
  });
}).listen(PORT, () => console.log(`Fake Gemini listening on :${PORT}`));
