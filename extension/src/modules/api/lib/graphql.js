// GraphQL : repérage des opérations dans les requêtes (corps JSON, lot, requête persistée, GET) et requête d'introspection.

const NAME = /[A-Za-z_]\w*/y;

function tokenize(src) {
  const out = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (/\s|,/.test(c)) i++;
    else if (c === '#') while (i < src.length && src[i] !== '\n') i++;
    else if (c === '"') {
      if (src.startsWith('"""', i)) {
        const e = src.indexOf('"""', i + 3);
        i = e < 0 ? src.length : e + 3;
      } else {
        i++;
        while (i < src.length && src[i] !== '"') i += src[i] === '\\' ? 2 : 1;
        i++;
      }
      out.push({ t: 'str' });
    } else if (src.startsWith('...', i)) {
      out.push({ t: 'p', v: '...' });
      i += 3;
    } else {
      NAME.lastIndex = i;
      const m = NAME.exec(src);
      if (m) {
        out.push({ t: 'n', v: m[0] });
        i += m[0].length;
      } else {
        out.push({ t: 'p', v: c });
        i++;
      }
    }
  }
  return out;
}

/** { type, name, fields[], variables[] } d'une requête GraphQL (texte). */
export function parseQuery(src) {
  const toks = tokenize(String(src || ''));
  let i = 0;
  let type = 'query';
  let name = '';
  const variables = [];
  if (toks[i] && toks[i].t === 'n' && /^(query|mutation|subscription)$/.test(toks[i].v)) {
    type = toks[i].v;
    i++;
    if (toks[i] && toks[i].t === 'n') name = toks[i++].v;
    if (toks[i] && toks[i].v === '(') {
      let depth = 0;
      for (; i < toks.length; i++) {
        if (toks[i].v === '(') depth++;
        else if (toks[i].v === ')' && --depth === 0) {
          i++;
          break;
        } else if (toks[i].v === '$' && toks[i + 1] && toks[i + 1].t === 'n') variables.push(toks[i + 1].v);
      }
    }
  } else if (toks[i] && toks[i].t === 'n' && toks[i].v === 'fragment') return { type: 'fragment', name: '', fields: [], variables: [] };
  while (i < toks.length && toks[i].v !== '{') i++;
  const fields = [];
  let depth = 0;
  let paren = 0;
  for (; i < toks.length; i++) {
    const tk = toks[i];
    if (tk.v === '{') depth++;
    else if (tk.v === '}') depth--;
    else if (tk.v === '(') paren++;
    else if (tk.v === ')') paren--;
    else if (depth === 1 && paren === 0 && tk.t === 'n') {
      const prev = toks[i - 1];
      if (prev && (prev.v === '@' || prev.v === '$' || prev.v === '...')) continue;
      if (prev && prev.t === 'n' && prev.v === 'on') continue;
      // alias : champ
      if (toks[i + 1] && toks[i + 1].v === ':' && toks[i + 2] && toks[i + 2].t === 'n') continue;
      fields.push(tk.v);
    }
  }
  return { type, name, fields: [...new Set(fields)], variables: [...new Set(variables)] };
}

const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);

/** Opérations contenues dans un corps de requête JSON (ou paramètres d'URL). Renvoie [] si ce n'est pas du GraphQL. */
export function operationsFromBody(text) {
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    return [];
  }
  const list = Array.isArray(data) ? data : [data];
  const ops = [];
  for (const it of list) {
    if (!isObj(it)) continue;
    const persisted = !!(it.extensions && it.extensions.persistedQuery);
    if (typeof it.query === 'string' && /^\s*(\{|query\b|mutation\b|subscription\b|fragment\b)/.test(it.query)) {
      const p = parseQuery(it.query);
      ops.push({ ...p, name: p.name || it.operationName || '', persisted, batched: Array.isArray(data), variableKeys: isObj(it.variables) ? Object.keys(it.variables) : p.variables });
    } else if (persisted && it.operationName) {
      ops.push({ type: 'query', name: it.operationName, fields: [], variables: [], persisted: true, batched: Array.isArray(data), variableKeys: isObj(it.variables) ? Object.keys(it.variables) : [] });
    }
  }
  return ops;
}

export function operationsFromUrl(url) {
  try {
    const u = new URL(url);
    const q = u.searchParams.get('query');
    if (!q) return [];
    const p = parseQuery(q);
    return [{ ...p, name: p.name || u.searchParams.get('operationName') || '', persisted: false, batched: false, variableKeys: p.variables }];
  } catch {
    return [];
  }
}

export const looksLikeGraphqlUrl = (url) => /\/graphql(\/|\?|$)|\/gql(\/|\?|$)|\/graphiql/i.test(url);

/** Requête d'introspection réduite : noms des types, requêtes, mutations et leurs arguments. */
export const INTROSPECTION_QUERY = 'query IntrospectionLite { __schema { queryType { name } mutationType { name } subscriptionType { name } types { name kind fields { name args { name type { name kind ofType { name kind } } } type { name kind ofType { name kind ofType { name kind } } } } } } }';

const typeName = (t) => (t ? (t.name || (t.ofType ? typeName(t.ofType) : '') || t.kind) : '');

/** Résumé d'une réponse d'introspection : { queries[], mutations[], subscriptions[], types } ou null. */
export function summarizeIntrospection(json) {
  const schema = json && json.data && json.data.__schema;
  if (!schema || !Array.isArray(schema.types)) return null;
  const byName = new Map(schema.types.map((t) => [t.name, t]));
  const ops = (root) => {
    const t = root && byName.get(root.name);
    return ((t && t.fields) || []).map((f) => ({ name: f.name, args: (f.args || []).map((a) => a.name + ': ' + typeName(a.type)), returns: typeName(f.type) }));
  };
  return {
    queries: ops(schema.queryType),
    mutations: ops(schema.mutationType),
    subscriptions: ops(schema.subscriptionType),
    types: schema.types.filter((t) => !t.name.startsWith('__') && /^(OBJECT|INPUT_OBJECT|ENUM|INTERFACE|UNION)$/.test(t.kind)).length,
  };
}
