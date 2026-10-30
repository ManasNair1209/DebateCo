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
      body: JSON.stringify({ resolution, totalRounds, citations, presetTopicId, apiKey }),
    }),

  /** Research live verified evidence from the web for a resolution. */
  research: ({ resolution, apiKey }) =>
    apiFetch('/api/debate/research', {
      method: 'POST',
      body: JSON.stringify({ resolution, apiKey }),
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
    body: JSON.stringify({ apiKey }),
  }),

  /** Fetch stored adjudication report. */
  get: (sessionId) => apiFetch(`/api/report/${sessionId}`),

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
