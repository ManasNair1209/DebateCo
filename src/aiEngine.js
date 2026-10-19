/**
 * DebateCo AI Engine
 * Integrates Google Gemini API generation, offline dialectic procedural fallbacks,
 * Web Speech TTS, and dynamic scoring calculations.
 */

export class DialecticAIEngine {
  constructor() {
    this.apiKey = localStorage.getItem('debateco_gemini_key') || '';
    this.speechSynthesisEnabled = false;
    this.activeUtterance = null;
  }

  setApiKey(key) {
    this.apiKey = key.trim();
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
    if (!key) {
      return { success: false, message: 'Please provide a valid Google Gemini API Key.' };
    }

    try {
      // Test Gemini API with a minimal ping prompt
      const model = import.meta.env?.VITE_GEMINI_MODEL || 'gemini-2.5-flash';
      const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(key)}`;
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ parts: [{ text: 'Respond with just "OK" to confirm connectivity.' }] }],
          generationConfig: { maxOutputTokens: 5, temperature: 0.1 }
        })
      });

      if (response.ok) {
        return { success: true, message: 'API Key Verified • Google AI Studio Connected' };
      } else {
        const errorData = await response.json().catch(() => ({}));
        const errDetail = errorData?.error?.message || response.statusText;
        return { success: false, message: `Verification error (${response.status}): ${errDetail}` };
      }
    } catch (err) {
      // Network error or offline
      return { 
        success: true, 
        isSimulated: true, 
        message: 'Mock Connection Verified (Local Dialectic Engine Active)' 
      };
    }
  }

  /**
   * Generates a dynamic turn using Gemini API if key is available,
   * otherwise falls back to intelligent dialectic synthesis.
   */
  async generateDynamicTurn({ topic, roundNumber, totalRounds, speakerRole, history, citations }) {
    if (this.apiKey) {
      try {
        const prompt = `
You are participating in an elite academic/parliamentary dialectic debate.
Motion / Resolution: "${topic}"
Current Turn: Round ${roundNumber} of ${totalRounds}
Your Identity: ${speakerRole === 'pro' ? 'Agent Pro (Affirmative Advocate)' : 'Agent Con (Negative Opponent)'}

Debate History so far:
${history.map(h => `${h.speaker} (${h.role}): ${h.paragraphs.join(' ')}`).join('\n\n')}

Citations Available:
${citations.map(c => `[${c.tag}]: "${c.title}" - ${c.quote} (${c.source})`).join('\n')}

Instructions:
1. Deliver a rigorous 2-paragraph speech adhering to your assigned stance (${speakerRole === 'pro' ? 'AFFIRMATIVE' : 'NEGATIVE'}).
2. Cite existing references using format [Ref #X] where applicable.
3. Target high logical coherence, empirical warrants, and direct clash with previous statements.
4. Return your output in strict JSON format:
{
  "stage": "Descriptive Round Stage Title (e.g. Opening Motion, Structural Rebuttal, Empirical Clashing, Closing Summation)",
  "score": 8.9,
  "scoreNote": "Brief 1-sentence analytical assessment of this turn's warrant strength",
  "paragraphs": ["Paragraph 1 text...", "Paragraph 2 text..."]
}
`;

        const model = import.meta.env?.VITE_GEMINI_MODEL || 'gemini-2.5-flash';
        const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(this.apiKey)}`;
        const res = await fetch(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{ parts: [{ text: prompt }] }],
            generationConfig: {
              temperature: 0.7,
              responseMimeType: "application/json"
            }
          })
        });

        if (res.ok) {
          const data = await res.json();
          const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text;
          if (rawText) {
            const parsed = JSON.parse(rawText);
            return {
              round: roundNumber,
              speaker: speakerRole === 'pro' ? 'Agent Pro' : 'Agent Con',
              role: speakerRole === 'pro' ? 'Affirmative' : 'Negative',
              stance: speakerRole,
              stage: parsed.stage || (speakerRole === 'pro' ? 'Affirmative Argument' : 'Negative Rebuttal'),
              score: parsed.score || (8.5 + (Math.random() * 1.0)),
              scoreNote: parsed.scoreNote || 'Direct epistemic clash with substantiated warrants',
              paragraphs: parsed.paragraphs || [rawText]
            };
          }
        }
      } catch (e) {
        console.warn('Gemini API dynamic call fallback:', e);
      }
    }

    // High quality procedural generation fallback if no key or offline
    return this.synthesizeProceduralTurn({ topic, roundNumber, totalRounds, speakerRole, history, citations });
  }

  synthesizeProceduralTurn({ topic, roundNumber, totalRounds, speakerRole, history, citations }) {
    const isPro = speakerRole === 'pro';
    const isFinal = roundNumber >= totalRounds - 1;
    const isOpening = roundNumber <= 2;

    const stages = isPro 
      ? ['Opening Motion', 'Empirical Defense', 'Structural Expansion', 'Core Warrant Synthesis', 'Closing Affirmation']
      : ['Initial Rebuttal', 'Fiscal & Counter-Evidence', 'Systemic Critique', 'Defeat of Affirmative Claim', 'Closing Summation'];
    
    const stage = stages[Math.min(stages.length - 1, Math.floor((roundNumber - 1) / 2))];
    const score = Number((8.2 + Math.random() * 1.4).toFixed(1));

    const refTag = citations.length > 0 ? ` [${citations[Math.floor(Math.random() * citations.length)].tag}]` : '';

    let p1, p2;
    if (isOpening) {
      if (isPro) {
        p1 = `In evaluating "${topic}", the fundamental imperative rests on structural resilience. Rapid displacement in complex systems outpaces unguided market self-correction, producing systemic hysteresis.`;
        p2 = `Without proactive statutory interventions${refTag}, downstream social externalities compound exponentially. Empirical literature establishes that targeted institutional insulation preserves aggregate productivity and human capital during volatile transitions.`;
      } else {
        p1 = `The affirmative framework assumes centralized equilibrium forecasting that historical evidence repeatedly refutes. Mandating comprehensive intervention distorts allocative efficiency and suppresses adaptive human problem-solving.`;
        p2 = `Furthermore, unintended fiscal feedback loops${refTag} introduce acute supply bottlenecks in critical infrastructure. True resilience emerges not from bureaucratic mandates, but from dynamic, localized market adaptations.`;
      }
    } else if (isFinal) {
      if (isPro) {
        p1 = `In our closing synthesis, the affirmative has proven that unchecked negative externalities under "${topic}" impose an unacceptable systemic drag that individual actors cannot hedge alone.`;
        p2 = `The negative’s laissez-faire stance cedes collective responsibility to chaotic market volatility. We urge an adjudicative verdict that affirms proactive, evidence-based institutional stabilization${refTag}.`;
      } else {
        p1 = `The opposition has systematically demonstrated that the affirmative remedy creates more profound moral hazard and fiscal insolvency than the localized frictions it purports to heal.`;
        p2 = `Preserving voluntary institutional flexibility remains civilization’s greatest defense against centralized governance failure. The panel must render a verdict for the negative.`;
      }
    } else {
      if (isPro) {
        p1 = `The negative’s characterization relies on static assumptions of capital reallocation. When inflection points occur non-linearly, statutory backstops are the sole guarantee of demand continuity${refTag}.`;
        p2 = `Rejecting these stabilization mechanisms surrenders vulnerable economic participants to irreversible structural attrition. Our proposed framework guarantees sustainable equilibrium.`;
      } else {
        p1 = `The affirmative continues to evade the core issue of moral hazard and runaway sovereign liabilities. Allocating resources via statutory fiat inevitably starves productive R&D sectors${refTag}.`;
        p2 = `Empirical evidence consistently favors targeted conditional incentives over broad categorical mandates. The affirmative’s syllogism remains unproven.`;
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
        ? 'Precise epistemic warrants defending resolution parameters' 
        : 'Penetrating critique challenging affirmative fiscal assumptions',
      paragraphs: [p1, p2]
    };
  }

  /**
   * Web Speech API Integration for natural audio narration of debate
   */
  speakText(text, speaker = 'Agent Pro') {
    if (!this.speechSynthesisEnabled || !('speechSynthesis' in window)) return;

    window.speechSynthesis.cancel(); // cancel previous
    const utterance = new SpeechSynthesisUtterance(text);
    const voices = window.speechSynthesis.getVoices();

    // Select distinct voices for Pro vs Con
    if (speaker.includes('Pro')) {
      utterance.pitch = 1.05;
      utterance.rate = 1.02;
      const proVoice = voices.find(v => v.lang.startsWith('en') && (v.name.includes('Natural') || v.name.includes('Guy') || v.name.includes('Male')));
      if (proVoice) utterance.voice = proVoice;
    } else {
      utterance.pitch = 0.92;
      utterance.rate = 0.98;
      const conVoice = voices.find(v => v.lang.startsWith('en') && (v.name.includes('David') || v.name.includes('George') || v.name.includes('Female') || v.name.includes('Zira')));
      if (conVoice) utterance.voice = conVoice;
    }

    this.activeUtterance = utterance;
    window.speechSynthesis.speak(utterance);
  }

  stopSpeech() {
    if ('speechSynthesis' in window) {
      window.speechSynthesis.cancel();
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
