// Styles et scripts par site : correspondance des hôtes et motifs Chrome. Fonctions pures.
export const KEY = 'sites:list';

/** Motif d'hôte : « exemple.fr » (et ses sous-domaines), « *.exemple.fr », « * » (tous les sites). */
export function matchesHost(pattern, host) {
  const p = String(pattern || '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '');
  const hst = String(host || '').toLowerCase();
  if (!p) return false;
  if (p === '*') return true;
  const base = p.replace(/^\*\./, '');
  return hst === base || hst.endsWith('.' + base);
}

/** Motifs d'URL pour chrome.userScripts.register. */
export function toMatchPatterns(pattern) {
  const p = String(pattern || '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '');
  if (p === '*') return ['*://*/*'];
  const base = p.replace(/^\*\./, '');
  return [`*://${base}/*`, `*://*.${base}/*`];
}

export function validatePattern(p) {
  const s = String(p || '').trim();
  if (!s) return 'Indique un site (ex. exemple.fr) ou * pour tous.';
  if (s !== '*' && !/^(\*\.)?[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(s.replace(/^https?:\/\//, '').replace(/\/.*$/, ''))) return 'Site invalide : écris un domaine comme exemple.fr ou *.exemple.fr.';
  return '';
}

export const newSite = (pattern = '') => ({ id: Date.now().toString(36) + Math.random().toString(36).slice(2, 5), pattern, name: '', css: '', js: '', enabled: true, runAt: 'document_idle' });

export const EXAMPLES = [
  ['Masquer les bannières cookies courantes', '#onetrust-banner-sdk, #didomi-host, #axeptio_overlay, .cc-window, #CybotCookiebotDialog, #tarteaucitronRoot { display: none !important; }'],
  ['Lecture confortable', 'body { max-width: 760px !important; margin: 0 auto !important; font-size: 18px !important; line-height: 1.7 !important; }'],
  ['Mode sombre simple', 'html { filter: invert(1) hue-rotate(180deg); } img, video, picture, canvas, svg { filter: invert(1) hue-rotate(180deg); }'],
  ['Encadrer tous les éléments (débogage de mise en page)', '* { outline: 1px solid rgba(229, 72, 77, .35) !important; }'],
];
