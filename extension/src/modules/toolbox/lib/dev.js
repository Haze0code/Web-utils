// Developer tools: explained cron, HTTP codes, Unix permissions, entities and escapes.

// ---------- Cron ----------
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MN = 'jan feb mar apr may jun jul aug sep oct nov dec'.split(' '), DN = 'sun mon tue wed thu fri sat'.split(' ');
const ALIAS = { '@yearly': '0 0 1 1 *', '@annually': '0 0 1 1 *', '@monthly': '0 0 1 * *', '@weekly': '0 0 * * 0', '@daily': '0 0 * * *', '@midnight': '0 0 * * *', '@hourly': '0 * * * *' };
const FIELDS = [['minute', 0, 59], ['time', 0, 23], ['day of month', 1, 31], ['mois', 1, 12, MN, 1], ['day of week', 0, 7, DN, 0]];

function cronField(src, [name, min, max, names, base]) {
  const num = (s) => { const k = names ? names.indexOf(s.toLowerCase()) : -1; const n = k >= 0 ? k + base : /^\d+$/.test(s) ? +s : NaN; if (!(n >= min && n <= max)) throw new Error(`"${s}" is not valid for the ${name} field (${min} to ${max}).`); return n; };
  const set = new Set();
  for (const part of src.split(',')) {
    const m = /^(\*|\?|[^/-]+)(?:-([^/]+))?(?:\/(\d+))?$/.exec(part);
    if (!m || (m[3] && +m[3] < 1)) throw new Error(`Unreadable ${name} field: "${part}".`);
    const all = m[1] === '*' || m[1] === '?';
    const a = all ? min : num(m[1]), b = all ? max : m[2] ? num(m[2]) : m[3] ? max : a;
    if (b < a) throw new Error(`Reversed range in the ${name} field: "${part}".`);
    for (let i = a; i <= b; i += +(m[3] || 1)) set.add(name === 'day of week' && i === 7 ? 0 : i);
  }
  return { src, values: [...set].sort((x, y) => x - y), any: /^[*?]/.test(src), all: src === '*' || src === '?' };
}

export function parseCron(input) {
  const s = input.trim().toLowerCase();
  if (s === '@reboot') return { reboot: true };
  const parts = (ALIAS[s] || s).split(/\s+/);
  if (parts.length === 6) throw new Error('Six fields: this is a variant with seconds (Quartz, Spring). Remove the first field for a classic cron.');
  if (parts.length !== 5) throw new Error('Five fields are needed: minute, hour, day of month, month, day of week.');
  const [minute, hour, dom, month, dow] = parts.map((p, i) => cronField(p, FIELDS[i]));
  return { minute, hour, dom, month, dow };
}

const list = (a) => (a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1]);
const two = (n) => String(n).padStart(2, '0');
const range = (v) => v.length > 2 && v.every((x, i) => !i || x === v[i - 1] + 1);

const clock = (h, m) => `${h % 12 || 12}:${two(m)} ${h < 12 ? 'am' : 'pm'}`;
const hourOf = (h) => `${h % 12 || 12} ${h < 12 ? 'am' : 'pm'}`;
const nth = (d) => d + (d % 100 > 10 && d % 100 < 14 ? 'th' : ['th', 'st', 'nd', 'rd'][d % 10] || 'th');

export function explainCron(c) {
  if (c.reboot) return 'When the machine starts.';
  const step = (f) => (/^\*\/(\d+)$/.exec(f.src) || [])[1];
  const m = c.minute, hr = c.hour, last = (a) => a[a.length - 1];
  const every = (n, unit) => (n === '1' ? 'every ' + unit : `every ${n} ${unit}s`);
  const atMinute = `at minute ${list(m.values)}`;
  let t;
  if (hr.all) t = m.all ? 'every minute' : step(m) ? every(step(m), 'minute') : m.values.length === 1 && !m.values[0] ? 'every hour, on the hour' : 'every hour, ' + atMinute;
  else if (m.values.length === 1 && !step(hr) && !range(hr.values)) t = 'at ' + list(hr.values.map((x) => clock(x, m.values[0])));
  else {
    const span = `from ${hourOf(hr.values[0])} to ${hourOf(last(hr.values))}`;
    if (m.values.length === 1) t = `${step(hr) ? every(step(hr), 'hour') : 'every hour ' + span}, ${atMinute}`;
    else t = `${m.all ? 'every minute' : step(m) ? every(step(m), 'minute') : atMinute}, ${step(hr) ? every(step(hr), 'hour') : range(hr.values) ? span : 'during the hours of ' + list(hr.values.map(hourOf))}`;
  }
  t = t[0].toUpperCase() + t.slice(1);
  const days = [];
  if (!c.dom.all) days.push(step(c.dom) ? `every ${step(c.dom)} days of the month` : `on the ${list(c.dom.values.map(nth))} of the month`);
  if (!c.dow.all) { const v = c.dow.values; days.push(String(v) === '1,2,3,4,5' ? 'Monday to Friday' : String(v) === '0,6' ? 'on Saturday and Sunday' : v.length === 7 ? 'every day of the week' : 'on ' + list([...v].sort((a, b) => (a || 7) - (b || 7)).map((d) => DAYS[d]))); }
  // Historical cron rule: if both day fields are filled in, either one is enough.
  const both = !c.dom.any && !c.dow.any;
  if (days.length) t += ', ' + days.join(both ? ' or ' : ' and '); else if (!hr.all) t += ', every day';
  if (!c.month.all) t += ', in ' + (range(c.month.values) ? `${MONTHS[c.month.values[0] - 1]} to ${MONTHS[last(c.month.values) - 1]}` : list(c.month.values.map((x) => MONTHS[x - 1])));
  return t + '.';
}

