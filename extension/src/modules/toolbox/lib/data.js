// JSON, YAML and CSV conversions. The YAML reader covers common use (configuration, OpenAPI, CI) and clearly
// refuses what it cannot read, rather than returning a wrong result.
import { toYaml } from '../../api/lib/openapi.js';

// ---------- CSV ----------
export function guessSeparator(text) {
  const line = text.split(/\r?\n/).find((l) => l.trim()) || '';
  const bare = line.replace(/"(?:[^"]|"")*"/g, '');
  return [[';', 0], [',', 0], ['\t', 0], ['|', 0]].map(([s]) => [s, bare.split(s).length]).sort((a, b) => b[1] - a[1])[0][0];
}

/** RFC 4180 reading: quotes, line breaks inside a cell. Returns an array of rows. */
export function parseCsvRows(text, sep = guessSeparator(text)) {
  const t = text.replace(/^﻿/, '');
  const rows = [];
  let row = [], cell = '', quoted = false, i = 0;
  while (i < t.length) {
    const c = t[i];
    if (quoted) {
      if (c === '"') { if (t[i + 1] === '"') { cell += '"'; i += 2; continue; } quoted = false; } else cell += c;
    } else if (c === '"' && cell === '') quoted = true;
    else if (c === sep) { row.push(cell); cell = ''; } else if (c === '\n' || c === '\r') {
      if (c === '\r' && t[i + 1] === '\n') i++;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += c;
    i++;
  }
  if (quoted) throw new Error('A quote is never closed.');
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.length > 1 || r[0] !== '');
}

/** typed: converts numbers and booleans without damaging postal codes, phone numbers and long identifiers. */
export function csvToJson(text, { sep, typed = true } = {}) {
  const rows = parseCsvRows(text, sep || undefined);
  if (!rows.length) return [];
  const seen = new Map();
  const head = rows[0].map((n, i) => { const k = n.trim() || 'column_' + (i + 1); const c = (seen.get(k) || 0) + 1; seen.set(k, c); return c > 1 ? k + '_' + c : k; });
  const conv = (v) => {
    if (!typed) return v;
    const s = v.trim();
    if (/^-?(0|[1-9]\d{0,14})(\.\d+)?$/.test(s)) return +s;
    return s === 'true' ? true : s === 'false' ? false : v;
  };
  return rows.slice(1).map((r) => Object.fromEntries(head.map((k, i) => [k, conv(r[i] ?? '')])));
}

/** Flattens an object: { a: { b: 1 } } -> { "a.b": 1 }. Simple lists are joined. */
export function flatten(v, prefix = '', out = {}) {
  if (v && typeof v === 'object' && !Array.isArray(v)) { for (const [k, x] of Object.entries(v)) flatten(x, prefix ? prefix + '.' + k : k, out); if (!Object.keys(v).length && prefix) out[prefix] = ''; } else if (Array.isArray(v)) out[prefix] = v.every((x) => x === null || typeof x !== 'object') ? v.join(', ') : JSON.stringify(v);
  else out[prefix || 'value'] = v;
  return out;
}

