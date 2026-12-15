// Exports : OpenAPI 3.0 (JSON / YAML), collection Postman 2.1, TypeScript. Les exemples sont expurgés des secrets.
import { toOas30, toTypeScript } from './infer.js';

const SECRET_KEY = /(token|secret|password|passwd|pwd|authorization|api[_-]?key|apikey|session|cookie|credential|signature|otp|csrf|xsrf|jwt)/i;
const JWT = /^eyJ[\w-]+\.[\w-]+\.?[\w-]*$/;
export const MASK = '[masqué]';

/** Remplace les valeurs sensibles d'un exemple (clés évocatrices, JWT, « Bearer … »). */
export function scrub(value, key = '') {
  if (value == null) return value;
  if (Array.isArray(value)) return value.map((v) => scrub(v, key));
  if (typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, scrub(v, k)]));
  if (typeof value === 'string') {
    if (SECRET_KEY.test(key) && value) return MASK;
    if (JWT.test(value) || /^bearer\s+\S+/i.test(value)) return MASK;
  }
  return value;
}
export function scrubText(text) {
  try {
    return scrub(JSON.parse(text));
  } catch {
    return undefined;
  }
}

/** Retire des schémas les exemples et énumérations de champs sensibles (jeton, mot de passe…). */
export function scrubSchema(s, key = '') {
  if (!s || typeof s !== 'object') return s;
  const out = { ...s };
  const sensitive = SECRET_KEY.test(key) || (typeof out.example === 'string' && (JWT.test(out.example) || /^bearer\s/i.test(out.example)));
  if (sensitive) {
    delete out.example;
    delete out.enum;
  }
  if (out.properties) out.properties = Object.fromEntries(Object.entries(out.properties).map(([k, v]) => [k, scrubSchema(v, k)]));
  if (out.items) out.items = scrubSchema(out.items, key);
  if (out.additionalProperties && typeof out.additionalProperties === 'object') out.additionalProperties = scrubSchema(out.additionalProperties, key);
  return out;
}

const camel = (s) => s.replace(/[^A-Za-z0-9]+(.)?/g, (_, c) => (c ? c.toUpperCase() : ''));
const opId = (e) => e.method.toLowerCase() + camel(e.path).replace(/^./, (c) => c.toUpperCase());
const tagOf = (path) => (path.split('/').filter((s) => s && !/^(api|rest|v\d+|\{.*\})$/i.test(s))[0] || 'default');
const STATUS_TEXT = { 200: 'OK', 201: 'Créé', 204: 'Sans contenu', 301: 'Redirection', 302: 'Redirection', 304: 'Non modifié', 400: 'Requête invalide', 401: 'Non authentifié', 403: 'Interdit', 404: 'Introuvable', 409: 'Conflit', 422: 'Entité invalide', 429: 'Trop de requêtes', 500: 'Erreur serveur', 502: 'Passerelle invalide', 503: 'Indisponible' };
const clsOf = (s) => (s >= 500 ? '5xx' : s >= 400 ? '4xx' : s >= 300 ? '3xx' : '2xx');

