// Génération de code client, comparaison de deux modèles d'API et variantes pour le test de robustesse. Fonctions pures.

const camel = (s) => String(s).replace(/[^\w]+(.)?/g, (_, c) => (c ? c.toUpperCase() : '')).replace(/^\w/, (c) => c.toLowerCase());

/** Nom de fonction : GET /users/{userId}/orders -> getUsersOrders */
export function opName(e) {
  const segs = e.path.split('/').filter((s) => s && !s.startsWith('{') && !/^v\d+$|^api$/i.test(s));
  return camel(e.method.toLowerCase() + ' ' + (segs.join(' ') || 'root')) || 'call';
}

const hasBody = (e) => !['GET', 'HEAD', 'DELETE', 'OPTIONS'].includes(e.method) && (e.requestSchema || e.requestType);
const jsPath = (p) => '`' + p.replace(/\{(\w+)\}/g, (_, n) => '${encodeURIComponent(' + camel(n) + ')}') + '`';
const pyPath = (p) => 'f"' + p.replace(/\{(\w+)\}/g, (_, n) => '{' + n.replace(/\W/g, '_') + '}') + '"';

export function toFetch(e) {
  const args = [...e.pathParams.map((p) => camel(p.name)), e.query.length ? 'query = {}' : null, hasBody(e) ? 'body' : null, 'options = {}'].filter(Boolean);
  const qs = e.query.length ? "\n  const qs = new URLSearchParams(query).toString();" : '';
  const url = 'BASE_URL + ' + jsPath(e.path) + (e.query.length ? " + (qs ? '?' + qs : '')" : '');
  const json = /json/.test(e.requestType || 'json');
  return `const BASE_URL = '${e.origin}';

export async function ${opName(e)}(${args.join(', ')}) {${qs}
  const res = await fetch(${url}, {
    method: '${e.method}',
    headers: { Accept: 'application/json'${hasBody(e) && json ? ", 'Content-Type': 'application/json'" : ''}, ...options.headers },${hasBody(e) ? `\n    body: ${json ? 'JSON.stringify(body)' : 'body'},` : ''}
    ...options,
  });
  if (!res.ok) throw new Error(\`${e.method} ${e.path} : \${res.status}\`);
  return ${/json/.test(e.contentType || 'json') ? 'res.json()' : 'res.text()'};
}
`;
}

export function toAxios(e) {
  const args = [...e.pathParams.map((p) => camel(p.name)), e.query.length ? 'params = {}' : null, hasBody(e) ? 'data' : null].filter(Boolean);
  return `import axios from 'axios';

const api = axios.create({ baseURL: '${e.origin}', headers: { Accept: 'application/json' } });

export async function ${opName(e)}(${args.join(', ')}) {
  const { data: result } = await api.request({ method: '${e.method.toLowerCase()}', url: ${jsPath(e.path)}${e.query.length ? ', params' : ''}${hasBody(e) ? ', data' : ''} });
  return result;
}
`;
}

export function toPython(e) {
  const fn = opName(e).replace(/[A-Z]/g, (c) => '_' + c.toLowerCase());
  const args = [...e.pathParams.map((p) => p.name.replace(/\W/g, '_')), e.query.length ? 'params=None' : null, hasBody(e) ? 'body=None' : null].filter(Boolean);
  return `import requests

BASE_URL = "${e.origin}"
session = requests.Session()
session.headers.update({"Accept": "application/json"})


def ${fn}(${args.join(', ')}):
    r = session.request("${e.method}", BASE_URL + ${pyPath(e.path)}${e.query.length ? ', params=params' : ''}${hasBody(e) ? ', json=body' : ''}, timeout=30)
    r.raise_for_status()
    return r.json()${/json/.test(e.contentType || 'json') ? '' : '  # la réponse n\'est peut-être pas du JSON'}
`;
}

/** Un client JavaScript complet (une fonction par endpoint). */
export function toClientModule(endpoints, host) {
  const used = new Set();
  const fns = endpoints.filter((e) => e.method !== 'WS' && e.protocol !== 'websocket' && /^https?:/.test(e.origin || '')).map((e) => {
    let name = opName(e);
    while (used.has(name)) name += '_';
    used.add(name);
    return toFetch(e).replace(/^const BASE_URL = .*\n\n/, '').replace('export async function ' + opName(e) + '(', 'export async function ' + name + '(');
  });
  const origin = (endpoints.find((e) => /^https?:/.test(e.origin || '')) || {}).origin || 'https://' + host;
  return `// Client généré par Web-utils à partir du trafic observé sur ${host}.\n// À relire : les types, l'authentification et la gestion d'erreurs sont à compléter.\nconst BASE_URL = '${origin}';\n\n` + fns.join('\n');
}

