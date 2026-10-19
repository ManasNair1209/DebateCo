/**
 * DebateCo - Gemini AI Service
 *
 * Handles all interactions with the Google Gemini API.
 * Supports:
 *  - API key validation
 *  - Single-shot dialectic turn generation
 *  - Streaming dialectic turn generation (writes chunks to Firestore)
 *  - AI adjudication report generation
 */
const { GoogleGenerativeAI } = require('@google/generative-ai');

// ──────────────────────────────────────────────────────────────────────────────
// Key Validation
// ──────────────────────────────────────────────────────────────────────────────

/**
 * Tests if a Gemini API key is valid by sending a minimal probe request.
 * @param {string} apiKey
 * @returns {{ valid: boolean, message: string }}
 */
async function validateApiKey(apiKey) {
  if (!apiKey || !apiKey.startsWith('AIza')) {
    return { valid: false, message: 'Key format invalid. Gemini keys start with AIza.' };
  }

  try {
    const genAI = new GoogleGenerativeAI(apiKey);
    const modelName = process.env.GEMINI_MODEL || 'gemini-2.5-flash';
    const model = genAI.getGenerativeModel({ model: modelName });
    await model.generateContent({
      contents: [{ role: 'user', parts: [{ text: 'Reply OK.' }] }],
      generationConfig: { maxOutputTokens: 5 },
    });
    return { valid: true, message: `API Key verified — ${modelName} connected.` };
  } catch (err) {
    const msg = err?.message || '';
    if (msg.includes('API_KEY_INVALID') || msg.includes('403')) {
      return { valid: false, message: 'Invalid API key. Check your AI Studio key.' };
    }
    if (msg.includes('QUOTA') || msg.includes('429')) {
      return { valid: false, message: 'Quota exceeded on this key.' };
    }
    return { valid: false, message: `Verification failed: ${msg.substring(0, 80)}` };
  }
}

// ──────────────────────────────────────────────────────────────────────────────
// Dialectic Turn Generation
// ──────────────────────────────────────────────────────────────────────────────

const TURN_PROMPT_TEMPLATE = ({
  resolution,
  roundNumber,
  totalRounds,
  speakerRole,
  history,
  citations,
}) => `
You are an elite parliamentary debater participating in a formal dialectic debate.

**Resolution / Motion:** "${resolution}"
**Your Role:** ${speakerRole === 'pro' ? 'Agent Pro — AFFIRMATIVE (defend the resolution)' : 'Agent Con — NEGATIVE (oppose the resolution)'}
**Current Discourse Round:** Round ${roundNumber} of ${totalRounds} (${speakerRole === 'pro' ? 'Affirmative point' : 'Negative point'})
${roundNumber <= 1 ? '**Phase:** Opening Framework — establish principled warrants and empirical definitions.' : roundNumber >= totalRounds ? '**Phase:** Closing Synthesis — weigh impacts and synthesize your conclusive advantage.' : '**Phase:** Rebuttal & Direct Clash — directly refute opposition warrants and expand contention.'}

**Debate History so far:**
${history.length > 0
    ? history.map(h => `${h.speaker} (Round ${h.roundNumber || h.round}, ${h.stage}):\n${(Array.isArray(h.paragraphs) ? h.paragraphs : [h.paragraphs]).join(' ')}`).join('\n\n')
    : 'No prior turns — deliver your opening argument.'
  }

**Available Citations (cite [Ref #N] inline where fitting):**
${citations.map(c => `[${c.tag}]: "${c.title}" — "${c.quote}" (${c.source})`).join('\n')}

**Formatting & Content Instructions:**
1. You MUST structure your response into EXACTLY 2 or 3 distinct, substantive paragraphs:
   - Paragraph 1: Direct Clash & Core Assertion (engage directly with the opposing viewpoint).
   - Paragraph 2: Empirical Warrant & Evidence (cite [Ref #N] with causal reasoning).
   - Paragraph 3: Systemic Impact & Strategic Weighing (explain why your point is decisive for this round).
2. DO NOT combine everything into one single wall-of-text paragraph.
3. Reference citations inline using [Ref #N] format where relevant.
4. Be rigorous — avoid strawmen, engage with the strongest version of the opposing argument.
5. Return valid JSON only, no markdown fences, no explanatory text outside the JSON.

**Required JSON Output:**
{
  "stage": "Brief descriptive stage name (e.g. Opening Framework, Cross-Examination, Empirical Clash, Closing Synthesis)",
  "score": 8.7,
  "scoreNote": "One-sentence analytical assessment of this turn's argument quality",
  "paragraphs": [
    "Full paragraph 1 text with direct clash...",
    "Full paragraph 2 text with empirical warrants and citation...",
    "Full paragraph 3 text with systemic impact and weighing..."
  ]
}
`.trim();

/**
 * Generates a single dialectic turn using Gemini.
 * Called by the debate engine for each round.
 */
