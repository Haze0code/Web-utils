// Import et export de collections Postman (format 2.1). Fonctions pures.
import { blankDraft, splitQuery, METHODS } from './draft.js';

const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
// Postman écrit {{var}} : même syntaxe que Web-utils, rien à convertir.
const rawUrl = (u) => (typeof u === 'string' ? u : (u && (u.raw || [((u.protocol ? u.protocol + '://' : '') + [].concat(u.host || []).join('.')), [].concat(u.path || []).join('/')].filter(Boolean).join('/'))) || '');

function itemToDraft(item, folder) {
  const r = item.request || {};
  const d = blankDraft();
  d.id = newId();
  d.name = (folder ? folder + ' / ' : '') + (item.name || 'Requête');
  d.method = METHODS.includes(String(r.method || 'GET').toUpperCase()) ? String(r.method || 'GET').toUpperCase() : 'GET';
  const url = rawUrl(r.url);
  const { base, params } = splitQuery(url);
  d.url = /\{\{/.test(url) && !/^https?:/.test(url) ? url.split('?')[0] : base;
  d.params = params.length ? params : [].concat((r.url && r.url.query) || []).map((q) => ({ on: !q.disabled, k: q.key || '', v: q.value || '' }));
  d.headers = [].concat(r.header || []).map((x) => ({ on: !x.disabled, k: x.key || '', v: x.value || '' }));
  const b = r.body || {};
  if (b.mode === 'raw' && b.raw) { d.body = b.raw; d.bodyType = (b.options && b.options.raw && b.options.raw.language === 'json') || /^\s*[{[]/.test(b.raw) ? 'json' : 'text'; }
  else if (b.mode === 'urlencoded' || b.mode === 'formdata') { d.bodyType = 'form'; d.form = [].concat(b[b.mode] || []).filter((x) => x.type !== 'file').map((x) => ({ on: !x.disabled, k: x.key || '', v: x.value || '' })); }
  else if (b.mode === 'graphql' && b.graphql) { d.bodyType = 'json'; d.body = JSON.stringify({ query: b.graphql.query, variables: tryParse(b.graphql.variables) }, null, 2); }
  const a = r.auth || {};
  const val = (list, key) => ([].concat((list && a[list]) || []).find((x) => x.key === key) || {}).value || '';
  if (a.type === 'bearer') d.auth = { ...d.auth, type: 'bearer', token: val('bearer', 'token') };
  else if (a.type === 'basic') d.auth = { ...d.auth, type: 'basic', user: val('basic', 'username'), pass: val('basic', 'password') };
  else if (a.type === 'apikey' && val('apikey', 'in') !== 'query') d.auth = { ...d.auth, type: 'apikey', name: val('apikey', 'key'), value: val('apikey', 'value') };
  if (item.event) {
    const lines = [];
    for (const e of item.event) if (e.listen === 'test') for (const l of [].concat(e.script && e.script.exec || [])) { const m = /response\.to\.have\.status\((\d+)\)/.exec(l) || /pm\.response\.code\)\.to\.(?:eql|equal)\((\d+)\)/.exec(l); if (m) lines.push('status == ' + m[1]); }
    if (lines.length) d.tests = [...new Set(lines)].join('\n');
  }
  return d;
}

const tryParse = (s) => { try { return JSON.parse(s); } catch { return {}; } };

/** Collection Postman -> { drafts, vars, name, skipped }. */
export function importPostman(json) {
  const c = typeof json === 'string' ? JSON.parse(json) : json;
  if (!c || !c.info || !Array.isArray(c.item)) throw new Error('Ce fichier n\'est pas une collection Postman (2.0 ou 2.1).');
  const drafts = [];
  let skipped = 0;
  const walk = (items, folder) => {
    for (const it of items) {
      if (Array.isArray(it.item)) walk(it.item, folder ? folder + ' / ' + it.name : it.name);
      else if (it.request) drafts.push(itemToDraft(it, folder));
      else skipped++;
    }
  };
  walk(c.item, '');
  const vars = Object.fromEntries([].concat(c.variable || []).filter((v) => v.key).map((v) => [v.key, String(v.value ?? '')]));
  return { name: c.info.name || 'Collection', drafts, vars, skipped };
}

/** Environnement Postman (fichier séparé) -> { name, vars }. */
export function importPostmanEnv(json) {
  const e = typeof json === 'string' ? JSON.parse(json) : json;
  if (!e || !Array.isArray(e.values)) throw new Error('Pas un environnement Postman.');
  return { name: e.name || 'Environnement', vars: Object.fromEntries(e.values.filter((v) => v.key && v.enabled !== false).map((v) => [v.key, String(v.value ?? '')])) };
}

/** Requêtes enregistrées -> collection Postman 2.1 (les secrets d'authentification sont retirés). */
export function exportPostman(drafts, name = 'Web-utils', { keepSecrets = false } = {}) {
  const item = drafts.map((d) => {
    const q = d.params.filter((p) => p.k).map((p) => ({ key: p.k, value: p.v, disabled: !p.on }));
    const raw = d.url + (q.filter((x) => !x.disabled).length ? '?' + q.filter((x) => !x.disabled).map((x) => x.key + '=' + x.value).join('&') : '');
    const request = { method: d.method, header: d.headers.filter((x) => x.k).map((x) => ({ key: x.k, value: x.v, disabled: !x.on })), url: { raw, query: q } };
    if (d.bodyType === 'json' || d.bodyType === 'text') request.body = { mode: 'raw', raw: d.body, options: { raw: { language: d.bodyType === 'json' ? 'json' : 'text' } } };
    else if (d.bodyType === 'form') request.body = { mode: 'urlencoded', urlencoded: d.form.filter((x) => x.k).map((x) => ({ key: x.k, value: x.v, disabled: !x.on })) };
    const s = (v) => (keepSecrets ? v : v ? '{{secret}}' : '');
    if (d.auth.type === 'bearer') request.auth = { type: 'bearer', bearer: [{ key: 'token', value: s(d.auth.token), type: 'string' }] };
    else if (d.auth.type === 'basic') request.auth = { type: 'basic', basic: [{ key: 'username', value: d.auth.user, type: 'string' }, { key: 'password', value: s(d.auth.pass), type: 'string' }] };
    else if (d.auth.type === 'apikey') request.auth = { type: 'apikey', apikey: [{ key: 'key', value: d.auth.name, type: 'string' }, { key: 'value', value: s(d.auth.value), type: 'string' }, { key: 'in', value: 'header', type: 'string' }] };
    return { name: d.name || d.method + ' ' + d.url, request };
  });
  return { info: { name, schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json' }, item };
}
