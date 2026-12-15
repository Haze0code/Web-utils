// Outils de développeur : cron expliqué, codes HTTP, droits Unix, entités et échappements.

// ---------- Cron ----------
const MONTHS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
const DAYS = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
const MN = 'jan feb mar apr may jun jul aug sep oct nov dec'.split(' '), DN = 'sun mon tue wed thu fri sat'.split(' ');
const ALIAS = { '@yearly': '0 0 1 1 *', '@annually': '0 0 1 1 *', '@monthly': '0 0 1 * *', '@weekly': '0 0 * * 0', '@daily': '0 0 * * *', '@midnight': '0 0 * * *', '@hourly': '0 * * * *' };
const FIELDS = [['minute', 0, 59], ['heure', 0, 23], ['jour du mois', 1, 31], ['mois', 1, 12, MN, 1], ['jour de la semaine', 0, 7, DN, 0]];

function cronField(src, [name, min, max, names, base]) {
  const num = (s) => { const k = names ? names.indexOf(s.toLowerCase()) : -1; const n = k >= 0 ? k + base : /^\d+$/.test(s) ? +s : NaN; if (!(n >= min && n <= max)) throw new Error(`« ${s} » n'est pas valide pour le champ ${name} (${min} à ${max}).`); return n; };
  const set = new Set();
  for (const part of src.split(',')) {
    const m = /^(\*|\?|[^/-]+)(?:-([^/]+))?(?:\/(\d+))?$/.exec(part);
    if (!m || (m[3] && +m[3] < 1)) throw new Error(`Champ ${name} illisible : « ${part} ».`);
    const all = m[1] === '*' || m[1] === '?';
    const a = all ? min : num(m[1]), b = all ? max : m[2] ? num(m[2]) : m[3] ? max : a;
    if (b < a) throw new Error(`Plage à l'envers dans le champ ${name} : « ${part} ».`);
    for (let i = a; i <= b; i += +(m[3] || 1)) set.add(name === 'jour de la semaine' && i === 7 ? 0 : i);
  }
  return { src, values: [...set].sort((x, y) => x - y), any: /^[*?]/.test(src), all: src === '*' || src === '?' };
}

export function parseCron(input) {
  const s = input.trim().toLowerCase();
  if (s === '@reboot') return { reboot: true };
  const parts = (ALIAS[s] || s).split(/\s+/);
  if (parts.length === 6) throw new Error('Six champs : c\'est une variante avec les secondes (Quartz, Spring). Retire le premier champ pour un cron classique.');
  if (parts.length !== 5) throw new Error('Il faut cinq champs : minute, heure, jour du mois, mois, jour de la semaine.');
  const [minute, hour, dom, month, dow] = parts.map((p, i) => cronField(p, FIELDS[i]));
  return { minute, hour, dom, month, dow };
}

const list = (a) => (a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' et ' + a[a.length - 1]);
const two = (n) => String(n).padStart(2, '0');
const range = (v) => v.length > 2 && v.every((x, i) => !i || x === v[i - 1] + 1);

