// GraphQL explorer: full introspection, schema model, query generation. Pure functions.

const TYPE_REF = 'kind name ofType { kind name ofType { kind name ofType { kind name ofType { kind name } } } }';
export const FULL_INTROSPECTION = `query WebUtilsIntrospection {
  __schema {
    queryType { name } mutationType { name } subscriptionType { name }
    types {
      kind name description
      fields(includeDeprecated: true) { name description isDeprecated args { name description defaultValue type { ${TYPE_REF} } } type { ${TYPE_REF} } }
      inputFields { name description defaultValue type { ${TYPE_REF} } }
      enumValues(includeDeprecated: true) { name description }
      possibleTypes { name }
    }
  }
}`;

/** Text form of a type: [User!]! */
export function typeString(t) {
  if (!t) return '?';
  if (t.kind === 'NON_NULL') return typeString(t.ofType) + '!';
  if (t.kind === 'LIST') return '[' + typeString(t.ofType) + ']';
  return t.name;
}
export const baseType = (t) => (t && t.ofType ? baseType(t.ofType) : t);

export function schemaModel(json) {
  const s = json && (json.data ? json.data.__schema : json.__schema);
  if (!s) throw new Error((json && json.errors && json.errors[0] && json.errors[0].message) || 'Response without a schema (introspection disabled?)');
  const types = new Map();
  for (const t of s.types) if (!t.name.startsWith('__')) types.set(t.name, t);
  return { query: s.queryType && s.queryType.name, mutation: s.mutationType && s.mutationType.name, subscription: s.subscriptionType && s.subscriptionType.name, types };
}

const SCALAR = (k) => k === 'SCALAR' || k === 'ENUM';

/** Field selection of a type, over `depth` levels (objects nested deeper are left out). */
export function selection(model, typeName, depth, indent = '    ', seen = new Set()) {
  const t = model.types.get(typeName);
  if (!t || !t.fields) return '';
  const lines = [];
  for (const f of t.fields) {
    if (f.isDeprecated) continue;
    const b = baseType(f.type);
    const req = (f.args || []).some((a) => a.type.kind === 'NON_NULL' && a.defaultValue == null);
    if (SCALAR(b.kind)) { lines.push(indent + f.name); continue; }
    if (depth <= 1 || seen.has(b.name) || req) continue;
    const inner = selection(model, b.name, depth - 1, indent + '  ', new Set([...seen, typeName]));
    if (inner) lines.push(`${indent}${f.name} {\n${inner}\n${indent}}`);
  }
  if (!lines.length && t.fields.length) lines.push(indent + '__typename');
  return lines.slice(0, 40).join('\n');
}

/** Ready-to-send query for a root field: arguments as variables, selection over 2 levels. */
export function buildOperation(model, rootKind, fieldName, depth = 2) {
  const rootName = model[rootKind];
  const root = model.types.get(rootName);
  const f = root && root.fields.find((x) => x.name === fieldName);
  if (!f) throw new Error('Field not found: ' + fieldName);
  const vars = (f.args || []).map((a) => `$${a.name}: ${typeString(a.type)}`);
  const args = (f.args || []).map((a) => `${a.name}: $${a.name}`);
  const b = baseType(f.type);
  const sel = SCALAR(b.kind) ? '' : selection(model, b.name, depth, '    ');
  const opName = fieldName.charAt(0).toUpperCase() + fieldName.slice(1);
  const kw = rootKind === 'mutation' ? 'mutation' : rootKind === 'subscription' ? 'subscription' : 'query';
  const query = `${kw} ${opName}${vars.length ? '(' + vars.join(', ') + ')' : ''} {\n  ${fieldName}${args.length ? '(' + args.join(', ') + ')' : ''}${sel ? ' {\n' + sel + '\n  }' : ''}\n}`;
  const variables = Object.fromEntries((f.args || []).map((a) => [a.name, exampleValue(model, a.type)]));
  return { query, variables };
}

export function exampleValue(model, t) {
  if (t.kind === 'NON_NULL') return exampleValue(model, t.ofType);
  if (t.kind === 'LIST') return [];
  const n = t.name;
  if (n === 'Int' || n === 'Float') return 10;
  if (n === 'Boolean') return true;
  if (n === 'ID') return '1';
  if (n === 'String') return '';
  const def = model.types.get(n);
  if (def && def.kind === 'ENUM') return (def.enumValues[0] || {}).name || '';
  if (def && def.kind === 'INPUT_OBJECT') return Object.fromEntries((def.inputFields || []).filter((x) => x.type.kind === 'NON_NULL').map((x) => [x.name, exampleValue(model, x.type)]));
  return null;
}

/** Statistics and filterable list of types. */
export function typeList(model, filter = '') {
  const f = filter.toLowerCase();
  return [...model.types.values()].filter((t) => !f || t.name.toLowerCase().includes(f) || (t.fields || []).some((x) => x.name.toLowerCase().includes(f))).sort((a, b) => a.name.localeCompare(b.name));
}

/** Schema in SDL format (human reading, export). */
export function toSdl(model) {
  const out = [];
  const desc = (d, ind = '') => (d ? `${ind}"""${d.replace(/"""/g, '\\"""')}"""\n` : '');
  for (const t of model.types.values()) {
    if (t.kind === 'SCALAR' && ['String', 'Int', 'Float', 'Boolean', 'ID'].includes(t.name)) continue;
    if (t.kind === 'SCALAR') out.push(desc(t.description) + `scalar ${t.name}`);
    else if (t.kind === 'ENUM') out.push(desc(t.description) + `enum ${t.name} {\n${t.enumValues.map((v) => '  ' + v.name).join('\n')}\n}`);
    else if (t.kind === 'UNION') out.push(`union ${t.name} = ${(t.possibleTypes || []).map((p) => p.name).join(' | ')}`);
    else if (t.kind === 'INPUT_OBJECT') out.push(desc(t.description) + `input ${t.name} {\n${t.inputFields.map((f) => `  ${f.name}: ${typeString(f.type)}`).join('\n')}\n}`);
    else out.push(desc(t.description) + `${t.kind === 'INTERFACE' ? 'interface' : 'type'} ${t.name} {\n${(t.fields || []).map((f) => `  ${f.name}${f.args && f.args.length ? '(' + f.args.map((a) => `${a.name}: ${typeString(a.type)}`).join(', ') + ')' : ''}: ${typeString(f.type)}${f.isDeprecated ? ' @deprecated' : ''}`).join('\n')}\n}`);
  }
  return out.join('\n\n') + '\n';
}

export function parseHeaders(text) {
  const out = {};
  for (const l of String(text || '').split(/\r?\n/)) { const i = l.indexOf(':'); if (i > 0) out[l.slice(0, i).trim()] = l.slice(i + 1).trim(); }
  return out;
}
