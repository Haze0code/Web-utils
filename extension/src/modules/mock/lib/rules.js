// Rules of the Mock module: URL matching and helpers (shared by the panel and the service worker).

export const ACTIONS = [['fulfill', 'Simulated response'], ['block', 'Block'], ['error', 'Network error'], ['delay', 'Slow down only'], ['headers', 'Change the headers sent'], ['redirect', 'Redirect']];
export const MATCHES = [['contains', 'Contains'], ['glob', 'Pattern (*)'], ['regex', 'Regular expression']];
export const ERRORS = ['Failed', 'TimedOut', 'ConnectionRefused', 'ConnectionReset', 'NameNotResolved', 'InternetDisconnected', 'AccessDenied', 'Aborted'];
export const TYPES = ['', 'Document', 'XHR', 'Fetch', 'Script', 'Stylesheet', 'Image', 'Font', 'Media', 'WebSocket', 'Other'];

const globRe = (g) => new RegExp('^' + g.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*') + '$', 'i');

export function matchRule(rule, url, method, type) {
  if (!rule.pattern) return false;
  if (rule.method && rule.method !== String(method).toUpperCase()) return false;
  if (rule.type && rule.type !== type) return false;
  try {
    if (rule.match === 'regex') return new RegExp(rule.pattern, 'i').test(url);
    if (rule.match === 'glob') return globRe(rule.pattern).test(url);
  } catch { return false; }
  return String(url).toLowerCase().includes(rule.pattern.toLowerCase());
}

export function validateRule(r) {
  if (!r.pattern || !r.pattern.trim()) return 'Enter the URL (or part of it) to intercept.';
  if (r.match === 'regex') { try { new RegExp(r.pattern); } catch (e) { return 'Invalid regular expression: ' + e.message; } }
  if (r.action === 'fulfill' && /json/.test(r.contentType || '') && r.body) { try { JSON.parse(r.body); } catch { return 'The body is not valid JSON.'; } }
  if (r.action === 'redirect' && !/^https?:\/\//.test(r.redirectTo || '')) return 'The redirect address must start with http(s)://';
  const s = +r.status;
  if (r.action === 'fulfill' && (!s || s < 100 || s > 599)) return 'HTTP code between 100 and 599.';
  return '';
}

export const newRule = () => ({ id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), name: '', enabled: true, match: 'contains', pattern: '', method: '', type: '', action: 'fulfill', status: 200, contentType: 'application/json', body: '{\n  "ok": true\n}', headers: '', delay: 0, errorReason: 'Failed', redirectTo: '' });

export function toBase64(text) {
  const bytes = new TextEncoder().encode(String(text));
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

/** Ready-to-use rule from a captured request (Traffic module). */
export function ruleFromRecord(rec, body) {
  const r = newRule();
  try { const u = new URL(rec.url); r.pattern = u.origin + u.pathname; } catch { r.pattern = rec.url; }
  r.method = rec.method || '';
  r.name = (rec.method || '') + ' ' + r.pattern.replace(/^https?:\/\/[^/]+/, '');
  r.status = rec.status || 200;
  r.contentType = (rec.mimeType || 'application/json');
  r.body = body || '';
  return r;
}