/** Next runs, in local time. */
export function nextRuns(c, n = 5, from = new Date()) {
  const out = [];
  if (c.reboot) return out;
  const d = new Date(from);
  d.setSeconds(0, 0);
  d.setMinutes(d.getMinutes() + 1);
  const dayOk = () => { const a = c.dom.values.includes(d.getDate()), b = c.dow.values.includes(d.getDay()); return !c.dom.any && !c.dow.any ? a || b : a && b; };
  // Safeguard: nine years are enough for a February 29.
  const limit = new Date(d); limit.setFullYear(limit.getFullYear() + 9);
  while (out.length < n && d < limit) {
    if (!c.month.values.includes(d.getMonth() + 1)) { d.setMonth(d.getMonth() + 1, 1); d.setHours(0, 0, 0, 0); continue; }
    if (!dayOk()) { d.setDate(d.getDate() + 1); d.setHours(0, 0, 0, 0); continue; }
    if (!c.hour.values.includes(d.getHours())) { d.setHours(d.getHours() + 1, 0, 0, 0); continue; }
    if (!c.minute.values.includes(d.getMinutes())) { d.setMinutes(d.getMinutes() + 1); continue; }
    out.push(new Date(d));
    d.setMinutes(d.getMinutes() + 1);
  }
  return out;
}

