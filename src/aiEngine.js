/**
 * DebateCo AI Engine
 * Integrates Google Gemini API generation, offline dialectic procedural fallbacks,
 * Web Speech TTS, and dynamic scoring calculations.
 */

export class DialecticAIEngine {
  constructor() {
    this.apiKey = localStorage.getItem('debateco_gemini_key') || import.meta.env?.VITE_GEMINI_API_KEY || '';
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
      localStorage.setItem('debateco_gemini_key', this.apiKey);
    } else {
      localStorage.removeItem('debateco_gemini_key');
    }
  }

  getApiKey() {
    return this.apiKey;
  }

  async testApiKey(key = this.apiKey) {
    const cleanKey = (key || '').trim();
    if (!cleanKey) {
      return { success: false, message: 'Please provide a valid Google Gemini API Key.' };
    }

    try {
      // Test Gemini API with a minimal ping prompt
      const model = import.meta.env?.VITE_GEMINI_MODEL || 'gemini-2.5-flash';
      const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(cleanKey)}`;
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ parts: [{ text: 'Respond with just "OK" to confirm connectivity.' }] }],
          generationConfig: { maxOutputTokens: 5, temperature: 0.1 }
        })
      });

      if (response.ok) {
        this.setApiKey(cleanKey);
        this.lastError = null;
        return { success: true, message: 'API Key Verified • Google AI Studio Connected' };
      } else {
        const errorData = await response.json().catch(() => ({}));
        const errDetail = errorData?.error?.message || response.statusText;
        return { success: false, message: `Verification failed (${response.status}): ${errDetail}` };
      }
    } catch (err) {
      console.error('Gemini testApiKey error:', err);
      return { 
        success: false, 
        isNetworkError: true, 
        message: `Network/CORS error: ${err.message || 'Could not reach Google Gemini API'}. If an ad-blocker or extension is active, ensure googleapis.com is not blocked.` 
      };
    }
  }

  /**
   * Generates a dynamic turn using Gemini API if key is available,
   * otherwise falls back to intelligent dialectic synthesis.
   */
  async generateDynamicTurn({ topic, roundNumber, totalRounds, speakerRole, history, citations, poi }) {
    if (this.apiKey) {
      try {
        const isPro = speakerRole === 'pro';

        let poiSection = '';
        if (poi) {
          poiSection = `
URGENT - MODERATOR INTERVENTION (Point of Information):
The human debate adjudicator / moderator just formally intervened with the following Point of Information:
"${poi}"

MANDATORY POI INSTRUCTION:
You MUST directly address, confront, or synthesize this moderator intervention in the very first sentence of your response. Explain how your empirical position accounts for or counters this specific point, then tie it back into your core thesis on "${topic}".
`;
        }

        const prompt = `
You are an elite academic debater participating in a high-caliber formal debate.
Motion / Resolution: "${topic}"
Current Discourse Round: Round ${roundNumber} of ${totalRounds}
Your Identity: ${isPro ? 'Agent Pro' : 'Agent Con'}
${poiSection}
Debate History so far:
${history.map(h => `${h.speaker}: ${(Array.isArray(h.paragraphs) ? h.paragraphs : [h.paragraphs]).join(' ')}`).join('\n\n')}

Verified Citations Available:
${citations.map(c => `[${c.tag}]: "${c.title}" - ${c.quote} (${c.source})`).join('\n')}

Instructions:
1. Provide a sharp, rigorously researched debate point. Limit your total speech to around 6 to 7 lines (approximately 80 to 110 words across 1 or 2 concise paragraphs).
2. Ground every claim in empirical evidence or sound causal warrants. Cite relevant studies, findings, or references (e.g. [Ref #N] if available from citations, or name authoritative real-world empirical datasets/institutions).
3. Be concise, precise, and direct. Avoid rhetorical filler, greetings, or meta-commentary ("Mr. Speaker", "I stand here today"). Dive immediately into substance.${poi ? ' Explicitly address the moderator POI in your opening line.' : ''}
4. Directly clash with the opposing argument while defending your core thesis on "${topic}".
5. Return your output in strict JSON format:
{
  "stage": "${poi ? 'Moderator POI Response' : (isPro ? (roundNumber === 1 ? 'Opening Argument' : 'Affirmative Clash') : (roundNumber === 1 ? 'Initial Rebuttal' : 'Negative Clash'))}",
  "score": 9.2,
  "scoreNote": "${poi ? 'Substantive integration of moderator intervention' : 'Brief 1-sentence analytical assessment of this turn warrant strength'}",
  "paragraphs": [
    "First paragraph (3 lines) stating the core researched thesis...",
    "Second paragraph (3-4 lines) providing empirical warrants, references, and decisive systemic impact..."
  ]
}
`;

        const candidateModels = [
          import.meta.env?.VITE_GEMINI_MODEL,
          'gemini-2.5-flash',
          'gemini-2.0-flash',
          'gemini-1.5-flash'
        ].filter(Boolean);

        // Remove duplicate model names
        const uniqueModels = [...new Set(candidateModels)];

        for (const model of uniqueModels) {
          try {
            const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(this.apiKey)}`;
            const res = await fetch(endpoint, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                contents: [{ parts: [{ text: prompt }] }],
                generationConfig: {
                  temperature: 0.72,
                  responseMimeType: "application/json"
                }
              })
            });

            if (res.ok) {
              const data = await res.json();
              let rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text;
              if (rawText) {
                // Defensive markdown fence removal
                rawText = rawText.trim();
                if (rawText.startsWith('```')) {
                  rawText = rawText.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
                }
                const parsed = JSON.parse(rawText);
                let paragraphs = parsed.paragraphs;
                if (!Array.isArray(paragraphs)) {
                  paragraphs = typeof parsed.paragraphs === 'string'
                    ? [parsed.paragraphs]
                    : (typeof rawText === 'string' ? rawText.split(/\n\s*\n|\n+/) : [rawText]);
                }
                this.lastError = null;
                return {
                  round: roundNumber,
                  speaker: isPro ? 'Agent Pro' : 'Agent Con',
                  role: isPro ? 'Affirmative' : 'Negative',
                  stance: speakerRole,
                  stage: parsed.stage || (isPro ? 'Affirmative Clash' : 'Negative Clash'),
                  score: Number((parsed.score || (8.6 + (Math.random() * 0.9))).toFixed(1)),
                  scoreNote: parsed.scoreNote || 'Direct clash with substantiated warrants',
                  paragraphs: paragraphs,
                  isAiGenerated: true,
                  modelUsed: model,
                  addressedPoi: poi || null
                };
              }
            } else {
              const errorData = await res.json().catch(() => ({}));
              this.lastError = errorData?.error?.message || `HTTP ${res.status}: ${res.statusText}`;
              console.warn(`Gemini API model ${model} error (${res.status}):`, this.lastError);
            }
          } catch (modelErr) {
            this.lastError = modelErr.message;
            console.warn(`Gemini API model ${model} call failed:`, modelErr);
          }
        }
      } catch (e) {
        this.lastError = e.message;
        console.warn('Gemini API dynamic call fallback:', e);
      }
    }

    // High quality procedural generation fallback if no key or offline
    return this.synthesizeProceduralTurn({ topic, roundNumber, totalRounds, speakerRole, history, citations, poi });
  }

  synthesizeProceduralTurn({ topic, roundNumber, totalRounds, speakerRole, history, citations, poi }) {
    const isPro = speakerRole === 'pro';
    const isFinal = roundNumber >= totalRounds;
    const isOpening = roundNumber <= 1;

    const stages = isPro 
      ? ['Opening Framework', 'Empirical Defense', 'Structural Expansion', 'Core Synthesis']
      : ['Initial Rebuttal', 'Empirical Counter-Warrant', 'Systemic Critique', 'Closing Summation'];
    
    const stage = stages[Math.min(stages.length - 1, Math.floor((roundNumber - 1) / 2))];
    const score = Number((8.6 + Math.random() * 0.9).toFixed(1));

    // Select stance-aligned citation if available
    const stanceCitations = citations.filter(c => c.stance === speakerRole);
    const selectedCitation = stanceCitations.length > 0 
      ? stanceCitations[Math.floor(Math.random() * stanceCitations.length)]
      : (citations.length > 0 ? citations[0] : null);
    const refTag = selectedCitation ? ` [${selectedCitation.tag}]` : '';

    let p1, p2;
    if (poi) {
      p1 = isPro
        ? `Addressing the moderator's Point of Information ("${poi}"), the affirmative affirms that empirical adaptations directly substantiate our baseline argument rather than detracting from it.`
        : `Regarding the moderator's Point of Information ("${poi}"), the negative notes that this intervention precisely exposes the uncalculated downstream friction and resource burdens in the affirmative position.`;
      p2 = `Empirical scrutiny confirms that incorporating this insight${refTag} further clarifies the fundamental trade-offs governing "${topic}". Balanced evaluation decisively supports our dialectic stance.`;
    } else if (isOpening) {
      if (isPro) {
        p1 = `Affirming "${topic}" rests on fundamental ethical, systemic, and practical merits. Analyzing the core drivers behind this proposition demonstrates that affirmative adoption directly resolves structural harms embedded in the status quo.`;
        p2 = `Empirical scrutiny confirms that embracing "${topic}" produces decisive positive externalities${refTag}. Establishing clear standards ensures long-term systemic stability, mitigating compounding harms and advancing collective well-being across operational domains.`;
      } else {
        p1 = `The affirmative framework regarding "${topic}" assumes an unverified equilibrium that real-world evidence consistently challenges. Prescribing this motion overlooks acute trade-offs and suppresses adaptive, decentralized decision-making.`;
        p2 = `Furthermore, unintended feedback loops and implementation constraints${refTag} introduce severe operational disruptions. True resilience emerges not from broad mandates, but from balanced, context-dependent evaluation of competing priorities.`;
      }
    } else if (isFinal) {
      if (isPro) {
        p1 = `In our closing synthesis on "${topic}", the affirmative has demonstrated that the long-term benefits decisively outweigh the transition frictions raised by the opposition.`;
        p2 = `The balance of empirical warrants${refTag} confirms that embracing this resolution preserves fundamental human flourishing. We urge a decisive verdict affirming "${topic}".`;
      } else {
        p1 = `The opposition has demonstrated that affirming "${topic}" introduces far greater systemic risks than the existing framework it seeks to replace.`;
        p2 = `Preserving voluntary flexibility and rigorous scrutiny${refTag} remains civilization's greatest defense against counterproductive overreach. The panel must render an unequivocal verdict for the negative.`;
      }
    } else {
      if (isPro) {
        p1 = `The negative objection relies on static assumptions that fail under dynamic systemic pressures. Proactive commitment to "${topic}" is essential to prevent cumulative attrition.`;
        p2 = `Rejecting this resolution${refTag} abandons key stakeholders to preventable downsides. Our proposed framework guarantees resilient baselines while advancing long-term systemic stability.`;
      } else {
        p1 = `The affirmative continues to evade core trade-offs inherent in "${topic}". Imposing sweeping imperatives inevitably diverts critical resources and introduces moral hazard.`;
        p2 = `Comparative analysis consistently favors targeted, adaptive frameworks${refTag} over sweeping mandates. Distorting established balances cannot generate authentic long-term stability.`;
      }
    }

    return {
      round: roundNumber,
      speaker: isPro ? 'Agent Pro' : 'Agent Con',
      role: isPro ? 'Affirmative' : 'Negative',
      stance: speakerRole,
      stage,
      score,
      scoreNote: isPro 
        ? `Principled warrants defending "${topic}"` 
        : `Critical refutation addressing core assertions of "${topic}"`,
      paragraphs: [p1, p2].filter(Boolean),
      isFallback: true,
      fallbackReason: this.lastError || 'Procedural dialectic synthesis active',
      addressedPoi: poi || null
    };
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
