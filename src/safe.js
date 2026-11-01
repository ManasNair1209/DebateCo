/**
 * Output-safety helpers. Everything that originates from an LLM, a search result,
 * or user input must pass through these before being placed into innerHTML.
 */
const ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

export function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (ch) => ESCAPES[ch]);
}

/** Returns the URL only if it is http(s); otherwise '#'. Blocks javascript:/data: URLs. */
export function safeUrl(value) {
  try {
    const u = new URL(String(value ?? ''));
    return u.protocol === 'https:' || u.protocol === 'http:' ? escapeHtml(u.href) : '#';
  } catch {
    return '#';
  }
}

export const VERIFICATION_BADGE = {
  grounded: { label: 'Search-verified', title: 'This source was retrieved through live Google Search grounding.', tone: 'emerald', icon: 'verified' },
  curated: { label: 'Curated · verify', title: 'Hand-picked reference. Confirm the finding at the source.', tone: 'sky', icon: 'bookmark' },
  unverified: { label: 'Unverified', title: 'Proposed by the model without search confirmation. Check the source before relying on it.', tone: 'amber', icon: 'help' },
};

const TONES = {
  emerald: 'text-emerald-700 bg-emerald-50 border-emerald-200',
  sky: 'text-sky-700 bg-sky-50 border-sky-200',
  amber: 'text-amber-700 bg-amber-50 border-amber-200',
};

export function verificationBadgeHtml(citation) {
  const v = VERIFICATION_BADGE[citation?.verification] || VERIFICATION_BADGE.unverified;
  return `<span class="text-[10px] font-sans font-bold border px-2 py-0.5 rounded flex items-center gap-1 shrink-0 ${TONES[v.tone]}" title="${escapeHtml(v.title)}">
    <span class="material-symbols-outlined text-[12px]">${v.icon}</span><span>${v.label}</span></span>`;
}

/** Lightweight non-blocking notification. */
export function showToast(message, type = 'info') {
  let host = document.getElementById('toast-host');
  if (!host) {
    host = document.createElement('div');
    host.id = 'toast-host';
    host.setAttribute('role', 'status');
    host.setAttribute('aria-live', 'polite');
    host.className = 'fixed bottom-5 right-5 z-[100] flex flex-col gap-2 max-w-sm';
    document.body.appendChild(host);
  }
  const tone = { info: 'bg-slate-900 text-white', error: 'bg-rose-600 text-white', success: 'bg-emerald-600 text-white', warn: 'bg-amber-500 text-slate-900' }[type] || 'bg-slate-900 text-white';
  const el = document.createElement('div');
  el.className = `${tone} text-xs font-sans font-semibold px-4 py-3 rounded-xl shadow-lg`;
  el.textContent = message;
  host.appendChild(el);
  setTimeout(() => el.remove(), 6000);
}

/** Badge describing whether the cited page actually contains the claimed finding. */
export function quoteBadgeHtml(citation) {
  const q = citation?.quoteCheck;
  if (!q || q.status === 'unchecked') return '';
  const missing = q.numbersMissing?.length;
  let label; let title; let tone;
  if (missing) {
    label = 'Figure not on page';
    title = `The page does not contain: ${q.numbersMissing.slice(0, 4).join(', ')}. Treat the statistic with caution.`;
    tone = 'amber';
  } else if (q.status === 'confirmed') {
    label = 'Quote on page';
    title = 'The cited page contains this finding almost verbatim.';
    tone = 'emerald';
  } else if (q.status === 'partial') {
    label = 'Paraphrase';
    title = 'The page contains parts of this finding; the wording is a paraphrase.';
    tone = 'sky';
  } else {
    label = 'Not found on page';
    title = 'The finding could not be located on the cited page (it may be paraphrased, paywalled or on another page).';
    tone = 'amber';
  }
  return `<span class="text-[10px] font-sans font-bold border px-2 py-0.5 rounded flex items-center gap-1 shrink-0 ${TONES[tone]}" title="${escapeHtml(title)}">
    <span class="material-symbols-outlined text-[12px]">${missing ? 'warning' : q.status === 'confirmed' ? 'task_alt' : 'manage_search'}</span><span>${label}</span></span>`;
}
