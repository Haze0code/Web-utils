// Mise en forme de SQL, XML, HTML et CSS. Les textes, commentaires et chaînes ne sont jamais modifiés.

export function guessLanguage(t) {
  const s = t.trim();
  if (/^<!doctype html|<html[\s>]/i.test(s)) return 'html';
  if (/^<\?xml|^<svg[\s>]/i.test(s)) return 'xml';
  if (/^</.test(s)) return /<(div|p|span|a|ul|li|section|img|br|table|form|input|button|script|style|h[1-6])[\s>/]/i.test(s) ? 'html' : 'xml';
  if (/^(--[^\n]*\n\s*)*(select|insert|update|delete|create|alter|drop|with|merge|explain|truncate)\b/i.test(s)) return 'sql';
  return 'css';
}

// ---------- SQL ----------
const CLAUSES = ['select', 'from', 'where', 'group by', 'order by', 'having', 'limit', 'offset', 'insert into', 'values', 'update', 'set', 'delete from', 'union all', 'union', 'intersect', 'except', 'returning', 'on conflict', 'on duplicate key update', 'with', 'create table', 'alter table', 'drop table', 'fetch first'];
const JOINS = ['left outer join', 'right outer join', 'full outer join', 'left join', 'right join', 'inner join', 'full join', 'cross join', 'natural join', 'join'];
const WORDS = new Set('select from where group by order having limit offset insert into values update set delete union all intersect except returning with as on and or not null is in like ilike between exists case when then else end join left right inner outer full cross natural distinct asc desc create table alter drop primary key foreign references default unique index view if recursive over partition using count sum avg min max coalesce cast true false interval conflict do nothing duplicate first next rows only fetch constraint check add column'.split(' '));

