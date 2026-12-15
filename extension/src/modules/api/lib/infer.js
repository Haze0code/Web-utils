// Inférence de schéma JSON à partir d'exemples : types, champs optionnels, formats, énumérations.
// Les schémas produits sont compatibles JSON Schema (type peut être un tableau, ex. ['string', 'null']).

const MAX_DEPTH = 8;
const MAX_PROPS = 120;
const MAX_ITEMS = 25;
const MAX_ENUM = 8;
const MAX_EXAMPLES = 3;

const RE = {
  dateTime: /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?$/,
  date: /^\d{4}-\d{2}-\d{2}$/,
  uuid: /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
  email: /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/,
  uri: /^https?:\/\/[^\s]+$/i,
  ipv4: /^(\d{1,3}\.){3}\d{1,3}$/,
};

export function detectFormat(s) {
  if (typeof s !== 'string' || s.length < 5 || s.length > 2048) return '';
  if (RE.dateTime.test(s)) return 'date-time';
  if (RE.date.test(s)) return 'date';
  if (RE.uuid.test(s)) return 'uuid';
  if (RE.email.test(s)) return 'email';
  if (RE.uri.test(s)) return 'uri';
  if (RE.ipv4.test(s) && s.split('.').every((n) => +n <= 255)) return 'ipv4';
  return '';
}

const typeOf = (v) => (v === null ? 'null' : Array.isArray(v) ? 'array' : typeof v === 'number' ? (Number.isInteger(v) ? 'integer' : 'number') : typeof v);

export function newNode() {
  return { n: 0, types: new Map(), props: null, objects: 0, items: null, formats: new Map(), enumVals: new Map(), examples: [], min: null, max: null, maxLen: 0 };
}

/** Ajoute un exemple à un nœud (récursif, borné). */
export function addSample(node, value, depth = 0) {
  node.n++;
  const t = typeOf(value);
  node.types.set(t, (node.types.get(t) || 0) + 1);
  if (t === 'object') {
    node.objects++;
    if (!node.props) node.props = new Map();
    if (depth >= MAX_DEPTH) return;
    for (const [k, v] of Object.entries(value)) {
      let child = node.props.get(k);
      if (!child) {
        if (node.props.size >= MAX_PROPS) continue;
        node.props.set(k, (child = newNode()));
      }
      addSample(child, v, depth + 1);
    }
  } else if (t === 'array') {
    if (!node.items) node.items = newNode();
    if (depth >= MAX_DEPTH) return;
    for (const v of value.slice(0, MAX_ITEMS)) addSample(node.items, v, depth + 1);
  } else if (t === 'string') {
    node.maxLen = Math.max(node.maxLen, value.length);
    const f = detectFormat(value) || '-';
    node.formats.set(f, (node.formats.get(f) || 0) + 1);
    if (node.enumVals.size <= MAX_ENUM) node.enumVals.set(value, (node.enumVals.get(value) || 0) + 1);
    if (node.examples.length < MAX_EXAMPLES && !node.examples.includes(value) && value.length <= 120) node.examples.push(value);
  } else if (t === 'integer' || t === 'number') {
    node.min = node.min === null ? value : Math.min(node.min, value);
    node.max = node.max === null ? value : Math.max(node.max, value);
    if (node.examples.length < MAX_EXAMPLES && !node.examples.includes(value)) node.examples.push(value);
  } else if (t === 'boolean') {
    if (node.examples.length < 2 && !node.examples.includes(value)) node.examples.push(value);
  }
}

const ID_KEY = /^([0-9]+|[0-9a-f]{8}-[0-9a-f-]{27}|[0-9a-f]{16,}|[A-Za-z0-9_-]{20,})$/i;

/** Transforme un nœud en schéma. */
export function finalize(node) {
  const types = [...node.types.keys()];
  const nonNull = types.filter((t) => t !== 'null');
  const out = {};
  const typeList = nonNull.includes('integer') && nonNull.includes('number') ? [...nonNull.filter((t) => t !== 'integer')] : nonNull;
  out.type = typeList.length === 1 ? typeList[0] : typeList.length ? typeList : 'null';
  if (types.includes('null') && nonNull.length) out.type = [].concat(out.type, 'null');

  if (node.types.has('object') && node.props) {
    const keys = [...node.props.keys()];
    if (keys.length > 30 && keys.filter((k) => ID_KEY.test(k)).length / keys.length > 0.8) {
      // Dictionnaire indexé par identifiants : un seul schéma de valeur.
      const merged = newNode();
      for (const child of node.props.values()) mergeInto(merged, child);
      out.additionalProperties = finalize(merged);
    } else {
      out.properties = {};
      const required = [];
      for (const [k, child] of node.props) {
        out.properties[k] = finalize(child);
        if (child.n === node.objects) required.push(k);
      }
      if (required.length) out.required = required;
    }
  }
  if (node.types.has('array') && node.items) out.items = finalize(node.items);
  if (node.types.has('string')) {
    const fmts = [...node.formats].filter(([f]) => f !== '-');
    const total = [...node.formats.values()].reduce((a, b) => a + b, 0);
    if (fmts.length === 1 && fmts[0][1] === total) out.format = fmts[0][0];
    const distinct = node.enumVals.size;
    if (!out.format && distinct > 0 && distinct <= MAX_ENUM && total >= 5 && distinct <= Math.max(2, total / 3) && node.maxLen <= 40) out.enum = [...node.enumVals.keys()];
  }
  if (node.min !== null && (node.types.has('integer') || node.types.has('number'))) {
    out.minimum = node.min;
    out.maximum = node.max;
  }
  if (node.examples.length) out.example = node.examples[0];
  return out;
}

