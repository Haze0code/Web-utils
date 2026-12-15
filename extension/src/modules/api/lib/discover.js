// Découverte d'API sans capture : requêtes déjà faites par la page, URLs trouvées dans le code JavaScript,
// documentation publique (OpenAPI / Swagger, WordPress, GraphQL…).
import { summarizeIntrospection, INTROSPECTION_QUERY } from './graphql.js';

// ---------- Côté page (injecté avec executeScript : doit être autonome) ----------
export function collectInPage(maxInline) {
  const origin = location.origin;
  const resources = performance
    .getEntriesByType('resource')
    .filter((e) => e.initiatorType === 'fetch' || e.initiatorType === 'xmlhttprequest' || e.initiatorType === 'other')
    .filter((e) => !/\.(js|css|png|jpe?g|gif|svg|webp|avif|ico|woff2?|ttf|otf|mp4|webm|map)(\?|#|$)/i.test(e.name))
    .slice(-400)
    .map((e) => ({ url: e.name, type: e.initiatorType, ms: Math.round(e.duration), size: e.transferSize || 0 }));
  const scripts = [...document.scripts].filter((s) => s.src).map((s) => s.src);
  let budget = maxInline;
  const inline = [];
  for (const s of document.scripts) {
    if (s.src || !s.textContent || budget <= 0) continue;
    if (s.type && !/javascript|module|^$/i.test(s.type) && !/json/.test(s.type)) continue;
    const t = s.textContent.slice(0, budget);
    budget -= t.length;
    inline.push(t);
  }
  const links = [...document.querySelectorAll('link[rel][href]')]
    .filter((l) => /api\.w\.org|service-doc|describedby|openapi|alternate/i.test(l.rel) && /json|api|xml|rss|atom|openapi/i.test((l.type || '') + l.href))
    .map((l) => ({ rel: l.rel, href: l.href, type: l.type || '' }));
  const globals = [];
  for (const k of ['__NEXT_DATA__', '__NUXT__', '__APOLLO_STATE__', '__INITIAL_STATE__', '__REDUX_STATE__', 'wpApiSettings']) if (k in window || document.getElementById(k)) globals.push(k);
  return { origin, url: location.href, resources, scripts, inline, links, globals };
}

// ---------- Recherche d'URLs d'API dans du code ----------
const STATIC = /\.(js|mjs|css|png|jpe?g|gif|svg|webp|avif|ico|woff2?|ttf|otf|mp4|webm|map|html?|txt|pdf)(\?|#|$)/i;
const API_PATH = /^\/(?:api|rest|graphql|gql|v\d+|trpc|wp-json|services|ajax|backend|gateway|_next\/data|odata|rpc|jsonrpc|query|data|search|auth|oauth|users?|accounts?|items?|products?|orders?)\b[\w\-./{}$:?=&%,[\]@+]*$/i;
const LITERAL = /(["'`])((?:https?:)?\/\/[^"'`\s]{6,200}|\/[^"'`\s]{2,200})\1/g;
const CALL = /(?:\.|\b)(get|post|put|patch|delete|request|fetch|ajax)\s*\(\s*(["'`])([^"'`]{2,200})\2(?:\s*,\s*\{[^{}]{0,200}?method\s*:\s*["'`](\w+)["'`])?/gi;

const clean = (u) => u.replace(/\$\{[^}]*\}/g, '{param}').replace(/\\u002F/gi, '/').replace(/\\\//g, '/');

/** Candidats d'API trouvés dans un texte de script. Renvoie [{ url, method, via }] (URL absolue, sans doublon). */
export function scanSource(text, baseUrl) {
  const found = new Map();
  const base = new URL(baseUrl);
  const add = (raw, method, via) => {
    let s = clean(raw.trim());
    if (!s || STATIC.test(s.split('?')[0]) || /\s/.test(s) || s.length > 220) return;
    if (s.startsWith('//')) s = base.protocol + s;
    let abs;
    try {
      abs = new URL(s, base).href;
    } catch {
      return;
    }
    const u = new URL(abs);
    const sameSite = u.hostname.split('.').slice(-2).join('.') === base.hostname.split('.').slice(-2).join('.');
    const apiish = API_PATH.test(u.pathname + u.search) || /(^|\.)api\.|graphql|gateway|backend/i.test(u.hostname + u.pathname);
    if (!apiish || (!sameSite && !/(^|\.)api\.|graphql|gateway/i.test(u.hostname))) return;
    const key = u.origin + u.pathname;
    const prev = found.get(key);
    if (!prev) found.set(key, { url: abs, method: (method || '').toUpperCase(), via });
    else if (!prev.method && method) Object.assign(prev, { method: method.toUpperCase(), via });
  };
  for (const m of text.matchAll(CALL)) {
    const verb = m[1].toLowerCase();
    const method = /^(get|post|put|patch|delete)$/.test(verb) ? verb : m[4] || (verb === 'fetch' ? 'GET' : '');
    add(m[3], method, 'appel ' + verb + '()');
  }
  for (const m of text.matchAll(LITERAL)) add(m[2], '', 'chaîne dans le code');
  return [...found.values()].slice(0, 400);
}

/** Télécharge quelques scripts du même site pour y chercher des URLs d'API. */
export async function fetchScripts(srcs, origin, { limit = 12, maxBytes = 1_500_000, fetchImpl = globalThis.fetch, timeoutMs = 10000 } = {}) {
  const same = [...new Set(srcs)].filter((s) => {
    try {
      const u = new URL(s);
      return u.origin === origin || u.hostname.split('.').slice(-2).join('.') === new URL(origin).hostname.split('.').slice(-2).join('.');
    } catch {
      return false;
    }
  });
  // Les gros bundles « main / app / index » d'abord, on laisse de côté les bibliothèques connues.
  same.sort((a, b) => score(b) - score(a));
  const out = [];
  for (const src of same.slice(0, limit)) {
    if (/\/(jquery|react|vue|angular|lodash|bootstrap|polyfill|gtag|analytics)[\w.-]*\.js/i.test(src)) continue;
    try {
      const ctl = new AbortController();
      const t = setTimeout(() => ctl.abort(), timeoutMs);
      const res = await fetchImpl(src, { credentials: 'omit', signal: ctl.signal, cache: 'force-cache' });
      clearTimeout(t);
      if (!res.ok) continue;
      const text = (await res.text()).slice(0, maxBytes);
      out.push({ src, text });
    } catch {
      /* script inaccessible : on passe au suivant */
    }
  }
  return out;
}
const score = (s) => (/(main|app|index|bundle|chunk|vendor)/i.test(s) ? 2 : 0) + (/\.min\./.test(s) ? 0 : 1);

// ---------- OpenAPI / Swagger ----------
const METHODS = ['get', 'post', 'put', 'patch', 'delete', 'head', 'options'];

/** Lit un document OpenAPI 3 / Swagger 2 (objet JSON). Renvoie null si ce n'en est pas un. */
export function parseOpenApi(doc) {
  if (!doc || typeof doc !== 'object' || !doc.paths || typeof doc.paths !== 'object' || !(doc.openapi || doc.swagger)) return null;
  const endpoints = [];
  for (const [path, item] of Object.entries(doc.paths)) {
    if (!item || typeof item !== 'object') continue;
    for (const m of METHODS) {
      const op = item[m];
      if (!op || typeof op !== 'object') continue;
      endpoints.push({ method: m.toUpperCase(), path, summary: op.summary || op.operationId || '', tags: op.tags || [], deprecated: !!op.deprecated, params: [...(item.parameters || []), ...(op.parameters || [])].map((p) => p.name).filter(Boolean) });
    }
  }
  const servers = doc.servers ? doc.servers.map((s) => s.url) : doc.host ? [(doc.schemes && doc.schemes[0] ? doc.schemes[0] : 'https') + '://' + doc.host + (doc.basePath || '')] : [];
  const sec = doc.components && doc.components.securitySchemes ? Object.keys(doc.components.securitySchemes) : doc.securityDefinitions ? Object.keys(doc.securityDefinitions) : [];
  return { title: (doc.info && doc.info.title) || '', version: (doc.info && doc.info.version) || '', spec: doc.openapi ? 'OpenAPI ' + doc.openapi : 'Swagger ' + doc.swagger, servers, security: sec, endpoints };
}

/** Routes d'une API REST WordPress (/wp-json/). */
export function parseWpJson(doc) {
  if (!doc || typeof doc !== 'object' || !doc.routes || !doc.namespaces) return null;
  const endpoints = [];
  for (const [route, info] of Object.entries(doc.routes)) {
    for (const m of (info && info.methods) || []) endpoints.push({ method: m, path: '/wp-json' + route.replace(/\(\?P<(\w+)>[^)]*\)/g, '{$1}'), summary: '', tags: [info.namespace || ''], params: [] });
  }
  return { title: doc.name || 'WordPress', version: '', spec: 'WordPress REST', servers: [], security: [], endpoints, namespaces: doc.namespaces };
}

// ---------- Sondes ----------
export const DOC_PATHS = [
  '/openapi.json', '/openapi.yaml', '/swagger.json', '/swagger.yaml', '/api-docs', '/v2/api-docs', '/v3/api-docs', '/api/openapi.json', '/api/swagger.json', '/api/docs',
  '/swagger/v1/swagger.json', '/swagger-ui/', '/swagger-ui.html', '/docs', '/redoc', '/api/v1/openapi.json', '/api/v1/swagger.json', '/.well-known/openid-configuration', '/wp-json/', '/robots.txt',
];
export const GRAPHQL_PATHS = ['/graphql', '/api/graphql', '/v1/graphql', '/query'];

async function get(url, { fetchImpl, timeoutMs = 8000, maxBytes = 3_000_000, method = 'GET', body, headers } = {}) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const res = await fetchImpl(url, { method, body, headers, credentials: 'omit', redirect: 'follow', cache: 'no-store', signal: ctl.signal });
    const ct = res.headers.get('content-type') || '';
    const text = (await res.text()).slice(0, maxBytes);
    return { ok: res.ok, status: res.status, ct, text, url: res.url || url };
  } catch (e) {
    return { ok: false, status: 0, ct: '', text: '', url, error: String((e && e.message) || e) };
  } finally {
    clearTimeout(t);
  }
}
const json = (t) => {
  try {
    return JSON.parse(t);
  } catch {
    return undefined;
  }
};

/** Cherche une adresse de spécification dans une page Swagger UI / ReDoc / Scalar. */
export function specUrlFromHtml(html, pageUrl) {
  const m = /(?:url\s*:\s*|spec-url\s*=\s*|data-url\s*=\s*|specUrl\s*[:=]\s*)["']([^"']+\.(?:json|ya?ml)[^"']*)["']/i.exec(html) || /["']((?:\/|https?:)[^"']*(?:openapi|swagger|api-docs)[^"']*\.json[^"']*)["']/i.exec(html);
  if (!m) return '';
  try {
    return new URL(m[1], pageUrl).href;
  } catch {
    return '';
  }
}

/**
 * Sonde un site (requêtes GET sans cookies vers l'origine) à la recherche de documentation d'API.
 * Renvoie { found: [{ path, url, kind, title, version, spec, endpoints, count }], hints: [], probed }.
 */
export async function probeDocs(origin, { fetchImpl = globalThis.fetch, onProgress } = {}) {
  const found = [];
  const hints = [];
  let done = 0;
  for (const path of DOC_PATHS) {
    const r = await get(origin + path, { fetchImpl });
    onProgress && onProgress(++done, DOC_PATHS.length);
    if (!r.ok) continue;
    if (path === '/robots.txt') {
      for (const line of r.text.split('\n')) {
        const m = /^\s*(?:dis)?allow:\s*(\S*(?:api|graphql|rest|v\d)\S*)/i.exec(line);
        if (m) hints.push({ kind: 'robots', path: m[1] });
      }
      continue;
    }
    const doc = json(r.text);
    if (doc !== undefined) {
      const oa = parseOpenApi(doc);
      if (oa) {
        found.push({ path, url: r.url, kind: 'openapi', title: oa.title, version: oa.version, spec: oa.spec, count: oa.endpoints.length, endpoints: oa.endpoints, servers: oa.servers, security: oa.security });
        continue;
      }
      const wp = parseWpJson(doc);
      if (wp) {
        found.push({ path, url: r.url, kind: 'wordpress', title: wp.title, version: '', spec: wp.spec, count: wp.endpoints.length, endpoints: wp.endpoints, servers: [], security: [] });
        continue;
      }
      if (doc.issuer && doc.token_endpoint) {
        found.push({ path, url: r.url, kind: 'oidc', title: 'OpenID Connect', version: '', spec: 'OIDC', count: 0, endpoints: [], oidc: { issuer: doc.issuer, authorization: doc.authorization_endpoint, token: doc.token_endpoint, userinfo: doc.userinfo_endpoint, scopes: doc.scopes_supported } });
      }
      continue;
    }
    if (/html/i.test(r.ct) && /swagger-ui|redoc|rapidoc|scalar|openapi/i.test(r.text)) {
      const entry = { path, url: r.url, kind: 'doc-ui', title: (/<title>([^<]*)/i.exec(r.text) || [])[1] || 'Documentation', version: '', spec: 'interface de documentation', count: 0, endpoints: [] };
      const spec = specUrlFromHtml(r.text, r.url);
      if (spec) {
        const sr = await get(spec, { fetchImpl });
        const oa = sr.ok && parseOpenApi(json(sr.text));
        if (oa) Object.assign(entry, { kind: 'openapi', specUrl: spec, title: oa.title || entry.title, version: oa.version, spec: oa.spec, count: oa.endpoints.length, endpoints: oa.endpoints, servers: oa.servers, security: oa.security });
      }
      found.push(entry);
    } else if (/ya?ml/i.test(r.ct) || (/^(openapi|swagger):/m.test(r.text) && /^paths:/m.test(r.text))) {
      found.push({ path, url: r.url, kind: 'openapi-yaml', title: (/^\s*title:\s*(.+)$/m.exec(r.text) || [])[1] || '', version: (/^\s*version:\s*(.+)$/m.exec(r.text) || [])[1] || '', spec: 'OpenAPI (YAML, non analysé)', count: 0, endpoints: [] });
    }
  }
  return { found, hints, probed: DOC_PATHS.length };
}

/**
 * Teste les chemins GraphQL courants avec une requête de lecture seule (« { __typename } »), puis tente l'introspection.
 * Renvoie [{ url, ok, introspection: { queries, mutations, subscriptions, types } | null, error }].
 */
export async function probeGraphql(origin, { fetchImpl = globalThis.fetch, extraPaths = [] } = {}) {
  const out = [];
  for (const p of [...new Set([...extraPaths, ...GRAPHQL_PATHS])]) {
    const url = origin + p;
    const headers = { 'content-type': 'application/json', accept: 'application/json' };
    const r = await get(url, { fetchImpl, method: 'POST', headers, body: JSON.stringify({ query: '{ __typename }' }) });
    const j = json(r.text);
    if (!(j && (j.data || j.errors) && /json/i.test(r.ct))) continue;
    const entry = { url, ok: !!(j.data && j.data.__typename), typename: j.data && j.data.__typename, introspection: null, error: '' };
    const i = await get(url, { fetchImpl, method: 'POST', headers, body: JSON.stringify({ query: INTROSPECTION_QUERY }) });
    const ij = json(i.text);
    entry.introspection = summarizeIntrospection(ij);
    if (!entry.introspection) entry.error = ij && ij.errors && ij.errors[0] ? String(ij.errors[0].message).slice(0, 160) : 'introspection désactivée';
    out.push(entry);
  }
  return out;
}
