/**
 * DebateCo AI Engine (browser)
 *
 * Thin client around the shared AI core (server/src/ai/core.mjs). The server is the
 * preferred runtime for research, turns and adjudication; this class provides the
 * direct-to-Gemini fallback when the backend is unreachable, plus Web Speech TTS.
 *
 * The API key lives in sessionStorage only (cleared when the tab closes) and is never
 * read from build-time env vars, which would publish it inside the JS bundle.
 */
import * as core from '../server/src/ai/core.mjs';
import { debateApi } from './api.js';

const KEY_STORAGE = 'debateco_gemini_key';

export class DialecticAIEngine {
  constructor() {
    localStorage.removeItem(KEY_STORAGE); // legacy persistent storage
    this.apiKey = sessionStorage.getItem(KEY_STORAGE) || '';
    this.speechSynthesisEnabled = false;
    this.activeUtterance = null;
    this.lastError = null;
    this.proVoice = null;
    this.conVoice = null;

    // Preload & assign two distinct voices
    this.initVoices();
  }

  initVoices() {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    
    const loadAndAssign = () => {
      this.resolveDistinctVoices();
    };

    // Load initial list if available
    loadAndAssign();

    // Chrome, Edge, and Safari populate voices asynchronously
    if (window.speechSynthesis.onvoiceschanged !== undefined) {
      window.speechSynthesis.onvoiceschanged = loadAndAssign;
    }
  }

  resolveDistinctVoices() {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    const voices = window.speechSynthesis.getVoices();
    if (!voices || voices.length === 0) return;

    // Filter English voices first, fallback to all available
    const enVoices = voices.filter(v => v.lang && v.lang.toLowerCase().startsWith('en'));
    const pool = enVoices.length > 0 ? enVoices : voices;

    // Keyword matchers for Agent Pro (Authoritative, measured, masculine / primary timbre)
    const proKeywords = [
      'guy online', 'christopher online', 'eric online', 'david', 'mark', 
      'george', 'daniel', 'alex', 'oliver', 'google us english', 'male'
    ];

    // Keyword matchers for Agent Con (Analytical, counter-argumentative, distinct feminine / sharp timbre)
    const conKeywords = [
      'jenny online', 'aria online', 'michelle online', 'zira', 'samantha', 
      'victoria', 'karen', 'moira', 'tessa', 'fiona', 'female', 'natural'
    ];

    let pro = pool.find(v => proKeywords.some(k => v.name.toLowerCase().includes(k)));
    let con = pool.find(v => v !== pro && conKeywords.some(k => v.name.toLowerCase().includes(k)));

    // Fallback: If no match by name keyword, pick 2 different voices from the available pool
    if (!pro) pro = pool[0];
    if (!con) {
      con = pool.find(v => v !== pro) || pool[1] || pool[0];
    }

    this.proVoice = pro;
    this.conVoice = con;
  }

  getVoiceInfo() {
    if (!this.proVoice || !this.conVoice) {
      this.resolveDistinctVoices();
    }
    return {
      pro: this.proVoice ? this.proVoice.name : 'System Default (Pro)',
      con: this.conVoice ? this.conVoice.name : 'System Default (Con)'
    };
  }

  setApiKey(key) {
    this.apiKey = (key || '').trim();
    if (this.apiKey) {
      sessionStorage.setItem(KEY_STORAGE, this.apiKey);
    } else {
      sessionStorage.removeItem(KEY_STORAGE);
    }
  }

  getApiKey() {
    return this.apiKey;
  }

  hasKey() {
    return !!this.apiKey;
  }

  models() {
    return core.resolveModels(import.meta.env?.VITE_GEMINI_MODEL);
  }

  client(key = this.apiKey) {
    return core.createGeminiClient({ apiKey: key, minIntervalMs: core.intervalForRpm(9) });
  }

  /** Verifies a key directly against Gemini (used when the backend is unreachable). */
  async testApiKey(key = this.apiKey) {
    const cleanKey = (key || '').trim();
    if (!cleanKey) return { success: false, message: 'Please provide a valid Google Gemini API Key.' };
    try {
      const res = await core.validateKey(this.client(cleanKey), this.models());
      if (res.valid) this.setApiKey(cleanKey);
      return { success: res.valid, valid: res.valid, message: res.message };
    } catch (err) {
      return { success: false, isNetworkError: true, message: `Network error: ${err.message}` };
    }
  }

  /**
   * Evidence research. Backend first (it verifies links server-side), then a direct
   * grounded call. Returns [] rather than invented filler if nothing credible is found.
   */
  async researchTopicEvidence({ resolution }) {
    try {
      const res = await debateApi.research({ resolution, apiKey: this.apiKey || undefined });
      if (res?.citations?.length) return res.citations;
    } catch (err) {
      console.warn('[DebateCo] Backend research unavailable:', err.message);
    }
    if (!this.apiKey) return [];
    try {
      return await core.researchEvidence({ client: this.client(), resolution, models: this.models() });
    } catch (err) {
      this.lastError = err.message;
      console.warn('[DebateCo] Direct research failed:', err.message);
      return [];
    }
  }

