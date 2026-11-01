/**
 * DebateCo - Gemini AI Service (server adapter)
 *
 * Thin CommonJS wrapper around the shared ESM AI core (src/ai/core.mjs).
 * All prompting, validation, scoring and adjudication logic lives in the core
 * so the browser fallback and the server behave identically.
 */
const dns = require('dns').promises;
const net = require('net');

let corePromise = null;
const getCore = () => (corePromise ||= import('../ai/core.mjs'));

const keyFor = (apiKey) => (typeof apiKey === 'string' && apiKey.trim()) || process.env.GEMINI_API_KEY || '';

async function makeClient(apiKey) {
  const core = await getCore();
  const key = keyFor(apiKey);
  if (!key) {
    const err = new Error('No Gemini API key available. Provide one in the request or set GEMINI_API_KEY.');
    err.status = 400;
    err.code = 'NO_API_KEY';
    throw err;
  }
  return { core, client: core.createGeminiClient({
      apiKey: key,
      minIntervalMs: core.intervalForRpm(process.env.GEMINI_RPM ?? 9), // free tier is ~10 RPM; 0 disables
      ...(process.env.GEMINI_API_BASE && { baseUrl: process.env.GEMINI_API_BASE }),
    }), models: core.resolveModels(process.env.GEMINI_MODEL) };
}

const keyRejected = () => Object.assign(new Error('The Gemini API key was rejected.'), { status: 400, code: 'INVALID_API_KEY' });

// ──────────────────────────────────────────────────────────────────────────────
// Key validation
// ──────────────────────────────────────────────────────────────────────────────

async function validateApiKey(apiKey) {
  if (!apiKey || !/^AIza[\w-]{20,}$/.test(apiKey.trim())) {
    return { valid: false, message: 'Key format invalid. Gemini keys start with "AIza".' };
  }
  const { core, client, models } = await makeClient(apiKey.trim());
  return core.validateKey(client, models);
}

// ──────────────────────────────────────────────────────────────────────────────
// Evidence research (+ server-side link liveness check)
// ──────────────────────────────────────────────────────────────────────────────

function isPrivateAddress(ip) {
  if (net.isIPv6(ip)) return /^(::1?$|f[cd]|fe80)/i.test(ip) || /^::ffff:/i.test(ip);
  const [a, b] = ip.split('.').map(Number);
  return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127);
}

/** Rejects anything that could point the server at internal infrastructure. */
async function isPublicHttpsUrl(rawUrl) {
  let u;
  try { u = new URL(rawUrl); } catch { return false; }
  if (u.protocol !== 'https:' || u.username || u.password) return false;
  const host = u.hostname.toLowerCase();
  if (net.isIP(host) || !host.includes('.') || /\.(internal|local|localhost)$/.test(host)) return false;
  try {
    const addrs = await dns.lookup(host, { all: true });
    return addrs.every(({ address }) => !isPrivateAddress(address));
  } catch {
    return false;
  }
}

const MAX_PAGE_BYTES = 1.5 * 1024 * 1024;
const MAX_REDIRECTS = 4;

/**
 * Fetches a retrieved page for verification. Every hop (including redirects) must be a public
 * https host. Returns { live, text, finalUrl }:
 *  live=false  the page is gone (404/410)
 *  live=null   unknown (bot-blocked, timeout): not penalised
 *  finalUrl    the last public URL actually reached (so a redirect link resolves to the real page)
 */
async function fetchPage(startUrl) {
  if (process.env.SKIP_LINK_CHECK === '1') return { live: null, text: '', finalUrl: null }; // offline development
  let url = startUrl;
  let finalUrl = null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 7000);
  try {
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      if (!(await isPublicHttpsUrl(url))) return { live: null, text: '', finalUrl };
      const res = await fetch(url, {
        redirect: 'manual',
        signal: controller.signal,
        headers: { 'User-Agent': 'Mozilla/5.0 (compatible; DebateCo-LinkCheck/2.0)', Accept: 'text/html,text/plain;q=0.9,*/*;q=0.1' },
      });
      if (res.status >= 300 && res.status < 400 && res.headers.get('location')) {
        url = new URL(res.headers.get('location'), url).href;
        continue;
      }
      finalUrl = url;
      if (res.status === 404 || res.status === 410) return { live: false, text: '', finalUrl };
      if (!res.ok) return { live: null, text: '', finalUrl };
      const type = res.headers.get('content-type') || '';
      if (!/text\/(html|plain)|xml/i.test(type) || !res.body) return { live: true, text: '', finalUrl }; // PDFs etc.

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let size = 0;
      let text = '';
      while (size < MAX_PAGE_BYTES) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.length;
        text += decoder.decode(value, { stream: true });
      }
      reader.cancel().catch(() => {});
      return { live: true, text, finalUrl };
    }
    return { live: null, text: '', finalUrl };
  } catch {
    return { live: null, text: '', finalUrl };
  } finally {
    clearTimeout(timer);
  }
}