/** OpenAPI 3.0 d'un hôte. model : résultat de buildModel ; opts : { host, title } */
export function toOpenApi(model, { host, title } = {}) {
  const eps = model.endpoints.filter((e) => !host || e.host === host);
  const first = eps[0];
  const doc = {
    openapi: '3.0.3',
    info: { title: title || (host ? 'API ' + host : 'API observée'), version: '0.0.0', description: 'Document généré à partir du trafic observé avec Web-utils. Il décrit ce qui a été vu, pas nécessairement toute l\'API.' },
    servers: first ? [{ url: first.origin }] : [],
    paths: {},
  };
  const authed = model.auth && model.auth.total && model.auth.authenticated / model.auth.total >= 0.5;
  const schemes = {};
  for (const s of (model.auth && model.auth.schemes) || []) {
    if (s.type === 'bearer') schemes.bearerAuth = { type: 'http', scheme: 'bearer', ...(s.info && s.info.kind === 'JWT' ? { bearerFormat: 'JWT' } : {}) };
    else if (s.type === 'basic') schemes.basicAuth = { type: 'http', scheme: 'basic' };
    else if (s.type === 'apikey') schemes['apiKey_' + camel(s.name)] = { type: 'apiKey', in: 'header', name: s.name };
    else if (s.type === 'query-token') schemes['apiKey_' + camel(s.name)] = { type: 'apiKey', in: 'query', name: s.name };
  }
  if (Object.keys(schemes).length) doc.components = { securitySchemes: schemes };

  for (const e of eps) {
    if (e.protocol === 'websocket') continue;
    const item = (doc.paths[e.path] = doc.paths[e.path] || {});
    const op = { operationId: opId(e), tags: [tagOf(e.path)], summary: `${e.method} ${e.path}`, parameters: [], responses: {} };
    if (e.protocol === 'graphql') op.description = 'Point d\'entrée GraphQL. Opérations observées : ' + (e.graphql.join(', ') || 'inconnues') + '.';
    for (const p of e.pathParams) op.parameters.push({ name: p.name, in: 'path', required: true, schema: { type: p.type }, ...(p.values[0] ? { example: p.values[0] } : {}) });
    for (const p of e.query) op.parameters.push({ name: p.name, in: 'query', required: p.required, schema: { type: p.type }, ...(p.values[0] && !/token|key|secret|sig/i.test(p.name) ? { example: p.values[0] } : {}) });
    for (const h of e.customHeaders.filter((h) => h.always && !/token|key|secret|auth|cookie/i.test(h.name))) op.parameters.push({ name: h.name, in: 'header', required: false, schema: { type: 'string' } });
    if (!op.parameters.length) delete op.parameters;

    if (e.requestSchema || e.formFields.length) {
      const ct = e.formFields.length ? 'application/x-www-form-urlencoded' : e.requestType || 'application/json';
      const schema = e.formFields.length ? { type: 'object', properties: Object.fromEntries(e.formFields.map((f) => [f.name, { type: 'string' }])) } : toOas30(scrubSchema(e.requestSchema));
      const example = e.examples.request[0] ? scrubText(e.examples.request[0]) : undefined;
      op.requestBody = { content: { [ct]: { schema, ...(example !== undefined ? { example } : {}) } } };
    }
    for (const [status] of e.statuses) {
      const code = /^\d{3}$/.test(status) ? status : null;
      if (!code) continue;
      const cls = clsOf(+code);
      const schema = e.responses[cls];
      const r = { description: STATUS_TEXT[code] || 'Réponse ' + code };
      if (schema) {
        const example = cls === '2xx' && e.examples.response[0] ? scrubText(e.examples.response[0]) : undefined;
        r.content = { [e.contentType ? e.contentType.split(';')[0] : 'application/json']: { schema: toOas30(scrubSchema(schema)), ...(example !== undefined ? { example } : {}) } };
      }
      op.responses[code] = r;
    }
    if (!Object.keys(op.responses).length) op.responses.default = { description: 'Réponse' };
    if (authed && Object.keys(schemes).length) op.security = Object.keys(schemes).slice(0, 1).map((k) => ({ [k]: [] }));
    item[e.method.toLowerCase()] = op;
  }
  return doc;
}

