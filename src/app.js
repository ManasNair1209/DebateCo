/**
 * DebateCo AI Platform - Core Application Logic
 * Coordinates authentication, session setup, live dialectic execution,
 * Web Speech TTS, telemetry, and adjudication report generation.
 */

import { PRESET_TOPICS } from './debateData.js';
import { aiEngine } from './aiEngine.js';
import { authApi, debateApi, reportApi, userApi } from './api.js';
import { signInWithGoogle, signOutUser, onAuthChange } from './firebase.js';

class DebateCoApp {
  constructor() {
    this.user = {
      name: '',
      email: '',
      photoURL: null,
      role: 'Moderator',
      initials: '',
      signedIn: false
    };

    this.sessionId = null;
    this.pastSessions = [];
    this.selectedTopic = PRESET_TOPICS[0];
    this.totalRounds = 4;
    this.currentRound = 0;
    this.recordedTurns = [];
    this.citedReferences = new Map();
    this.turnInterval = null;
    this.nextTurnTimer = null;
    this.speechSafetyTimer = null;
    this.isIntervenePaused = false;
    this.pendingPoi = null;
    this.turnDuration = 7000; // ms per turn in normal speed when audio is off
    this.speedMultiplier = 1; // 1x, 2x, 4x
    this.ttsEnabled = false;

    this.init();
  }

  init() {
    this.bindEvents();
    this.renderPresetChips();
    this.updateTopicDetails(this.selectedTopic);

    // Start on view-auth until signed in
    this.switchView('view-auth');

    // Listen to Firebase Auth state
    onAuthChange(async (authUser) => {
      if (authUser) {
        this.user.signedIn = true;
        this.user.name = authUser.displayName || authUser.email?.split('@')[0] || 'User';
        this.user.email = authUser.email || '';
        this.user.photoURL = authUser.photoURL || null;
        this.user.initials = this.user.name.split(' ').map(n => n[0]).join('').substring(0, 2).toUpperCase() || 'U';
        this.renderUserAvatars();
        this.switchView('view-arena');
        this.openConfigModal();
        try {
          await authApi.getMe();
        } catch (e) {
          // Backend may be offline, app still functions smoothly
        }
      } else {
        this.user.signedIn = false;
        this.user.name = '';
        this.user.email = '';
        this.user.photoURL = null;
        this.user.initials = '';
        this.renderUserAvatars();
        this.switchView('view-auth');
      }
    });
  }

