// Styles and scripts per site: host matching and Chrome patterns. Pure functions.
export const KEY = 'sites:list';

/** Host pattern: "example.com" (and its subdomains), "*.example.com", "*" (all sites). */
export function matchesHost(pattern, host) {
  const p = String(pattern || '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '');
  const hst = String(host || '').toLowerCase();
  if (!p) return false;
  if (p === '*') return true;
  const base = p.replace(/^\*\./, '');
  return hst === base || hst.endsWith('.' + base);
}

/** URL patterns for chrome.userScripts.register. */
export function toMatchPatterns(pattern) {
  const p = String(pattern || '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '');
  if (p === '*') return ['*://*/*'];
  const base = p.replace(/^\*\./, '');
  return [`*://${base}/*`, `*://*.${base}/*`];
}

export function validatePattern(p) {
  const s = String(p || '').trim();
  if (!s) return 'Enter a site (e.g. example.com) or * for all.';
  if (s !== '*' && !/^(\*\.)?[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(s.replace(/^https?:\/\//, '').replace(/\/.*$/, ''))) return 'Invalid site: write a domain such as example.com or *.example.com.';
  return '';
}

export const newSite = (pattern = '') => ({ id: Date.now().toString(36) + Math.random().toString(36).slice(2, 5), pattern, name: '', css: '', js: '', enabled: true, runAt: 'document_idle' });

export const EXAMPLES = [
  ['Hide common cookie banners', '#onetrust-banner-sdk, #didomi-host, #axeptio_overlay, .cc-window, #CybotCookiebotDialog, #tarteaucitronRoot { display: none !important; }'],
  ['Comfortable reading', 'body { max-width: 760px !important; margin: 0 auto !important; font-size: 18px !important; line-height: 1.7 !important; }'],
  ['Simple dark mode', 'html { filter: invert(1) hue-rotate(180deg); } img, video, picture, canvas, svg { filter: invert(1) hue-rotate(180deg); }'],
  ['Outline every element (layout debugging)', '* { outline: 1px solid rgba(229, 72, 77, .35) !important; }'],
];
