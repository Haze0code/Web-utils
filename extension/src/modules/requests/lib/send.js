// Construction et envoi d'une requête depuis un brouillon. Le panneau est une page d'extension avec la permission
// d'hôte <all_urls> : les appels ne sont pas bloqués par CORS.
import { substitute } from './vars.js';
import { isForbiddenHeader } from './draft.js';

const MAX_READ = 5 * 1024 * 1024;
const TEXT_MIME = /text|json|xml|javascript|ecmascript|html|csv|x-www-form-urlencoded|svg|graphql|yaml|^$/i;

const b64 = (s) => {
  const bytes = new TextEncoder().encode(s);
  let bin = '';
  bytes.forEach((b) => (bin += String.fromCharCode(b)));
  return btoa(bin);
};

/**
 * Résout variables, paramètres, authentification et corps.
 * Renvoie { url, method, headers: {nom: valeur}, body, warnings, missing } — `missing` non vide : ne pas envoyer.
 */
export function buildRequest(draft, vars = {}) {
  const missing = new Set();
  const sub = (t) => {
    const r = substitute(t, vars);
    r.missing.forEach((m) => missing.add(m));
    return r.text;
  };
  const warnings = [];
  const raw = sub(draft.url).trim();
  let url;
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(raw) ? raw : 'https://' + raw);
  } catch {
    return { error: 'URL invalide.', missing: [...missing] };
  }
  if (!/^https?:$/.test(url.protocol)) return { error: 'Seules les URL http et https sont prises en charge.', missing: [...missing] };
  for (const p of draft.params) if (p.on && p.k.trim()) url.searchParams.append(sub(p.k), sub(p.v));

  const headers = {};
  const setHeader = (k, v) => {
    if (isForbiddenHeader(k)) return warnings.push(`« ${k} » est géré par le navigateur : cet en-tête est ignoré.`);
    headers[k] = v;
  };
  for (const h of draft.headers) if (h.on && h.k.trim()) setHeader(sub(h.k).trim(), sub(h.v));

  const a = draft.auth;
  if (a.type === 'bearer' && a.token) setHeader('Authorization', 'Bearer ' + sub(a.token));
  else if (a.type === 'basic' && (a.user || a.pass)) setHeader('Authorization', 'Basic ' + b64(sub(a.user) + ':' + sub(a.pass)));
  else if (a.type === 'apikey' && a.name) setHeader(sub(a.name), sub(a.value));

  const has = (n) => Object.keys(headers).some((k) => k.toLowerCase() === n);
  const method = draft.method;
  let body;
  if (method !== 'GET' && method !== 'HEAD') {
    if (draft.bodyType === 'json' && draft.body.trim()) {
      body = sub(draft.body);
      if (!has('content-type')) headers['Content-Type'] = 'application/json';
      try {
        JSON.parse(body);
      } catch {
        warnings.push('Le corps n\'est pas du JSON valide ; il est envoyé tel quel.');
      }
    } else if (draft.bodyType === 'text' && draft.body) {
      body = sub(draft.body);
      if (!has('content-type')) headers['Content-Type'] = 'text/plain;charset=UTF-8';
    } else if (draft.bodyType === 'form') {
      const usp = new URLSearchParams();
      for (const f of draft.form) if (f.on && f.k.trim()) usp.append(sub(f.k), sub(f.v));
      body = usp.toString();
      if (!has('content-type')) headers['Content-Type'] = 'application/x-www-form-urlencoded';
    }
  } else if (draft.bodyType !== 'none') warnings.push(`Une requête ${method} n'a pas de corps : il n'est pas envoyé.`);

  return { url: url.toString(), method, headers, body, warnings, missing: [...missing] };
}

export function headerList(headers) {
  const out = [];
  headers.forEach((v, k) => out.push([k, v]));
  return out.sort(([a], [b]) => a.localeCompare(b));
}

/** Envoie la requête. `fetchImpl` et `signal` sont injectables (tests, annulation). */
export async function sendRequest(built, { signal, timeoutMs = 30000, credentials = false, fetchImpl = globalThis.fetch } = {}) {
  const ctrl = new AbortController();
  const onAbort = () => ctrl.abort('cancel');
  if (signal) signal.aborted ? ctrl.abort('cancel') : signal.addEventListener('abort', onAbort, { once: true });
  const timer = setTimeout(() => ctrl.abort('timeout'), timeoutMs);
  const t0 = performance.now();
  try {
    const res = await fetchImpl(built.url, { method: built.method, headers: built.headers, body: built.body, credentials: credentials ? 'include' : 'omit', redirect: 'follow', cache: 'no-store', signal: ctrl.signal });
    const mime = (res.headers.get('content-type') || '').split(';')[0].trim();
    const buf = await res.arrayBuffer();
    const ms = Math.round(performance.now() - t0);
    const textual = TEXT_MIME.test(mime);
    let text = null;
    let truncated = false;
    if (textual) {
      const view = buf.byteLength > MAX_READ ? buf.slice(0, MAX_READ) : buf;
      truncated = buf.byteLength > MAX_READ;
      text = new TextDecoder('utf-8').decode(view);
    }
    return { ok: res.ok, status: res.status, statusText: res.statusText, ms, size: buf.byteLength, mime, headers: headerList(res.headers), text, truncated, redirected: res.redirected, finalUrl: res.url || built.url };
  } catch (e) {
    const reason = ctrl.signal.reason;
    if (reason === 'cancel') return { error: 'Requête annulée.', canceled: true };
    if (reason === 'timeout') return { error: `Délai dépassé (${Math.round(timeoutMs / 1000)} s).` };
    return { error: 'Échec réseau : ' + ((e && e.message) || e) + '. Vérifie l\'URL, la connexion, ou si le serveur est joignable.' };
  } finally {
    clearTimeout(timer);
    if (signal) signal.removeEventListener('abort', onAbort);
  }
}
