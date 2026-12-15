// Display formats and small helpers for request records.
export function fmtBytes(n) {
  if (n == null || Number.isNaN(n)) return '—';
  if (n < 1024) return n + ' B';
  if (n < 1024 * 1024) return (n / 1024).toFixed(n < 10240 ? 1 : 0) + ' KB';
  return (n / 1024 / 1024).toFixed(1) + ' MB';
}

export function fmtMs(n) {
  if (n == null) return '—';
  if (n < 1000) return Math.round(n) + ' ms';
  return (n / 1000).toFixed(n < 10000 ? 2 : 1) + ' s';
}

export function fmtTime(ts) {
  const d = new Date(ts);
  const p = (x, l = 2) => String(x).padStart(l, '0');
  return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}.${p(d.getMilliseconds(), 3)}`;
}

export function getHeader(headers, name) {
  const lower = name.toLowerCase();
  for (const k of Object.keys(headers || {})) if (k.toLowerCase() === lower) return headers[k];
  return '';
}

export function headerEntries(headers) {
  return Object.entries(headers || {})
    .filter(([k]) => !k.startsWith(':'))
    .sort(([a], [b]) => a.localeCompare(b));
}

export function pathOf(url) {
  try {
    const u = new URL(url);
    return (u.pathname || '/') + u.search;
  } catch {
    return url;
  }
}

export function queryOf(url) {
  try {
    return [...new URL(url).searchParams].map(([name, value]) => ({ name, value }));
  } catch {
    return [];
  }
}

/** Family of a request, for the filters. */
export function typeGroup(rec) {
  switch (rec.resourceType) {
    case 'Fetch':
    case 'XHR':
      return 'api';
    case 'Document':
      return 'doc';
    case 'Script':
      return 'js';
    case 'Stylesheet':
      return 'css';
    case 'Image':
      return 'img';
    case 'Font':
      return 'font';
    case 'Media':
      return 'media';
    case 'WebSocket':
      return 'ws';
    default:
      return 'other';
  }
}

export const TYPE_LABELS = { api: 'Fetch/XHR', doc: 'Document', js: 'JS', css: 'CSS', img: 'Image', font: 'Font', media: 'Media', ws: 'WebSocket', other: 'Other' };

/** 'err' (network failure), '2xx', '3xx', '4xx', '5xx' or 'pending'. */
export function statusClass(rec) {
  if (rec.failureText) return 'err';
  if (rec.status == null) return 'pending';
  return Math.floor(rec.status / 100) + 'xx';
}

export function statusLabel(rec) {
  if (rec.failureText) return rec.canceled ? 'cancelled' : 'failed';
  if (rec.status == null) return rec.incomplete ? 'incomplete' : '…';
  return String(rec.status);
}

/** Indented JSON text if possible, otherwise raw text. */
export function prettyBody(text, mime) {
  if (text == null) return '';
  if (/json/i.test(mime || '') || /^\s*[[{]/.test(text)) {
    try {
      return JSON.stringify(JSON.parse(text), null, 2);
    } catch {
      /* not complete JSON (truncated) */
    }
  }
  return text;
}

export const BODY_STATE_LABEL = {
  none: 'No body',
  pending: 'Retrieving',
  stored: 'Body saved',
  truncated: 'Body truncated (size limit)',
  skipped: 'Body not saved (non-text type)',
  'too-large': 'Body too large, skipped',
  failed: 'Body unavailable',
};
