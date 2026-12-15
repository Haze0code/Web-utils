// Modèle d'API déduit du trafic capturé : endpoints, paramètres, schémas de requête et de réponse,
// pagination, protocole (REST, GraphQL, JSON-RPC, tRPC, SOAP…), limites de débit, mise en cache.
import { isApiCall, isThirdParty } from '../../traffic/lib/analysis.js';
import { addSample, finalize, newNode } from './infer.js';
import { templatePaths, pathParams } from './paths.js';
import { looksLikeGraphqlUrl, operationsFromBody, operationsFromUrl } from './graphql.js';
import { detectAuth } from './auth.js';

const lower = (h) => Object.fromEntries(Object.entries(h || {}).map(([k, v]) => [k.toLowerCase(), String(v)]));
const PAGE_PARAMS = /^(page|p|pg|pageNumber|page_number|pageIndex|offset|skip|start|limit|per_?page|page_?size|size|count|take|first|last|after|before|cursor|next_?(page_?)?(token|cursor)?|page_?token|starting_after|ending_before|since_id|max_id)$/i;
const PAGE_FIELDS = /^(next|next_?(page|cursor|token|url)|prev|previous|cursor|end_?cursor|has_?(more|next(_?page)?)|total(_?(count|pages|results|items))?|count|page|pages|page_?size|per_?page|limit|offset|nextPageToken|continuation|links?)$/i;
const NOISE_HEADERS = /^(accept|accept-encoding|accept-language|cache-control|connection|content-length|content-type|cookie|dnt|host|origin|pragma|priority|referer|sec-.*|upgrade-insecure-requests|user-agent|authorization|:.*|if-none-match|if-modified-since|x-requested-with)$/;
const MAX_EXAMPLES = 2;
const MAX_BODY_SAMPLES = 40;

const tryJson = (t) => {
  try {
    return JSON.parse(t);
  } catch {
    return undefined;
  }
};
const statusClass = (s) => (s == null ? 'échec' : s >= 500 ? '5xx' : s >= 400 ? '4xx' : s >= 300 ? '3xx' : '2xx');