export function explainCron(c) {
  if (c.reboot) return 'Au démarrage de la machine.';
  const step = (f) => (/^\*\/(\d+)$/.exec(f.src) || [])[1];
  const m = c.minute, hr = c.hour;
  let t;
  if (m.all && hr.all) t = 'Chaque minute';
  else if (step(m) && hr.all) t = step(m) === '1' ? 'Chaque minute' : `Toutes les ${step(m)} minutes`;
  else if (hr.all) t = m.values.length === 1 && !m.values[0] ? 'Toutes les heures, à l\'heure pile' : `Toutes les heures, à la minute ${list(m.values)}`;
  else {
    const hours = step(hr) ? `toutes les ${step(hr)} heures` : range(hr.values) ? `chaque heure de ${hr.values[0]} h à ${hr.values[hr.values.length - 1]} h` : '';
    if (m.values.length === 1 && !step(hr) && !range(hr.values)) t = 'À ' + list(hr.values.map((x) => x + ' h ' + two(m.values[0])));
    else {
      const mins = m.all ? 'chaque minute' : step(m) ? `toutes les ${step(m)} minutes` : `à la minute ${list(m.values)}`;
      const when = hours || 'à ' + list(hr.values.map((x) => x + ' h'));
      t = m.values.length === 1 ? `${when}, ${mins}` : `${mins}, ${hours && !step(hr) ? `de ${hr.values[0]} h à ${hr.values[hr.values.length - 1]} h` : when}`;
      t = t[0].toUpperCase() + t.slice(1);
    }
  }
  const days = [];
  if (!c.dom.all) days.push(step(c.dom) ? `tous les ${step(c.dom)} jours du mois` : `le ${list(c.dom.values.map((d) => (d === 1 ? '1er' : d)))} du mois`);
  if (!c.dow.all) { const v = c.dow.values; days.push(String(v) === '1,2,3,4,5' ? 'du lundi au vendredi' : String(v) === '0,6' ? 'le samedi et le dimanche' : v.length === 7 ? 'tous les jours de la semaine' : 'le ' + list([...v].sort((a, b) => (a || 7) - (b || 7)).map((d) => DAYS[d]))); }
  // Règle historique de cron : si les deux champs de jour sont remplis, l'un OU l'autre suffit.
  const both = !c.dom.any && !c.dow.any;
  t += days.length ? ', ' + days.join(both ? ' ou ' : ' et ') : hr.all && !c.hour.any ? '' : !hr.all ? ', tous les jours' : '';
  if (!c.month.all) t += ', en ' + (range(c.month.values) ? `${MONTHS[c.month.values[0] - 1]} à ${MONTHS[c.month.values[c.month.values.length - 1] - 1]}` : list(c.month.values.map((x) => MONTHS[x - 1])));
  return t + '.';
}