function mergeInto(a, b) {
  a.n += b.n;
  for (const [t, c] of b.types) a.types.set(t, (a.types.get(t) || 0) + c);
  a.objects += b.objects;
  if (b.props) {
    if (!a.props) a.props = new Map();
    for (const [k, c] of b.props) {
      if (!a.props.has(k)) a.props.set(k, newNode());
      mergeInto(a.props.get(k), c);
    }
  }
  if (b.items) {
    if (!a.items) a.items = newNode();
    mergeInto(a.items, b.items);
  }
  for (const [f, c] of b.formats) a.formats.set(f, (a.formats.get(f) || 0) + c);
  for (const [v, c] of b.enumVals) if (a.enumVals.size <= MAX_ENUM) a.enumVals.set(v, (a.enumVals.get(v) || 0) + c);
  for (const e of b.examples) if (a.examples.length < MAX_EXAMPLES && !a.examples.includes(e)) a.examples.push(e);
  a.maxLen = Math.max(a.maxLen, b.maxLen);
  if (b.min !== null) a.min = a.min === null ? b.min : Math.min(a.min, b.min);
  if (b.max !== null) a.max = a.max === null ? b.max : Math.max(a.max, b.max);
}

/** Schéma commun à une liste d'exemples. */
export function inferSchema(samples) {
  const node = newNode();
  for (const s of samples) addSample(node, s);
  return node.n ? finalize(node) : null;
}

// ---------- TypeScript ----------
const IDENT = /^[A-Za-z_$][\w$]*$/;
const q = (k) => (IDENT.test(k) ? k : JSON.stringify(k));

function tsType(s, indent) {
  const pad = '  '.repeat(indent + 1);
  const end = '  '.repeat(indent);
  const types = [].concat(s.type || 'any');
  const parts = [];
  for (const t of types) {
    if (t === 'object') {
      if (s.properties) {
        const req = new Set(s.required || []);
        const lines = Object.entries(s.properties).map(([k, v]) => `${pad}${q(k)}${req.has(k) ? '' : '?'}: ${tsType(v, indent + 1)};`);
        parts.push(lines.length ? `{\n${lines.join('\n')}\n${end}}` : '{}');
      } else if (s.additionalProperties) parts.push(`Record<string, ${tsType(s.additionalProperties, indent)}>`);
      else parts.push('Record<string, unknown>');
    } else if (t === 'array') {
      const inner = s.items ? tsType(s.items, indent) : 'unknown';
      parts.push(/[|{]/.test(inner) && !/^\{[\s\S]*\}$/.test(inner) ? `Array<${inner}>` : inner + '[]');
    } else if (t === 'integer' || t === 'number') parts.push('number');
    else if (t === 'string') parts.push(s.enum ? s.enum.map((e) => JSON.stringify(e)).join(' | ') : 'string');
    else if (t === 'boolean') parts.push('boolean');
    else if (t === 'null') parts.push('null');
    else parts.push('unknown');
  }
  return [...new Set(parts)].join(' | ');
}

/** « interface Nom { … } » (ou « type Nom = … » si ce n'est pas un objet). */
export function toTypeScript(schema, name = 'Root') {
  if (!schema) return `type ${name} = unknown;`;
  const body = tsType(schema, 0);
  return schema.type === 'object' && schema.properties ? `export interface ${name} ${body}` : `export type ${name} = ${body};`;
}

/** Version OpenAPI 3.0 d'un schéma (nullable au lieu de type: [.., 'null']). */
export function toOas30(schema) {
  if (!schema || typeof schema !== 'object') return schema;
  const out = { ...schema };
  if (Array.isArray(out.type)) {
    const nonNull = out.type.filter((t) => t !== 'null');
    if (nonNull.length !== out.type.length) out.nullable = true;
    if (nonNull.length === 1) out.type = nonNull[0];
    else if (nonNull.length > 1) {
      delete out.type;
      out.oneOf = nonNull.map((t) => ({ type: t }));
    } else delete out.type;
  }
  if (out.format === 'ipv4') out.format = 'ipv4';
  if (out.properties) out.properties = Object.fromEntries(Object.entries(out.properties).map(([k, v]) => [k, toOas30(v)]));
  if (out.items) out.items = toOas30(out.items);
  if (out.additionalProperties && typeof out.additionalProperties === 'object') out.additionalProperties = toOas30(out.additionalProperties);
  delete out.minimum;
  delete out.maximum;
  return out;
}