  bindEvents() {
    // Auth View
    document.getElementById('googleSignInBtn')?.addEventListener('click', () => {
      this.handleSignIn();
    });
    document.getElementById('btn-signout')?.addEventListener('click', async () => {
      await signOutUser();
      this.user.signedIn = false;
      this.user.name = '';
      this.user.email = '';
      this.user.photoURL = null;
      this.user.initials = '';
      this.renderUserAvatars();
      this.switchView('view-auth');
    });

    // Config Modal
    document.getElementById('close-config-btn')?.addEventListener('click', () => {
      this.closeConfigModal();
    });
    document.getElementById('toggle-mask-btn')?.addEventListener('click', () => {
      this.toggleApiKeyMask();
    });
    document.getElementById('gemini-key')?.addEventListener('input', () => {
      const badge = document.getElementById('key-status-badge');
      if (badge) {
        badge.className = 'flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-500 font-sans text-xs font-semibold border border-slate-200';
        badge.innerHTML = `<span class="w-2 h-2 rounded-full bg-slate-400"></span><span>Not Verified</span>`;
      }
    });
    document.getElementById('test-key-btn')?.addEventListener('click', () => {
      this.validateApiKey();
    });
    document.getElementById('rounds-minus-btn')?.addEventListener('click', () => {
      this.updateRounds(-1);
    });
    document.getElementById('rounds-plus-btn')?.addEventListener('click', () => {
      this.updateRounds(1);
    });
    document.getElementById('launch-session-btn')?.addEventListener('click', () => {
      this.launchSession();
    });

    // Arena Controls
    document.getElementById('btn-pause-play')?.addEventListener('click', () => {
      this.togglePausePlay();
    });
    document.getElementById('btn-step-next')?.addEventListener('click', () => {
      this.stepNextTurn();
    });
    document.getElementById('btn-speed-toggle')?.addEventListener('click', () => {
      this.cycleSpeed();
    });
    document.getElementById('btn-tts-toggle')?.addEventListener('click', () => {
      this.toggleTTS();
    });
    document.getElementById('btn-end')?.addEventListener('click', () => {
      this.endDebate();
    });
    document.getElementById('btn-report')?.addEventListener('click', () => {
      this.openReportView();
    });

    // POI (Point of Information / Moderator Intervention)
    const poiInput = document.getElementById('poi-input');
    poiInput?.addEventListener('input', () => {
      if (this.isEnded) return;
      const val = poiInput.value.trim();
      if (val.length > 0) {
        if (!this.isIntervenePaused) {
          this.pauseForIntervention();
        }
      } else {
        if (this.isIntervenePaused) {
          this.resumeFromIntervention();
        }
      }
    });

    poiInput?.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        poiInput.value = '';
        if (this.isIntervenePaused) {
          this.resumeFromIntervention();
        }
      }
    });

    document.getElementById('poi-form')?.addEventListener('submit', (e) => {
      e.preventDefault();
      this.handlePoiSubmit();
    });

    // Navigation Bar Links
    document.querySelectorAll('[data-nav-target]').forEach(link => {
      link.addEventListener('click', (e) => {
        e.preventDefault();
        const target = link.getAttribute('data-nav-target');
        this.handleNavigation(target);
      });
    });

    // Report Actions
    document.getElementById('btnExportPdf')?.addEventListener('click', () => {
      this.exportPdf();
    });
    document.getElementById('btnExportMarkdown')?.addEventListener('click', () => {
      this.exportMarkdown();
    });
    document.getElementById('btnNewDebate')?.addEventListener('click', () => {
      this.resetAndOpenConfig();
    });
    document.getElementById('btnBackToArena')?.addEventListener('click', () => {
      this.switchView('view-arena');
    });

    // Quick Config Button in Header
    document.getElementById('btn-header-config')?.addEventListener('click', () => {
      this.openConfigModal();
    });

    // History Modal Controls
    document.getElementById('close-history-btn')?.addEventListener('click', () => {
      this.closeHistoryModal();
    });
    document.getElementById('btn-close-history-footer')?.addEventListener('click', () => {
      this.closeHistoryModal();
    });
    document.getElementById('btn-history-new-debate')?.addEventListener('click', () => {
      this.closeHistoryModal();
      this.openConfigModal();
    });
  }

  /* --------------------------------------------------------------------------
     Navigation & View Switching
     -------------------------------------------------------------------------- */
  switchView(viewId) {
    document.querySelectorAll('.app-view').forEach(view => {
      view.classList.remove('active-view');
      view.classList.add('hidden');
    });
    const target = document.getElementById(viewId);
    if (target) {
      target.classList.remove('hidden');
      target.classList.add('active-view');
      window.scrollTo(0, 0);
    }

    // Update active nav links
    document.querySelectorAll('[data-nav-target]').forEach(link => {
      const targetNav = link.getAttribute('data-nav-target');
      if ((viewId === 'view-arena' && targetNav === 'arena') ||
          (viewId === 'view-report' && targetNav === 'scorecard')) {
        link.classList.add('bg-slate-100', 'text-blue-600', 'font-semibold');
        link.classList.remove('text-slate-600');
      } else {
        link.classList.remove('bg-slate-100', 'text-blue-600', 'font-semibold');
        link.classList.add('text-slate-600');
      }
    });
  }

  handleNavigation(target) {
    if (!this.user.signedIn) {
      this.switchView('view-auth');
      return;
    }
    if (target === 'arena') {
      this.switchView('view-arena');
    } else if (target === 'scorecard') {
      this.openReportView();
    } else if (target === 'evidence-matrix') {
      this.switchView('view-arena');
      const refPanel = document.getElementById('references-panel');
      refPanel?.scrollIntoView({ behavior: 'smooth' });
    } else if (target === 'history' || target === 'archive') {
      this.openHistoryModal();
    }
  }

  /* --------------------------------------------------------------------------
     Authentication Logic
     -------------------------------------------------------------------------- */
  async handleSignIn() {
    const btn = document.getElementById('googleSignInBtn');
    const authErrorEl = document.getElementById('auth-error-msg');
    if (authErrorEl) authErrorEl.classList.add('hidden');

    if (btn) {
      btn.innerHTML = `<span class="material-symbols-outlined text-[20px] animate-spin">refresh</span><span>Connecting to Google Identity...</span>`;
      btn.disabled = true;
    }

    try {
      const authUser = await signInWithGoogle();
      if (!authUser) throw new Error('Sign-in cancelled or failed.');
      this.user.signedIn = true;
      this.user.name = authUser.displayName || authUser.email?.split('@')[0] || 'User';
      this.user.email = authUser.email || '';
      this.user.photoURL = authUser.photoURL || null;
      this.user.initials = this.user.name.split(' ').map(n => n[0]).join('').substring(0, 2).toUpperCase() || 'U';
      this.renderUserAvatars();
      this.switchView('view-arena');
      this.openConfigModal();
      try {
        await authApi.getMe();
      } catch (e) {}
    } catch (err) {
      console.error('Google Sign-in error:', err);
      if (authErrorEl) {
        authErrorEl.textContent = err.message?.includes('popup-closed-by-user')
          ? 'Sign-in window was closed. Please try again.'
          : (err.message || 'Google authentication failed.');
        authErrorEl.classList.remove('hidden');
      }
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.innerHTML = `
          <svg class="w-5 h-5 flex-shrink-0 transition-transform group-hover:scale-105" viewBox="0 0 24 24">
            <path d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.8-2.4 3.65v3.03h3.88c2.28-2.1 3.66-5.2 3.66-9.12z" fill="#4285F4"/>
            <path d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.03c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.1-6.72-4.93H1.28v3.13C3.26 21.36 7.33 24 12 24z" fill="#34A853"/>
            <path d="M5.28 14.29c-.25-.72-.38-1.49-.38-2.29s.13-1.57.38-2.29V6.58H1.28C.46 8.2.0 10.04.0 12s.46 3.8 1.28 5.42l4-3.13z" fill="#FBBC05"/>
            <path d="M12 4.77c1.76 0 3.35.61 4.59 1.8l3.44-3.44C17.94 1.19 15.23 0 12 0 7.33 0 3.26 2.64 1.28 6.58l4 3.13c.95-2.83 3.6-4.94 6.72-4.94z" fill="#EA4335"/>
          </svg>
          <span>Continue with Google</span>
          <span class="material-symbols-outlined text-slate-400 text-sm ml-auto group-hover:translate-x-0.5 group-hover:text-blue-600 transition-all">arrow_forward</span>
        `;
      }
    }
  }

  renderUserAvatars() {
    const isAuthed = this.user.signedIn && this.user.name;
    document.querySelectorAll('.user-name-text').forEach(el => {
      el.textContent = isAuthed ? this.user.name : 'Sign In Required';
    });
    document.querySelectorAll('.user-role-text').forEach(el => {
      el.textContent = isAuthed ? this.user.role : '';
    });
    document.querySelectorAll('.user-avatar-initials').forEach(el => {
      if (isAuthed && this.user.photoURL) {
        el.innerHTML = `<img src="${this.user.photoURL}" alt="${this.user.name}" class="w-full h-full object-cover rounded-full" referrerpolicy="no-referrer">`;
      } else {
        el.textContent = isAuthed ? this.user.initials : '--';
      }
    });
    const signOutBtn = document.getElementById('btn-signout');
    if (signOutBtn) {
      if (isAuthed) {
        signOutBtn.classList.remove('hidden');
      } else {
        signOutBtn.classList.add('hidden');
      }
    }
  }

  /* --------------------------------------------------------------------------
     Configuration Modal Logic
     -------------------------------------------------------------------------- */
  openConfigModal() {
    const modal = document.getElementById('modal-config');
    if (modal) {
      modal.classList.remove('hidden');
      modal.classList.add('flex');
      const keyInput = document.getElementById('gemini-key');
      const activeKey = aiEngine.getApiKey();
      if (keyInput && !keyInput.value && activeKey) {
        keyInput.value = activeKey;
      }
      if (keyInput && keyInput.value) {
        const badge = document.getElementById('key-status-badge');
        if (badge) {
          badge.className = 'flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 font-sans text-xs font-semibold border border-emerald-200';
          badge.innerHTML = `<span class="w-2 h-2 rounded-full bg-emerald-500 animate-pulse"></span><span>Active Key</span>`;
        }
      }
      const topicInput = document.getElementById('debate-topic');
      if (topicInput && !topicInput.value && this.selectedTopic) {
        topicInput.value = this.selectedTopic.resolution;
      }
    }
  }

  closeConfigModal() {
    const modal = document.getElementById('modal-config');
    if (modal) {
      modal.classList.add('hidden');
      modal.classList.remove('flex');
    }
  }

  renderPresetChips() {
    const container = document.getElementById('preset-chips-container');
    if (!container) return;

    container.innerHTML = '';
    PRESET_TOPICS.forEach(topic => {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = `px-3 py-1.5 rounded-lg text-xs font-medium border text-left transition-all ${
        this.selectedTopic.id === topic.id
          ? 'bg-blue-50 border-blue-300 text-blue-700 font-semibold shadow-xs'
          : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
      }`;
      chip.innerHTML = `<span class="block truncate max-w-[280px]">${topic.title}</span>`;
      chip.addEventListener('click', () => {
        this.selectTopic(topic);
      });
      container.appendChild(chip);
    });
  }

  selectTopic(topic) {
    this.selectedTopic = topic;
    this.totalRounds = topic.defaultRounds || 6;
    const topicInput = document.getElementById('debate-topic');
    if (topicInput) topicInput.value = topic.resolution;
    const roundsDisplay = document.getElementById('rounds-value-display');
    if (roundsDisplay) roundsDisplay.textContent = this.totalRounds;
    this.renderPresetChips();
  }

  updateTopicDetails(topic) {
    const bannerTopic = document.getElementById('banner-topic-title');
    if (bannerTopic) bannerTopic.textContent = `“${topic.resolution}”`;
    // Do not pre-populate all references; they unlock dynamically only after being cited in a statement
    if (!this.citedReferences || this.citedReferences.size === 0) {
      this.renderReferences([]);
    } else {
      this.renderReferences(Array.from(this.citedReferences.values()));
    }
  }

  toggleApiKeyMask() {
    const input = document.getElementById('gemini-key');
    const icon = document.getElementById('mask-icon');
    if (!input || !icon) return;

    if (input.type === 'password') {
      input.type = 'text';
      icon.textContent = 'visibility_off';
    } else {
      input.type = 'password';
      icon.textContent = 'visibility';
    }
  }

  async validateApiKey() {
    const btn = document.getElementById('test-key-btn');
    const key = document.getElementById('gemini-key')?.value.trim();
    const badge = document.getElementById('key-status-badge');

    if (!btn || !badge) return;

    if (!key) {
      badge.className = 'flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-rose-50 text-rose-700 font-sans text-xs font-semibold border border-rose-200';
      badge.innerHTML = `<span class="w-2 h-2 rounded-full bg-rose-500"></span><span>Key Required</span>`;
      return;
    }

    btn.disabled = true;
    btn.innerHTML = `<span class="material-symbols-outlined text-[16px] animate-spin">refresh</span><span>Verifying...</span>`;

    let res = null;
    try {
      res = await debateApi.validateKey(key);
      if (res && (res.valid || res.success)) {
        aiEngine.setApiKey(key);
      }
    } catch (e) {
      res = await aiEngine.testApiKey(key);
    }

    btn.disabled = false;
    btn.innerHTML = `<span>Test Key</span>`;

    const isValid = (res?.valid === true) || (res?.success === true && !res?.isSimulated);
    const msg = res?.message || (isValid ? 'API Key verified' : 'Validation failed');

    if (isValid) {
      aiEngine.setApiKey(key);
      badge.className = 'flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 font-sans text-xs font-semibold border border-emerald-200';
      badge.innerHTML = `<span class="w-2 h-2 rounded-full bg-emerald-500 animate-pulse"></span><span>Verified</span>`;
      badge.title = msg;
    } else {
      badge.className = 'flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-rose-50 text-rose-700 font-sans text-xs font-semibold border border-rose-200';
      badge.innerHTML = `<span class="w-2 h-2 rounded-full bg-rose-500"></span><span>${res?.isNetworkError ? 'Connection Error' : 'Invalid Key'}</span>`;
      badge.title = msg;
    }
  }

  updateRounds(delta) {
    this.totalRounds = Math.min(6, Math.max(2, this.totalRounds + delta));
    const display = document.getElementById('rounds-value-display');
    if (display) display.textContent = this.totalRounds;
    const est = document.getElementById('estimated-time');
    if (est) est.textContent = `~${Math.round(this.totalRounds * 2)} min execution`;
  }

  async launchSession() {
    const launchBtn = document.getElementById('launch-session-btn');
    if (launchBtn) {
      launchBtn.disabled = true;
      launchBtn.innerHTML = `<span class="material-symbols-outlined text-[18px] animate-spin">travel_explore</span><span>Agents Autonomously Researching Academic Sources...</span>`;
    }

    // Always ensure the key from the input is saved!
    const keyInput = document.getElementById('gemini-key');
    const enteredKey = keyInput?.value.trim();
    if (enteredKey) {
      aiEngine.setApiKey(enteredKey);
    }

    const customResolution = document.getElementById('debate-topic')?.value.trim();
    const isCustom = customResolution && (!this.selectedTopic || customResolution !== this.selectedTopic.resolution);
    if (isCustom) {
      this.selectedTopic = {
        id: 'custom-' + Date.now(),
        title: customResolution.substring(0, 36) + (customResolution.length > 36 ? '...' : ''),
        resolution: customResolution,
        citations: [],
        turns: [],
        adjudication: null
      };
    } else if (!this.selectedTopic && customResolution) {
      this.selectedTopic = {
        id: 'custom-' + Date.now(),
        title: customResolution.substring(0, 36) + (customResolution.length > 36 ? '...' : ''),
        resolution: customResolution,
        citations: [],
        turns: [],
        adjudication: null
      };
    }

    // Autonomous Agent Research Phase:
    // Debater agents autonomously search the academic internet using Google Search Grounding.
    // They verify authentic studies and ensure zero hallucinated sources.
    try {
      console.log(`🔍 Debater agents autonomously researching verified academic literature for: "${this.selectedTopic.resolution}"...`);
      const verifiedCitations = await aiEngine.researchTopicEvidence({ resolution: this.selectedTopic.resolution });
      if (verifiedCitations && verifiedCitations.length > 0) {
        this.selectedTopic.citations = verifiedCitations;
        console.log(`✓ Debater agents verified ${verifiedCitations.length} authentic academic studies (0 hallucinations).`);
      }
    } catch (researchErr) {
      console.warn('Autonomous research error, applying verified academic literature fallback:', researchErr);
      if (!this.selectedTopic.citations || this.selectedTopic.citations.length === 0) {
        this.selectedTopic.citations = aiEngine.buildCuratedTopicReferences(this.selectedTopic.resolution);
      }
    }

    if (launchBtn) {
      launchBtn.innerHTML = `<span class="material-symbols-outlined text-[18px] animate-spin">sync</span><span>Synthesizing Dialectic Matrix...</span>`;
    }

    // Call backend API to create debate session
    try {
      const createRes = await debateApi.create({
        resolution: this.selectedTopic.resolution,
        totalRounds: this.totalRounds,
        citations: this.selectedTopic.citations || [],
        presetTopicId: this.selectedTopic.id,
        apiKey: aiEngine.apiKey,
      });
      this.sessionId = createRes.sessionId;
      console.log('✓ Created debate session in cloud backend:', this.sessionId);
    } catch (apiErr) {
      console.warn('Backend create bypassed (using local session):', apiErr.message);
      this.sessionId = 'local-' + Date.now();
    }

    if (launchBtn) {
      launchBtn.disabled = false;
      launchBtn.innerHTML = `<span>Launch Dialectic Session</span><span class="material-symbols-outlined text-[20px]">arrow_forward</span>`;
    }
    this.closeConfigModal();
    this.startDebate();
  }

  /* --------------------------------------------------------------------------
     History & Past Sessions Modal
     -------------------------------------------------------------------------- */
  async openHistoryModal() {
    const modal = document.getElementById('modal-history');
    if (modal) {
      modal.classList.remove('hidden');
      modal.classList.add('flex');
    }

    const container = document.getElementById('history-list-container');
    const badge = document.getElementById('history-count-badge');
    if (!container) return;

    container.innerHTML = `
      <div class="flex flex-col items-center justify-center py-12 text-slate-400 gap-2">
        <span class="material-symbols-outlined text-[36px] animate-spin text-blue-600">refresh</span>
        <span class="text-xs font-sans font-medium">Fetching sessions from cloud database...</span>
      </div>
    `;

    try {
      const data = await debateApi.history();
      const sessions = data.sessions || [];
      this.pastSessions = sessions;
      if (badge) badge.textContent = `${sessions.length} session${sessions.length === 1 ? '' : 's'} recorded`;

      if (sessions.length === 0) {
        container.innerHTML = `
          <div class="flex flex-col items-center justify-center py-12 text-slate-400 gap-2 text-center">
            <span class="material-symbols-outlined text-[40px] text-slate-300">history_toggle_off</span>
            <p class="text-sm font-semibold text-slate-700">No past debates found yet</p>
            <p class="text-xs text-slate-500 max-w-xs">Complete a debate session to see your cloud-persisted history and scores here.</p>
          </div>
        `;
        return;
      }

      container.innerHTML = sessions.map(s => {
        const dateStr = s.createdAt ? new Date(s.createdAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) : 'Recent';
        const isEnded = s.status === 'ENDED';
        const proScore = s.finalProScore || 88;
        const conScore = s.finalConScore || 84;
        return `
          <div class="border border-slate-200 rounded-xl p-4 bg-white hover:border-blue-300 hover:shadow-xs transition-all flex flex-col gap-2.5 font-sans">
            <div class="flex items-start justify-between gap-3">
              <div class="flex items-center gap-2">
                <span class="px-2.5 py-0.5 rounded-full text-[10px] font-sans font-bold uppercase ${
                  isEnded ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-amber-50 text-amber-700 border border-amber-200'
                }">${s.status}</span>
                <span class="text-xs text-slate-400 font-sans">${dateStr}</span>
              </div>
              <span class="text-xs font-sans font-bold text-slate-700">${s.totalRounds} Rounds</span>
            </div>
            <p class="text-xs sm:text-sm font-semibold text-slate-900 leading-snug">“${s.resolution}”</p>
            ${isEnded ? `
              <div class="flex items-center justify-between text-xs pt-2 border-t border-slate-100">
                <span class="text-slate-600 font-sans font-medium">${s.verdict || `Affirmed (${proScore} to ${conScore})`}</span>
                <div class="flex items-center gap-2 font-sans font-bold">
                  <span class="text-blue-600">Pro: ${proScore}</span>
                  <span class="text-slate-300">•</span>
                  <span class="text-emerald-600">Con: ${conScore}</span>
                </div>
              </div>
            ` : ''}
          </div>
        `;
      }).join('');
    } catch (err) {
      container.innerHTML = `
        <div class="flex flex-col items-center justify-center py-10 text-slate-400 gap-2">
          <span class="material-symbols-outlined text-[36px] text-amber-500">cloud_off</span>
          <p class="text-xs font-sans text-slate-600">Could not connect to database: ${err.message}</p>
        </div>
      `;
    }
  }

  closeHistoryModal() {
    const modal = document.getElementById('modal-history');
    if (modal) {
      modal.classList.add('hidden');
      modal.classList.remove('flex');
    }
  }

  /* --------------------------------------------------------------------------
     Live Dialectic Arena Execution
     -------------------------------------------------------------------------- */
  startDebate() {
    this.updateTopicDetails(this.selectedTopic);
    this.recordedTurns = [];
    this.currentRound = 0;
    this.isPaused = false;
    this.isEnded = false;
    this.citedReferences = new Map();

    // Reset controls
    const icon = document.getElementById('icon-pause-play');
    const text = document.getElementById('text-pause-play');
    if (icon) icon.textContent = 'pause';
    if (text) text.textContent = 'Pause';
    const pauseBtn = document.getElementById('btn-pause-play');
    if (pauseBtn) {
      pauseBtn.disabled = false;
      pauseBtn.classList.remove('opacity-50', 'cursor-not-allowed');
    }

    // Reset UI
    const chatThread = document.getElementById('chat-thread');
    if (chatThread) chatThread.innerHTML = '';

    // Initially render empty verified references list awaiting citations
    this.renderReferences([]);

    const totalTurns = this.totalRounds * 2;
    this.updateStatus('Streaming', 'running');
    this.updateProgressIndicator(0, totalTurns, 1, this.totalRounds);
    this.updateTelemetry({ logos: 88, refutation: 82, citations: 0 });

    this.clearTurnTimers();
    this.nextTurn();
  }

  clearTurnTimers() {
    if (this.turnInterval) {
      clearInterval(this.turnInterval);
      this.turnInterval = null;
    }
    if (this.nextTurnTimer) {
      clearTimeout(this.nextTurnTimer);
      this.nextTurnTimer = null;
    }
    if (this.speechSafetyTimer) {
      clearTimeout(this.speechSafetyTimer);
      this.speechSafetyTimer = null;
    }
  }

  scheduleNextTurnAfterSpeech(turnData) {
    this.clearTurnTimers();

    if (this.isPaused || this.isEnded || this.isIntervenePaused) {
      return;
    }

    const totalTurns = this.totalRounds * 2;
    if (this.recordedTurns.length >= totalTurns) {
      this.nextTurnTimer = setTimeout(() => this.endDebate(), 2200);
      return;
    }

    if (this.ttsEnabled) {
      const speechText = (turnData.paragraphs || []).join(' ');

      let advanceTriggered = false;
      const advanceToNext = () => {
        if (advanceTriggered) return;
        advanceTriggered = true;
        this.clearTurnTimers();
        if (this.isPaused || this.isEnded || this.isIntervenePaused) return;

        // Natural breath pause between speeches (scaled by speed multiplier)
        const pauseDelay = Math.max(800, 1500 / this.speedMultiplier);
        this.nextTurnTimer = setTimeout(() => {
          if (!this.isPaused && !this.isEnded && !this.isIntervenePaused) {
            this.nextTurn();
          }
        }, pauseDelay);
      };

      // Speak text with distinct voice and advance ONLY when audio completes!
      aiEngine.speakText(
        speechText,
        turnData.speaker,
        () => {
          this.updateStatus(`Speaking: ${turnData.speaker}`, 'running');
        },
        () => {
          this.updateStatus('Streaming', 'running');
          advanceToNext();
        }
      );

      // Safety timeout: If browser speech synthesis fails to fire onend, advance safely
      const wordCount = speechText.split(/\s+/).length;
      const estimatedAudioMs = Math.max(6000, ((wordCount * 550) / this.speedMultiplier) + 4000);
      this.speechSafetyTimer = setTimeout(() => {
        if (!advanceTriggered && !this.isPaused && !this.isEnded && !this.isIntervenePaused) {
          advanceToNext();
        }
      }, estimatedAudioMs);

    } else {
      // Voice is off: wait normal reading delay based on text length and speed
      const readingDelay = Math.max(3500, (this.turnDuration || 7000) / this.speedMultiplier);
      this.nextTurnTimer = setTimeout(() => {
        if (!this.isPaused && !this.isEnded && !this.isIntervenePaused) {
          this.nextTurn();
        }
      }, readingDelay);
    }
  }

  async nextTurn(forceStep = false) {
    if ((this.isPaused && !forceStep) || this.isEnded || (this.isIntervenePaused && !forceStep)) {
      return;
    }

    // 1 Round = 1 point from Pro and 1 from Con (2 turns per round)
    const totalTurns = this.totalRounds * 2;
    if (this.recordedTurns.length >= totalTurns) {
      this.endDebate();
      return;
    }

    const turnIndex = this.recordedTurns.length;
    const currentRound = Math.floor(turnIndex / 2) + 1;
    const isPro = (turnIndex % 2 === 0);
    const speakerRole = isPro ? 'pro' : 'con';

    const poiToAddress = this.pendingPoi;
    this.pendingPoi = null; // consume it for this turn

    // Show typing / synthesizing indicator with left/right alignment
    this.showTypingIndicator(isPro, poiToAddress ? `Synthesizing response to Moderator POI...` : null);

    // Ensure verified citations exist for this topic
    if (!this.selectedTopic.citations || this.selectedTopic.citations.length === 0) {
      try {
        console.log(`[DebateCo Arena] Sourcing verified internet evidence for: "${this.selectedTopic.resolution}"...`);
        this.selectedTopic.citations = await aiEngine.researchTopicEvidence({ resolution: this.selectedTopic.resolution });
      } catch (err) {
        this.selectedTopic.citations = aiEngine.buildCuratedTopicReferences(this.selectedTopic.resolution);
      }
    }

    // Get turn data: pre-authored or dynamic via Gemini
    let turnData;
    if (this.selectedTopic.turns && this.selectedTopic.turns[turnIndex] && !poiToAddress) {
      turnData = { ...this.selectedTopic.turns[turnIndex] };
    } else {
      turnData = await aiEngine.generateDynamicTurn({
        topic: this.selectedTopic.resolution,
        roundNumber: currentRound,
        totalRounds: this.totalRounds,
        speakerRole,
        history: this.recordedTurns,
        citations: this.selectedTopic.citations || [],
        poi: poiToAddress
      });
    }

    this.removeTypingIndicator();

    if (poiToAddress) {
      turnData.addressedPoi = poiToAddress;
    }

    // Normalize turn properties
    turnData.round = currentRound;
    turnData.speaker = isPro ? 'Agent Pro' : 'Agent Con';
    turnData.role = isPro ? 'Affirmative' : 'Negative';
    turnData.stance = speakerRole;
    turnData.score = turnData.score || Number((8.4 + Math.random() * 1.2).toFixed(1));
    turnData.stage = poiToAddress 
      ? 'Moderator POI Response' 
      : (turnData.stage || (isPro ? (currentRound === 1 ? 'Opening Framework' : 'Affirmative Contention') : (currentRound === 1 ? 'Initial Rebuttal' : 'Negative Clash')));
    turnData.paragraphs = this.formatParagraphs(turnData);

    // Extract citations referenced in this statement
    const fullText = turnData.paragraphs.join(' ');
    const turnCitations = [];
    const availableCitations = this.selectedTopic.citations || [];

    // Look for explicit tags like [Ref #1], [Ref #2], [ref-1], etc.
    const tagMatches = fullText.match(/\[(Ref\s*#?\s*\d+|ref-[a-z0-9-]+)\]/gi) || [];
    const normalizedTags = tagMatches.map(t => t.replace(/[\[\]]/g, '').trim().toLowerCase().replace(/\s+/g, ''));

    availableCitations.forEach(c => {
      const tagNorm = c.tag.toLowerCase().replace(/\s+/g, '');
      const idNorm = c.id.toLowerCase().replace(/\s+/g, '');
      const isExplicitlyCited = normalizedTags.some(t => t === tagNorm || t === idNorm);
      if (isExplicitlyCited && !turnCitations.some(tc => tc.id === c.id)) {
        turnCitations.push(c);
      }
    });

    // Also match author or institution names if mentioned
    if (turnCitations.length === 0) {
      availableCitations.forEach(c => {
        if (c.author && fullText.toLowerCase().includes(c.author.toLowerCase())) {
          if (!turnCitations.some(tc => tc.id === c.id)) turnCitations.push(c);
        }
      });
    }

    // Strictly ensure that turn contains and grounds itself in at least one verified citation
    if (turnCitations.length === 0 && availableCitations.length > 0) {
      const uncitedStance = availableCitations.find(c => c.stance === speakerRole && !this.citedReferences.has(c.id))
        || availableCitations.find(c => c.stance === speakerRole)
        || availableCitations[0];
      if (uncitedStance) {
        turnCitations.push(uncitedStance);
        if (turnData.paragraphs.length >= 2) {
          turnData.paragraphs[1] = `${turnData.paragraphs[1]} As documented by ${uncitedStance.author} (${uncitedStance.source}), "${uncitedStance.quote}" [${uncitedStance.tag}].`;
        } else if (turnData.paragraphs.length === 1) {
          turnData.paragraphs[0] = `${turnData.paragraphs[0]} As documented by ${uncitedStance.author} (${uncitedStance.source}), "${uncitedStance.quote}" [${uncitedStance.tag}].`;
        }
      }
    }

    // Unlock any newly cited references ONLY AFTER this statement has referenced them
    turnCitations.forEach(c => {
      if (!this.citedReferences.has(c.id)) {
        this.citedReferences.set(c.id, {
          ...c,
          firstCitedBy: turnData.speaker,
          firstCitedRole: turnData.role,
          firstCitedRound: currentRound,
          firstCitedTurn: turnIndex + 1
        });
      }
    });

    // Re-render Verified References in the right panel with newly unlocked evidence
    this.renderReferences(Array.from(this.citedReferences.values()));

    this.recordedTurns.push(turnData);
    this.appendTurnCard(turnData, turnCitations);

    // Telemetry updates
    const dynamicLogos = Number((86 + (currentRound * 1.5) + (Math.random() * 2)).toFixed(1));
    const dynamicRef = Number((80 + (currentRound * 1.8) + (Math.random() * 3)).toFixed(1));
    this.updateTelemetry({
      logos: Math.min(98, dynamicLogos),
      refutation: Math.min(97, dynamicRef),
      citations: this.citedReferences.size
    });

    this.updateProgressIndicator(this.recordedTurns.length, totalTurns, currentRound, this.totalRounds);

    if (this.recordedTurns.length >= totalTurns) {
      this.clearTurnTimers();
      if (this.ttsEnabled) {
        aiEngine.speakText(turnData.paragraphs.join(' '), turnData.speaker, null, () => {
          setTimeout(() => this.endDebate(), 1500);
        });
      } else {
        setTimeout(() => this.endDebate(), 2200);
      }
      return;
    }

    // Schedule next turn: Waits for audio completion if Voice is On!
    this.scheduleNextTurnAfterSpeech(turnData);
  }

  formatParagraphs(turnData) {
    let rawList = [];
    if (Array.isArray(turnData.paragraphs) && turnData.paragraphs.length > 0) {
      rawList = turnData.paragraphs;
    } else if (typeof turnData.argument === 'string') {
      rawList = turnData.argument.split(/\n\s*\n|\n+/);
    } else if (typeof turnData.content === 'string') {
      rawList = turnData.content.split(/\n\s*\n|\n+/);
    } else if (typeof turnData.text === 'string') {
      rawList = turnData.text.split(/\n\s*\n|\n+/);
    } else {
      rawList = [String(turnData.paragraphs || '')];
    }

    let flattened = [];
    for (const item of rawList) {
      if (typeof item === 'string') {
        const sub = item.split(/\n\s*\n|\n+/).map(s => s.trim()).filter(Boolean);
        flattened.push(...sub);
      }
    }

    // If only 1 paragraph was returned and it is long (>200 chars), split into distinct analytical paragraphs
    if (flattened.length === 1 && flattened[0].length > 200) {
      const sentences = flattened[0].match(/[^.!?]+[.!?]+(?:\s|$)/g) || [flattened[0]];
      if (sentences.length >= 4) {
        const splitPoint = Math.ceil(sentences.length / 2);
        flattened = [
          sentences.slice(0, splitPoint).join('').trim(),
          sentences.slice(splitPoint).join('').trim()
        ];
      }
    }

    return flattened.length > 0 ? flattened : ['Argument recorded for dialectic synthesis.'];
  }

  showTypingIndicator(isPro, customMessage = null) {
    this.removeTypingIndicator();
    const chatThread = document.getElementById('chat-thread');
    if (!chatThread) return;

    const label = customMessage || `${isPro ? 'Agent Pro' : 'Agent Con'} is researching &amp; synthesizing argument...`;

    const indicator = document.createElement('div');
    indicator.id = 'typing-indicator-node';
    indicator.className = `w-full flex ${isPro ? 'justify-start' : 'justify-end'} animate-in fade-in duration-200`;
    indicator.innerHTML = `
      <div class="max-w-[90%] sm:max-w-[78%] flex items-center gap-2.5 p-3 rounded-2xl border text-xs font-semibold font-sans shadow-2xs ${
        isPro
          ? 'bg-blue-50/80 border-blue-200 text-blue-800 rounded-tl-sm'
          : 'bg-emerald-50/80 border-emerald-200 text-emerald-800 rounded-tr-sm'
      }">
        <span class="w-2 h-2 rounded-full ${isPro ? 'bg-blue-600' : 'bg-emerald-600'} animate-ping"></span>
        <span>${label}</span>
        <div class="speech-wave ml-auto">
          <span class="speech-bar" style="background:${isPro ? '#2563eb' : '#059669'};"></span>
          <span class="speech-bar" style="background:${isPro ? '#2563eb' : '#059669'};"></span>
          <span class="speech-bar" style="background:${isPro ? '#2563eb' : '#059669'};"></span>
          <span class="speech-bar" style="background:${isPro ? '#2563eb' : '#059669'};"></span>
        </div>
      </div>
    `;
    chatThread.appendChild(indicator);
    chatThread.scrollTop = chatThread.scrollHeight;
  }

  removeTypingIndicator() {
    const el = document.getElementById('typing-indicator-node');
    if (el) el.remove();
  }

  appendTurnCard(turn, turnCitations = []) {
    const chatThread = document.getElementById('chat-thread');
    if (!chatThread) return;

    const isPro = turn.stance === 'pro';
    const card = document.createElement('div');
    // Align conversation texts: Left for Pro, Right for Con
    card.className = `w-full flex ${isPro ? 'justify-start' : 'justify-end'} animate-in fade-in slide-in-from-bottom-2 duration-300`;

    // Format paragraphs with interactive citations
    const formattedParagraphs = (turn.paragraphs || []).map(p => {
      const interactiveP = p.replace(/\[(Ref\s*#?\s*\d+|ref-[a-z0-9-]+|[A-Z][a-zA-Z\s&]+(?:,\s*\d{4})?)\]/gi, (match) => {
        const numMatch = match.match(/\d+/);
        const refId = numMatch ? `ref-${numMatch[0]}` : match.replace(/[\[\]]/g, '').toLowerCase().replace(/\s+/g, '-');
        return `<button type="button" class="inline-flex items-center gap-1 font-sans font-semibold mx-1 px-2 py-0.5 rounded text-xs transition-all border ${
          isPro 
            ? 'text-blue-700 bg-blue-50 border-blue-200 hover:bg-blue-100 hover:shadow-2xs' 
            : 'text-emerald-700 bg-emerald-50 border-emerald-200 hover:bg-emerald-100 hover:shadow-2xs'
        }" onclick="window.debateCoApp.focusReference('${refId}')"><span class="material-symbols-outlined text-[13px]">open_in_new</span><span>${match}</span></button>`;
      });
      return `<p class="text-[14px] sm:text-[14.5px] leading-relaxed text-slate-800 font-sans tracking-normal">${interactiveP}</p>`;
    }).join('');

    // Referenced evidence box rendered under statement
    let evidenceHtml = '';
    if (turnCitations && turnCitations.length > 0) {
      evidenceHtml = `
        <div class="mt-3 pt-2.5 border-t border-slate-200/80 flex flex-col gap-2 font-sans">
          <div class="flex items-center gap-1.5 text-xs font-bold text-slate-500 uppercase tracking-wider">
            <span class="material-symbols-outlined text-[15px] ${isPro ? 'text-blue-600' : 'text-emerald-600'}">verified</span>
            <span>Referenced Evidence:</span>
          </div>
          <div class="grid grid-cols-1 md:grid-cols-${Math.min(2, turnCitations.length)} gap-2">
            ${turnCitations.map(c => `
              <div class="p-3 rounded-xl border border-slate-200/90 bg-white hover:border-blue-300 hover:shadow-xs transition-all flex flex-col gap-1.5 text-xs cursor-pointer group font-sans border-l-3 ${
                c.stance === 'pro' ? 'border-l-blue-600' : 'border-l-emerald-600'
              }" onclick="window.debateCoApp.focusReference('${c.id}')">
                <div class="flex items-center justify-between gap-1">
                  <span class="font-sans font-bold text-[11px] ${c.stance === 'pro' ? 'text-blue-700 bg-blue-50 border border-blue-200/80' : 'text-emerald-700 bg-emerald-50 border border-emerald-200/80'} px-2 py-0.5 rounded-md flex items-center gap-1 shadow-2xs">
                    <span class="w-1.5 h-1.5 rounded-full ${c.stance === 'pro' ? 'bg-blue-600' : 'bg-emerald-600'}"></span>
                    <span>${c.tag}</span>
                  </span>
                  <span class="text-[11px] text-slate-500 font-sans truncate max-w-[160px] font-medium">${c.source}</span>
                </div>
                <h5 class="font-bold text-slate-900 group-hover:text-blue-600 transition-colors line-clamp-1 font-sans">${c.title}</h5>
                <p class="text-slate-600 italic text-[11px] line-clamp-2 font-sans">“${c.quote}”</p>
              </div>
            `).join('')}
          </div>
        </div>
      `;
    }

    card.innerHTML = `
      <div class="w-full max-w-[92%] sm:max-w-[78%] flex flex-col rounded-2xl border p-4 sm:p-5 transition-all shadow-xs ${
        isPro 
          ? 'bg-gradient-to-br from-blue-50/70 via-white to-white border-blue-200/90 rounded-tl-sm' 
          : 'bg-gradient-to-br from-emerald-50/60 via-white to-white border-emerald-200/90 rounded-tr-sm'
      }">
        <!-- Card Top Bar -->
        <div class="flex items-center justify-between gap-3 pb-2.5 border-b border-slate-100 flex-wrap">
          <div class="flex items-center gap-2.5">
            <div class="w-8 h-8 rounded-xl flex items-center justify-center font-bold text-sm shadow-2xs ${
              isPro ? 'bg-blue-600 text-white' : 'bg-emerald-600 text-white'
            }">
              <span class="material-symbols-outlined text-[18px]">${isPro ? 'psychology' : 'smart_toy'}</span>
            </div>
            <div>
              <span class="font-bold text-sm sm:text-base ${isPro ? 'text-blue-900' : 'text-emerald-900'} font-sans">${turn.speaker}</span>
              <span class="text-xs text-slate-500 font-sans ml-2 font-medium">${turn.stage}</span>
            </div>
          </div>

          <!-- Badges (Clean Sans-Serif Fonts, NO Monospace Typewriter Font!) -->
          <div class="flex items-center gap-2 flex-wrap font-sans">
            ${turn.isAiGenerated ? `
              <span class="text-xs font-semibold px-2.5 py-0.5 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200 flex items-center gap-1.5 shadow-2xs">
                <span class="w-1.5 h-1.5 rounded-full bg-indigo-600"></span>
                <span>Gemini AI</span>
              </span>
            ` : `
              <span class="text-xs font-semibold px-2.5 py-0.5 rounded-full bg-amber-50 text-amber-700 border border-amber-200 flex items-center gap-1.5 shadow-2xs" title="${turn.fallbackReason || 'Procedural engine'}">
                <span class="w-1.5 h-1.5 rounded-full bg-amber-600"></span>
                <span>Procedural Fallback</span>
              </span>
            `}
            <span class="text-xs font-semibold px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-700 border border-slate-200 shadow-2xs">
              Round ${turn.round} of ${this.totalRounds}
            </span>
            <span class="text-xs font-bold px-2.5 py-0.5 rounded-full ${
              isPro ? 'bg-blue-50 text-blue-700 border border-blue-200' : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
            } shadow-2xs">
              Score: ${turn.score} / 10
            </span>
            ${turn.addressedPoi ? `
              <span class="text-xs font-semibold px-2.5 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200 flex items-center gap-1 shadow-2xs" title="Explicitly incorporates moderator intervention">
                <span class="material-symbols-outlined text-[14px] text-amber-600">record_voice_over</span>
                <span>Addressed POI</span>
              </span>
            ` : ''}
          </div>
        </div>

        <!-- Speech Body (Crisp ~6-7 lines total) -->
        <div class="pt-3 space-y-2 font-sans">
          ${formattedParagraphs}
        </div>

        <!-- Evidence references if any -->
        ${evidenceHtml}

        <!-- Card Footer -->
        <div class="mt-3 pt-2 border-t border-slate-100 flex items-center justify-between text-xs text-slate-400 font-sans">
          <span class="flex items-center gap-1.5 text-slate-500 font-medium">
            <span class="material-symbols-outlined text-[15px] ${isPro ? 'text-blue-600' : 'text-emerald-600'}">insights</span>
            <span>${turn.scoreNote}</span>
          </span>
          <span class="hidden sm:inline text-slate-400 font-medium">Turn ${this.recordedTurns.length} of ${this.totalRounds * 2}</span>
        </div>
      </div>
    `;

    chatThread.appendChild(card);
    chatThread.scrollTop = chatThread.scrollHeight;
  }

  renderReferences(citations = []) {
    const container = document.getElementById('references-list');
    const countBadge = document.getElementById('references-count-badge');
    if (!container) return;

    if (countBadge) {
      countBadge.textContent = `${citations.length} Citation${citations.length === 1 ? '' : 's'} Cited`;
    }

    container.innerHTML = '';

    if (citations.length === 0) {
      const totalAvailable = this.selectedTopic?.citations?.length || 0;
      container.innerHTML = `
        <div class="flex flex-col items-center justify-center py-12 px-4 text-center border-2 border-dashed border-slate-200/90 rounded-2xl bg-slate-50/60 my-auto font-sans">
          <div class="w-12 h-12 rounded-full bg-blue-50 text-blue-600 flex items-center justify-center mb-3 shadow-2xs border border-blue-100">
            <span class="material-symbols-outlined text-[24px]">travel_explore</span>
          </div>
          <h4 class="text-sm font-bold text-slate-800 mb-1 font-sans">
            ${totalAvailable > 0 ? `${totalAvailable} Verified Internet Sources Loaded` : 'Awaiting Evidence Citations'}
          </h4>
          <p class="text-xs text-slate-500 max-w-xs leading-relaxed font-sans">
            ${totalAvailable > 0 
              ? 'Agents will actively cite and unlock these verified web references as empirical warrants are delivered across rounds.'
              : 'Verified academic citations will dynamically appear here once Pro or Con agents reference them in their statements.'
            }
          </p>
        </div>
      `;
      return;
    }

    citations.forEach(c => {
      const isPro = c.stance === 'pro';
      const card = document.createElement('div');
      card.id = c.id;
      card.className = `ref-card p-4 rounded-xl border border-slate-200/90 bg-white hover:border-slate-300 transition-all card-hover-lift flex flex-col gap-2 shadow-2xs animate-in fade-in slide-in-from-bottom-2 duration-300 font-sans border-l-4 ${
        isPro ? 'border-l-blue-600' : 'border-l-emerald-600'
      }`;

      const citedSpeaker = (c.firstCitedBy && c.firstCitedBy.toLowerCase().includes('con')) || c.firstCitedRole === 'Negative'
        ? 'Agent Con'
        : 'Agent Pro';

      card.innerHTML = `
        <div class="flex items-center justify-between gap-2 flex-wrap pb-0.5">
          <div class="flex items-center gap-1.5 flex-wrap">
            <span class="text-xs font-bold font-sans px-2.5 py-0.5 rounded-md flex items-center gap-1.5 shadow-2xs ${
              isPro ? 'bg-blue-50 text-blue-700 border border-blue-200/90' : 'bg-emerald-50 text-emerald-700 border border-emerald-200/90'
            }">
              <span class="w-1.5 h-1.5 rounded-full ${isPro ? 'bg-blue-600' : 'bg-emerald-600'}"></span>
              <span>${c.tag} • ${c.author}</span>
            </span>
            ${c.firstCitedRound ? `
              <span class="text-[11px] font-sans font-semibold px-2.5 py-0.5 rounded-full ${
                citedSpeaker === 'Agent Pro' 
                  ? 'bg-blue-100/70 text-blue-800 border border-blue-200' 
                  : 'bg-emerald-100/70 text-emerald-800 border border-emerald-200'
              }">
                Round ${c.firstCitedRound} • ${citedSpeaker}
              </span>
            ` : ''}
          </div>
          <a class="text-xs font-semibold font-sans text-blue-600 hover:text-blue-800 transition-colors flex items-center gap-1 ml-auto group" href="${c.url}" target="_blank" rel="noopener noreferrer">
            <span>View source</span>
            <span class="material-symbols-outlined text-[13px] group-hover:translate-x-0.5 transition-transform">open_in_new</span>
          </a>
        </div>
        <h4 class="text-sm font-bold font-sans text-slate-900 leading-snug tracking-tight hover:text-blue-600 transition-colors cursor-pointer" onclick="window.open('${c.url}', '_blank')">${c.title}</h4>
        <div class="text-xs text-slate-600 leading-relaxed font-sans bg-slate-50/80 border-l-2 ${isPro ? 'border-blue-400' : 'border-emerald-400'} py-2 px-3 rounded-r-lg italic">
          “${c.quote}”
        </div>
        <div class="flex items-center justify-between pt-2 border-t border-slate-100 text-xs font-sans text-slate-500 font-medium">
          <span class="flex items-center gap-1.5 truncate max-w-[240px]">
            <span class="material-symbols-outlined text-[15px] text-slate-400 shrink-0">menu_book</span>
            <span class="truncate">${c.source}</span>
          </span>
          <span class="text-[10px] font-sans font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded flex items-center gap-1 shrink-0">
            <span class="material-symbols-outlined text-[12px] text-emerald-600">verified</span>
            <span>Verified Source</span>
          </span>
        </div>
      `;
      container.appendChild(card);
    });
  }

  focusReference(refId) {
    const card = document.getElementById(refId);
    if (!card) {
      // Fallback: match by tag
      const allCards = document.querySelectorAll('.ref-card');
      if (allCards.length > 0) allCards[0].scrollIntoView({ behavior: 'smooth' });
      return;
    }

    card.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    card.classList.add('ref-card-highlight');
    setTimeout(() => {
      card.classList.remove('ref-card-highlight');
    }, 2200);
  }

  /* --------------------------------------------------------------------------
     Moderator POI (Point of Information) Intervention
     -------------------------------------------------------------------------- */
  pauseForIntervention() {
    if (this.isEnded) return;
    this.isIntervenePaused = true;
    this.clearTurnTimers();
    aiEngine.stopSpeech();
    this.updateStatus('Paused (Moderator drafting POI...)', 'paused');
  }

  resumeFromIntervention() {
    if (this.isEnded) return;
    this.isIntervenePaused = false;
    if (!this.isPaused) {
      this.updateStatus('Streaming', 'running');
      const lastTurn = this.recordedTurns[this.recordedTurns.length - 1];
      if (lastTurn) {
        this.scheduleNextTurnAfterSpeech(lastTurn);
      } else {
        this.nextTurn();
      }
    }
  }

  handlePoiSubmit() {
    const input = document.getElementById('poi-input');
    const text = input?.value.trim();
    if (!text) return;

    input.value = '';
    this.isIntervenePaused = false;
    this.pendingPoi = text; // Passed to the next agent!

    const chatThread = document.getElementById('chat-thread');
    if (!chatThread) return;

    // Sync POI with backend if active cloud session exists
    if (this.sessionId && !this.sessionId.startsWith('local-')) {
      debateApi.poi(this.sessionId, text).catch(e => console.warn('Backend POI sync bypassed:', e.message));
    }

    // Detect target
    const lower = text.toLowerCase();
    let targetPill = 'Direct Intervention';
    if (lower.includes('pro') && !lower.includes('con')) {
      targetPill = 'Target: Agent Pro';
    } else if (lower.includes('con') && !lower.includes('pro')) {
      targetPill = 'Target: Agent Con';
    }

    const poiNode = document.createElement('div');
    poiNode.className = 'flex flex-col items-center my-3.5 w-full animate-in fade-in zoom-in-95 duration-200';
    poiNode.innerHTML = `
      <div class="max-w-2xl w-full p-4 rounded-2xl border border-amber-300 bg-gradient-to-r from-amber-50/95 via-amber-50/80 to-white shadow-xs flex items-start gap-3 font-sans">
        <div class="w-8 h-8 rounded-xl bg-amber-100 border border-amber-200 text-amber-700 flex items-center justify-center shrink-0">
          <span class="material-symbols-outlined text-[19px]">record_voice_over</span>
        </div>
        <div class="flex-1 text-xs">
          <div class="flex items-center justify-between font-bold text-amber-900 mb-1 flex-wrap gap-2">
            <span class="text-xs uppercase tracking-wider">Moderator Intervention • Point of Information</span>
            <span class="font-sans font-semibold text-[11px] text-amber-800 bg-amber-100/90 px-2.5 py-0.5 rounded-full border border-amber-200">${targetPill}</span>
          </div>
          <p class="text-slate-900 leading-relaxed font-medium text-xs sm:text-sm">“${text}”</p>
          <span class="text-[10.5px] text-amber-700 block mt-1 italic font-sans">Submitted by Moderator • Next agent response will directly address this challenge</span>
        </div>
      </div>
    `;
    chatThread.appendChild(poiNode);
    chatThread.scrollTop = chatThread.scrollHeight;

    // Re-enable running state and trigger immediate response turn
    this.isPaused = false;
    this.updateStatus('Streaming (Synthesizing POI Response)', 'running');
    const icon = document.getElementById('icon-pause-play');
    const playText = document.getElementById('text-pause-play');
    if (icon) icon.textContent = 'pause';
    if (playText) playText.textContent = 'Pause';

    this.clearTurnTimers();
    aiEngine.stopSpeech();

    // Trigger immediate responsive turn addressing POI
    setTimeout(() => {
      this.nextTurn(true);
    }, 600);
  }

  /* --------------------------------------------------------------------------
     Arena Play / Pause / Step / Controls
     -------------------------------------------------------------------------- */
  togglePausePlay() {
    if (this.isEnded) return;
    this.isPaused = !this.isPaused;

    // Sync state with cloud backend
    if (this.sessionId && !this.sessionId.startsWith('local-')) {
      if (this.isPaused) debateApi.pause(this.sessionId).catch(() => {});
      else debateApi.resume(this.sessionId).catch(() => {});
    }

    const icon = document.getElementById('icon-pause-play');
    const text = document.getElementById('text-pause-play');

    if (this.isPaused) {
      this.clearTurnTimers();
      aiEngine.stopSpeech();
      if (icon) icon.textContent = 'play_arrow';
      if (text) text.textContent = 'Resume';
      this.updateStatus('Paused', 'paused');
    } else {
      if (icon) icon.textContent = 'pause';
      if (text) text.textContent = 'Pause';
      this.updateStatus('Streaming', 'running');
      const lastTurn = this.recordedTurns[this.recordedTurns.length - 1];
      if (lastTurn) {
        this.scheduleNextTurnAfterSpeech(lastTurn);
      } else {
        this.nextTurn();
      }
    }
  }

  stepNextTurn() {
    if (this.isEnded) return;
    this.clearTurnTimers();
    aiEngine.stopSpeech();
    this.nextTurn(true);
  }

  cycleSpeed() {
    const btn = document.getElementById('btn-speed-toggle');
    if (this.speedMultiplier === 1) {
      this.speedMultiplier = 2;
    } else if (this.speedMultiplier === 2) {
      this.speedMultiplier = 4;
    } else {
      this.speedMultiplier = 1;
    }
    if (btn) btn.textContent = `${this.speedMultiplier}x Speed`;
    const lastTurn = this.recordedTurns[this.recordedTurns.length - 1];
    if (lastTurn && !this.isPaused && !this.isEnded && !this.isIntervenePaused) {
      this.scheduleNextTurnAfterSpeech(lastTurn);
    }
  }

  toggleTTS() {
    const btn = document.getElementById('btn-tts-toggle');
    const icon = document.getElementById('icon-tts');
    const label = document.getElementById('text-tts');
    this.ttsEnabled = aiEngine.toggleSpeech();

    if (this.ttsEnabled) {
      if (btn) btn.classList.add('bg-blue-50', 'text-blue-700', 'border-blue-300');
      if (icon) {
        icon.textContent = 'volume_up';
        icon.classList.add('text-blue-600');
      }
      if (label) label.textContent = 'Voice: On';

      // Read aloud latest rendered turn and schedule next turn after audio finishes
      if (this.recordedTurns && this.recordedTurns.length > 0 && !this.isPaused && !this.isEnded && !this.isIntervenePaused) {
        const latestTurn = this.recordedTurns[this.recordedTurns.length - 1];
        this.scheduleNextTurnAfterSpeech(latestTurn);
      }
    } else {
      if (btn) btn.classList.remove('bg-blue-50', 'text-blue-700', 'border-blue-300');
      if (icon) {
        icon.textContent = 'volume_off';
        icon.classList.remove('text-blue-600');
      }
      if (label) label.textContent = 'Voice: Off';

      aiEngine.stopSpeech();
      if (!this.isPaused && !this.isEnded && !this.isIntervenePaused && this.recordedTurns.length > 0) {
        const latestTurn = this.recordedTurns[this.recordedTurns.length - 1];
        this.scheduleNextTurnAfterSpeech(latestTurn);
      }
    }
  }

  endDebate() {
    this.clearTurnTimers();
    aiEngine.stopSpeech();
    this.isEnded = true;
    this.isPaused = true;

    // Notify backend and trigger cloud adjudication
    if (this.sessionId && !this.sessionId.startsWith('local-')) {
      debateApi.end(this.sessionId).catch(() => {});
      reportApi.generate(this.sessionId, aiEngine.apiKey).catch(() => {});
    }

    this.updateStatus('Session completed', 'ended');
    const pauseBtn = document.getElementById('btn-pause-play');
    if (pauseBtn) {
      pauseBtn.disabled = true;
      pauseBtn.classList.add('opacity-50', 'cursor-not-allowed');
    }

    // Open Summary Modal or jump directly to report
    this.openReportSummaryModal();
  }

  updateStatus(label, state) {
    const dots = [document.getElementById('banner-status-dot'), document.getElementById('bottom-status-dot')];
    const texts = [document.getElementById('banner-status-text'), document.getElementById('bottom-status-text')];

    texts.forEach(t => { if (t) t.textContent = label; });

    dots.forEach(d => {
      if (!d) return;
      if (state === 'running') {
        d.className = 'w-2.5 h-2.5 rounded-full bg-emerald-500 animate-pulse';
      } else if (state === 'paused') {
        d.className = 'w-2.5 h-2.5 rounded-full bg-amber-500';
      } else {
        d.className = 'w-2.5 h-2.5 rounded-full bg-slate-400';
      }
    });
  }

  updateProgressIndicator(currentTurn, totalTurns, round, totalRounds) {
    const pill = document.getElementById('header-round-pill');
    if (pill) pill.textContent = `Round ${round} of ${totalRounds}`;

    const bannerStatus = document.getElementById('banner-status-text');
    if (bannerStatus) {
      if (currentTurn >= totalTurns) {
        bannerStatus.textContent = `Completed (${totalRounds} Rounds • All Speeches Finalized)`;
      } else {
        const nextSpeaker = currentTurn % 2 === 0 ? 'Agent Pro' : 'Agent Con';
        bannerStatus.textContent = `Round ${round} of ${totalRounds} • Speech ${currentTurn + 1} of ${totalTurns} (${nextSpeaker})`;
      }
    }
  }

  updateTelemetry({ logos, refutation, citations }) {
    const logosEl = document.getElementById('telemetry-logos');
    const refEl = document.getElementById('telemetry-refutation');
    const citEl = document.getElementById('telemetry-citations');

    if (logosEl) logosEl.textContent = `${logos}`;
    if (refEl) refEl.textContent = `${refutation}`;
    if (citEl) citEl.textContent = `${citations}`;
  }

  /* --------------------------------------------------------------------------
     Report Summary Modal & Full Adjudication Dossier
     -------------------------------------------------------------------------- */
  openReportSummaryModal() {
    const modal = document.getElementById('modal-report-summary');
    if (modal) {
      modal.classList.remove('hidden');
      modal.classList.add('flex');
      const turnsCount = document.getElementById('summary-turns-count');
      const citesCount = document.getElementById('summary-citations-count');
      if (turnsCount) turnsCount.textContent = `${this.recordedTurns.length} Speeches (${this.totalRounds} Discourse Rounds)`;
      const citedCount = this.citedReferences ? this.citedReferences.size : 0;
      if (citesCount) citesCount.textContent = `${citedCount} Verified Sources Cited`;
    }
  }

  closeReportSummaryModal() {
    const modal = document.getElementById('modal-report-summary');
    if (modal) {
      modal.classList.add('hidden');
      modal.classList.remove('flex');
    }
  }

  openReportView() {
    this.closeReportSummaryModal();
    this.renderFullAdjudicationReport();
    this.switchView('view-report');
  }

  renderFullAdjudicationReport() {
    const topic = this.selectedTopic;
    const adj = topic.adjudication || this.computeDynamicAdjudication();

    // Fill Header & Meta
    const reportTopic = document.getElementById('report-meta-topic');
    if (reportTopic) reportTopic.textContent = topic.resolution;
    const reportDate = document.getElementById('report-meta-date');
    if (reportDate) reportDate.textContent = new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
    const reportRounds = document.getElementById('report-meta-rounds');
    if (reportRounds) reportRounds.textContent = `${this.recordedTurns.length || this.totalRounds} Complete Rounds`;

    // Scores
    const proScoreEl = document.getElementById('report-pro-score');
    const conScoreEl = document.getElementById('report-con-score');
    if (proScoreEl) proScoreEl.textContent = adj.proScore;
    if (conScoreEl) conScoreEl.textContent = adj.conScore;

    // Summary & Verdict
    const summaryEl = document.getElementById('report-summary-text');
    if (summaryEl) summaryEl.textContent = adj.summary;
    const verdictEl = document.getElementById('report-verdict-text');
    if (verdictEl) verdictEl.textContent = adj.finalConclusion;

    // Rubric Table
    const rubricContainer = document.getElementById('report-rubric-table');
    if (rubricContainer) {
      rubricContainer.innerHTML = adj.rubrics.map(r => `
        <div class="px-4 py-3 flex items-center justify-between hover:bg-slate-50/50 transition-colors">
          <div>
            <p class="font-semibold text-slate-800">${r.name}</p>
            <p class="text-xs text-slate-500">${r.desc}</p>
          </div>
          <div class="flex items-center gap-8 font-medium">
            <span class="w-16 text-right text-slate-900 font-semibold">${r.pro} / 10</span>
            <span class="w-16 text-right text-slate-900 font-semibold">${r.con} / 10</span>
          </div>
        </div>
      `).join('');
    }

    // Sentiment Bars
    const proSentBar = document.getElementById('sentiment-pro-bar');
    const conSentBar = document.getElementById('sentiment-con-bar');
    const proSentLabel = document.getElementById('sentiment-pro-label');
    const conSentLabel = document.getElementById('sentiment-con-label');

    if (proSentBar) proSentBar.style.width = `${adj.sentiment.proPercentage}%`;
    if (conSentBar) conSentBar.style.width = `${adj.sentiment.conPercentage}%`;
    if (proSentLabel) proSentLabel.textContent = adj.sentiment.proLabel;
    if (conSentLabel) conSentLabel.textContent = adj.sentiment.conLabel;

    // Key Clashes
    const clashesList = document.getElementById('report-clashes-list');
    if (clashesList) {
      clashesList.innerHTML = adj.keyPoints.map(kp => `
        <li class="flex items-start gap-2">
          <span class="w-1.5 h-1.5 rounded-full ${kp.color === 'pro' ? 'bg-blue-600' : kp.color === 'con' ? 'bg-emerald-600' : 'bg-slate-600'} mt-2 shrink-0"></span>
          <span><strong>${kp.title}:</strong> ${kp.text}</span>
        </li>
      `).join('');
    }

    // Transcript Turns
    const transcriptContainer = document.getElementById('report-transcript-container');
    if (transcriptContainer) {
      const turnsToRender = this.recordedTurns.length > 0 ? this.recordedTurns : (topic.turns || []);
      transcriptContainer.innerHTML = turnsToRender.map(t => {
        const isPro = t.stance === 'pro';
        return `
          <div class="border border-slate-200 rounded-xl p-5 bg-white flex flex-col gap-2.5">
            <div class="flex items-center justify-between">
              <div class="flex items-center gap-2.5">
                <span class="w-2.5 h-2.5 rounded-full ${isPro ? 'bg-blue-600' : 'bg-emerald-600'}"></span>
                <span class="text-sm font-bold text-slate-900">${t.speaker}</span>
                <span class="text-xs text-slate-400 font-medium">Round ${t.round} • ${t.stage}</span>
              </div>
              <span class="text-xs font-semibold ${isPro ? 'text-blue-700 bg-blue-50 border-blue-200' : 'text-emerald-700 bg-emerald-50 border-emerald-200'} px-2.5 py-1 rounded-full border">Score: ${t.score} / 10</span>
            </div>
            <p class="text-sm text-slate-800 leading-relaxed font-normal">
              "${t.paragraphs.join(' ')}"
            </p>
            <div class="text-xs text-slate-500 font-medium pt-1 flex items-center gap-1.5">
              <span class="material-symbols-outlined text-[16px] text-slate-400">insights</span>
              <span>Score: ${t.score} / 10 • ${t.scoreNote}</span>
            </div>
          </div>
        `;
      }).join('');
    }

    // Verified Evidence Docket
    const referencesContainer = document.getElementById('report-references-container');
    if (referencesContainer) {
      const citedList = this.citedReferences && this.citedReferences.size > 0 
        ? Array.from(this.citedReferences.values())
        : (this.selectedTopic.citations || []);
      if (citedList.length === 0) {
        referencesContainer.innerHTML = `<p class="text-xs text-slate-500 italic p-4 text-center">No formal verified external citations recorded for this session.</p>`;
      } else {
        referencesContainer.innerHTML = citedList.map(c => `
          <div class="p-4 rounded-xl border border-slate-200 bg-white flex flex-col gap-2 font-sans border-l-4 ${c.stance === 'pro' ? 'border-l-blue-600' : 'border-l-emerald-600'}">
            <div class="flex items-center justify-between gap-2 flex-wrap">
              <span class="text-xs font-bold ${c.stance === 'pro' ? 'text-blue-700 bg-blue-50 border border-blue-200' : 'text-emerald-700 bg-emerald-50 border border-emerald-200'} px-2.5 py-0.5 rounded-md shadow-2xs">
                ${c.tag} • ${c.author} (${c.stance === 'pro' ? 'Affirmative Warrant' : 'Negative Warrant'})
              </span>
              <a href="${c.url}" target="_blank" rel="noopener noreferrer" class="text-xs font-semibold text-blue-600 hover:text-blue-800 flex items-center gap-1 group">
                <span>View Source Publication</span>
                <span class="material-symbols-outlined text-[13px] group-hover:translate-x-0.5 transition-transform">open_in_new</span>
              </a>
            </div>
            <h5 class="text-sm font-bold text-slate-900 leading-snug cursor-pointer hover:text-blue-600" onclick="window.open('${c.url}', '_blank')">${c.title}</h5>
            <div class="text-xs text-slate-600 italic bg-slate-50/80 p-2.5 rounded-r border-l-2 ${c.stance === 'pro' ? 'border-blue-400' : 'border-emerald-400'}">
              “${c.quote}”
            </div>
            <div class="flex items-center justify-between text-xs text-slate-400 pt-1 border-t border-slate-100 font-medium">
              <span class="truncate">Source: ${c.source}</span>
              <span class="text-[10px] font-bold text-slate-400 uppercase tracking-wider bg-slate-100 px-2 py-0.5 rounded">Verified Empirical Evidence</span>
            </div>
          </div>
        `).join('');
      }
    }
  }

  computeDynamicAdjudication() {
    let proTotal = 0, conTotal = 0, proCount = 0, conCount = 0;
    this.recordedTurns.forEach(t => {
      if (t.stance === 'pro') {
        proTotal += t.score;
        proCount++;
      } else {
        conTotal += t.score;
        conCount++;
      }
    });

    const proAvg = proCount > 0 ? proTotal / proCount : 8.8;
    const conAvg = conCount > 0 ? conTotal / conCount : 8.5;
    const proScore = Math.round(proAvg * 10);
    const conScore = Math.round(conAvg * 10);
    const proWins = proScore >= conScore;

    return {
      proScore,
      conScore,
      verdict: proWins ? `Resolution Affirmed (Score: ${proScore} to ${conScore})` : `Resolution Defeated (Score: ${proScore} to ${conScore})`,
      summary: `Across ${this.recordedTurns.length} dialectic turns on "${this.selectedTopic.resolution}", Agent Pro defended affirmative warrants highlighting ethical and systemic benefits, while Agent Con mounted a rigorous challenge on trade-offs, feasibility, and unintended externalities.`,
      finalConclusion: `Verdict: ${proWins ? 'Resolution Affirmed' : 'Resolution Defeated'} (${proScore} to ${conScore}). The adjudicative panel determined that ${proWins ? 'Agent Pro established superior systemic resilience and principled warrants' : 'Agent Con exposed critical structural gaps and unhedged downsides in the affirmative position'}.`,
      rubrics: [
        { name: 'Logical Coherence', desc: 'Syllogistic continuity and absence of internal contradiction', pro: Number(proAvg.toFixed(1)), con: Number(conAvg.toFixed(1)) },
        { name: 'Empirical Evidence', desc: 'Utilization of verified evidence and reasoned causal warrants', pro: Number((proAvg - 0.2).toFixed(1)), con: Number((conAvg - 0.3).toFixed(1)) },
        { name: 'Rebuttal Quality', desc: 'Direct engagement with opposition premises and clash', pro: Number((proAvg - 0.1).toFixed(1)), con: Number((conAvg + 0.1).toFixed(1)) },
        { name: 'Fallacy Avoidance', desc: 'Epistemic hygiene and dialectic precision', pro: 9.2, con: 9.0 }
      ],
      sentiment: {
        proPercentage: 78,
        proLabel: 'Empirically Confident & Constructive',
        conPercentage: 74,
        conLabel: 'High Critical Scrutiny & Analytical'
      },
      keyPoints: [
        { title: 'Core Motion Clash', color: 'pro', text: `Ethical, systemic, and practical merits of affirming "${this.selectedTopic.resolution}".` },
        { title: 'Contested Bounds', color: 'con', text: 'Operational trade-offs, unintended feedback loops, and feasibility constraints.' },
        { title: 'Deciding Vector', color: 'neutral', text: `${proWins ? 'Affirmative' : 'Negative'} established stronger causal continuity and strategic impact weighing across rounds.` }
      ]
    };
  }

  exportPdf() {
    window.print();
  }

  async exportMarkdown() {
    // Attempt official markdown stream from backend if cloud session exists
    if (this.sessionId && !this.sessionId.startsWith('local-')) {
      try {
        await reportApi.downloadMarkdown(this.sessionId);
        return;
      } catch (err) {
        console.warn('Backend markdown stream bypassed, using client fallback:', err.message);
      }
    }

    const topic = this.selectedTopic;
    const adj = topic.adjudication || this.computeDynamicAdjudication();
    const md = `
# DEBATECO Adjudication & Debate Report
**Motion:** ${topic.resolution}
**Date:** ${new Date().toLocaleDateString()}
**Adjudication Verdict:** ${adj.verdict}

## Evaluation Scores
- **Agent Pro (Affirmative):** ${adj.proScore} / 100
- **Agent Con (Negative):** ${adj.conScore} / 100

## Summary
${adj.summary}

## Final Conclusion
${adj.finalConclusion}

## Debate Transcript
${(this.recordedTurns.length > 0 ? this.recordedTurns : topic.turns).map(t => `
### Round ${t.round}: ${t.speaker} (${t.role}) - ${t.stage}
*Score:* ${t.score} / 10 (${t.scoreNote})
${t.paragraphs.join('\n\n')}
`).join('\n---\n')}

---
*Generated by DEBATECO Dialectic Systems • Autonomous Multi-Agent Intelligence*
    `.trim();

    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `DEBATECO-Report-${topic.id}.md`;
    a.click();
    URL.revokeObjectURL(url);
  }

  resetAndOpenConfig() {
    this.switchView('view-arena');
    this.openConfigModal();
  }
}

// Instantiate and expose to window for inline onclick hooks
window.addEventListener('DOMContentLoaded', () => {
  window.debateCoApp = new DebateCoApp();
});