  /** Local (no backend) turn generation using the same pipeline as the server. */
  async generateDynamicTurn({ topic, roundNumber, totalRounds, speakerRole, history, citations, poi, onDraft }) {
    const args = { resolution: topic, roundNumber, totalRounds, speakerRole, history, citations: citations || [], poi: poi || null };
    if (this.apiKey) {
      try {
        const turn = await core.generateTurn({ client: this.client(), models: this.models(), ...args, onDraft });
        this.lastError = null;
        return turn;
      } catch (err) {
        this.lastError = err.message;
        console.warn('[DebateCo] Gemini turn generation failed, using offline template:', err.message);
      }
    }
    return core.synthesizeOfflineTurn(args);
  }

  /** Argument flow (answered / dropped claims, score momentum) for a list of speeches. */
  flow(turns, totalRounds) {
    return core.computeFlow(turns, totalRounds);
  }

  heuristicAdjudication(turns, resolution) {
    return core.buildFallbackAdjudication(turns, resolution);
  }

  /** Local adjudication: AI judge when a key exists, deterministic metrics otherwise. */
  async adjudicate({ resolution, turns, citations }) {
    if (this.apiKey && turns.length > 0) {
      try {
        return await core.adjudicate({ client: this.client(), models: this.models(), resolution, turns, citations: citations || [] });
      } catch (err) {
        this.lastError = err.message;
      }
    }
    return core.buildFallbackAdjudication(turns, resolution);
  }

  /**
   * Web Speech API Integration for natural audio narration of debate
   * Uses 2 distinctly selected voices with custom pitch and rate calibration.
   */
  speakText(text, speaker = 'Agent Pro', onStart, onEnd) {
    if (!this.speechSynthesisEnabled || typeof window === 'undefined' || !('speechSynthesis' in window)) return;

    window.speechSynthesis.cancel(); // Stop any pending speech

    if (!this.proVoice || !this.conVoice) {
      this.resolveDistinctVoices();
    }

    const isPro = (speaker || '').toLowerCase().includes('pro');
    const selectedVoice = isPro ? this.proVoice : this.conVoice;

    // Clean text: strip bracketed citations like [Ref #1] or [FAO, 2021], markdown syntax, URLs
    const cleanSpeech = (text || '')
      .replace(/\[(Ref\s*#?\s*\d+|[^\]]+)\]/gi, '')
      .replace(/https?:\/\/\S+/g, '')
      .replace(/[*_#`~]/g, '')
      .replace(/\s+/g, ' ')
      .trim();

    if (!cleanSpeech) return;

    const utterance = new SpeechSynthesisUtterance(cleanSpeech);

    if (selectedVoice) {
      utterance.voice = selectedVoice;
    }

    // Apply distinct acoustic profiles for Agent Pro vs Agent Con
    if (isPro) {
      // Agent Pro: Grounded, steady, authoritative debate pacing
      utterance.pitch = 1.0;
      utterance.rate = 1.0;
    } else {
      // Agent Con: Sharper, deliberate counter-argument timbre
      // If system only has 1 voice total, create acoustic differentiation via pitch modulation
      const isIdenticalVoice = selectedVoice && this.proVoice && selectedVoice === this.proVoice;
      utterance.pitch = isIdenticalVoice ? 1.25 : 1.08;
      utterance.rate = 1.02;
    }

    let completed = false;
    const handleComplete = (e) => {
      if (completed) return;
      completed = true;
      this.activeUtterance = null;
      if (onEnd) onEnd(e);
    };

    utterance.onend = handleComplete;
    utterance.onerror = (err) => {
      console.warn('[DebateCo TTS] Utterance finished or cancelled:', err);
      handleComplete(err);
    };

    if (onStart) utterance.onstart = onStart;

    this.activeUtterance = utterance;
    window.speechSynthesis.speak(utterance);
  }

  isSpeaking() {
    return !!(this.speechSynthesisEnabled && typeof window !== 'undefined' && 'speechSynthesis' in window && window.speechSynthesis.speaking);
  }

  stopSpeech() {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
      this.activeUtterance = null;
    }
  }

  toggleSpeech(enable) {
    this.speechSynthesisEnabled = enable !== undefined ? enable : !this.speechSynthesisEnabled;
    if (!this.speechSynthesisEnabled) {
      this.stopSpeech();
    }
    return this.speechSynthesisEnabled;
  }
}

export const aiEngine = new DialecticAIEngine();
