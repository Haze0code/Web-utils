// Texte : compteurs, transformations, nettoyage de liens, données de test.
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
  ['Casse', [
    ['lower', 'minuscules', (t) => t.toLowerCase()], ['upper', 'MAJUSCULES', (t) => t.toUpperCase()],
    ['sentence', 'Phrase', (t) => t.toLowerCase().replace(/(^|[.!?…]\s+|\n\s*)(\p{L})/gu, (m, a, b) => a + b.toUpperCase())],
    ['title', 'Chaque Mot', (t) => t.toLowerCase().replace(/(^|[\s\-(«"])(\p{L})/gu, (m, a, b) => a + b.toUpperCase())],
  ]],
  ['Pour le code', [
    ['slug', 'slug-url', lines(slug)], ['camel', 'camelCase', lines((l) => wordsOf(l).map((w, i) => (i ? cap(w) : w.toLowerCase())).join(''))],
    ['pascal', 'PascalCase', lines((l) => wordsOf(l).map(cap).join(''))], ['snake', 'snake_case', lines((l) => wordsOf(l).join('_').toLowerCase())],
    ['const', 'CONSTANTE', lines((l) => wordsOf(l).join('_').toUpperCase())],
  ]],
  ['Lignes', [
    ['dedupe', 'Retirer les doublons', each((l) => [...new Set(l)])], ['sort', 'Trier A-Z', each((l) => [...l].sort((a, b) => a.localeCompare(b, 'fr', { numeric: true, sensitivity: 'base' })))],
    ['reverse', 'Inverser', each((l) => [...l].reverse())], ['shuffle', 'Mélanger', each((l) => { const a = [...l]; for (let i = a.length - 1; i > 0; i--) { const j = randomInt(i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; })],
    ['number', 'Numéroter', each((l) => l.map((x, i) => i + 1 + '. ' + x))], ['join', 'Tout sur une ligne', (t) => t.split(/\s*\r?\n\s*/).filter(Boolean).join(' ')], ['comma', 'Liste → virgules', (t) => t.split(/\r?\n/).map((x) => x.trim()).filter(Boolean).join(', ')], ['split', 'Virgules → liste', (t) => t.split(/\s*[,;]\s*/).filter(Boolean).join('\n')],
  ]],
  ['Nettoyer', [
    ['trim', 'Espaces en trop', (t) => t.replace(/[^\S\n]+/g, ' ').replace(/ *\n */g, '\n').trim()], ['blank', 'Lignes vides', each((l) => l.filter((x) => x.trim()))],
    ['accents', 'Accents', plain], ['html', 'Balises HTML', (t) => t.replace(/<(script|style)[\s\S]*?<\/\1>/gi, '').replace(/<[^>]+>/g, '')],
    ['invisible', 'Caractères invisibles', (t) => t.replace(/[​-‏⁠-⁤‪-‮﻿­]/g, '').replace(/[  ]/g, ' ')],
    ['emails', 'Garder les e-mails', (t) => [...new Set(t.match(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g) || [])].join('\n')], ['urls', 'Garder les liens', (t) => [...new Set(t.match(/https?:\/\/[^\s<>"')\]]+/g) || [])].join('\n')],
  ]],
];
export const transform = (id, t) => { for (const [, l] of TRANSFORMS) for (const [k, , fn] of l) if (k === id) return fn(t); throw new Error('transformation inconnue'); };

// ---------- Liens ----------
const TRACK = /^(utm_\w+|fbclid|gclid|gclsrc|dclid|gbraid|wbraid|msclkid|twclid|ttclid|yclid|li_fat_id|epik|igshid|igsh|mc_cid|mc_eid|mkt_tok|_hsenc|_hsmi|hsctatracking|vero_id|oly_\w+|_openstat|wt_mc|at_(medium|campaign|custom\d|source\w*)|xtor|ref_src|ref_url|spm|scm|trk|trkinfo|s_kwcid|srsltid|cmpid|ncid|_branch_match_id|_ga|_gl)$/i;
const PER_HOST = [[/(^|\.)(youtube\.com|youtu\.be|spotify\.com)$/, /^(si|feature|pp|context)$/i], [/(^|\.)amazon\./, /^(tag|ref|ref_|pd_rd_\w+|pf_rd_\w+|qid|sr|crid|sprefix|keywords|dib|dib_tag|psc|linkcode|linkid|ascsubtag|content-id)$/i], [/(^|\.)(twitter|x)\.com$/, /^(s|t|ref_src)$/i], [/(^|\.)(tiktok|instagram|facebook)\.com$/, /^(is_from_webapp|sender_device|_r|_t|mibextid|rdid|share_url)$/i]];

/** Nettoie un lien : { url, removed: [noms], unwrapped }. Les paramètres utiles ne sont jamais touchés. */
export function cleanLink(input) {
  let u;
  try { u = new URL(input); } catch { return { url: input, removed: [], unwrapped: false }; }
  let unwrapped = false;
  for (let i = 0; i < 3; i++) {
    // Passerelles qui cachent la vraie adresse (Google, Facebook, YouTube, Instagram…).
    const h = u.hostname, q = u.searchParams;
    const t = /(^|\.)google\.[a-z.]+$/.test(h) && u.pathname === '/url' ? q.get('q') || q.get('url') : /^(l|lm)\.(facebook|instagram)\.com$/.test(h) ? q.get('u') : /(^|\.)youtube\.com$/.test(h) && u.pathname === '/redirect' ? q.get('q') : /(^|\.)(out\.reddit\.com|safelinks\.protection\.outlook\.com)$/.test(h) ? q.get('url') : h === 'www.linkedin.com' && /^\/(safety\/go|redir\/redirect)/.test(u.pathname) ? q.get('url') : null;
    if (!t || !/^https?:\/\//i.test(t)) break;
    try { u = new URL(t); unwrapped = true; } catch { break; }
  }
  const extra = PER_HOST.find(([h]) => h.test(u.hostname));
  const removed = [];
  // Réécriture du texte plutôt que de searchParams : les autres paramètres gardent leur écriture exacte.
  const keep = u.search.slice(1).split('&').filter((p) => { if (!p) return false; let k = p.split('=')[0]; try { k = decodeURIComponent(k); } catch { /* nom brut */ } const bad = TRACK.test(k) || (extra && extra[1].test(k)); if (bad) removed.push(k); return !bad; });
  if (removed.length) u.search = keep.length ? '?' + keep.join('&') : '';
  if (/(^|\.)amazon\./.test(u.hostname)) { const m = /\/(?:[^/]+\/)?(dp|gp\/product)\/([A-Z0-9]{10})/.exec(u.pathname); if (m && u.pathname !== '/dp/' + m[2]) { u.pathname = '/dp/' + m[2]; } }
  if (/^#(xtor|utm_|at_)/i.test(u.hash)) { removed.push(u.hash.slice(1).split('=')[0]); u.hash = ''; }
  return { url: u.href, removed, unwrapped };
}
export function cleanText(t) {
  const links = [];
  const text = t.replace(/https?:\/\/[^\s<>"']+?(?=[)\].,;:!?]*(?:[\s<>"']|$))/g, (m) => { const r = cleanLink(m); links.push({ from: m, ...r }); return r.removed.length || r.unwrapped ? r.url : m; });
  return { text, links };
}

// ---------- Données de test ----------
const FIRST = 'Camille Louis Inès Hugo Léa Adam Manon Jules Chloé Nathan Sarah Lucas Emma Rayan Jade Théo Lina Gabriel Zoé Noah Alice Malo Nora Paul Anaïs Yanis Élise Samuel Maya Victor'.split(' ');
const LAST = 'Martin Bernard Dubois Moreau Laurent Simon Michel Lefèvre Leroy Roux Fournier Girard Bonnet Lambert Fontaine Rousseau Vincent Muller Faure Mercier Blanc Guérin Boyer Garnier Chevalier François Legrand Gauthier Perrin Robin'.split(' ');
const CITY = [['75011', 'Paris'], ['69003', 'Lyon'], ['13006', 'Marseille'], ['31000', 'Toulouse'], ['44000', 'Nantes'], ['67000', 'Strasbourg'], ['33000', 'Bordeaux'], ['59800', 'Lille'], ['35000', 'Rennes'], ['34000', 'Montpellier']];
const STREET = ['rue des Lilas', 'avenue de la Gare', 'rue Victor-Hugo', 'boulevard Voltaire', 'place du Marché', 'chemin des Vignes', 'rue de l\'Église', 'allée des Tilleuls'];
const LOREM = 'lorem ipsum dolor sit amet consectetur adipiscing elit sed do eiusmod tempor incididunt ut labore et dolore magna aliqua enim ad minim veniam quis nostrud exercitation ullamco laboris nisi aliquip ex ea commodo consequat'.split(' ');
const pick = (a) => a[randomInt(a.length)];
const digits = (n) => Array.from({ length: n }, () => randomInt(10)).join('');

export const MOCK_FIELDS = [['id', 'Numéro'], ['uuid', 'UUID'], ['prenom', 'Prénom'], ['nom', 'Nom'], ['email', 'E-mail'], ['telephone', 'Téléphone'], ['adresse', 'Adresse'], ['code_postal', 'Code postal'], ['ville', 'Ville'], ['entreprise', 'Entreprise'], ['date', 'Date'], ['prix', 'Prix'], ['quantite', 'Quantité'], ['actif', 'Vrai / faux'], ['texte', 'Texte']];

/** Personnes fictives. E-mails en example.com et numéros réservés à la fiction par l'Arcep : aucun ne joint quelqu'un. */
export function mockRows(fields, n) {
  return Array.from({ length: Math.min(5000, Math.max(1, n | 0)) }, (_, i) => {
    const first = pick(FIRST), last = pick(LAST), city = pick(CITY);
    const all = {
      id: () => i + 1, uuid: () => crypto.randomUUID(), prenom: () => first, nom: () => last, email: () => slug(first) + '.' + slug(last) + (i + 1) + '@example.com',
      telephone: () => pick(['01 99 00', '02 61 91', '03 53 01', '04 65 71', '05 36 49', '06 39 98']) + ' ' + digits(2) + ' ' + digits(2), adresse: () => 1 + randomInt(120) + ' ' + pick(STREET), code_postal: () => city[0], ville: () => city[1], entreprise: () => last + ' ' + pick(['SARL', 'SAS', '& Fils', 'Conseil', 'Studio']),
      date: () => new Date(Date.now() - randomInt(730) * 864e5).toISOString().slice(0, 10), prix: () => (randomInt(49900) + 100) / 100, quantite: () => 1 + randomInt(50), actif: () => randomInt(2) === 1, texte: () => cap(Array.from({ length: 8 + randomInt(8) }, () => pick(LOREM)).join(' ')) + '.',
    };
    return Object.fromEntries(fields.filter((f) => all[f]).map((f) => [f, all[f]()]));
  });
}
export function toSql(rows, table = 'clients') {
  if (!rows.length) return '';
  const id = (s) => '"' + String(s).replace(/"/g, '""') + '"';
  const v = (x) => (x == null ? 'NULL' : typeof x === 'number' ? String(x) : typeof x === 'boolean' ? String(x).toUpperCase() : "'" + String(x).replace(/'/g, "''") + "'");
  const cols = Object.keys(rows[0]);
  return `INSERT INTO ${id(table)} (${cols.map(id).join(', ')}) VALUES\n` + rows.map((r) => '  (' + cols.map((c) => v(r[c])).join(', ') + ')').join(',\n') + ';';
}