export function jsonToCsv(data, sep = ';') {
  // { data: [...] } or { results: [...] }: the list is what we want as a table.
  let list = data;
  if (!Array.isArray(list) && list && typeof list === 'object') { const a = Object.values(list).filter((x) => Array.isArray(x) && x.length && typeof x[0] === 'object'); list = a.length === 1 ? a[0] : [list]; }
  if (!Array.isArray(list)) list = [list];
  const rows = list.map((x) => flatten(x));
  const cols = [...new Set(rows.flatMap((r) => Object.keys(r)))];
  const cell = (v) => { let s = v == null ? '' : String(v); if (/^[=+@]/.test(s) || /^-(?![\d.,])/.test(s)) s = "'" + s; return s.includes(sep) || /["\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  return [cols.map(cell).join(sep), ...rows.map((r) => cols.map((c) => cell(r[c])).join(sep))].join('\n');
}

// ---------- YAML ----------
function scalar(s, n) {
  s = s.trim();
  if (s === '' || s === '~' || /^null$/i.test(s)) return null;
  if (/^true$/i.test(s)) return true;
  if (/^false$/i.test(s)) return false;
  if (/^[-+]?(0|[1-9]\d*)$/.test(s)) return Number.isSafeInteger(+s) ? +s : s;
  if (/^[-+]?(\d+\.\d*|\.\d+|\d+)(e[-+]?\d+)?$/i.test(s) && !/^[-+]?0\d/.test(s)) return +s;
  if (/^0x[0-9a-f]+$/i.test(s)) return parseInt(s, 16);
  if (/^0o[0-7]+$/i.test(s)) return parseInt(s.slice(2), 8);
  if (s[0] === '"' || s[0] === "'") { const f = flow(s, n); return f; }
  if (/^[@`%]/.test(s)) throw new Error(`Line ${n}: "${s[0]}" cannot start a value.`);
  return s;
}

/** Inline value: quoted string, [list], {object}. */
function flow(text, n, anchors = new Map()) {
  let i = 0;
  const fail = (m) => { throw new Error(`Line ${n}: ${m}`); };
  const ws = () => { while (/\s/.test(text[i] || '')) i++; };
  const quoted = () => {
    const q = text[i++];
    let s = '';
    for (;;) {
      const c = text[i];
      if (c === undefined) fail('quote never closed.');
      if (q === "'") { if (c === "'") { if (text[i + 1] === "'") { s += "'"; i += 2; continue; } i++; return s; } s += c; i++; continue; }
      if (c === '"') { i++; return s; }
      if (c === '\\') {
        const e = text[i + 1], map = { n: '\n', t: '\t', r: '\r', 0: '\0', b: '\b', f: '\f', e: '\x1b', '"': '"', '\\': '\\', '/': '/', ' ': ' ' };
        const len = { x: 2, u: 4, U: 8 }[e];
        if (len) { s += String.fromCodePoint(parseInt(text.slice(i + 2, i + 2 + len), 16)); i += 2 + len; } else if (e in map) { s += map[e]; i += 2; } else fail(`unknown \\${e} sequence.`);
        continue;
      }
      s += c; i++;
    }
  };
  const val = () => {
    ws();
    const c = text[i];
    if (c === '"' || c === "'") return quoted();
    if (c === '[') {
      i++; const out = [];
      for (;;) { ws(); if (text[i] === ']') { i++; return out; } if (text[i] === undefined) fail('list [ ] never closed.'); out.push(val()); ws(); if (text[i] === ',') i++; else if (text[i] !== undefined && text[i] !== ']') fail('comma expected in the list.'); }
    }
    if (c === '{') {
      i++; const out = {};
      for (;;) {
        ws(); if (text[i] === '}') { i++; return out; } if (text[i] === undefined) fail('object { } never closed.');
        let k; if (text[i] === '"' || text[i] === "'") k = quoted(); else { const m = /^[^:,{}[\]]+/.exec(text.slice(i)); if (!m) fail('key expected.'); k = m[0].trim(); i += m[0].length; }
        ws(); if (text[i] === ':') { i++; put(out, k, val()); } else put(out, k, null);
        ws(); if (text[i] === ',') i++; else if (text[i] !== undefined && text[i] !== '}') fail('comma expected in the object.');
      }
    }
    const m = /^(?:[^,[\]{}]|(?<=\S)[[{](?!\s))+/.exec(text.slice(i));
    if (!m) fail('value expected.');
    i += m[0].length;
    const s = m[0].trim();
    if (s[0] === '*') { const a = s.slice(1); if (!anchors.has(a)) fail(`unknown anchor "${a}".`); return anchors.get(a); }
    return scalar(s, n);
  };
  const v = val();
  ws();
  if (i < text.length) fail(`unexpected text: "${text.slice(i, i + 20)}".`);
  return v;
}
/** Sets a key without ever touching the prototype. */
const put = (o, k, v) => Object.defineProperty(o, k, { value: v, enumerable: true, configurable: true, writable: true });

/** Removes an end-of-line comment, outside quotes. */
function uncomment(s) {
  let q = '';
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) { if (q === '"' && c === '\\') i++; else if (c === q) q = ''; } else if ((c === '"' || c === "'") && (i === 0 || /[\s[{,:]/.test(s[i - 1]))) q = c;
    else if (c === '#' && (i === 0 || /\s/.test(s[i - 1]))) return s.slice(0, i).trimEnd();
  }
  return s.trimEnd();
}
/** Position of the ":" that separates key and value, or -1. */
function colon(s) {
  if (s[0] === '"' || s[0] === "'") { const m = (s[0] === '"' ? /^"(?:[^"\\]|\\.)*"\s*:(?=\s|$)/ : /^'(?:[^']|'')*'\s*:(?=\s|$)/).exec(s); return m ? m[0].length - 1 : -1; }
  if (/^[[{]/.test(s)) return -1;
  const m = /:(?=\s|$)/.exec(s);
  return m ? m.index : -1;
}

export function parseYaml(text) {
  const raw = text.replace(/^﻿/, '').split(/\r?\n/);
  const anchors = new Map();
  let p = 0;
  const indentOf = (l) => /^ */.exec(l)[0].length;
  const blank = (l) => !l.trim() || /^\s*#/.test(l);
  const skip = () => { while (p < raw.length && blank(raw[p])) p++; };
  const fail = (m, at = p) => { throw new Error(`Line ${at + 1}: ${m}`); };
  const ends = (l) => /^(---|\.\.\.)(\s|$)/.test(l);

  /** Text block | or >. parent: indentation of the line that announces it. */
  function block(head, parent) {
    const fold = head[0] === '>', chomp = (/[+-]/.exec(head) || [''])[0], given = +(/\d/.exec(head) || [0])[0];
    const lines = [];
    let ind = given ? parent + given : 0;
    while (p < raw.length) {
      const l = raw[p];
      if (!l.trim()) { lines.push(ind && l.length > ind ? l.slice(ind) : ''); p++; continue; }
      const n = indentOf(l);
      if (!ind) { if (n <= parent) break; ind = n; }
      if (n < ind) break;
      lines.push(l.slice(ind)); p++;
    }
    let tail = 0;
    while (lines.length && !lines[lines.length - 1].trim()) { lines.pop(); tail++; }
    let s = '';
    if (fold) lines.forEach((l, i) => { const prev = lines[i - 1]; if (!i) s = l; else if (l === '') s += '\n'; else if (/^\s/.test(l) || /^\s/.test(prev || '')) s += '\n' + l; else s += (prev === '' ? '' : ' ') + l; });
    else s = lines.join('\n');
    return s + (chomp === '-' || !lines.length ? '' : chomp === '+' ? '\n'.repeat(tail + 1) : '\n');
  }

  /** Value placed after "key:" or "-". ind: indentation of the parent. list: a list at the same indentation is allowed. */
  function after(rest, ind, list) {
    const at = p;
    let name = null;
    for (let m; (m = /^([&!])(\S*)\s*/.exec(rest)); rest = rest.slice(m[0].length)) {
      if (m[1] === '&') name = m[2];
      else if (!/^!(str|int|float|bool|null|map|seq)?$/.test(m[2])) fail(`tag !${m[2]} not supported.`);
      else if (m[2] === '!str' || m[2] === 'str') { const s = uncomment(rest.slice(m[0].length)); p++; const v = /^["']/.test(s) ? flow(s, at + 1) : s; if (name) anchors.set(name, v); return v; }
    }
    let v;
    if (/^[|>][+-]?\d?[+-]?\s*(#.*)?$/.test(rest)) { p++; v = block(rest, ind); } else {
      let s = uncomment(rest);
      p++;
      if (s === '') {
        skip();
        const n = p < raw.length ? indentOf(raw[p]) : -1;
        const item = p < raw.length && /^\s*-(\s|$)/.test(raw[p]);
        v = p < raw.length && !ends(raw[p]) && (n > ind || (list && item && n === ind)) ? node(n) : null;
      } else if (s[0] === '*') { const a = s.slice(1).trim(); if (!anchors.has(a)) fail(`unknown anchor "${a}".`, at); v = anchors.get(a); } else {
        // Inline value spread over several lines: [ ], { }, quotes or plain text.
        const open = () => { let d = 0, q = ''; for (let i = 0; i < s.length; i++) { const c = s[i]; if (q) { if (q === '"' && c === '\\') i++; else if (c === q) q = ''; } else if (c === '"' || c === "'") q = c; else if (/[[{]/.test(c)) d++; else if (/[\]}]/.test(c)) d--; } return d > 0 || !!q; };
        if (/^[[{"']/.test(s)) { while (open() && p < raw.length) { s += ' ' + uncomment(raw[p].trim()); p++; } v = flow(s, at + 1, anchors); } else {
          while (p < raw.length && raw[p].trim() && !/^\s*#/.test(raw[p]) && !ends(raw[p]) && indentOf(raw[p]) > ind) { const l = uncomment(raw[p].trim()); if (colon(l) >= 0) fail('unexpected colon: quote the value, or fix the indentation.'); s += ' ' + l; p++; }
          v = scalar(s, at + 1);
        }
      }
    }
    if (name) anchors.set(name, v);
    return v;
  }

  function node(ind) {
    const l = raw[p];
    if (/^\s*\t/.test(l)) fail('tabs are not allowed in indentation: use spaces.');
    const s = l.slice(ind);
    if (/^-(\s|$)/.test(s)) {
      const out = [];
      for (skip(); p < raw.length && !ends(raw[p]) && indentOf(raw[p]) === ind && /^-(\s|$)/.test(raw[p].slice(ind)); skip()) {
        const m = /^-(\s*)(.*)$/.exec(raw[p].slice(ind)), rest = m[2];
        const inner = ind + 1 + m[1].length;
        // "- key: value" or "- - x": the element's content starts on the dash line.
        if (rest && !/^[&!|>]/.test(rest) && (/^-(\s|$)/.test(rest) || colon(uncomment(rest)) >= 0)) { raw[p] = ' '.repeat(inner) + rest; out.push(node(inner)); } else out.push(after(rest, ind, false));
      }
      check(ind);
      return out;
    }
    if (colon(uncomment(s)) >= 0) {
      const out = {}, merges = [];
      for (skip(); p < raw.length && !ends(raw[p]) && indentOf(raw[p]) === ind; skip()) {
        if (/^\s*\t/.test(raw[p])) fail('tabs are not allowed in indentation: use spaces.');
        const line = raw[p].slice(ind), at = colon(uncomment(line));
        if (/^-(\s|$)/.test(line)) break;
        if (/^\?(\s|$)/.test(line)) fail('complex keys ("?") not supported.');
        if (at < 0) fail(`"${line.trim().slice(0, 30)}": missing ":" after the key.`);
        const kt = line.slice(0, at).trim(), key = /^["']/.test(kt) ? flow(kt, p + 1) : kt;
        if (Object.prototype.hasOwnProperty.call(out, key)) fail(`key "${key}" is written twice.`);
        const v = after(line.slice(at + 1).trim(), ind, true);
        if (key === '<<') merges.push(...[v].flat()); else put(out, key, v);
      }
      check(ind);
      for (const m of merges) for (const [k, v] of Object.entries(m || {})) if (!Object.prototype.hasOwnProperty.call(out, k)) put(out, k, v);
      return out;
    }
    return after(s.trim(), ind - 1, false);
  }
  const check = (ind) => { if (p < raw.length && !ends(raw[p]) && indentOf(raw[p]) > ind) fail('unexpected indentation.'); };

  const docs = [];
  for (;;) {
    skip();
    while (p < raw.length && /^%/.test(raw[p])) { p++; skip(); }
    if (p < raw.length && /^---(\s|$)/.test(raw[p])) { const rest = raw[p].slice(3).trim(); if (rest && !/^#/.test(rest)) raw[p] = rest; else p++; skip(); }
    if (p >= raw.length) break;
    if (/^\.\.\./.test(raw[p])) { p++; continue; }
    if (/^---(\s|$)/.test(raw[p])) { docs.push(null); continue; }
    docs.push(node(indentOf(raw[p])));
    skip();
    if (p < raw.length && !ends(raw[p])) fail('unexpected content (inconsistent indentation?).');
  }
  return docs.length > 1 ? docs : docs.length ? docs[0] : null;
}

// ---------- Conversion ----------
export function guessFormat(text) {
  const t = text.trim();
  if (/^[[{]/.test(t)) { try { JSON.parse(t); return 'json'; } catch { /* maybe inline YAML */ } }
  const lines = t.split(/\r?\n/).filter((l) => l.trim());
  const sep = guessSeparator(t), n = (lines[0] || '').split(sep).length;
  if (lines.length > 1 && n > 1 && !/^(- |---|[\w"'-]+:(\s|$))/.test(lines[0])) return 'csv';
  return /^[[{]/.test(t) ? 'json' : 'yaml';
}
export function convertData(text, from, to, { sep = ';', typed = true } = {}) {
  let data;
  if (from === 'json') { try { data = JSON.parse(text); } catch (e) { throw new Error('Invalid JSON: ' + e.message); } } else data = from === 'csv' ? csvToJson(text, { typed }) : parseYaml(text);
  return to === 'json' ? JSON.stringify(data, null, 2) : to === 'csv' ? jsonToCsv(data, sep) : toYaml(data).trimEnd();
}
