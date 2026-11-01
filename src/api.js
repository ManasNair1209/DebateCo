/**
 * DebateCo - Backend API Client
 * All calls to the Express server go through this module.
 * Automatically attaches Firebase ID token to every request.
 */
import { getIdToken } from './firebase.js';

const API_URL = import.meta.env.VITE_API_URL !== undefined && import.meta.env.VITE_API_URL !== ''
  ? import.meta.env.VITE_API_URL
  : '';

// ──────────────────────────────────────────────────────────────────────────────
// HTTP Helpers
// ──────────────────────────────────────────────────────────────────────────────

async function authHeaders() {
  const token = await getIdToken();
  return {
    'Content-Type': 'application/json',
    'Authorization': `Bearer ${token}`,
  };
}

async function apiFetch(path, options = {}) {
  const headers = await authHeaders();
  const res = await fetch(`${API_URL}${path}`, {
    ...options,
    headers: { ...headers, ...(options.headers || {}) },
  });

  const data = await res.json().catch(() => ({ error: 'PARSE_ERROR', message: res.statusText }));

  if (!res.ok) {
    const err = new Error(data.message || `API error ${res.status}`);
    err.status = res.status;
    err.code = data.error;
    throw err;
  }

  return data;
}

// ──────────────────────────────────────────────────────────────────────────────
// Auth API
// ──────────────────────────────────────────────────────────────────────────────

export const authApi = {
  /** Upserts user profile after sign-in. Call once immediately after Google sign-in. */
  getMe: () => apiFetch('/api/auth/me'),

  /** Signal logout to server (cleanup hooks). */
  logout: () => apiFetch('/api/auth/logout', { method: 'POST' }),

  /** Update display name. */
  updateProfile: (name) => apiFetch('/api/auth/profile', {
    method: 'PATCH',
    body: JSON.stringify({ name }),
  }),
};

// ──────────────────────────────────────────────────────────────────────────────
// Debate API
// ──────────────────────────────────────────────────────────────────────────────

export const debateApi = {
  /** Validate a Gemini API key. Returns { valid, message }. */
  validateKey: (apiKey) => apiFetch('/api/debate/validate-key', {
    method: 'POST',
    body: JSON.stringify({ apiKey }),
  }),

  /** Create a new debate session. Returns { sessionId, session }. */
  create: ({ resolution, totalRounds, citations, presetTopicId, apiKey }) =>
    apiFetch('/api/debate/create', {
      method: 'POST',
      body: JSON.stringify({ resolution, totalRounds, citations, presetTopicId, apiKey: apiKey || undefined }),
    }),

  /** Research live verified evidence from the web for a resolution. */
  research: ({ resolution, apiKey }) =>
    apiFetch('/api/debate/research', {
      method: 'POST',
      body: JSON.stringify({ resolution, apiKey: apiKey || undefined }),
    }),

  /** Get session details + turns (one-time fetch). */
  get: (sessionId) => apiFetch(`/api/debate/${sessionId}`),

  /**
   * Start the AI debate engine on the server.
   * Engine runs async; turns are pushed to Firestore (listen via listenToTurns).
   */
  start: (sessionId, apiKey) => apiFetch(`/api/debate/${sessionId}/start`, {
    method: 'POST',
    body: JSON.stringify({ apiKey }),
  }),

  /** Generate + persist the next speech (server consumes any queued POI). Returns { turn, done, turnIndex, totalTurns }. */
  turn: (sessionId, apiKey) => apiFetch(`/api/debate/${sessionId}/turn`, {
    method: 'POST',
    body: JSON.stringify({ apiKey: apiKey || undefined }),
  }),

  /**
   * Same as turn(), but streams the speech while it is written. `onDraft(paragraphs)` fires as
   * text arrives; the promise resolves with the final { turn, citations, done, ... } payload.
   * Throws an Error with .code/.status exactly like turn() so callers can share handling.
   */
  turnStream: async (sessionId, apiKey, onDraft) => {
    const headers = await authHeaders();
    const res = await fetch(`${API_URL}/api/debate/${sessionId}/turn/stream`, {
      method: 'POST',
      headers: { ...headers, Accept: 'text/event-stream' },
      body: JSON.stringify({ apiKey: apiKey || undefined }),
    });
    if (!res.ok || !res.body) {
      const data = await res.json().catch(() => ({}));
      throw Object.assign(new Error(data.message || `API error ${res.status}`), { status: res.status, code: data.error });
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let final = null;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const blocks = buffer.split('\n\n');
      buffer = blocks.pop();
      for (const block of blocks) {
        const event = /^event: (.+)$/m.exec(block)?.[1];
        const raw = /^data: (.+)$/m.exec(block)?.[1];
        if (!event || !raw) continue;
        const data = JSON.parse(raw);
        if (event === 'draft') onDraft?.(data.paragraphs);
        else if (event === 'turn') final = data;
        else if (event === 'error') throw Object.assign(new Error(data.message), { status: data.status, code: data.code });
      }
    }
    if (!final) throw Object.assign(new Error('The stream ended before the speech was complete.'), { code: 'STREAM_INTERRUPTED' });
    return final;
  },

  /** Pause the running debate engine. */
  pause: (sessionId) => apiFetch(`/api/debate/${sessionId}/pause`, { method: 'PATCH' }),

  /** Resume a paused debate engine. */
  resume: (sessionId) => apiFetch(`/api/debate/${sessionId}/resume`, { method: 'PATCH' }),

  /** Force-end the debate and trigger report generation. */
  end: (sessionId) => apiFetch(`/api/debate/${sessionId}/end`, { method: 'POST' }),

  /** Inject a moderator Point of Information. */
  poi: (sessionId, message) => apiFetch(`/api/debate/${sessionId}/poi`, {
    method: 'POST',
    body: JSON.stringify({ message }),
  }),

  /** Get user's past debate sessions. */
  history: () => apiFetch('/api/debate/history'),

  /** Delete (soft) a debate session. */
  delete: (sessionId) => apiFetch(`/api/debate/${sessionId}`, { method: 'DELETE' }),
};