/** Collection Postman 2.1 : un dossier par ressource, variables {{baseUrl}} et {{token}} (jamais de secret réel). */
export function toPostman(model, { host, title } = {}) {
  const eps = model.endpoints.filter((e) => (!host || e.host === host) && e.protocol !== 'websocket');
  const baseUrl = eps[0] ? eps[0].origin : '';
  const folders = new Map();
  const hasBearer = ((model.auth && model.auth.schemes) || []).some((s) => s.type === 'bearer');
  for (const e of eps) {
    const tag = tagOf(e.path);
    if (!folders.has(tag)) folders.set(tag, []);
    const pathPart = e.path.replace(/\{(\w+)\}/g, ':$1');
    const query = e.query.filter((p) => !/token|key|secret|sig/i.test(p.name)).map((p) => ({ key: p.name, value: p.values[0] || '', disabled: !p.required }));
    const header = e.customHeaders.filter((h) => h.always && !/token|key|secret|auth|cookie/i.test(h.name)).map((h) => ({ key: h.name, value: '' }));
    const req = {
      method: e.method,
      header: [...header, ...(e.requestSchema ? [{ key: 'Content-Type', value: e.requestType || 'application/json' }] : [])],
      url: { raw: '{{baseUrl}}' + pathPart + (query.length ? '?' + query.map((q) => q.key + '=' + q.value).join('&') : ''), host: ['{{baseUrl}}'], path: pathPart.split('/').filter(Boolean), query, variable: e.pathParams.map((p) => ({ key: p.name, value: p.values[0] || '' })) },
    };
    if (hasBearer) req.auth = { type: 'bearer', bearer: [{ key: 'token', value: '{{token}}', type: 'string' }] };
    const body = e.examples.request[0] ? scrubText(e.examples.request[0]) : undefined;
    if (body !== undefined) req.body = { mode: 'raw', raw: JSON.stringify(body, null, 2), options: { raw: { language: 'json' } } };
    folders.get(tag).push({ name: `${e.method} ${e.path}`, request: req });
  }
  return {
    info: { name: title || 'API ' + (host || ''), schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json' },
    item: [...folders].map(([name, item]) => ({ name, item })),
    variable: [{ key: 'baseUrl', value: baseUrl }, ...(hasBearer ? [{ key: 'token', value: '' }] : [])],
  };
}

/** Interfaces TypeScript des réponses (2xx) et corps de requête de chaque endpoint. */
export function toTypes(model, { host } = {}) {
  const out = [];
  const used = new Set();
  const nameOf = (e, suffix) => {
    let n = camel(e.method.toLowerCase() + ' ' + e.path).replace(/^./, (c) => c.toUpperCase()) + suffix;
    while (used.has(n)) n += '_';
    used.add(n);
    return n;
  };
  for (const e of model.endpoints.filter((x) => !host || x.host === host)) {
    out.push(`// ${e.method} ${e.path}`);
    if (e.requestSchema) out.push(toTypeScript(e.requestSchema, nameOf(e, 'Request')));
    if (e.responses['2xx']) out.push(toTypeScript(e.responses['2xx'], nameOf(e, 'Response')));
    out.push('');
  }
  return out.join('\n');
}

// ---------- YAML minimal (suffisant pour OpenAPI) ----------
const plain = /^[A-Za-z_][\w./-]*$/;
const scalar = (v) => {
  if (typeof v === 'string') return plain.test(v) && !/^(true|false|null|yes|no|on|off|~)$/i.test(v) ? v : JSON.stringify(v);
  return v === null ? 'null' : String(v);
};
export function toYaml(value, indent = 0) {
  const pad = '  '.repeat(indent);
  if (Array.isArray(value)) {
    if (!value.length) return pad + '[]\n';
    return value
      .map((v) => {
        if (v && typeof v === 'object') {
          const inner = toYaml(v, indent + 1).replace(/^\s+/, '');
          return pad + '- ' + inner;
        }
        return pad + '- ' + scalar(v) + '\n';
      })
      .join('');
  }
  if (value && typeof value === 'object') {
    const entries = Object.entries(value).filter(([, v]) => v !== undefined);
    if (!entries.length) return pad + '{}\n';
    return entries
      .map(([k, v]) => {
        const key = /^[A-Za-z_][\w-]*$/.test(k) ? k : JSON.stringify(k);
        if (v && typeof v === 'object' && (Array.isArray(v) ? v.length : Object.keys(v).length)) return `${pad}${key}:\n${toYaml(v, indent + 1)}`;
        if (v && typeof v === 'object') return `${pad}${key}: ${Array.isArray(v) ? '[]' : '{}'}\n`;
        return `${pad}${key}: ${scalar(v)}\n`;
      })
      .join('');
  }
  return pad + scalar(value) + '\n';
}