// ---------- HTTP codes ----------
export const HTTP = [
  [100, 'Continue', 'The server accepts the rest of the request.'], [101, 'Switching Protocols', 'Switching to another protocol, for example WebSocket.'], [103, 'Early Hints', 'Hints sent before the response to preload resources.'],
  [200, 'OK', 'Everything went well.'], [201, 'Created', 'A resource was created (often after a POST).'], [202, 'Accepted', 'Request accepted, processed later.'], [204, 'No Content', 'Success, with no content to return.'], [206, 'Partial Content', 'Part of a file requested with Range (video, resumed download).'],
  [301, 'Moved Permanently', 'Address changed for good. Search rankings follow, and browsers remember it.'], [302, 'Found', 'Temporary redirect. A POST often becomes a GET.'], [303, 'See Other', 'Go to another page with GET, typical after a form.'], [304, 'Not Modified', 'Nothing new: the browser uses its cached copy.'], [307, 'Temporary Redirect', 'Temporary redirect that keeps the method and body.'], [308, 'Permanent Redirect', 'Permanent redirect that keeps the method and body.'],
  [400, 'Bad Request', 'Malformed request: invalid JSON, missing parameter…'], [401, 'Unauthorized', 'Not logged in, or token missing, wrong or expired.'], [402, 'Payment Required', 'Payment or quota required (used by some APIs).'], [403, 'Forbidden', 'Identity known but access refused. Sometimes a firewall or bot protection.'], [404, 'Not Found', 'Nothing at this address.'], [405, 'Method Not Allowed', 'Method refused here: see the Allow header.'], [406, 'Not Acceptable', 'No format matches the Accept header.'], [408, 'Request Timeout', 'The client took too long to send its request.'], [409, 'Conflict', 'Conflict with the current state: duplicate, outdated version.'], [410, 'Gone', 'Deleted for good. Google drops it faster than a 404.'], [411, 'Length Required', 'Content-Length header required.'], [412, 'Precondition Failed', 'Condition not met (If-Match, If-Unmodified-Since).'], [413, 'Content Too Large', 'File or body too large for the server.'], [414, 'URI Too Long', 'Address too long: put the data in the body.'], [415, 'Unsupported Media Type', 'Content-Type not accepted.'], [416, 'Range Not Satisfiable', 'Requested range outside the file.'], [418, 'I\'m a teapot', 'A 1998 joke, sometimes returned to bots.'], [421, 'Misdirected Request', 'Server that does not handle this domain (reused HTTP/2 connection).'], [422, 'Unprocessable Content', 'Well formed, but validation fails.'], [425, 'Too Early', 'Replayable request refused (TLS 1.3 0-RTT).'], [426, 'Upgrade Required', 'Another protocol is required.'], [428, 'Precondition Required', 'The server requires an If-Match.'], [429, 'Too Many Requests', 'Too many requests: wait for the Retry-After duration.'], [431, 'Request Header Fields Too Large', 'Headers too large, often too many cookies.'], [451, 'Unavailable For Legal Reasons', 'Blocked for a legal reason.'],
  [500, 'Internal Server Error', 'Error in the server\'s code: check its logs.'], [501, 'Not Implemented', 'Feature not supported by the server.'], [502, 'Bad Gateway', 'The proxy gets an invalid response: the application behind it is down or restarting.'], [503, 'Service Unavailable', 'Server overloaded or under maintenance.'], [504, 'Gateway Timeout', 'The application behind the proxy did not respond in time.'], [507, 'Insufficient Storage', 'No space left on the server.'], [508, 'Loop Detected', 'Loop detected while processing.'], [511, 'Network Authentication Required', 'Wi-Fi portal: you need to log in to the network.'],
  [520, 'Web Server Returned an Unknown Error', 'Cloudflare: the origin server replied with nonsense.'], [521, 'Web Server Is Down', 'Cloudflare: the origin server refuses the connection.'], [522, 'Connection Timed Out', 'Cloudflare: the origin server is not responding.'], [524, 'A Timeout Occurred', 'Cloudflare: response too slow, beyond about 100 s.'], [525, 'SSL Handshake Failed', 'Cloudflare: TLS failure with the origin server.'], [526, 'Invalid SSL Certificate', 'Cloudflare: the origin server\'s certificate is invalid.'],
].map(([code, name, why]) => ({ code, name, why }));
const fold = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
export function searchHttp(q) {
  const w = fold(q).split(/\s+/).filter(Boolean);
  return HTTP.filter((x) => w.every((y) => (/^\d/.test(y) ? String(x.code).startsWith(y.replace(/x+$/, '')) : fold(x.name + ' ' + x.why).includes(y))));
}

// ---------- Unix permissions ----------
/** "755", "4755", "rwxr-xr-x" or "-rwxr-xr-x" -> number. */
export function parseChmod(input) {
  const s = input.trim().replace(/^0(?=[0-7]{3,4}$)/, '');
  if (/^[0-7]{3,4}$/.test(s)) return parseInt(s, 8);
  const m = /^[-dlbcps]?([r-][w-][xsS-])([r-][w-][xsS-])([r-][w-][xtT-])[.+@]?$/.exec(s);
  if (!m) throw new Error('Write 755, 4755 or rwxr-xr-x.');
  let n = 0;
  [m[1], m[2], m[3]].forEach((g, i) => {
    const sh = 6 - i * 3;
    n |= ((g[0] === 'r') * 4 + (g[1] === 'w') * 2 + /[xst]/.test(g[2])) << sh;
    if (/[sStT]/.test(g[2])) n |= [0o4000, 0o2000, 0o1000][i];
  });
  return n;
}
export function chmodText(n) {
  const g = (v, sp, c) => (v & 4 ? 'r' : '-') + (v & 2 ? 'w' : '-') + (sp ? (v & 1 ? c : c.toUpperCase()) : v & 1 ? 'x' : '-');
  return g((n >> 6) & 7, n & 0o4000, 's') + g((n >> 3) & 7, n & 0o2000, 's') + g(n & 7, n & 0o1000, 't');
}
export const chmodOctal = (n) => (n > 0o777 ? n.toString(8).padStart(4, '0') : n.toString(8).padStart(3, '0'));
export function chmodWarnings(n) {
  const w = [];
  if (n & 2) w.push('Any account on the machine can change this file.');
  if (n & 0o4000) w.push('setuid: the program runs with its owner\'s rights.');
  if ((n & 0o100) && !(n & 0o400)) w.push('The owner can execute without being able to read: a script will not start.');
  return w;
}