function sqlTokens(sql) {
  const re = /(--[^\n]*|#[^\n]*(?=\n|$)|\/\*[\s\S]*?(?:\*\/|$))|('(?:[^'\\]|\\.|'')*'|"(?:[^"]|"")*"|`[^`]*`|\[[A-Za-z_][^\]\n]*\]|\$(\w*)\$[\s\S]*?\$\3\$)|([A-Za-z_À-ÿ][\wÀ-ÿ$]*)|(\d+(?:\.\d+)?)|(<=>|->>|#>>|->|#>|@>|<@|::|:=|<=|>=|<>|!=|\|\||&&|[-+*/%=<>(),;.:?@$&|^~!#[\]{}])|(\s+)|([\s\S])/g;
  const out = [];
  for (let m; (m = re.exec(sql)); ) out.push(m[7] ? { t: 'ws' } : { t: m[1] ? 'com' : m[2] ? 'str' : m[4] ? 'word' : m[5] ? 'num' : 'op', v: m[0] });
  return out.filter((x) => x.t !== 'ws');
}

export function formatSql(sql, { upper = true } = {}) {
  const tk = sqlTokens(sql);
  const low = (i) => (tk[i] && tk[i].t === 'word' ? tk[i].v.toLowerCase() : '');
  // Après un point ou un AS, un mot réservé est un nom de colonne : on ne le touche pas.
  const phrase = (list, i) => { if (tk[i - 1] && tk[i - 1].v === '.') return null; for (const p of list) { const w = p.split(' '); if (w.every((x, k) => low(i + k) === x)) return w.length; } return null; };
  let out = '', depth = 0;
  const stack = [];
  const pad = (n) => '  '.repeat(Math.max(0, n));
  const nl = (n) => { out = out.replace(/[ \t]+$/, ''); if (out && !out.endsWith('\n')) out += '\n'; out += pad(n); };
  const base = () => (stack.length ? stack[stack.length - 1].base : 0);
  const put = (v, glue) => { if (out && !/[\s(]$/.test(out) && !glue) out += ' '; out += v; };
  const sorted = [...CLAUSES].sort((a, b) => b.length - a.length);
  let clause = '', caseDepth = 0, between = false;
  for (let i = 0; i < tk.length; i++) {
    const x = tk[i], prev = tk[i - 1];
    const inCall = stack.length && !stack[stack.length - 1].sub;
    if (x.t === 'com') { put(x.v); if (!x.v.startsWith('/*')) nl(base() + 1); continue; }
    if (x.t === 'word') {
      if (!inCall) {
        const j = phrase(JOINS, i);
        if (j) { nl(base()); out += tk.slice(i, i + j).map((y) => (upper ? y.v.toUpperCase() : y.v)).join(' '); i += j - 1; clause = 'join'; continue; }
        const c = phrase(sorted, i);
        // « set » d'un UPDATE, « with » d'un WITH TIME ZONE : seuls les débuts de clause passent à la ligne.
        if (c && !(low(i) === 'set' && !['update', 'on duplicate key update', 'on conflict'].includes(clause) && clause !== '') && !(low(i) === 'values' && clause === 'on duplicate key update') && !(low(i) === 'with' && clause && clause !== 'insert into')) {
          clause = tk.slice(i, i + c).map((y) => y.v.toLowerCase()).join(' ');
          nl(base());
          out += tk.slice(i, i + c).map((y) => (upper ? y.v.toUpperCase() : y.v)).join(' ');
          i += c - 1;
          if (/^(select|set|where|group by|order by|having|returning|values)$/.test(clause)) { if (clause === 'select' && low(i + 1) === 'distinct') { put(upper ? 'DISTINCT' : tk[i + 1].v); i++; } nl(base() + 1); }
          continue;
        }
      }
      const w = x.v.toLowerCase();
      if (w === 'case') caseDepth++;
      if (w === 'end' && caseDepth) caseDepth--;
      if (w === 'between') between = true;
      if ((w === 'and' || w === 'or') && !inCall && !caseDepth && !(w === 'and' && between)) nl(base() + 1);
      if (w === 'and') between = false;
      const kw = WORDS.has(w) && !(prev && prev.v === '.') && !(tk[i + 1] && tk[i + 1].v === '.');
      put(upper && kw ? x.v.toUpperCase() : x.v, prev && (prev.v === '.' || prev.v === '::' || prev.v === '@' || prev.v === ':' || prev.v === '$'));
      continue;
    }
    if (x.v === '(') {
      const sub = ['select', 'with'].includes(low(i + 1));
      const fn = prev && prev.t === 'word' && !/^(in|as|and|or|on|values|where|exists|not|from|join|select|using|over|when|then|else|set|into|by|union|all|any|some)$/i.test(prev.v);
      put('(', fn);
      stack.push({ sub, base: base() + (sub ? 2 : 0), clause });
      depth++;
      if (sub) clause = '';
      continue;
    }
    if (x.v === ')') { const s = stack.pop(); depth--; if (s && s.sub) { clause = s.clause; nl(base() + 1); out += ')'; } else out = out.replace(/ +$/, '') + ')'; continue; }
    if (x.v === ',') { out = out.replace(/[ \t]+$/, '') + ','; if (!inCall && /^(select|set|group by|order by|values|with|returning|from)$/.test(clause)) nl(base() + 1); continue; }
    if (x.v === ';') { out = out.trimEnd() + ';\n\n'; clause = ''; stack.length = 0; depth = 0; caseDepth = 0; continue; }
    const tight = x.v === '.' || x.v === '::' || (prev && ['.', '::', '@', ':', '$'].includes(prev.v)) || ((x.t === 'num' || x.t === 'word') && prev && prev.v === '-' && tk[i - 2] && (tk[i - 2].t === 'op' && tk[i - 2].v !== ')'));
    put(x.v, tight);
  }
  return out.replace(/[ \t]+\n/g, '\n').trim();
}

export function minifySql(sql) {
  let out = '', prev = null;
  for (const x of sqlTokens(sql)) { if (x.t === 'com') { if (/^\/\*[+!]/.test(x.v)) out += x.v; continue; } if (prev && /[\wÀ-ÿ$'"`]$/.test(out) && /^[\wÀ-ÿ$'"`]/.test(x.v)) out += ' '; else if (prev && prev.v === '-' && x.v.startsWith('-')) out += ' '; out += x.v; prev = x; }
  return out;
}

// ---------- XML et HTML ----------
const VOID = new Set('area base br col embed hr img input link meta param source track wbr'.split(' '));
const INLINE = new Set('a abbr b bdi bdo button cite code data del dfn em i img input ins kbd label mark q s samp select small span strong sub sup textarea time u var br wbr svg picture output'.split(' '));
const RAW = new Set(['script', 'style', 'pre', 'textarea']);

export function markupTokens(src, html) {
  const out = [];
  let i = 0;
  while (i < src.length) {
    const rest = src.slice(i, i + 12);
    let end;
    if (rest.startsWith('<!--')) { end = src.indexOf('-->', i + 4); end = end < 0 ? src.length : end + 3; out.push({ t: 'com', v: src.slice(i, end) }); } else if (rest.startsWith('<![CDATA[')) { end = src.indexOf(']]>', i); end = end < 0 ? src.length : end + 3; out.push({ t: 'text', v: src.slice(i, end), raw: true }); } else if (/^<[?!]/.test(rest)) { end = src.indexOf('>', i); end = end < 0 ? src.length : end + 1; out.push({ t: 'decl', v: src.slice(i, end) }); } else if (/^<\/?[A-Za-z_]/.test(rest)) {
      // Fin de balise : le premier « > » hors guillemets.
      let q = '';
      for (end = i + 1; end < src.length; end++) { const c = src[end]; if (q) { if (c === q) q = ''; } else if (c === '"' || c === "'") q = c; else if (c === '>') break; }
      end++;
      const v = src.slice(i, end), name = /^<\/?([^\s/>]+)/.exec(v)[1], key = html ? name.toLowerCase() : name;
      const close = v[1] === '/', self = /\/\s*>$/.test(v) || (html && VOID.has(key));
      out.push({ t: close ? 'close' : self ? 'self' : 'open', v, name: key });
      if (html && !close && !self && RAW.has(key)) {
        const m = new RegExp('</' + key + '\\s*>', 'i').exec(src.slice(end));
        const stop = m ? end + m.index : src.length;
        if (stop > end) out.push({ t: 'text', v: src.slice(end, stop), raw: true });
        end = stop;
      }
    } else { end = src.indexOf('<', i + 1); if (end < 0) end = src.length; out.push({ t: 'text', v: src.slice(i, end) }); }
    i = end;
  }
  return out;
}
const tidyTag = (v) => v.replace(/("[^"]*"|'[^']*')|\s+/g, (m, q) => q || ' ').replace(/\s+(\/?>)$/, '$1');

export function formatMarkup(src, { html = false, indent = 2 } = {}) {
  const tk = markupTokens(src.trim(), html);
  const pad = (n) => ' '.repeat(indent * Math.max(0, n));
  const isInline = (x) => html && x.name && INLINE.has(x.name);
  const lines = [];
  let depth = 0, line = '';
  const flush = () => { const s = line.replace(/\s+$/, ''); if (s.trim()) lines.push(pad(depth) + s.trimStart()); line = ''; };
  for (let i = 0; i < tk.length; i++) {
    const x = tk[i];
    if (x.t === 'text') {
      if (x.raw) { line += x.v; continue; }
      // Dans du HTML, un blanc entre deux éléments en ligne se voit à l'écran : on en garde un.
      const s = x.v.replace(/\s+/g, ' ');
      if (s === ' ' && !(line && html && isInline(tk[i - 1] || {}) && isInline(tk[i + 1] || {}))) { if (!html) continue; if (!line) continue; line += ' '; continue; }
      line += s;
      continue;
    }
    if (x.t === 'com' || x.t === 'decl') { if (x.t === 'com' && line.trim()) { line += x.v; continue; } flush(); lines.push(pad(depth) + x.v.trim()); continue; }
    const v = tidyTag(x.v);
    if (isInline(x)) { line += v; continue; }
    if (x.t === 'self') { flush(); lines.push(pad(depth) + v); continue; }
    if (x.t === 'open') {
      flush();
      // Contenu court sans bloc à l'intérieur : tout tient sur une ligne.
      let j = i + 1, flat = '', ok = true;
      for (; j < tk.length; j++) { const y = tk[j]; if (y.t === 'close' && y.name === x.name) break; if (y.t === 'text') { if (y.raw && /\n/.test(y.v) && !['pre', 'textarea'].includes(x.name)) { ok = false; break; } flat += y.raw ? y.v : y.v.replace(/\s+/g, ' '); } else if (isInline(y)) flat += tidyTag(y.v); else { ok = false; break; } }
      const keep = html && ['pre', 'textarea'].includes(x.name);
      if (ok && j < tk.length && (keep || (pad(depth) + v + flat).length < 120)) { lines.push(pad(depth) + v + (keep ? flat : flat.trim()) + tidyTag(tk[j].v)); i = j; continue; }
      lines.push(pad(depth) + v);
      depth++;
      // Script ou style sur plusieurs lignes : on décale le bloc sans toucher aux écarts internes.
      if (tk[i + 1] && tk[i + 1].raw) {
        const body = tk[i + 1].v.replace(/^\s*\n/, '').trimEnd().split('\n');
        const min = Math.min(...body.filter((l) => l.trim()).map((l) => /^\s*/.exec(l)[0].length));
        // Une chaîne multiligne (gabarit JS) perdrait ses espaces : dans ce cas, le bloc reste tel quel.
        if (x.name === 'script' && body.join('\n').includes('`')) lines.push(...body); else lines.push(...body.map((l) => (l.trim() ? pad(depth) + l.slice(isFinite(min) ? min : 0) : '')));
        i++;
      }
      continue;
    }
    flush();
    depth = Math.max(0, depth - 1);
    lines.push(pad(depth) + v);
  }
  flush();
  return lines.join('\n');
}

export function minifyMarkup(src, { html = false } = {}) {
  return markupTokens(src.trim(), html).map((x) => (x.t === 'com' ? (/^<!--\[if|^<!--!/.test(x.v) ? x.v : '') : x.t === 'text' ? (x.raw ? x.v : html ? x.v.replace(/\s+/g, ' ') : x.v.trim() ? x.v : '') : x.t === 'decl' ? x.v : tidyTag(x.v))).join('');
}

// ---------- CSS ----------
const CSS = /(\/\*[\s\S]*?(?:\*\/|$))|("(?:[^"\\]|\\[\s\S])*"|'(?:[^'\\]|\\[\s\S])*'|url\(\s*[^"')\s][^)]*\))|([{};])|(\s+)|([^{};"'\s/]+|\/)/gi;

export function formatCss(css, { indent = 2 } = {}) {
  const pad = (n) => ' '.repeat(indent * Math.max(0, n));
  let out = '', cur = '', depth = 0, paren = 0;
  const decl = (s) => { const t = s.trim(); const i = t.indexOf(':'); return depth && i > 0 && !/^[&.#:@>+~*[]/.test(t) ? t.slice(0, i).trim() + ': ' + t.slice(i + 1).trim() : t; };
  for (const m of css.matchAll(CSS)) {
    if (m[1]) { if (cur.trim()) cur += m[1]; else out += pad(depth) + m[1] + '\n'; continue; }
    if (m[4]) { if (cur && !/\s$/.test(cur)) cur += ' '; continue; }
    if (m[3] && !paren) {
      if (m[3] === '{') {
        const sel = cur.trim();
        const parts = sel.startsWith('@') ? [sel] : splitTop(sel);
        out += (depth === 0 && out && !out.endsWith('\n\n') && !/\*\/\n$/.test(out) ? '\n' : '') + parts.map((p) => pad(depth) + p.trim()).join(',\n') + ' {\n';
        depth++;
      } else {
        if (cur.trim()) out += pad(depth) + decl(cur) + ';\n';
        if (m[3] === '}') { depth = Math.max(0, depth - 1); out = out.replace(/\n\n$/, '\n') + pad(depth) + '}\n'; }
      }
      cur = '';
      continue;
    }
    if (m[5]) for (const c of m[5]) paren += c === '(' ? 1 : c === ')' ? -1 : 0;
    paren = Math.max(0, paren);
    cur += m[0];
  }
  if (cur.trim()) out += pad(depth) + decl(cur) + (depth ? ';' : '') + '\n';
  return out.trim();
}
/** Coupe aux virgules hors parenthèses, crochets et guillemets. */
export function splitTop(s) {
  const out = [];
  let d = 0, q = '', cur = '';
  for (const c of s) { if (q) { if (c === q) q = ''; } else if (c === '"' || c === "'") q = c; else if (/[([]/.test(c)) d++; else if (/[)\]]/.test(c)) d--; if (c === ',' && !d && !q) { out.push(cur); cur = ''; } else cur += c; }
  return [...out, cur];
}
export function minifyCss(css) {
  let out = '';
  for (const m of css.matchAll(CSS)) {
    if (m[1]) { if (m[1][2] === '!') out += m[1]; continue; }
    if (m[4]) { if (out && !/[\s{};,]$/.test(out)) out += ' '; continue; }
    if (m[3]) { out = out.trimEnd(); if (m[3] === '}') out = out.replace(/;$/, ''); out += m[3]; continue; }
    // « : » et « , » : l'espace qui suit est inutile ; celui qui précède compte dans un sélecteur (« a :hover »).
    out += m[0];
  }
  return out.trim();
}

export function formatCode(text, lang, { minify = false } = {}) {
  if (lang === 'sql') return minify ? minifySql(text) : formatSql(text);
  if (lang === 'css') return minify ? minifyCss(text) : formatCss(text);
  return minify ? minifyMarkup(text, { html: lang === 'html' }) : formatMarkup(text, { html: lang === 'html' });
}