/** Prochaines exécutions, à l'heure locale. */
export function nextRuns(c, n = 5, from = new Date()) {
  const out = [];
  if (c.reboot) return out;
  const d = new Date(from);
  d.setSeconds(0, 0);
  d.setMinutes(d.getMinutes() + 1);
  const dayOk = () => { const a = c.dom.values.includes(d.getDate()), b = c.dow.values.includes(d.getDay()); return !c.dom.any && !c.dow.any ? a || b : a && b; };
  // Garde-fou : cinq ans suffisent pour un 29 février.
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

// ---------- Codes HTTP ----------
export const HTTP = [
  [100, 'Continue', 'Le serveur accepte la suite de la requête.'], [101, 'Switching Protocols', 'Passage à un autre protocole, par exemple WebSocket.'], [103, 'Early Hints', 'Indices envoyés avant la réponse pour précharger des ressources.'],
  [200, 'OK', 'Tout s\'est bien passé.'], [201, 'Created', 'Une ressource a été créée (souvent après un POST).'], [202, 'Accepted', 'Demande acceptée, traitée plus tard.'], [204, 'No Content', 'Succès, sans contenu à renvoyer.'], [206, 'Partial Content', 'Morceau de fichier demandé avec Range (vidéo, reprise de téléchargement).'],
  [301, 'Moved Permanently', 'Adresse changée pour de bon. Le référencement suit, et le navigateur le garde en mémoire.'], [302, 'Found', 'Redirection temporaire. Un POST devient souvent un GET.'], [303, 'See Other', 'Aller voir une autre page en GET, typique après un formulaire.'], [304, 'Not Modified', 'Rien de nouveau : le navigateur reprend sa copie en cache.'], [307, 'Temporary Redirect', 'Redirection temporaire qui garde la méthode et le corps.'], [308, 'Permanent Redirect', 'Redirection définitive qui garde la méthode et le corps.'],
  [400, 'Bad Request', 'Requête mal formée : JSON invalide, paramètre manquant…'], [401, 'Unauthorized', 'Pas connecté, ou jeton absent, faux ou expiré.'], [402, 'Payment Required', 'Paiement ou quota requis (utilisé par certaines API).'], [403, 'Forbidden', 'Identité connue mais accès refusé. Parfois un pare-feu ou un anti-robot.'], [404, 'Not Found', 'Rien à cette adresse.'], [405, 'Method Not Allowed', 'Méthode refusée ici : voir l\'en-tête Allow.'], [406, 'Not Acceptable', 'Aucun format ne correspond à l\'en-tête Accept.'], [408, 'Request Timeout', 'Le client a mis trop de temps à envoyer sa requête.'], [409, 'Conflict', 'Conflit avec l\'état actuel : doublon, version dépassée.'], [410, 'Gone', 'Supprimé définitivement. Google le retire plus vite qu\'un 404.'], [411, 'Length Required', 'En-tête Content-Length obligatoire.'], [412, 'Precondition Failed', 'Condition non remplie (If-Match, If-Unmodified-Since).'], [413, 'Content Too Large', 'Fichier ou corps trop gros pour le serveur.'], [414, 'URI Too Long', 'Adresse trop longue : passe les données dans le corps.'], [415, 'Unsupported Media Type', 'Content-Type non accepté.'], [416, 'Range Not Satisfiable', 'Plage demandée hors du fichier.'], [418, 'I\'m a teapot', 'Blague de 1998, parfois renvoyée aux robots.'], [421, 'Misdirected Request', 'Serveur qui ne gère pas ce domaine (connexion HTTP/2 réutilisée).'], [422, 'Unprocessable Content', 'Bien formé, mais la validation échoue.'], [425, 'Too Early', 'Requête rejouable refusée (TLS 1.3 0-RTT).'], [426, 'Upgrade Required', 'Un autre protocole est exigé.'], [428, 'Precondition Required', 'Le serveur exige un If-Match.'], [429, 'Too Many Requests', 'Trop de requêtes : attends la durée de Retry-After.'], [431, 'Request Header Fields Too Large', 'En-têtes trop gros, souvent trop de cookies.'], [451, 'Unavailable For Legal Reasons', 'Bloqué pour une raison légale.'],
  [500, 'Internal Server Error', 'Erreur dans le code du serveur : regarde ses journaux.'], [501, 'Not Implemented', 'Fonction non prise en charge par le serveur.'], [502, 'Bad Gateway', 'Le proxy reçoit une réponse invalide : l\'application derrière est tombée ou redémarre.'], [503, 'Service Unavailable', 'Serveur surchargé ou en maintenance.'], [504, 'Gateway Timeout', 'L\'application derrière le proxy n\'a pas répondu à temps.'], [507, 'Insufficient Storage', 'Plus de place sur le serveur.'], [508, 'Loop Detected', 'Boucle détectée pendant le traitement.'], [511, 'Network Authentication Required', 'Portail Wi-Fi : connexion au réseau requise.'],
  [520, 'Web Server Returned an Unknown Error', 'Cloudflare : le serveur d\'origine a répondu n\'importe quoi.'], [521, 'Web Server Is Down', 'Cloudflare : le serveur d\'origine refuse la connexion.'], [522, 'Connection Timed Out', 'Cloudflare : le serveur d\'origine ne répond pas.'], [524, 'A Timeout Occurred', 'Cloudflare : réponse trop lente, au-delà d\'environ 100 s.'], [525, 'SSL Handshake Failed', 'Cloudflare : échec TLS avec le serveur d\'origine.'], [526, 'Invalid SSL Certificate', 'Cloudflare : certificat du serveur d\'origine invalide.'],
].map(([code, name, why]) => ({ code, name, why }));
const fold = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
export function searchHttp(q) {
  const w = fold(q).split(/\s+/).filter(Boolean);
  return HTTP.filter((x) => w.every((y) => (/^\d/.test(y) ? String(x.code).startsWith(y.replace(/x+$/, '')) : fold(x.name + ' ' + x.why).includes(y))));
}

// ---------- Droits Unix ----------
/** « 755 », « 4755 », « rwxr-xr-x » ou « -rwxr-xr-x » -> nombre. */
export function parseChmod(input) {
  const s = input.trim().replace(/^0(?=[0-7]{3,4}$)/, '');
  if (/^[0-7]{3,4}$/.test(s)) return parseInt(s, 8);
  const m = /^[-dlbcps]?([r-][w-][xsS-])([r-][w-][xsS-])([r-][w-][xtT-])[.+@]?$/.exec(s);
  if (!m) throw new Error('Écris 755, 4755 ou rwxr-xr-x.');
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
  if (n & 2) w.push('N\'importe quel compte de la machine peut modifier ce fichier.');
  if (n & 0o4000) w.push('setuid : le programme s\'exécute avec les droits de son propriétaire.');
  if ((n & 0o100) && !(n & 0o400)) w.push('Le propriétaire peut exécuter sans pouvoir lire : un script ne démarrera pas.');
  return w;
}

// ---------- Entités et échappements ----------
const NAMED = { '&': 'amp', '<': 'lt', '>': 'gt', '"': 'quot', "'": '#39' };
const COMMON = { nbsp: ' ', copy: '©', reg: '®', trade: '™', euro: '€', pound: '£', hellip: '…', ndash: '–', mdash: '—', laquo: '«', raquo: '»', lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', bull: '•', middot: '·', deg: '°', times: '×', divide: '÷', eacute: 'é', egrave: 'è', ecirc: 'ê', euml: 'ë', agrave: 'à', acirc: 'â', ccedil: 'ç', icirc: 'î', iuml: 'ï', ocirc: 'ô', ouml: 'ö', ugrave: 'ù', ucirc: 'û', uuml: 'ü', Eacute: 'É', Egrave: 'È', Agrave: 'À', Ccedil: 'Ç', oelig: 'œ', aelig: 'æ', szlig: 'ß', ntilde: 'ñ', apos: "'", shy: '­', zwnj: '‌', zwj: '‍', larr: '←', rarr: '→', check: '✓' };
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
  hex: { label: 'Hexadécimal', enc: (t) => [...new TextEncoder().encode(t)].map((b) => b.toString(16).padStart(2, '0')).join(' '), dec: (t) => { const s = t.replace(/0x|[\s:,]/gi, ''); if (!/^([0-9a-f]{2})*$/i.test(s)) throw new Error('Nombre pair de chiffres hexadécimaux attendu.'); return new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(s.match(/../g) || [], (x) => parseInt(x, 16))); } },
  bin: { label: 'Binaire', enc: (t) => [...new TextEncoder().encode(t)].map((b) => b.toString(2).padStart(8, '0')).join(' '), dec: (t) => { const s = t.replace(/\s/g, ''); if (!/^([01]{8})*$/.test(s)) throw new Error('Groupes de 8 chiffres 0 ou 1 attendus.'); return new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(s.match(/.{8}/g) || [], (x) => parseInt(x, 2))); } },
};
/** Caractères invisibles ou trompeurs d'un texte, avec leur position. */
export function hiddenChars(t) {
  const NAMES = { 0x00a0: 'espace insécable', 0x202f: 'espace fine insécable', 0x200b: 'espace de largeur nulle', 0x200c: 'antiliant', 0x200d: 'liant', 0x2060: 'gluon de mots', 0xfeff: 'marque d\'ordre (BOM)', 0x00ad: 'trait d\'union conditionnel', 0x200e: 'marque gauche-droite', 0x200f: 'marque droite-gauche' };
  const found = new Map();
  [...t].forEach((c, i) => { const cp = c.codePointAt(0); const name = NAMES[cp] || (cp >= 0x202a && cp <= 0x202e) || (cp >= 0x2066 && cp <= 0x2069) ? NAMES[cp] || 'inversion du sens de lecture' : cp < 32 && !/[\n\r\t]/.test(c) ? 'caractère de contrôle' : ''; if (name) { const k = 'U+' + cp.toString(16).toUpperCase().padStart(4, '0'); const f = found.get(k) || { code: k, name, count: 0, at: i + 1 }; f.count++; found.set(k, f); } });
  return [...found.values()];
}
