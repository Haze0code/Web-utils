// JSON : mise en forme, minification, erreurs localisées, et requêtes JSONPath (sous-ensemble courant).
const NL = String.fromCharCode(10);

/** Position (index) de la première erreur de syntaxe JSON, ou -1 si le texte est valide. */
export function findJsonError(t) {
  let i = 0;
  const ws = () => { while (i < t.length && ' \t\n\r'.includes(t[i])) i++; };
  const lit = (w) => (t.startsWith(w, i) ? ((i += w.length), true) : false);
  function str() {
    i++;
    while (i < t.length && t[i] !== '"') {
      if (t.charCodeAt(i) === 92) i++; // antislash
      else if (t[i] === '\n') return false;
      i++;
    }
    return t[i++] === '"';
  }
  function value() {
    ws();
    const c = t[i];
    if (c === '{') {
      i++; ws();
      if (t[i] === '}') return i++, true;
      for (;;) {
        ws();
        if (t[i] !== '"' || !str()) return false;
        ws();
        if (t[i++] !== ':') return (i--, false);
        if (!value()) return false;
        ws();
        if (t[i] === ',') { i++; continue; }
        if (t[i] === '}') return i++, true;
        return false;
      }
    }
    if (c === '[') {
      i++; ws();
      if (t[i] === ']') return i++, true;
      for (;;) {
        if (!value()) return false;
        ws();
        if (t[i] === ',') { i++; continue; }
        if (t[i] === ']') return i++, true;
        return false;
      }
    }
    if (c === '"') return str();
    if (lit('true') || lit('false') || lit('null')) return true;
    const m = /^-?(0|[1-9]\d*)(\.\d+)?([eE][+-]?\d+)?/.exec(t.slice(i));
    if (m) return (i += m[0].length), true;
    return false;
  }
  if (!value()) return i;
  ws();
  return i < t.length ? i : -1;
}

export function parseJson(text) {
  try {
    return { ok: true, value: JSON.parse(text) };
  } catch (e) {
    const pos = findJsonError(text);
    let line = null;
    let col = null;
    if (pos >= 0) {
      const before = text.slice(0, pos);
      line = before.split(NL).length;
      col = pos - before.lastIndexOf(NL);
    }
    return { ok: false, error: String((e && e.message) || e), line, col };
  }
}

function sortDeep(v) {
  if (Array.isArray(v)) return v.map(sortDeep);
  if (v && typeof v === 'object') return Object.fromEntries(Object.keys(v).sort().map((k) => [k, sortDeep(v[k])]));
  return v;
}

export function formatJson(text, { indent = 2, sort = false, minify = false } = {}) {
  const r = parseJson(text);
  if (!r.ok) return r;
  const v = sort ? sortDeep(r.value) : r.value;
  return { ok: true, text: minify ? JSON.stringify(v) : JSON.stringify(v, null, indent === 'tab' ? '\t' : indent) };
}

// ---------- JSONPath ----------
const IDENT = /^[A-Za-z_$][\w$]*$/;
const pathName = (base, k) => (IDENT.test(k) ? `${base}.${k}` : `${base}['${String(k).replace(/'/g, "\\'")}']`);

class Cursor {
  constructor(s) {
    this.s = s;
    this.i = 0;
  }
  peek(n = 1) { return this.s.slice(this.i, this.i + n); }
  eof() { return this.i >= this.s.length; }
  ws() { while (/\s/.test(this.s[this.i] || '')) this.i++; }
  fail(msg) { throw new Error(`JSONPath : ${msg} (position ${this.i}).`); }
}

function readQuoted(c) {
  const q = c.s[c.i++];
  let out = '';
  while (!c.eof() && c.s[c.i] !== q) {
    if (c.s[c.i] === '\\') c.i++;
    out += c.s[c.i++];
  }
  if (c.eof()) c.fail('guillemet non fermé');
  c.i++;
  return out;
}