// ---------- Entities and escapes ----------
const NAMED = { '&': 'amp', '<': 'lt', '>': 'gt', '"': 'quot', "'": '#39' };
const COMMON = { nbsp: ' ', copy: '©', reg: '®', trade: '™', euro: '€', pound: '£', hellip: '…', ndash: '–', mdash: '—', laquo: '"', raquo: '"', lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', bull: '•', middot: '·', deg: '°', times: '×', divide: '÷', eacute: 'é', egrave: 'è', ecirc: 'ê', euml: 'ë', agrave: 'à', acirc: 'â', ccedil: 'ç', icirc: 'î', iuml: 'ï', ocirc: 'ô', ouml: 'ö', ugrave: 'ù', ucirc: 'û', uuml: 'ü', Eacute: 'É', Egrave: 'È', Agrave: 'À', Ccedil: 'Ç', oelig: 'œ', aelig: 'æ', szlig: 'ß', ntilde: 'ñ', apos: "'", shy: '­', zwnj: '‌', zwj: '‍', larr: '←', rarr: '→', check: '✓' };
export const ESCAPES = {
  html: {
    label: 'HTML',
    enc: (t) => t.replace(/[&<>"']/g, (c) => '&' + NAMED[c] + ';'),
    dec: (t) => t.replace(/&(?:#x([0-9a-f]+)|#(\d+)|(\w+));/gi, (m, x, d, n) => { if (n) { if (COMMON[n]) return COMMON[n]; const k = Object.keys(NAMED).find((c) => NAMED[c] === n); return k || m; } const cp = x ? parseInt(x, 16) : +d; return cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : m; }),
  },
  js: {
    label: 'JavaScript / JSON',
    enc: (t) => JSON.stringify(t).slice(1, -1).replace(/[\u007f-￿]/g, (c) => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0')),
    dec: (t) => t.replace(/\\(?:u\{([0-9a-f]+)\}|u([0-9a-f]{4})|x([0-9a-f]{2})|([\s\S]))/gi, (m, b, u, x, c) => (b ? String.fromCodePoint(parseInt(b, 16)) : u || x ? String.fromCharCode(parseInt(u || x, 16)) : { n: '\n', t: '\t', r: '\r', b: '\b', f: '\f', 0: '\0' }[c] ?? c)),
  },
  css: { label: 'CSS', enc: (t) => t.replace(/[^\w -￿-]/gu, (c) => '\\' + c.codePointAt(0).toString(16) + ' '), dec: (t) => t.replace(/\\(?:([0-9a-f]{1,6})\s?|([\s\S]))/gi, (m, x, c) => (x ? String.fromCodePoint(Math.min(parseInt(x, 16) || 0xfffd, 0x10ffff)) : c)) },
  hex: { label: 'Hexadecimal', enc: (t) => [...new TextEncoder().encode(t)].map((b) => b.toString(16).padStart(2, '0')).join(' '), dec: (t) => { const s = t.replace(/0x|[\s:,]/gi, ''); if (!/^([0-9a-f]{2})*$/i.test(s)) throw new Error('An even number of hexadecimal digits is expected.'); return new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(s.match(/../g) || [], (x) => parseInt(x, 16))); } },
  bin: { label: 'Binary', enc: (t) => [...new TextEncoder().encode(t)].map((b) => b.toString(2).padStart(8, '0')).join(' '), dec: (t) => { const s = t.replace(/\s/g, ''); if (!/^([01]{8})*$/.test(s)) throw new Error('Groups of 8 digits, 0 or 1, are expected.'); return new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(s.match(/.{8}/g) || [], (x) => parseInt(x, 2))); } },
};
/** Invisible or misleading characters of a text, with their position. */
export function hiddenChars(t) {
  const NAMES = { 0x00a0: 'non-breaking space', 0x202f: 'narrow non-breaking space', 0x200b: 'zero-width space', 0x200c: 'zero-width non-joiner', 0x200d: 'zero-width joiner', 0x2060: 'word joiner', 0xfeff: 'byte order mark (BOM)', 0x00ad: 'soft hyphen', 0x200e: 'left-to-right mark', 0x200f: 'right-to-left mark' };
  const found = new Map();
  [...t].forEach((c, i) => { const cp = c.codePointAt(0); const name = NAMES[cp] || (cp >= 0x202a && cp <= 0x202e) || (cp >= 0x2066 && cp <= 0x2069) ? NAMES[cp] || 'reading direction override' : cp < 32 && !/[\n\r\t]/.test(c) ? 'control character' : ''; if (name) { const k = 'U+' + cp.toString(16).toUpperCase().padStart(4, '0'); const f = found.get(k) || { code: k, name, count: 0, at: i + 1 }; f.count++; found.set(k, f); } });
  return [...found.values()];
}
