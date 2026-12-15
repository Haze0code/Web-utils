// Brouillon de requête : structure, création depuis une requête capturée, découpe de l'URL.
export const METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'];
export const BODY_TYPES = [['none', 'Aucun'], ['json', 'JSON'], ['text', 'Texte'], ['form', 'Formulaire']];
export const AUTH_TYPES = [['none', 'Aucune'], ['bearer', 'Jeton Bearer'], ['basic', 'Basic'], ['apikey', 'Clé d\'API (en-tête)']];

export function blankDraft() {
  return {
    id: '',
    name: '',
    method: 'GET',
    url: '',
    params: [],
    headers: [],
    bodyType: 'none',
    body: '',
    form: [],
    auth: { type: 'none', token: '', user: '', pass: '', name: '', value: '' },
    credentials: false,
  };
}

export function splitQuery(url) {
  try {
    const u = new URL(url);
    const params = [...u.searchParams].map(([k, v]) => ({ on: true, k, v }));
    u.search = '';
    u.hash = '';
    return { base: u.toString().replace(/\/$/, u.pathname === '/' ? '' : '/'), params };
  } catch {
    const i = url.indexOf('?');
    return i < 0 ? { base: url, params: [] } : { base: url.slice(0, i), params: [] };
  }
}

// En-têtes que le navigateur gère seul : fetch() les ignore ou les refuse.
const FORBIDDEN = /^(host|cookie|origin|referer|user-agent|content-length|connection|accept-encoding|upgrade|te|trailer|via|keep-alive|transfer-encoding|date|dnt|expect|sec-.*|proxy-.*|access-control-request-.*)$/i;
export const isForbiddenHeader = (name) => FORBIDDEN.test(name.trim());

/** Brouillon depuis un enregistrement du module Trafic (+ corps de requête éventuel). */
export function draftFromRecord(rec, requestBody) {
  const d = blankDraft();
  const { base, params } = splitQuery(rec.url);
  d.url = base;
  d.params = params;
  d.method = METHODS.includes(rec.method) ? rec.method : 'GET';
  const skip = /^(host|content-length|connection|accept-encoding|cookie|origin|referer|user-agent|sec-.*|:.*)$/i;
  for (const [k, v] of Object.entries(rec.requestHeaders || {})) {
    if (skip.test(k)) continue;
    if (/^authorization$/i.test(k) && /^bearer\s+/i.test(v)) d.auth = { type: 'bearer', token: v.replace(/^bearer\s+/i, ''), user: '', pass: '', name: '', value: '' };
    else d.headers.push({ on: true, k, v: String(v) });
  }
  if (requestBody) {
    const ct = Object.entries(rec.requestHeaders || {}).find(([k]) => k.toLowerCase() === 'content-type');
    d.bodyType = /json/i.test((ct && ct[1]) || '') || /^\s*[{[]/.test(requestBody) ? 'json' : 'text';
    d.body = requestBody;
    if (d.bodyType === 'json') d.headers = d.headers.filter((h) => h.k.toLowerCase() !== 'content-type');
  }
  d.name = d.method + ' ' + (() => { try { return new URL(rec.url).pathname; } catch { return rec.url; } })();
  return d;
}