async function generateDebateTurn({ apiKey, resolution, roundNumber, totalRounds, speakerRole, history, citations }) {
  const key = apiKey || process.env.GEMINI_API_KEY;
  if (!key) throw new Error('No Gemini API key available for turn generation.');

  const genAI = new GoogleGenerativeAI(key);
  const model = genAI.getGenerativeModel({
    model: process.env.GEMINI_MODEL || 'gemini-2.5-flash',
    generationConfig: {
      responseMimeType: 'application/json',
      temperature: 0.72,
      maxOutputTokens: 2500,
    },
  });

  const prompt = TURN_PROMPT_TEMPLATE({ resolution, roundNumber, totalRounds, speakerRole, history, citations });

  const result = await model.generateContent(prompt);
  const rawText = result.response.text();

  let parsed;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    // Fallback: extract JSON from response if wrapped in extra text
    const jsonMatch = rawText.match(/\{[\s\S]*\}/);
    if (!jsonMatch) throw new Error('Gemini returned non-JSON turn data.');
    parsed = JSON.parse(jsonMatch[0]);
  }

  return {
    speaker: speakerRole === 'pro' ? 'Agent Pro' : 'Agent Con',
    role: speakerRole === 'pro' ? 'Affirmative' : 'Negative',
    stance: speakerRole,
    roundNumber,
    stage: parsed.stage || (speakerRole === 'pro' ? 'Affirmative Argument' : 'Negative Rebuttal'),
    score: Number(parsed.score) || 8.5,
    scoreNote: parsed.scoreNote || 'Substantive dialectic engagement.',
    paragraphs: Array.isArray(parsed.paragraphs) ? parsed.paragraphs : [parsed.paragraphs || rawText],
  };
}

// ──────────────────────────────────────────────────────────────────────────────
// Adjudication Report Generation
// ──────────────────────────────────────────────────────────────────────────────

const ADJUDICATION_PROMPT = ({ resolution, turns, citations }) => `
You are an elite parliamentary debate adjudicator producing an official scored dossier.

**Resolution:** "${resolution}"

**Full Debate Transcript:**
${turns.map(t => `[Round ${t.roundNumber} | ${t.speaker} | ${t.stage} | Score: ${t.score}/10]\n${t.paragraphs.join('\n')}`).join('\n\n---\n\n')}

**Citations Used:**
${citations.map(c => `[${c.tag}] ${c.title}: "${c.quote}" — ${c.source}`).join('\n')}

**Your Task:** Produce a comprehensive adjudication. Return valid JSON only, no markdown fences.

**Required JSON:**
{
  "proScore": 87,
  "conScore": 84,
  "verdict": "Resolution Affirmed (87 to 84)",
  "winner": "pro",
  "summary": "2-3 sentence narrative summary of the debate's key dynamics",
  "finalConclusion": "2-3 sentence formal adjudicator's conclusion with verdict justification",
  "rubrics": [
    { "name": "Logical Coherence", "desc": "Syllogistic continuity and absence of self-contradiction", "pro": 9.2, "con": 8.9 },
    { "name": "Empirical Evidence", "desc": "Utilization of peer-reviewed or authoritative sources", "pro": 9.0, "con": 8.1 },
    { "name": "Rebuttal Quality", "desc": "Direct engagement with opposing arguments and clash", "pro": 8.4, "con": 8.8 },
    { "name": "Fallacy Avoidance", "desc": "Epistemic hygiene and avoidance of logical fallacies", "pro": 9.5, "con": 9.0 }
  ],
  "sentiment": {
    "proPercentage": 78,
    "proLabel": "Brief label for Pro's tone/stance",
    "conPercentage": 72,
    "conLabel": "Brief label for Con's tone/stance"
  },
  "keyPoints": [
    { "title": "Key clash title", "color": "pro", "text": "Description of the clash or key point" },
    { "title": "Key clash title", "color": "con", "text": "Description" },
    { "title": "Pivotal moment", "color": "neutral", "text": "Description" }
  ]
}
`.trim();

/**
 * Generates a full adjudication report for a completed debate.
 */
async function generateAdjudication({ apiKey, resolution, turns, citations }) {
  const key = apiKey || process.env.GEMINI_API_KEY;
  if (!key) throw new Error('No Gemini API key available for adjudication.');

  const genAI = new GoogleGenerativeAI(key);
  const model = genAI.getGenerativeModel({
    model: process.env.GEMINI_MODEL || 'gemini-2.5-flash',
    generationConfig: {
      responseMimeType: 'application/json',
      temperature: 0.5,
      maxOutputTokens: 3500,
    },
  });

  const prompt = ADJUDICATION_PROMPT({ resolution, turns, citations });
  const result = await model.generateContent(prompt);
  const rawText = result.response.text();

  let parsed;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    const jsonMatch = rawText.match(/\{[\s\S]*\}/);
    if (!jsonMatch) throw new Error('Gemini returned non-JSON adjudication data.');
    parsed = JSON.parse(jsonMatch[0]);
  }

  return parsed;
}

module.exports = { validateApiKey, generateDebateTurn, generateAdjudication };