// ──────────────────────────────────────────────────────────────────────────────
// Report API
// ──────────────────────────────────────────────────────────────────────────────

export const reportApi = {
  /** Generate AI adjudication report for a session. */
  generate: (sessionId, apiKey) => apiFetch(`/api/report/${sessionId}/generate`, {
    method: 'POST',
    body: JSON.stringify({ apiKey: apiKey || undefined }),
  }),

  /** Fetch stored adjudication report. */
  get: (sessionId) => apiFetch(`/api/report/${sessionId}`),

  /** Create (or re-enable) a public read-only replay link. Returns { shareToken, path }. */
  share: (sessionId) => apiFetch(`/api/report/${sessionId}/share`, { method: 'POST' }),

  /** Revoke the public link. */
  unshare: (sessionId) => apiFetch(`/api/report/${sessionId}/share`, { method: 'DELETE' }),

  /** Trigger Markdown download (streams file). */
  downloadMarkdown: async (sessionId) => {
    const token = await getIdToken();
    const res = await fetch(`${API_URL}/api/report/${sessionId}/markdown`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) throw new Error('Failed to download Markdown report.');
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `DEBATECO-Report-${sessionId.slice(0, 8)}.md`;
    a.click();
    URL.revokeObjectURL(url);
  },
};

// ──────────────────────────────────────────────────────────────────────────────
// User API
// ──────────────────────────────────────────────────────────────────────────────

export const userApi = {
  profile: () => apiFetch('/api/user/profile'),
  stats: () => apiFetch('/api/user/stats'),
  deleteAccount: () => apiFetch('/api/user/account', { method: 'DELETE' }),
};

// ──────────────────────────────────────────────────────────────────────────────
// Public API (no authentication)
// ──────────────────────────────────────────────────────────────────────────────

export const publicApi = {
  /** Read-only replay of a shared debate. */
  get: async (token) => {
    const res = await fetch(`${API_URL}/api/public/${encodeURIComponent(token)}`);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw Object.assign(new Error(data.message || 'Shared debate not found.'), { status: res.status });
    return data;
  },
};