// ---------- Comparaison de deux modèles ----------
function fieldPaths(schema, prefix = '', out = new Set(), depth = 0) {
  if (!schema || depth > 6) return out;
  if (schema.type === 'object' || schema.properties) for (const [k, v] of Object.entries(schema.properties || {})) { const p = prefix ? prefix + '.' + k : k; out.add(p + ':' + [].concat(v.type || 'any').join('|')); fieldPaths(v, p, out, depth + 1); }
  if (schema.items) fieldPaths(schema.items, prefix + '[]', out, depth + 1);
  return out;
}

export function compareModels(before, after) {
  const key = (e) => e.method + ' ' + e.host + e.path;
  const A = new Map(before.endpoints.map((e) => [key(e), e])), B = new Map(after.endpoints.map((e) => [key(e), e]));
  const added = [...B.keys()].filter((k) => !A.has(k)), removed = [...A.keys()].filter((k) => !B.has(k));
  const changed = [];
  for (const [k, eb] of B) {
    const ea = A.get(k);
    if (!ea) continue;
    const fa = fieldPaths(ea.responses && ea.responses['2xx']), fb = fieldPaths(eb.responses && eb.responses['2xx']);
    if (!fa.size || !fb.size) continue;
    const plus = [...fb].filter((x) => !fa.has(x)), minus = [...fa].filter((x) => !fb.has(x));
    if (plus.length || minus.length) changed.push({ key: k, added: plus, removed: minus });
  }
  return { added, removed, changed };
}

// ---------- Test de robustesse (léger) ----------
const LONG = 'a'.repeat(1200);
export const PROBES = [
  ['vide', ''],
  ['très long', LONG],
  ['caractères spéciaux', '\'"<>%;()&'],
  ['balise', '<wu-probe>'],
  ['nombre négatif', '-1'],
  ['zéro', '0'],
  ['grand nombre', '99999999999999999999'],
  ['tableau', '[]'],
];

/** Variantes d'URL (GET) : une valeur modifiée à la fois. sample = URL réelle observée. */
export function probeUrls(e, sample, max = 12) {
  const out = [];
  let u;
  try { u = new URL(sample); } catch { return out; }
  const params = [...u.searchParams.keys()];
  for (const p of params) for (const [label, val] of PROBES) {
    const v = new URL(u.href);
    v.searchParams.set(p, val);
    out.push({ target: p, label, url: v.href, value: val });
  }
  const segs = u.pathname.split('/');
  const tmpl = e.path.split('/');
  tmpl.forEach((t, i) => {
    if (!t.startsWith('{') || !segs[i]) return;
    for (const [label, val] of PROBES.filter(([, x]) => x && x.length < 50)) {
      const s = [...segs];
      s[i] = encodeURIComponent(val);
      const v = new URL(u.href);
      v.pathname = s.join('/');
      out.push({ target: t, label, url: v.href, value: val });
    }
  });
  // Répartit les essais entre les paramètres plutôt que d'épuiser le premier.
  const byTarget = new Map();
  for (const o of out) { if (!byTarget.has(o.target)) byTarget.set(o.target, []); byTarget.get(o.target).push(o); }
  const picked = [];
  for (let i = 0; picked.length < max && [...byTarget.values()].some((l) => l[i]); i++) for (const l of byTarget.values()) if (l[i] && picked.length < max) picked.push(l[i]);
  return picked;
}

const STACK = /(Traceback \(most recent call last\)|at [\w$.]+ \([^)]+:\d+:\d+\)|Exception in thread|SQLSTATE|ORA-\d{5}|syntax error at or near|mysql_fetch|PG::|java\.lang\.|System\.\w+Exception|Warning: .* on line \d+|Fatal error:)/;

/** Interprète la réponse d'un essai. base = réponse de référence { status, size }. */
export function judgeProbe(probe, res, base) {
  const notes = [];
  let sev = 'ok';
  if (res.error) return { sev: 'info', notes: ['pas de réponse (' + res.error + ')'] };
  if (res.status >= 500) { sev = 'danger'; notes.push('erreur serveur ' + res.status + ' : l\'entrée n\'est pas validée'); }
  if (STACK.test(res.text || '')) { sev = 'danger'; notes.push('trace d\'erreur technique dans la réponse'); }
  if (probe.value && probe.value.length > 2 && probe.value.length < 50 && /[<'"]/.test(probe.value) && (res.text || '').includes(probe.value)) { if (sev !== 'danger') sev = 'warn'; notes.push('valeur renvoyée telle quelle (risque XSS si affichée)'); }
  if (res.status >= 200 && res.status < 300 && base && base.status >= 200 && base.status < 300 && probe.label === 'vide' && Math.abs((res.size || 0) - (base.size || 0)) < 5 && base.size > 200) notes.push('réponse identique sans valeur : paramètre peut-être ignoré');
  if (!notes.length) notes.push(res.status >= 400 ? 'refus propre (' + res.status + ')' : 'accepté (' + res.status + ')');
  return { sev, notes };
}