function protocolOf(rec, req, res) {
  const ct = (lower(rec.requestHeaders)['content-type'] || '').toLowerCase();
  const rct = (rec.mimeType || '').toLowerCase();
  if (rec.resourceType === 'WebSocket') return 'websocket';
  if (/grpc-web/.test(ct) || /grpc/.test(rct)) return 'grpc-web';
  if (/soap|xml/.test(ct) && /envelope/i.test(req || '')) return 'soap';
  if (/\/trpc\//.test(rec.url)) return 'trpc';
  if (req && /"jsonrpc"\s*:\s*"2\.0"/.test(req)) return 'json-rpc';
  if (looksLikeGraphqlUrl(rec.url)) return 'graphql';
  if (/json/.test(rct) || /json/.test(ct)) return 'rest';
  if (/xml/.test(rct)) return 'xml';
  return 'http';
}

/**
 * recs : enregistrements du trafic ; bodies : Map id -> { request?, response? } ({ text }).
 * opts : { thirdParty: false } pour inclure les appels tiers.
 */
export function buildModel(recs, bodies = new Map(), opts = {}) {
  const api = recs.filter((r) => isApiCall(r) || r.resourceType === 'WebSocket').filter((r) => opts.thirdParty || !isThirdParty(r));
  const paths = [];
  for (const r of api) {
    try {
      paths.push(new URL(r.url).pathname);
    } catch {
      /* URL illisible */
    }
  }
  const tpl = templatePaths(paths);

  const map = new Map();
  const graphql = new Map();
  for (const r of api) {
    let u;
    try {
      u = new URL(r.url);
    } catch {
      continue;
    }
    const template = tpl.get(u.pathname) || u.pathname;
    const b = bodies.get(r.id) || {};
    const reqText = b.request && b.request.text;
    const resText = b.response && b.response.text;
    const protocol = protocolOf(r, reqText, resText);

    // GraphQL : une même URL sert plusieurs opérations
    let ops = [];
    if (protocol === 'graphql' || (reqText && /"query"\s*:/.test(reqText))) ops = reqText ? operationsFromBody(reqText) : operationsFromUrl(r.url);
    if (!ops.length && r.method === 'GET') ops = operationsFromUrl(r.url);

    const key = `${r.method} ${u.host}${template}`;
    let e = map.get(key);
    if (!e) {
      map.set(
        key,
        (e = {
          key,
          method: r.method,
          host: u.host,
          origin: u.origin,
          path: template,
          protocol,
          count: 0,
          statuses: new Map(),
          totalMs: 0,
          timed: 0,
          bytes: 0,
          first: r.startedAt,
          last: r.startedAt,
          query: new Map(),
          pathParams: new Map(),
          reqSchema: null,
          reqNode: newNode(),
          reqType: '',
          resNodes: new Map(),
          resTypes: new Map(),
          requestHeaders: new Map(),
          responseHeaders: { rateLimit: new Map(), cache: '', etag: false, link: '', cors: '', server: '', contentType: '' },
          examples: { request: [], response: [] },
          sampleIds: {},
          graphql: new Set(),
          formFields: new Map(),
          firstParty: !isThirdParty(r),
        }),
      );
    }
    e.count++;
    e.first = Math.min(e.first, r.startedAt);
    e.last = Math.max(e.last, r.startedAt);
    const st = r.failureText ? 'échec' : String(r.status ?? '…');
    e.statuses.set(st, (e.statuses.get(st) || 0) + 1);
    if (r.durationMs != null) (e.totalMs += r.durationMs), e.timed++;
    e.bytes += r.encodedLength || 0;
    if (!e.sampleIds[statusClass(r.status)]) e.sampleIds[statusClass(r.status)] = r.id;
    if (!e.sampleIds.any) e.sampleIds.any = r.id;

    // Paramètres de requête et de chemin
    const seen = new Set();
    for (const [k, v] of u.searchParams) {
      if (seen.has(k)) continue;
      seen.add(k);
      let p = e.query.get(k);
      if (!p) e.query.set(k, (p = { name: k, calls: 0, values: new Set() }));
      p.calls++;
      if (p.values.size < 12) p.values.add(v);
    }
    for (const [k, v] of Object.entries(pathParams(u.pathname, template))) {
      let p = e.pathParams.get(k);
      if (!p) e.pathParams.set(k, (p = { name: k, values: new Set() }));
      if (p.values.size < 6) p.values.add(v);
    }

    // En-têtes personnalisés envoyés
    for (const [k] of Object.entries(lower(r.requestHeaders))) if (!NOISE_HEADERS.test(k)) e.requestHeaders.set(k, (e.requestHeaders.get(k) || 0) + 1);

    // En-têtes de réponse utiles
    const rh = lower(r.responseHeaders);
    for (const [k, v] of Object.entries(rh)) if (/^(x-)?rate-?limit|^retry-after|^x-ratelimit|^ratelimit/.test(k)) e.responseHeaders.rateLimit.set(k, v);
    if (rh['cache-control']) e.responseHeaders.cache = rh['cache-control'];
    if (rh.etag) e.responseHeaders.etag = true;
    if (rh.link) e.responseHeaders.link = rh.link;
    if (rh['access-control-allow-origin']) e.responseHeaders.cors = rh['access-control-allow-origin'];
    if (rh.server) e.responseHeaders.server = rh.server;
    if (r.mimeType) e.responseHeaders.contentType = r.mimeType;

    // Corps de requête
    const rct = (lower(r.requestHeaders)['content-type'] || '').toLowerCase();
    if (reqText) {
      e.reqType = rct.split(';')[0] || e.reqType;
      if (/x-www-form-urlencoded/.test(rct)) {
        for (const [k, v] of new URLSearchParams(reqText)) {
          let f = e.formFields.get(k);
          if (!f) e.formFields.set(k, (f = { name: k, values: new Set() }));
          if (f.values.size < 5) f.values.add(v);
        }
      } else {
        const j = tryJson(reqText);
        if (j !== undefined) {
          if (e.reqNode.n < MAX_BODY_SAMPLES) addSample(e.reqNode, j);
          if (e.examples.request.length < MAX_EXAMPLES && !b.request.truncated) e.examples.request.push(reqText.slice(0, 4000));
        }
      }
    }

    // Corps de réponse, par classe de statut
    if (resText && !(b.response && b.response.truncated && resText.length > 400000)) {
      const j = tryJson(resText);
      const cls = statusClass(r.status);
      if (j !== undefined) {
        let node = e.resNodes.get(cls);
        if (!node) e.resNodes.set(cls, (node = newNode()));
        if (node.n < MAX_BODY_SAMPLES) addSample(node, j);
        if (cls === '2xx' && e.examples.response.length < MAX_EXAMPLES && !(b.response && b.response.truncated)) e.examples.response.push(resText.slice(0, 4000));
      } else if (r.mimeType) e.resTypes.set(cls, r.mimeType);
    }

    // GraphQL
    for (const op of ops) {
      const label = `${op.type} ${op.name || '(anonyme)'}`;
      e.graphql.add(label);
      let g = graphql.get(label + '@' + u.host);
      if (!g) graphql.set(label + '@' + u.host, (g = { ...op, label, host: u.host, endpoint: u.pathname, calls: 0, variableKeys: new Set(), sampleId: r.id }));
      g.calls++;
      for (const k of op.variableKeys || []) g.variableKeys.add(k);
    }
    if (ops.length) e.protocol = 'graphql';
  }

  const endpoints = [...map.values()].map(finishEndpoint).sort((a, b) => b.count - a.count);
  const hosts = new Map();
  for (const e of endpoints) {
    let h = hosts.get(e.host);
    if (!h) hosts.set(e.host, (h = { host: e.host, firstParty: e.firstParty, endpoints: 0, calls: 0, protocols: new Set() }));
    h.endpoints++;
    h.calls += e.count;
    h.protocols.add(e.protocol);
  }
  return {
    endpoints,
    hosts: [...hosts.values()].map((h) => ({ ...h, protocols: [...h.protocols] })).sort((a, b) => b.calls - a.calls),
    graphql: [...graphql.values()].map((g) => ({ ...g, variableKeys: [...g.variableKeys] })).sort((a, b) => b.calls - a.calls),
    auth: detectAuth(api),
    total: api.length,
  };
}

function finishEndpoint(e) {
  const statuses = [...e.statuses].sort((a, b) => b[1] - a[1]);
  const query = [...e.query.values()].map((p) => ({ name: p.name, required: p.calls === e.count, values: [...p.values], type: guessParamType([...p.values]) }));
  const pathP = [...e.pathParams.values()].map((p) => ({ name: p.name, values: [...p.values], type: guessParamType([...p.values]) }));
  const requestSchema = e.reqNode.n ? finalize(e.reqNode) : null;
  const responses = {};
  for (const [cls, node] of e.resNodes) responses[cls] = finalize(node);

  // Pagination
  const pageParams = query.filter((p) => PAGE_PARAMS.test(p.name)).map((p) => p.name);
  const okSchema = responses['2xx'];
  const fields = [];
  const scan = (s, prefix, depth) => {
    if (!s || depth > 2 || !s.properties) return;
    for (const [k, v] of Object.entries(s.properties)) {
      if (PAGE_FIELDS.test(k)) fields.push(prefix + k);
      if (v.type === 'object' || (Array.isArray(v.type) && v.type.includes('object'))) scan(v, prefix + k + '.', depth + 1);
    }
  };
  scan(okSchema && okSchema.type === 'array' ? okSchema.items : okSchema, '', 0);
  const linkNext = /rel="?next"?/i.test(e.responseHeaders.link);
  let pagination = null;
  if (pageParams.length || linkNext || fields.some((f) => /next|cursor|has_?more|total/i.test(f))) {
    const all = pageParams.join(' ') + ' ' + fields.join(' ');
    const style = linkNext ? 'lien (en-tête Link)' : /cursor|after|before|token|starting_after|continuation/i.test(all) ? 'curseur' : /offset|skip|start/i.test(pageParams.join(' ')) ? 'décalage (offset)' : 'numéro de page';
    pagination = { style, params: pageParams, fields: [...new Set(fields)].slice(0, 8), link: linkNext };
  }

  return {
    key: e.key,
    method: e.method,
    host: e.host,
    origin: e.origin,
    path: e.path,
    protocol: e.protocol,
    firstParty: e.firstParty,
    count: e.count,
    statuses,
    avgMs: e.timed ? Math.round(e.totalMs / e.timed) : null,
    bytes: e.bytes,
    first: e.first,
    last: e.last,
    query,
    pathParams: pathP,
    formFields: [...e.formFields.values()].map((f) => ({ name: f.name, values: [...f.values] })),
    requestType: e.reqType,
    requestSchema,
    responses,
    responseTypes: Object.fromEntries(e.resTypes),
    customHeaders: [...e.requestHeaders].map(([name, n]) => ({ name, always: n === e.count })),
    rateLimit: Object.fromEntries(e.responseHeaders.rateLimit),
    cache: e.responseHeaders.cache,
    etag: e.responseHeaders.etag,
    cors: e.responseHeaders.cors,
    server: e.responseHeaders.server,
    contentType: e.responseHeaders.contentType,
    pagination,
    graphql: [...e.graphql],
    examples: e.examples,
    sampleIds: e.sampleIds,
  };
}

function guessParamType(values) {
  const v = values.filter((x) => x !== '');
  if (!v.length) return 'string';
  if (v.every((x) => /^-?\d+$/.test(x))) return 'integer';
  if (v.every((x) => /^-?\d+(\.\d+)?$/.test(x))) return 'number';
  if (v.every((x) => /^(true|false)$/i.test(x))) return 'boolean';
  return 'string';
}

/** Rapproche l'API observée de la documentation trouvée : endpoints documentés / observés / non documentés. */
export function compareWithSpec(model, specEndpoints) {
  const norm = (p) => p.replace(/\{[^}]+\}/g, '{}').replace(/\/+$/, '') || '/';
  const spec = new Map(specEndpoints.map((s) => [s.method.toUpperCase() + ' ' + norm(s.path), s]));
  const seen = new Map();
  for (const e of model.endpoints) {
    // Les chemins observés peuvent être préfixés (/api/v1) : on compare aussi sur le suffixe.
    const k = e.method + ' ' + norm(e.path);
    seen.set(k, e);
  }
  const matched = [];
  const undocumented = [];
  for (const [k, e] of seen) {
    let hit = spec.get(k);
    if (!hit) for (const [sk, s] of spec) if (sk.split(' ')[0] === e.method && norm(e.path).endsWith(norm(s.path)) && norm(s.path) !== '/') hit = s;
    if (hit) matched.push({ endpoint: e, spec: hit });
    else undocumented.push(e);
  }
  const matchedSpec = new Set(matched.map((m) => m.spec));
  const unseen = [...spec.values()].filter((s) => !matchedSpec.has(s));
  return { matched, undocumented, unseen };
}
