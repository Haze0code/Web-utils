// Authentification observée dans les appels : jeton Bearer / Basic, clé d'API, cookies de session, CSRF, paramètres d'URL.
// Aucune valeur secrète n'est conservée : seuls les noms, les types et, pour un JWT, ses revendications non sensibles.
import { decodeJwt } from '../../toolbox/lib/jwt.js';

const lower = (h) => Object.fromEntries(Object.entries(h || {}).map(([k, v]) => [k.toLowerCase(), v]));
const KEY_HEADER = /^(x-api-key|api-key|apikey|x-auth-token|x-access-token|x-token|x-client-token|ocp-apim-subscription-key|x-rapidapi-key|x-goog-api-key|x-functions-key)$/;
const KEY_PARAM = /^(api[_-]?key|apikey|key|token|access[_-]?token|auth[_-]?token|sig|signature|secret|client[_-]?secret|x-amz-signature)$/i;
const CSRF = /^(x-csrf-token|x-xsrf-token|csrf-token|x-csrftoken|x-requested-with)$/;
const OAUTH_PATH = /(\/oauth2?\/(token|authorize)|\/connect\/(token|authorize)|\/\.well-known\/(openid-configuration|oauth-authorization-server)|\/auth\/realms\/|\/token$|\/login$|\/signin$|\/session$)/i;

export function parseSetCookie(value) {
  return String(value || '')
    .split(/\n|(?<=;)\s*,(?=\s*[\w-]+=)/)
    .map((c) => c.trim())
    .filter(Boolean)
    .map((c) => {
      const [pair, ...attrs] = c.split(';').map((s) => s.trim());
      const name = pair.split('=')[0];
      const a = attrs.map((x) => x.toLowerCase());
      return { name, secure: a.includes('secure'), httpOnly: a.includes('httponly'), sameSite: (a.find((x) => x.startsWith('samesite=')) || '').slice(9) };
    })
    .filter((c) => c.name);
}

function tokenInfo(raw, now) {
  if (/^eyJ[\w-]+\.[\w-]+\.?[\w-]*$/.test(raw)) {
    try {
      const d = decodeJwt(raw, now);
      const p = d.payload || {};
      return { kind: 'JWT', alg: d.alg, status: d.status, secondsLeft: d.secondsLeft, iss: typeof p.iss === 'string' ? p.iss : '', aud: Array.isArray(p.aud) ? p.aud.join(', ') : typeof p.aud === 'string' ? p.aud : '', scope: p.scope || p.scp || '', claims: Object.keys(p), warnings: d.warnings };
    } catch {
      /* jeton qui ressemble à un JWT mais illisible */
    }
  }
  return { kind: raw.length >= 20 ? 'opaque' : 'court', length: raw.length };
}

/**
 * recs : enregistrements du trafic (appels d'API). Renvoie
 * { schemes[], csrf[], cookies[], oauth[], authenticated, total }.
 */
export function detectAuth(recs, now = Date.now()) {
  const schemes = new Map();
  const csrf = new Set();
  const cookies = new Map();
  const oauth = new Set();
  let authenticated = 0;
  const add = (key, base, host, info) => {
    let s = schemes.get(key);
    if (!s) schemes.set(key, (s = { ...base, count: 0, hosts: new Set(), info: null }));
    s.count++;
    s.hosts.add(host);
    if (info && !s.info) s.info = info;
  };

  for (const r of recs) {
    let u;
    try {
      u = new URL(r.url);
    } catch {
      continue;
    }
    const rh = lower(r.requestHeaders);
    let authed = false;
    const auth = rh.authorization;
    if (auth) {
      authed = true;
      const m = /^(\w+)\s+(.+)$/.exec(auth);
      const scheme = m ? m[1].toLowerCase() : 'custom';
      if (scheme === 'bearer') add('bearer', { type: 'bearer', where: 'en-tête Authorization', name: 'Authorization' }, u.host, tokenInfo(m[2], now));
      else if (scheme === 'basic') add('basic', { type: 'basic', where: 'en-tête Authorization', name: 'Authorization' }, u.host, null);
      else add('auth:' + scheme, { type: scheme, where: 'en-tête Authorization', name: 'Authorization' }, u.host, null);
    }
    for (const [k, v] of Object.entries(rh)) {
      if (KEY_HEADER.test(k) && v) {
        authed = true;
        add('hdr:' + k, { type: 'apikey', where: 'en-tête', name: k }, u.host, tokenInfo(String(v), now));
      }
      if (CSRF.test(k)) csrf.add(k);
    }
    for (const [k, v] of u.searchParams) {
      if (KEY_PARAM.test(k) && v) {
        authed = true;
        add('qs:' + k, { type: 'query-token', where: 'paramètre d\'URL', name: k }, u.host, tokenInfo(v, now));
      }
    }
    if (rh.cookie) {
      for (const part of rh.cookie.split(';')) {
        const name = part.split('=')[0].trim();
        if (!name) continue;
        const c = cookies.get(name) || { name, sent: 0, flags: null };
        c.sent++;
        cookies.set(name, c);
      }
      if (/(session|sess|sid|auth|token|jwt|login|user)/i.test(rh.cookie.replace(/=[^;]*/g, ''))) authed = true;
    }
    for (const [k, v] of Object.entries(lower(r.responseHeaders))) {
      if (k !== 'set-cookie') continue;
      for (const c of parseSetCookie(v)) {
        const e = cookies.get(c.name) || { name: c.name, sent: 0, flags: null };
        e.flags = { secure: c.secure, httpOnly: c.httpOnly, sameSite: c.sameSite };
        cookies.set(c.name, e);
      }
    }
    if (OAUTH_PATH.test(u.pathname)) oauth.add(u.origin + u.pathname);
    if (authed) authenticated++;
  }

  return {
    schemes: [...schemes.values()].map((s) => ({ ...s, hosts: [...s.hosts] })).sort((a, b) => b.count - a.count),
    csrf: [...csrf],
    cookies: [...cookies.values()].sort((a, b) => b.sent - a.sent),
    oauth: [...oauth],
    authenticated,
    total: recs.length,
  };
}