function readLiteral(c) {
  c.ws();
  const ch = c.s[c.i];
  if (ch === '"' || ch === "'") return { lit: readQuoted(c) };
  const m = /^(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?|true|false|null)/.exec(c.s.slice(c.i));
  if (!m) c.fail('valeur attendue');
  c.i += m[0].length;
  return { lit: m[0] === 'true' ? true : m[0] === 'false' ? false : m[0] === 'null' ? null : Number(m[0]) };
}

function parseAccessors(c) {
  const acc = [];
  for (;;) {
    if (c.peek() === '.' && c.peek(2) !== '..') {
      c.i++;
      const m = /^[\w$]+/.exec(c.s.slice(c.i));
      if (!m) c.fail('nom attendu après « . »');
      acc.push(m[0]);
      c.i += m[0].length;
    } else if (c.peek() === '[') {
      c.i++;
      c.ws();
      acc.push(/['"]/.test(c.s[c.i]) ? readQuoted(c) : parseInt(/^-?\d+/.exec(c.s.slice(c.i))?.[0] ?? c.fail('indice attendu'), 10));
      c.ws();
      if (c.s[c.i++] !== ']') c.fail('« ] » attendu');
    } else return acc;
  }
}

function parseOperand(c) {
  c.ws();
  if (c.peek() === '(') {
    c.i++;
    const e = parseOr(c);
    c.ws();
    if (c.s[c.i++] !== ')') c.fail('« ) » attendue');
    return e;
  }
  if (c.peek() === '!') {
    c.i++;
    return { not: parseOperand(c) };
  }
  if (c.peek() === '@') {
    c.i++;
    return { at: parseAccessors(c) };
  }
  return readLiteral(c);
}

function parseCmp(c) {
  const left = parseOperand(c);
  c.ws();
  const m = /^(===?|!==?|<=|>=|<|>)/.exec(c.s.slice(c.i));
  if (!m) return left;
  c.i += m[0].length;
  return { op: m[0].replace(/^(==|!=)=$/, '$1'), left, right: parseOperand(c) };
}
function parseAnd(c) {
  let l = parseCmp(c);
  for (c.ws(); c.peek(2) === '&&'; c.ws()) (c.i += 2), (l = { and: [l, parseCmp(c)] });
  return l;
}
function parseOr(c) {
  let l = parseAnd(c);
  for (c.ws(); c.peek(2) === '||'; c.ws()) (c.i += 2), (l = { or: [l, parseAnd(c)] });
  return l;
}

const walk = (v, acc) => acc.reduce((cur, k) => (cur == null || typeof cur !== 'object' ? undefined : cur[k]), v);

function evalExpr(e, cur) {
  if ('lit' in e) return e.lit;
  if (e.at) return walk(cur, e.at);
  if (e.not) return !truthy(evalExpr(e.not, cur));
  if (e.and) return truthy(evalExpr(e.and[0], cur)) && truthy(evalExpr(e.and[1], cur));
  if (e.or) return truthy(evalExpr(e.or[0], cur)) || truthy(evalExpr(e.or[1], cur));
  const a = evalExpr(e.left, cur);
  const b = evalExpr(e.right, cur);
  switch (e.op) {
    case '==': return a === b;
    case '!=': return a !== b;
    default: {
      if (typeof a !== typeof b || (typeof a !== 'number' && typeof a !== 'string')) return false;
      return e.op === '<' ? a < b : e.op === '<=' ? a <= b : e.op === '>' ? a > b : a >= b;
    }
  }
}
const truthy = (v) => v !== undefined && v !== null && v !== false && v !== 0 && v !== '';
// Un test d'existence nu (`?(@.prix)`) vaut « la propriété existe ».
const filterTruthy = (e, cur) => (e.at ? walk(cur, e.at) !== undefined : truthy(evalExpr(e, cur)));

export function parseJsonPath(src) {
  const c = new Cursor(String(src).trim());
  if (c.s[0] !== '$') c.fail('le chemin doit commencer par « $ »');
  c.i = 1;
  const steps = [];
  while (!c.eof()) {
    let desc = false;
    if (c.peek(2) === '..') {
      desc = true;
      c.i += 2;
    } else if (c.peek() === '.') c.i++;
    else if (c.peek() !== '[') c.fail('« . » ou « [ » attendu');
    if (c.peek() === '*') {
      c.i++;
      steps.push({ desc, kind: 'wild' });
    } else if (c.peek() === '[') {
      c.i++;
      c.ws();
      let step;
      if (c.peek() === '*') {
        c.i++;
        step = { kind: 'wild' };
      } else if (c.peek(2) === '?(') {
        c.i += 2;
        const expr = parseOr(c);
        c.ws();
        if (c.s[c.i++] !== ')') c.fail('« ) » attendue');
        step = { kind: 'filter', expr };
      } else {
        const items = [];
        for (;;) {
          c.ws();
          if (/['"]/.test(c.s[c.i])) items.push({ name: readQuoted(c) });
          else {
            const m = /^(-?\d*)(?::(-?\d*))?(?::(-?\d*))?/.exec(c.s.slice(c.i));
            if (!m || !m[0]) c.fail('indice, nom ou filtre attendu');
            c.i += m[0].length;
            if (m[2] !== undefined || m[3] !== undefined) items.push({ slice: [m[1] === '' ? null : +m[1], m[2] === '' || m[2] === undefined ? null : +m[2], m[3] ? +m[3] : 1] });
            else items.push({ index: +m[1] });
          }
          c.ws();
          if (c.peek() === ',') c.i++;
          else break;
        }
        step = { kind: 'union', items };
      }
      c.ws();
      if (c.s[c.i++] !== ']') c.fail('« ] » attendu');
      steps.push({ desc, ...step });
    } else {
      const m = /^[\w$-]+/.exec(c.s.slice(c.i));
      if (!m) c.fail('nom attendu');
      c.i += m[0].length;
      steps.push({ desc, kind: 'union', items: [{ name: m[0] }] });
    }
  }
  return steps;
}

const children = (v, path) => (Array.isArray(v) ? v.map((x, i) => ({ path: `${path}[${i}]`, value: x })) : v && typeof v === 'object' ? Object.keys(v).map((k) => ({ path: pathName(path, k), value: v[k] })) : []);

function descendants(node, out = []) {
  out.push(node);
  for (const ch of children(node.value, node.path)) descendants(ch, out);
  return out;
}

function select(node, step) {
  const { value, path } = node;
  if (step.kind === 'wild') return children(value, path);
  if (step.kind === 'filter') return children(value, path).filter((ch) => filterTruthy(step.expr, ch.value));
  const out = [];
  for (const it of step.items) {
    if ('name' in it && value && typeof value === 'object' && !Array.isArray(value) && Object.prototype.hasOwnProperty.call(value, it.name)) out.push({ path: pathName(path, it.name), value: value[it.name] });
    else if ('index' in it && Array.isArray(value)) {
      const i = it.index < 0 ? value.length + it.index : it.index;
      if (i >= 0 && i < value.length) out.push({ path: `${path}[${i}]`, value: value[i] });
    } else if (it.slice && Array.isArray(value)) {
      const [a, b, st] = it.slice;
      const n = value.length;
      const norm = (x, d) => (x == null ? d : x < 0 ? Math.max(n + x, 0) : Math.min(x, n));
      if (st > 0) for (let i = norm(a, 0); i < norm(b, n); i += st) out.push({ path: `${path}[${i}]`, value: value[i] });
    }
  }
  return out;
}

const MAX_RESULTS = 1000;

/** Renvoie [{ path, value }] ou lève une erreur de syntaxe lisible. */
export function queryJsonPath(data, src) {
  let nodes = [{ path: '$', value: data }];
  for (const step of parseJsonPath(src)) {
    const next = [];
    const seen = new Set();
    for (const n of nodes) {
      for (const cand of step.desc ? descendants(n) : [n]) {
        for (const r of select(cand, step)) {
          if (!seen.has(r.path)) {
            seen.add(r.path);
            next.push(r);
          }
        }
      }
    }
    nodes = next.slice(0, MAX_RESULTS);
  }
  return nodes;
}
