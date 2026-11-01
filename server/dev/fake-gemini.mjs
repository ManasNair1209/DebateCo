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

const reply = (res, text, groundingChunks = []) => {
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
  return res.end(JSON.stringify({ candidates: [{ content: { parts: [{ text }] }, finishReason: 'STOP', groundingMetadata: { groundingChunks } }] }));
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
      const refs = [['pro', 'nber.org'], ['pro', 'oecd.org'], ['pro', 'example-journal.test'], ['con', 'brookings.edu'], ['con', 'worldbank.org'], ['con', 'unretrieved-site.test']]
        .map(([stance, host], i) => `[REFERENCE]\nSTANCE: ${stance}\nTITLE: Measured outcomes of the policy in study ${i + 1}\nAUTHOR: Research Team ${i + 1}\nYEAR: 20${20 + i}\nSOURCE: ${host}\nQUOTE: The study reports a measurable ${stance === 'pro' ? 'improvement' : 'cost'} in observed outcomes (finding ${i + 1}).\nURL: https://${host}/paper-${i + 1}\n[/REFERENCE]`).join('\n');
      return reply(res, refs, [{ web: { title: 'nber.org' } }, { web: { title: 'oecd.org' } }, { web: { title: 'brookings.edu' } }]);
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
