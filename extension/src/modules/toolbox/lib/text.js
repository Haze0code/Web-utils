// Text: counters, transformations, link cleaning, test data.
import { randomInt } from './gen.js';

export function stats(t) {
  const words = t.match(/[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu) || [];
  const freq = new Map();
  for (const w of words) { const k = w.toLowerCase().replace(/^(l|d|j|qu|n|s|c|m|t)['’]/, ''); if (k.length > 3 && !STOP.has(k)) freq.set(k, (freq.get(k) || 0) + 1); }
  return {
    chars: [...t].length, noSpaces: [...t.replace(/\s/g, '')].length, words: words.length, lines: t ? t.split(/\r?\n/).length : 0,
    paragraphs: t.split(/\n\s*\n/).filter((p) => p.trim()).length, sentences: (t.match(/[^.!?…]+(?:[.!?…]+|$)/g) || []).filter((s) => /\p{L}/u.test(s)).length,
    bytes: new TextEncoder().encode(t).length, minutes: words.length / 230, top: [...freq].filter(([, n]) => n > 1).sort((a, b) => b[1] - a[1]).slice(0, 8),
  };
}
const STOP = new Set('avec dans pour plus mais cette cela tout tous toute leur leurs nous vous elle elles sont être avoir fait comme sans même sous entre aussi donc alors très peut quand sera était they that this with from have will your what when which been were their there would about'.split(' '));

const plain = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/œ/g, 'oe').replace(/Œ(?=[a-z])/g, 'Oe').replace(/Œ/g, 'OE').replace(/æ/g, 'ae').replace(/ß/g, 'ss');
const wordsOf = (s) => plain(s).replace(/([a-z\d])([A-Z])/g, '$1 $2').replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2').match(/[A-Za-z\d]+/g) || [];
const cap = (s) => s[0].toUpperCase() + s.slice(1).toLowerCase();
const lines = (fn) => (t) => t.split(/\r?\n/).map(fn).join('\n');
const each = (fn) => (t) => fn(t.split(/\r?\n/)).join('\n');
export const slug = (s) => wordsOf(s.replace(/['’]/g, ' ')).join('-').toLowerCase();

export const TRANSFORMS = [
  ['Case', [
    ['lower', 'lowercase', (t) => t.toLowerCase()], ['upper', 'UPPERCASE', (t) => t.toUpperCase()],
    ['sentence', 'Sentence case', (t) => t.toLowerCase().replace(/(^|[.!?…]\s+|\n\s*)(\p{L})/gu, (m, a, b) => a + b.toUpperCase())],
    ['title', 'Title Case', (t) => t.toLowerCase().replace(/(^|[\s\-(«"])(\p{L})/gu, (m, a, b) => a + b.toUpperCase())],
  ]],
  ['For code', [
    ['slug', 'slug-url', lines(slug)], ['camel', 'camelCase', lines((l) => wordsOf(l).map((w, i) => (i ? cap(w) : w.toLowerCase())).join(''))],
    ['pascal', 'PascalCase', lines((l) => wordsOf(l).map(cap).join(''))], ['snake', 'snake_case', lines((l) => wordsOf(l).join('_').toLowerCase())],
    ['const', 'CONSTANT', lines((l) => wordsOf(l).join('_').toUpperCase())],
  ]],
  ['Lines', [
    ['dedupe', 'Remove duplicates', each((l) => [...new Set(l)])], ['sort', 'Sort A-Z', each((l) => [...l].sort((a, b) => a.localeCompare(b, 'en', { numeric: true, sensitivity: 'base' })))],
    ['reverse', 'Reverse', each((l) => [...l].reverse())], ['shuffle', 'Shuffle', each((l) => { const a = [...l]; for (let i = a.length - 1; i > 0; i--) { const j = randomInt(i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; })],
    ['number', 'Number', each((l) => l.map((x, i) => i + 1 + '. ' + x))], ['join', 'All on one line', (t) => t.split(/\s*\r?\n\s*/).filter(Boolean).join(' ')], ['comma', 'List → commas', (t) => t.split(/\r?\n/).map((x) => x.trim()).filter(Boolean).join(', ')], ['split', 'Commas → list', (t) => t.split(/\s*[,;]\s*/).filter(Boolean).join('\n')],
  ]],
  ['Clean up', [
    ['trim', 'Extra spaces', (t) => t.replace(/[^\S\n]+/g, ' ').replace(/ *\n */g, '\n').trim()], ['blank', 'Empty lines', each((l) => l.filter((x) => x.trim()))],
    ['accents', 'Accents', plain], ['html', 'HTML tags', (t) => t.replace(/<(script|style)[\s\S]*?<\/\1>/gi, '').replace(/<[^>]+>/g, '')],
    ['invisible', 'Invisible characters', (t) => t.replace(/[​-‏⁠-⁤‪-‮﻿­]/g, '').replace(/[  ]/g, ' ')],
    ['emails', 'Keep emails', (t) => [...new Set(t.match(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g) || [])].join('\n')], ['urls', 'Keep links', (t) => [...new Set(t.match(/https?:\/\/[^\s<>"')\]]+/g) || [])].join('\n')],
  ]],
];
export const transform = (id, t) => { for (const [, l] of TRANSFORMS) for (const [k, , fn] of l) if (k === id) return fn(t); throw new Error('unknown transformation'); };

// ---------- Links ----------
const TRACK = /^(utm_[\w-]+|mtm_[\w-]+|pk_(campaign|kwd|keyword|source|medium|content)|fbclid|gclid|gclsrc|dclid|gbraid|wbraid|msclkid|twclid|ttclid|yclid|li_fat_id|epik|igshid|igsh|mc_cid|mc_eid|mkt_tok|_hsenc|_hsmi|hsctatracking|vero_id|oly_\w+|_openstat|wt_mc|at_(medium|campaign|custom\d|source\w*)|xtor|ref_src|ref_url|spm|scm|trk|trkinfo|s_kwcid|srsltid|cmpid|ncid|_branch_match_id|_ga|_gl)$/i;
const AFFILIATE = /^(aff|aff_?id|aff_ref|aff_sub\d*|affiliate(?:_?(?:id|code))?|irclickid|irgwc|awc|cjevent|sscid|zanpid)$/i;
const GENERIC = /^(source|ref|referrer|referral|campaign|medium)$/i;
const SIGNATURE = /^(sig|signature|hmac|x-amz-signature|x-goog-signature|hdnea|hdnts|__gda__)$/i;
const AMAZON = /(^|\.)amazon\.(?:com|ca|fr|de|es|it|nl|se|pl|in|sg|ae|sa|eg|ie|be|co\.uk|co\.jp|com\.(?:au|br|mx|tr|be))\.?$/i;
const AMAZON_TAGS = /^(tag|ref|ref_|pd_rd_\w+|pf_rd_\w+|linkcode|linkid|ascsubtag|content-id)$/i;
const PER_HOST = [
  [/(^|\.)(youtube\.com|youtu\.be)\.?$/, /^(si|feature|pp)$/i],
  [/(^|\.)spotify\.com\.?$/, /^si$/i],
  [AMAZON, AMAZON_TAGS],
  [/(^|\.)(twitter|x)\.com\.?$/, /^(s|t)$/i],
  [/(^|\.)(tiktok|instagram|facebook)\.com\.?$/, /^(is_from_webapp|sender_device|_r|_t|mibextid|rdid|share_url)$/i],
];
const REDIRECTS = [
  [/^(?:www\.)?google\.(?:com|[a-z]{2}|(?:co|com)\.[a-z]{2})\.?$/, /^\/url$/, ['q', 'url']],
  [/^(?:l|lm)\.(?:facebook|instagram)\.com\.?$/, /^\/(?:l\.php)?$/, ['u']],
  [/(^|\.)youtube\.com\.?$/, /^\/redirect$/, ['q']],
  [/^(?:out\.reddit\.com|(?:[\w-]+\.)?safelinks\.protection\.outlook\.com)\.?$/, /^\//, ['url']],
  [/^www\.linkedin\.com\.?$/, /^\/(?:safety\/go|redir\/redirect)\/?$/, ['url']],
  [/^(?:www\.)?awin1\.com\.?$/, /^\/cread\.php$/, ['ued']],
  [/^click\.linksynergy\.com\.?$/, /^\/deeplink\/?$/, ['murl']],
];

function parseWebLink(input) {
  if (!/^https?:\/\//i.test(input)) return null;
  try {
    const url = new URL(input);
    return url.username || url.password ? null : url;
  } catch {
    return null;
  }
}

function parameterName(part) {
  const name = part.split('=', 1)[0].replace(/\+/g, ' ');
  try { return decodeURIComponent(name); } catch { return name; }
}

/** Clean an HTTP(S) URL while preserving the original encoding of retained fields. */
export function cleanLink(input, { removeGeneric = false, preserve = () => false } = {}) {
  let link = input;
  let parsed = parseWebLink(link);
  let unwrapped = false;
  const removed = [];
  if (!parsed) return { url: link, removed, unwrapped };

  for (let depth = 0; ; depth++) {
    if ([...parsed.searchParams.keys()].some((name) => SIGNATURE.test(name))) {
      return { url: link, removed, unwrapped, signed: true };
    }
    if (depth === 3) break;

    const redirect = REDIRECTS.find(([host, path]) => host.test(parsed.hostname) && path.test(parsed.pathname));
    const target = redirect?.[2].map((name) => parsed.searchParams.get(name)).find(Boolean);
    const destination = target && target !== link && parseWebLink(target);
    if (!destination) break;
    link = target;
    parsed = destination;
    unwrapped = true;
  }

  const extra = PER_HOST.find(([host]) => host.test(parsed.hostname))?.[1];
  const hashAt = link.indexOf('#');
  const beforeHash = hashAt < 0 ? link : link.slice(0, hashAt);
  let hash = hashAt < 0 ? '' : link.slice(hashAt);
  const queryAt = beforeHash.indexOf('?');
  let base = queryAt < 0 ? beforeHash : beforeHash.slice(0, queryAt);
  let query = queryAt < 0 ? '' : beforeHash.slice(queryAt);

  const product = AMAZON.test(parsed.hostname) &&
    /^\/(?:[^/]+\/)?(?:dp|gp\/product)\/([A-Z0-9]{10})(?:\/ref=[^/]*)?\/?$/i.exec(parsed.pathname);
  if (query) {
    const keep = query.slice(1).split('&').filter((part) => {
      const field = parameterName(part);
      if (!(TRACK.test(field) || AFFILIATE.test(field) || extra?.test(field) ||
          (product && /^(qid|sr|crid|sprefix|keywords|dib|dib_tag|psc)$/i.test(field)) ||
          (removeGeneric && GENERIC.test(field)))) return true;
      if (preserve(parsed.hostname, field)) return true;
      removed.push(field);
      return false;
    });
    if (removed.length) query = keep.some(Boolean) ? '?' + keep.join('&') : '';
  }

  if (product && parsed.pathname !== '/dp/' + product[1]) base = parsed.origin + '/dp/' + product[1];

  const fragment = hash.slice(1).split('&');
  if (fragment.every((part) => part.includes('=') && TRACK.test(parameterName(part)))) {
    const keep = fragment.filter((part) => {
      const field = parameterName(part);
      if (preserve(parsed.hostname, field)) return true;
      removed.push(field);
      return false;
    });
    hash = keep.length ? '#' + keep.join('&') : '';
  }
  return { url: base + query + hash, removed, unwrapped };
}

export function cleanText(t, options = {}) {
  const links = [];
  const text = t.replace(/https?:\/\/[^\s<>"'«»“”]+/gi, (match) => {
    let url = match.replace(/[.,;:!?]+$/, '');
    for (const [left, right] of [['(', ')'], ['[', ']']]) {
      let excess = url.split(right).length - url.split(left).length;
      while (excess-- > 0 && url.endsWith(right)) url = url.slice(0, -1);
    }
    if (!parseWebLink(url)) return match;
    const index = links.length;
    const result = cleanLink(url, {
      ...options, preserve: (site, field) => options.preserve?.(site, field, index)
    });
    links.push({ from: url, ...result });
    return result.url + match.slice(url.length);
  });
  return { text, links };
}

export function shareList(links) {
  const seen = new Set();
  return links.filter(({ url }) => {
    const key = new URL(url).href;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  }).map(({ url }) => url).join('\n');
}

// ---------- Test data ----------
const FIRST = 'Alice Adam Maya Hugo Nora Lucas Emma Noah Sofia Liam Zoe Omar Grace Leo Ines Ethan Priya Daniel Clara Samuel Yuki Oscar Amina Felix Ruby Victor Lena Mateo Chloe Ivan'.split(' ');
const LAST = 'Smith Garcia Martin Johnson Kim Brown Rossi Nguyen Wilson Dubois Patel Miller Novak Davis Lopez Clark Haddad Lewis Walker Silva Young Schmidt King Wright Tanaka Hill Green Baker Moreau Carter'.split(' ');
const CITY = [['10001', 'New York'], ['60601', 'Chicago'], ['94103', 'San Francisco'], ['98101', 'Seattle'], ['02108', 'Boston'], ['78701', 'Austin'], ['80202', 'Denver'], ['97204', 'Portland'], ['33130', 'Miami'], ['30303', 'Atlanta']];
const STREET = ['Maple Street', 'Station Road', 'Park Avenue', 'Oak Lane', 'Market Square', 'Vineyard Way', 'Church Street', 'Linden Drive'];
const LOREM = 'lorem ipsum dolor sit amet consectetur adipiscing elit sed do eiusmod tempor incididunt ut labore et dolore magna aliqua enim ad minim veniam quis nostrud exercitation ullamco laboris nisi aliquip ex ea commodo consequat'.split(' ');
const pick = (a) => a[randomInt(a.length)];
const digits = (n) => Array.from({ length: n }, () => randomInt(10)).join('');

export const MOCK_FIELDS = [['id', 'Number'], ['uuid', 'UUID'], ['first_name', 'First name'], ['last_name', 'Last name'], ['email', 'Email'], ['phone', 'Phone'], ['address', 'Address'], ['zip', 'Zip code'], ['city', 'City'], ['company', 'Company'], ['date', 'Date'], ['price', 'Price'], ['quantity', 'Quantity'], ['active', 'True / false'], ['text', 'Text']];

/** Fictional people. example.com emails and 555-01xx numbers reserved for fiction: none reaches anyone. */
export function mockRows(fields, n) {
  return Array.from({ length: Math.min(5000, Math.max(1, n | 0)) }, (_, i) => {
    const first = pick(FIRST), last = pick(LAST), city = pick(CITY);
    const all = {
      id: () => i + 1, uuid: () => crypto.randomUUID(), first_name: () => first, last_name: () => last, email: () => slug(first) + '.' + slug(last) + (i + 1) + '@example.com',
      phone: () => '(' + pick(['212', '312', '415', '206', '617', '512', '303', '305']) + ') 555-01' + digits(2), address: () => 1 + randomInt(980) + ' ' + pick(STREET), zip: () => city[0], city: () => city[1], company: () => last + ' ' + pick(['Inc.', 'Ltd', '& Sons', 'Studio', 'Labs']),
      date: () => new Date(Date.now() - randomInt(730) * 864e5).toISOString().slice(0, 10), price: () => (randomInt(49900) + 100) / 100, quantity: () => 1 + randomInt(50), active: () => randomInt(2) === 1, text: () => cap(Array.from({ length: 8 + randomInt(8) }, () => pick(LOREM)).join(' ')) + '.',
    };
    return Object.fromEntries(fields.filter((f) => all[f]).map((f) => [f, all[f]()]));
  });
}
export function toSql(rows, table = 'customers') {
  if (!rows.length) return '';
  const id = (s) => '"' + String(s).replace(/"/g, '""') + '"';
  const v = (x) => (x == null ? 'NULL' : typeof x === 'number' ? String(x) : typeof x === 'boolean' ? String(x).toUpperCase() : "'" + String(x).replace(/'/g, "''") + "'");
  const cols = Object.keys(rows[0]);
  return `INSERT INTO ${id(table)} (${cols.map(id).join(', ')}) VALUES\n` + rows.map((r) => '  (' + cols.map((c) => v(r[c])).join(', ') + ')').join(',\n') + ';';
}