// Grounded research is the most expensive call (search-grounding has its own small daily
// quota on free keys), so identical motions reuse results for a few hours.
const RESEARCH_TTL_MS = 6 * 60 * 60 * 1000;
const RESEARCH_CACHE_MAX = 100;
const researchCache = new Map();
const cacheKey = (resolution) => resolution.trim().toLowerCase().replace(/\s+/g, ' ');

/**
 * Evidence = pages Google Search really retrieved. Each is resolved through its redirect, fetched,
 * and the claimed finding is compared with the page text. Dead pages (404/410) are dropped; there
 * is no model-written URL and no search-link stand-in.
 */
async function researchDebateEvidence({ apiKey, resolution }) {
  const hit = researchCache.get(cacheKey(resolution));
  if (hit && hit.expires > Date.now()) return structuredClone(hit.refs);

  const { core, client, models } = await makeClient(apiKey);
  const refs = await core.researchEvidence({
    client,
    resolution,
    models,
    enrich: async (candidate) => {
      const { live, text, finalUrl } = await fetchPage(candidate.uri);
      if (live === false) return { dead: true };
      const usableUrl = finalUrl && !/vertexaisearch\.cloud\.google\.com/.test(finalUrl) ? finalUrl : null;
      if (!text) return { finalUrl: usableUrl };
      return {
        finalUrl: usableUrl,
        title: core.htmlToTitle(text) || null,
        siteName: core.htmlSiteName(text) || null,
        quoteCheck: core.checkQuoteAgainstText(candidate.segment, core.htmlToText(text)),
      };
    },
  });

  if (refs.length > 0) {
    if (researchCache.size >= RESEARCH_CACHE_MAX) researchCache.delete(researchCache.keys().next().value);
    researchCache.set(cacheKey(resolution), { refs, expires: Date.now() + RESEARCH_TTL_MS });
  }
  return structuredClone(refs);
}

// ──────────────────────────────────────────────────────────────────────────────
// Turn generation & adjudication
// ──────────────────────────────────────────────────────────────────────────────

/**
 * Generates one turn. Falls back to a clearly-labelled offline template only when
 * every model is unreachable (never for an invalid key, which is surfaced).
 */
async function generateDebateTurn({ apiKey, resolution, roundNumber, totalRounds, speakerRole, history = [], citations = [], poi = null, onDraft = null }) {
  const core = await getCore();
  const args = { resolution, roundNumber, totalRounds, speakerRole, history, citations, poi };
  if (!keyFor(apiKey)) return core.synthesizeOfflineTurn(args);
  try {
    const { client, models } = await makeClient(apiKey);
    return await core.generateTurn({ client, models, ...args, onDraft });
  } catch (err) {
    if (err.fatal) throw keyRejected();
    console.warn(`[GeminiService] Turn generation unavailable, using offline template: ${err.message}`);
    return core.synthesizeOfflineTurn(args);
  }
}

async function generateAdjudication({ apiKey, resolution, turns, citations = [] }) {
  const core = await getCore();
  if (!keyFor(apiKey)) return core.buildFallbackAdjudication(turns, resolution);
  try {
    const { client, models } = await makeClient(apiKey);
    return await core.adjudicate({ client, models, resolution, turns, citations });
  } catch (err) {
    if (err.fatal) throw keyRejected();
    console.warn(`[GeminiService] Adjudication unavailable, using heuristic: ${err.message}`);
    return core.buildFallbackAdjudication(turns, resolution);
  }
}

module.exports = {
  getCore,
  validateApiKey,
  researchDebateEvidence,
  generateDebateTurn,
  generateAdjudication,
};
