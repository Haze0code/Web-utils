// Formats d'affichage et petites aides sur les enregistrements de requêtes.
export function fmtBytes(n) {
  if (n == null || Number.isNaN(n)) return '—';
  if (n < 1024) return n + ' o';
  if (n < 1024 * 1024) return (n / 1024).toFixed(n < 10240 ? 1 : 0) + ' Ko';
  return (n / 1024 / 1024).toFixed(1) + ' Mo';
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

/** Famille d'une requête, pour les filtres. */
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

export const TYPE_LABELS = { api: 'Fetch/XHR', doc: 'Document', js: 'JS', css: 'CSS', img: 'Image', font: 'Police', media: 'Média', ws: 'WebSocket', other: 'Autre' };

/** 'err' (échec réseau), '2xx', '3xx', '4xx', '5xx' ou 'pending'. */
export function statusClass(rec) {
  if (rec.failureText) return 'err';
  if (rec.status == null) return 'pending';
  return Math.floor(rec.status / 100) + 'xx';
}

export function statusLabel(rec) {
  if (rec.failureText) return rec.canceled ? 'annulée' : 'échec';
  if (rec.status == null) return rec.incomplete ? 'incomplète' : '…';
  return String(rec.status);
}

/** Texte JSON indenté si possible, sinon texte brut. */
export function prettyBody(text, mime) {
  if (text == null) return '';
  if (/json/i.test(mime || '') || /^\s*[[{]/.test(text)) {
    try {
      return JSON.stringify(JSON.parse(text), null, 2);
    } catch {
      /* pas du JSON complet (tronqué) */
    }
  }
  return text;
}

export const BODY_STATE_LABEL = {
  none: 'Pas de corps',
  pending: 'Récupération en cours',
  stored: 'Corps enregistré',
  truncated: 'Corps tronqué (limite de taille)',
  skipped: 'Corps non enregistré (type non textuel)',
  'too-large': 'Corps trop volumineux, ignoré',
  failed: 'Corps indisponible',
};
