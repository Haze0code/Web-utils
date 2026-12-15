// Normalized columns: price as a number + currency, dates in ISO (start / end) + time.
// Pure functions, applied in the panel to the extracted rows (original values are kept).

const CURRENCIES = [
  [/€|\beur(os?)?\b/i, 'EUR'],
  [/£|\bgbp\b/i, 'GBP'],
  [/\bchf\b|\bfr\.\s?\d/i, 'CHF'],
  [/\bcad\b|c\$/i, 'CAD'],
  [/\$|\busd\b/i, 'USD'],
  [/¥|\bjpy\b/i, 'JPY'],
];

/** "À partir de : 1 299,90 €" -> { value: 1299.9, currency: 'EUR' }; "Free" -> { value: 0 }; otherwise null. */
export function parsePrice(text) {
  const s = String(text ?? '').trim();
  if (!s) return null;
  const currency = (CURRENCIES.find(([re]) => re.test(s)) || [])[1] || '';
  const m = /\d[\d\s  .,']*/.exec(s);
  if (!m) return /gratuit|free|offert/i.test(s) ? { value: 0, currency } : null;
  let n = m[0].replace(/[\s  ']/g, '').replace(/[.,]+$/, '');
  const lastDot = n.lastIndexOf('.');
  const lastComma = n.lastIndexOf(',');
  if (lastDot >= 0 && lastComma >= 0) {
    // Both separators: the last one is the decimal.
    const dec = lastDot > lastComma ? '.' : ',';
    n = n.replace(dec === '.' ? /,/g : /\./g, '').replace(dec, '.');
  } else if (lastComma >= 0 || lastDot >= 0) {
    const sep = lastComma >= 0 ? ',' : '.';
    const count = n.split(sep).length - 1;
    const tail = n.length - n.lastIndexOf(sep) - 1;
    // "1,299" or "1.299.000": thousands; "48,00" or "12.5": decimal.
    n = count > 1 || (tail === 3 && n.length > 4 && !/^0/.test(n)) ? n.split(sep).join('') : n.replace(sep, '.');
  }
  const value = Number(n);
  return Number.isFinite(value) ? { value, currency } : null;
}

const MONTHS = {
  janvier: 1, janv: 1, jan: 1, january: 1,
  février: 2, fevrier: 2, févr: 2, fevr: 2, fév: 2, fev: 2, feb: 2, february: 2,
  mars: 3, mar: 3, march: 3,
  avril: 4, avr: 4, apr: 4, april: 4,
  mai: 5, may: 5,
  juin: 6, jun: 6, june: 6,
  juillet: 7, juil: 7, jul: 7, july: 7,
  août: 8, aout: 8, aug: 8, august: 8,
  septembre: 9, sept: 9, sep: 9, september: 9,
  octobre: 10, oct: 10, october: 10,
  novembre: 11, nov: 11, november: 11,
  décembre: 12, decembre: 12, déc: 12, dec: 12, december: 12,
};
const MONTH_RE = '(janvier|janv|f[ée]vrier|f[ée]vr|f[ée]v|mars|avril|avr|mai|juin|juillet|juil|ao[uû]t|septembre|sept|octobre|oct|novembre|nov|d[ée]cembre|d[ée]c|january|jan|february|feb|march|mar|april|apr|may|june|jun|july|jul|august|aug|september|sep|october|november|december|dec)';
const pad = (n) => String(n).padStart(2, '0');
const monthOf = (w) => MONTHS[w.toLowerCase().replace(/\.$/, '')] || 0;
const fullYear = (y) => (y < 100 ? 2000 + y : y);

function parseTime(s) {
  const m = /(?<!\d)(\d{1,2})\s*(?:h|:)\s*(\d{2})?(?!\d)/i.exec(s);
  if (!m || +m[1] > 23 || (m[2] && +m[2] > 59)) return '';
  return pad(m[1]) + ':' + (m[2] || '00');
}

/**
 * Reads a date or a period: "10 au 28 décembre 2026", "06 & 07 janvier 2027", "30 décembre 2026 20h30",
 * "10 déc. – 3 janv. 2027", "March 3-5, 2026", "2026-12-30", "30/12/2026".
 * Returns { start, end, time }; a date without a year is written "MM-DD" (the year is not guessed).
 */
export function parseDates(text) {
  const raw = String(text ?? '').replace(/ /g, ' ').trim();
  if (!raw) return null;
  const time = parseTime(raw.replace(/\d{4}-\d{2}-\d{2}/g, ''));
  const out = (items) => {
    if (!items.length) return null;
    const ymd = (d) => (d.y ? d.y + '-' : '') + pad(d.m) + '-' + pad(d.d);
    const start = ymd(items[0]);
    const end = items.length > 1 ? ymd(items[items.length - 1]) : '';
    return { start, end: end === start ? '' : end, time };
  };

  // ISO
  const iso = [...raw.matchAll(/(\d{4})-(\d{2})-(\d{2})/g)].map((m) => ({ y: +m[1], m: +m[2], d: +m[3] }));
  if (iso.length) return out(iso.slice(0, 2));

  // DD/MM/YYYY (or DD.MM.YY)
  const num = [...raw.matchAll(/(?<!\d)(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})(?!\d)/g)].map((m) => ({ y: fullYear(+m[3]), m: +m[2], d: +m[1] }));
  // Month second by default; "12/30/2026" can only be American style.
  if (num.length && num.some((x) => x.m > 12) && num.every((x) => x.d <= 12)) num.forEach((x) => ([x.m, x.d] = [x.d, x.m]));
  if (num.length && num.every((x) => x.m >= 1 && x.m <= 12 && x.d >= 1 && x.d <= 31)) return out(num.slice(0, 2));

  // Day first (as in French): one or more "day [month] [year]" pairs, month and year propagate backwards.
  const re = new RegExp('(?<![\\d:])(\\d{1,2})(?:er)?(?!\\d|\\s?[h:]\\s?\\d)\\s*(?:' + MONTH_RE + '(?![\\p{L}])\\.?)?(?:\\s+(\\d{4})(?!\\d))?', 'giu');
  const items = [];
  for (const m of raw.matchAll(re)) items.push({ d: +m[1], m: m[2] ? monthOf(m[2]) : 0, y: m[3] ? +m[3] : 0 });
  if (!items.some((x) => x.m)) return parseMonthFirst(raw, out);
  // Propagation: a day without a month takes the next month; without a year, the next year.
  for (let i = items.length - 1; i >= 0; i--) {
    if (!items[i].m && items[i + 1]) items[i].m = items[i + 1].m;
    if (!items[i].y && items[i + 1]) items[i].y = items[i + 1].y;
  }
  const kept = items.filter((x) => x.m && x.d >= 1 && x.d <= 31);
  if (!kept.length) return null;
  // "10 déc. – 3 janv. 2027": the propagated year is that of the end, the start is in the previous year.
  if (kept.length > 1 && kept[0].y && kept[0].y === kept[kept.length - 1].y && kept[0].m > kept[kept.length - 1].m) kept[0] = { ...kept[0], y: kept[0].y - 1 };
  return out(kept.length > 2 ? [kept[0], kept[kept.length - 1]] : kept);
}

const isPriceCol = (c) => c.type === 'price' || /^prix|price|tarif/i.test(c.name || '');
const isDateCol = (c) => c.type === 'date' || /^date|period|quand/i.test(c.name || '');

/**
 * Adds derived columns right after their source column.
 * columns: [{ key, name, type, selected }]; rows: rows indexed by key.
 * Returns { rows, columns, added: [names] }; nothing changes if no column is recognized.
 */
export function enrich(rows, columns) {
  const outCols = [];
  const derived = []; // { key, fn(row) -> value }
  const added = [];
  for (const c of columns) {
    outCols.push(c);
    if (!c.selected || c.derived) continue;
    const vals = rows.map((r) => r[c.key]).filter((v) => v != null && v !== '');
    if (!vals.length) continue;
    const mk = (suffix, type, fn) => {
      const col = { key: c.key + '#' + suffix, name: (c.name || c.key) + '_' + suffix, type, selected: true, derived: true, coverage: 0, constant: false, note: 'computed from ' + (c.name || c.key) };
      outCols.push(col);
      derived.push({ key: col.key, fn });
      added.push(col.name);
    };
    if (isPriceCol(c)) {
      const ok = vals.filter((v) => parsePrice(v)).length / vals.length;
      if (ok >= 0.5) {
        mk('value', 'number', (r) => {
          const p = parsePrice(r[c.key]);
          return p ? String(p.value) : '';
        });
        if (vals.some((v) => (parsePrice(v) || {}).currency)) {
          mk('currency', 'text', (r) => (parsePrice(r[c.key]) || {}).currency || '');
        }
      }
    } else if (isDateCol(c)) {
      const parsed = vals.map(parseDates);
      if (parsed.filter(Boolean).length / vals.length >= 0.5) {
        mk('start', 'date', (r) => (parseDates(r[c.key]) || {}).start || '');
        if (parsed.some((p) => p && p.end)) mk('end', 'date', (r) => (parseDates(r[c.key]) || {}).end || '');
        if (parsed.some((p) => p && p.time)) mk('time', 'time', (r) => (parseDates(r[c.key]) || {}).time || '');
      }
    }
  }
  if (!derived.length) return { rows, columns, added };
  return {
    rows: rows.map((r) => {
      const o = { ...r };
      for (const d of derived) o[d.key] = d.fn(r);
      return o;
    }),
    columns: outCols,
    added,
  };
}

// Month first (English): "March 3-5, 2026", "Mar 3, 2026".
const EN_RE = new RegExp('(?<![\\p{L}])' + MONTH_RE + '\\.?\\s+(\\d{1,2})(?!\\d)(?:st|nd|rd|th)?(?:\\s*[-–—]\\s*(\\d{1,2})(?!\\d)(?:st|nd|rd|th)?)?,?\\s*(\\d{4})?', 'iu');
function parseMonthFirst(raw, out) {
  const m = EN_RE.exec(raw);
  if (!m) return null;
  const mo = monthOf(m[1]);
  const y = m[4] ? +m[4] : 0;
  return out([{ y, m: mo, d: +m[2] }, ...(m[3] ? [{ y, m: mo, d: +m[3] }] : [])]);
}
