// Diagnostic d'une vidéo : format, protection, réponse du serveur, validité du lien. Puis explication et solutions légitimes.
// Ce module observe et nomme. Il ne demande aucune clé ni licence, et ne tente jamais de lever une protection.
import { isDash, isHls, isMaster, parseMaster, parseMedia, parseMpd } from './manifest.js';

// ---------- 1. Format ----------
const ascii = (b, o, n) => String.fromCharCode(...b.subarray(o, o + n));
const FORMATS = { hls: 'HLS (flux découpé, Apple)', dash: 'DASH (flux découpé, MPEG)', mp4: 'MP4', fmp4: 'MP4 fragmenté', webm: 'WebM', mkv: 'Matroska (MKV)', ts: 'MPEG-TS', aac: 'Son AAC', mp3: 'Son MP3', ogg: 'Ogg', flv: 'Flash Video', vtt: 'Sous-titres', html: 'Page web (pas une vidéo)', json: 'Données JSON (pas une vidéo)', empty: 'Réponse vide', unknown: 'Inconnu' };
export const formatName = (f) => FORMATS[f] || FORMATS.unknown;

/** Format réel d'après les premiers octets : l'extension et le type annoncé sont parfois faux. */
export function detectFormat(b) {
  if (!b || !b.length) return 'empty';
  const text = new TextDecoder().decode(b.subarray(0, 3000)).replace(/^﻿/, '').trimStart();
  if (isHls(text)) return 'hls';
  if (isDash(text)) return 'dash';
  if (/^WEBVTT/.test(text)) return 'vtt';
  const box = ascii(b, 4, 4);
  if (/^(styp|moof|sidx|emsg|prft)$/.test(box)) return 'fmp4';
  if (/^(ftyp|moov|mdat|free|skip|wide)$/.test(box)) return /mvex|moof/.test(latin(b)) ? 'fmp4' : 'mp4';
  if (b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return /webm/.test(ascii(b, 0, Math.min(b.length, 64))) ? 'webm' : 'mkv';
  if (b[0] === 0x47 && (b.length < 189 || b[188] === 0x47)) return 'ts';
  if (ascii(b, 0, 4) === 'OggS') return 'ogg';
  if (ascii(b, 0, 3) === 'FLV') return 'flv';
  if (b[0] === 0xff && (b[1] & 0xf6) === 0xf0) return 'aac';
  if (ascii(b, 0, 3) === 'ID3' || (b[0] === 0xff && (b[1] & 0xe0) === 0xe0)) return 'mp3';
  if (/^(<!doctype html|<html|<head|<body)/i.test(text)) return 'html';
  if (/^[[{]/.test(text)) return 'json';
  return 'unknown';
}
const latin = (b) => { let s = ''; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000)); return s; };

// ---------- 2 et 4. Chiffrement et systèmes de protection ----------
const SYSTEMS = {
  'edef8ba9-79d6-4ace-a3c8-27dcd51d21ed': 'Widevine (Google)', '9a04f079-9840-4286-ab92-e65be0885f95': 'PlayReady (Microsoft)', '94ce86fb-07ff-4f43-adb8-93d2fa968ca2': 'FairPlay (Apple)',
  '1077efec-c0b2-4d02-ace3-3c1e52e2fb4b': 'Clear Key (W3C)', 'e2719d58-a985-b3c9-781a-b030af78d30e': 'Clear Key (DASH-IF)', 'f239e769-efa3-4850-9c16-a903c6932efb': 'Primetime (Adobe)',
  '5e629af5-38da-4063-8977-97ffbd9902d4': 'Marlin', '9a27dd82-fde2-4725-8cbc-4234aa06ec09': 'Verimatrix', '3d5e6d35-9b9a-41e8-b843-dd3c6e72c42c': 'WisePlay (Huawei)',
};
const SCHEMES = { cenc: 'CENC (AES-CTR)', cens: 'CENS (AES-CTR, par motifs)', cbc1: 'CBC1 (AES-CBC)', cbcs: 'CBCS (AES-CBC, par motifs)' };
export const systemName = (id) => SYSTEMS[String(id).toLowerCase()] || '';

const blank = () => ({ level: 'none', systems: [], schemes: [], methods: [] });
const push = (l, v) => { if (v && !l.includes(v)) l.push(v); };
/** Réunit plusieurs constats. level : 'none' < 'aes' (flux chiffré simplement) < 'drm' (lecteur verrouillé). */
export function mergeProtection(...all) {
  const out = blank(), rank = ['none', 'aes', 'drm'];
  for (const p of all.filter(Boolean)) { if (rank.indexOf(p.level) > rank.indexOf(out.level)) out.level = p.level; for (const k of ['systems', 'schemes', 'methods']) p[k].forEach((v) => push(out[k], v)); }
  return out;
}

export function hlsProtection(text) {
  const p = blank();
  for (const m of String(text).matchAll(/^#EXT-X-(?:SESSION-)?KEY:(.*)$/gm)) {
    const get = (k) => (new RegExp('(?:^|,)' + k + '=("[^"]*"|[^,]*)').exec(m[1].trim()) || [])[1]?.replace(/^"|"$/g, '') || '';
    const method = get('METHOD').toUpperCase(), format = get('KEYFORMAT').toLowerCase();
    if (!method || method === 'NONE') continue;
    push(p.methods, method);
    const id = /urn:uuid:([0-9a-f-]{36})/.exec(format), name = /streamingkeydelivery/.test(format) || /^skd:/i.test(get('URI')) ? 'FairPlay (Apple)' : /playready/.test(format) ? 'PlayReady (Microsoft)' : /widevine/.test(format) ? 'Widevine (Google)' : id ? systemName(id[1]) || 'Système non répertorié' : '';
    if (name) { p.level = 'drm'; push(p.systems, name); } else if (/^SAMPLE-AES/.test(method) && format && format !== 'identity') p.level = 'drm';
    else if (p.level === 'none') p.level = 'aes';
  }
  return p;
}

export function dashProtection(text, Parser = globalThis.DOMParser) {
  const p = blank(), doc = new Parser().parseFromString(text, 'application/xml');
  for (const e of doc.getElementsByTagName('*')) {
    if (e.localName !== 'ContentProtection') continue;
    p.level = 'drm';
    const s = (e.getAttribute('schemeIdUri') || '').toLowerCase(), id = /urn:uuid:([0-9a-f-]{36})/.exec(s);
    if (id) push(p.systems, systemName(id[1]) || 'Système non répertorié');
    else if (/mp4protection/.test(s)) push(p.schemes, SCHEMES[(e.getAttribute('value') || '').toLowerCase()] || e.getAttribute('value'));
  }
  return p;
}

/** Marques de chiffrement dans le fichier lui-même (début d'un MP4 ou d'un WebM). */
export function fileProtection(b) {
  const p = blank(), s = latin(b);
  for (let i = s.indexOf('pssh'); i >= 4; i = s.indexOf('pssh', i + 4)) {
    const size = (b[i - 4] << 24) | (b[i - 3] << 16) | (b[i - 2] << 8) | b[i - 1];
    if (size < 32 || size > 1e6 || b[i + 4] > 1 || i + 24 > b.length) continue;
    const h = [...b.subarray(i + 8, i + 24)].map((x) => x.toString(16).padStart(2, '0')).join('');
    p.level = 'drm';
    push(p.systems, systemName(h.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5')) || 'Système non répertorié');
  }
  if (/enc[va]/.test(s) && /sinf/.test(s)) { p.level = 'drm'; const m = /schm[\s\S]{4}(cenc|cens|cbc1|cbcs)/.exec(s); if (m) push(p.schemes, SCHEMES[m[1]]); }
  // WebM : ContentEncryption (50 35) suivi de l'identifiant de clé (47 E2).
  if (/^\x1a\x45\xdf\xa3/.test(s) && /\x50\x35[\s\S]{1,40}\x47\xe2/.test(s)) { p.level = 'drm'; push(p.schemes, 'Chiffrement WebM (AES-CTR)'); }
  return p;
}

// ---------- 3. Réseau et validité du lien ----------
const NAMES = 'exp|expires?|expiry|expiration|expires_at|token_expires|deadline|validto|valid_to|endtime|e|ttl';
const plausible = (n) => n > 1.4e9 && n < 4.1e9;
/** Date limite écrite dans une adresse signée : { at (ms), expired } ou null. */
export function linkLife(url, now = Date.now()) {
  let u;
  try { u = new URL(url); } catch { return null; }
  const found = [], q = u.searchParams, add = (sec) => { if (plausible(sec)) found.push(sec * 1000); };
  let all = u.href;
  try { all = decodeURIComponent(all); } catch { /* adresse lue telle quelle */ }
  for (const m of all.matchAll(new RegExp(`[?&~/;,=](?:${NAMES})=(\\d{10})(\\d{3})?(?!\\d)`, 'gi'))) add(+m[1]);
  const d = /^(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)Z$/.exec(q.get('X-Amz-Date') || q.get('X-Goog-Date') || ''), life = +(q.get('X-Amz-Expires') || q.get('X-Goog-Expires') || 0);
  if (d && life) add(Date.UTC(d[1], d[2] - 1, d[3], d[4], d[5], d[6]) / 1000 + life);
  const json = (s) => { try { return JSON.parse(atob(s.replace(/-/g, '+').replace(/_/g, '/').replace(/~/g, '/'))); } catch { return null; } };
  const pol = q.get('Policy');
  if (pol) { let t = ''; try { t = atob(pol.replace(/-/g, '+').replace(/_/g, '=').replace(/~/g, '/')); } catch { /* illisible */ } const m = /DateLessThan[^\d]*(\d{10})/.exec(t); if (m) add(+m[1]); }
  for (const m of all.matchAll(/eyJ[\w-]+\.(eyJ[\w-]+)\./g)) { const j = json(m[1]); if (j && j.exp) add(+j.exp); }
  if (!found.length) return null;
  const at = Math.min(...found);
  return { at, expired: at <= now };
}
export const span = (ms) => { const m = Math.round(Math.abs(ms) / 60000); return m < 1 ? 'moins d\'une minute' : m < 90 ? m + ' min' : m < 2880 ? Math.round(m / 60) + ' h' : Math.round(m / 1440) + ' jours'; };

const STATUS = { 400: 'demande refusée', 401: 'connexion requise', 402: 'paiement requis', 403: 'accès refusé', 404: 'introuvable', 407: 'proxy à authentifier', 410: 'supprimée', 416: 'plage refusée', 429: 'trop de demandes', 451: 'bloquée pour raison légale', 500: 'erreur du serveur', 502: 'passerelle en panne', 503: 'serveur occupé', 504: 'serveur trop lent' };
export const statusText = (s) => (s ? `${s}${STATUS[s] ? ' : ' + STATUS[s] : ''}` : 'aucune réponse');

// ---------- 5. Explication ----------
const ASK = 'Demande le fichier à l\'auteur ou à l\'éditeur du site : beaucoup le fournissent sur demande.';
const APPS = {
  YouTube: ['YouTube Premium permet de garder les vidéos hors ligne dans l\'application.', 'Pour tes propres vidéos : YouTube Studio, puis « Télécharger ».'],
  Spotify: ['Spotify Premium permet l\'écoute hors connexion dans l\'application.'],
  'Apple TV': ['L\'application Apple TV propose le téléchargement des titres achetés ou inclus dans l\'abonnement.'],
};
const appOf = (s) => APPS[s] || [`Vérifie si l'application ${s} propose le visionnage hors connexion avec ton abonnement.`];
const RELOAD = 'Recharge la page de la vidéo, lance la lecture, puis relance la recherche.';

/**
 * Cause principale et solutions. f : { service, format, protection, pageLocked, live, probes: [{ what, status, error, retryAfter, life }] }.
 * Renvoie { code, blocked, title, why, todo: [texte] }.
 */
export function explain(f, now = Date.now()) {
  const r = (code, title, why, todo, blocked = true) => ({ code, blocked, title, why, todo });
  const p = f.protection || blank();
  if (f.service) return r('service', `${f.service} ne permet pas le téléchargement`, 'Ses conditions l\'interdisent, ou ses vidéos sont verrouillées. L\'outil ne les propose pas.', appOf(f.service));
  if (p.level === 'drm' || f.pageLocked) {
    const names = p.systems.filter((s) => !/non répertorié/.test(s));
    return r('drm', 'Vidéo protégée par un verrou numérique (DRM)', `${names.length ? 'Protection repérée : ' + names.join(', ') + '. ' : ''}La vidéo est chiffrée et seul un lecteur agréé peut demander l'autorisation de l'afficher. Les morceaux téléchargés seraient illisibles, et lever ce verrou est interdit par la loi dans de nombreux pays.`, ['Cherche un bouton « Télécharger » ou « Hors connexion » dans l\'application officielle du service.', 'Regarde si le titre se vend ou se loue ailleurs, en fichier ou en disque.', ASK]);
  }
  if (p.level === 'aes') return r('aes', 'Flux chiffré par le site', `Méthode repérée : ${p.methods.join(', ') || 'AES'}. Ce n'est pas un DRM complet, mais le site a choisi de chiffrer sa vidéo. L'outil respecte ce choix et ne la déchiffre pas.`, ['Cherche un bouton de téléchargement prévu par le site (cours en ligne, replay…).', ASK]);
  const soon = f.probes.map((x) => x.life).find((l) => l && !l.expired && l.at - now < 15 * 60000);
  const bad = f.probes.find((x) => x.failed || x.status >= 400 || x.error), life = (bad && bad.life) || null;
  if (bad) {
    const s = bad.status, on = ` (${bad.what})`;
    if (life && life.expired && [400, 401, 403, 404, 410].includes(s)) return r('expired', 'Le lien de la vidéo a expiré', `Ce lien n'était valable que pour un temps limité. Il a expiré il y a ${span(now - life.at)}.`, [RELOAD + ' Un lien neuf sera créé.', 'Lance le téléchargement tout de suite après : certains liens ne durent que quelques minutes.']);
    if (s === 401) return r('auth', 'Il faut être connecté', `Le serveur demande une connexion${on}.`, ['Connecte-toi au site dans cet onglet.', RELOAD]);
    if (s === 402) return r('paid', 'Accès payant', `Le serveur demande un paiement ou un abonnement${on}.`, ['Vérifie que ton abonnement donne accès à cette vidéo.', RELOAD]);
    if (s === 403) return r('forbidden', 'Le serveur refuse l\'accès', `La vidéo existe, mais le serveur ne veut pas la donner${on}. Causes habituelles : lien périmé ou réservé à ta session, vidéo non disponible dans ton pays, ou compte sans les droits.`, ['Vérifie que la vidéo se lit bien dans la page.', RELOAD, 'Si elle ne se lit pas non plus dans la page, vois avec le site : le blocage vient de lui.']);
    if (s === 404 || s === 410) return r('gone', 'La vidéo n\'est plus à cette adresse', s === 410 ? `Le site l'a supprimée${on}.` : `Elle a été déplacée ou supprimée${on}.`, [RELOAD, 'Si elle a disparu du site, contacte l\'auteur.']);
    if (s === 429) return r('busy', 'Trop de demandes en peu de temps', `Le site limite le nombre de demandes${on}.${bad.retryAfter ? ` Il demande d'attendre ${span(bad.retryAfter * 1000)}.` : ''}`, [bad.retryAfter ? `Réessaie dans ${span(bad.retryAfter * 1000)}.` : 'Attends quelques minutes, puis réessaie.', 'Ne lance qu\'un téléchargement à la fois sur ce site.']);
    if (s === 451) return r('legal', 'Vidéo bloquée pour une raison légale', `Le serveur l'indique lui-même${on}.`, ['Cherche un diffuseur officiel dans ton pays.']);
    if (s >= 500) return r('server', 'Le serveur est en panne ou surchargé', `Erreur ${s}${on}. Le problème vient du site, pas de toi.`, ['Réessaie dans quelques minutes.']);
    if (s) return r('http', 'Le serveur refuse la demande', `Réponse ${statusText(s)}${on}.`, [RELOAD]);
    return r('network', 'Aucune réponse du serveur', `${bad.error ? bad.error + ' ' : ''}Connexion coupée, adresse inexistante, ou demande bloquée par un pare-feu ou un bloqueur de publicité.`, ['Vérifie ta connexion et que la vidéo se lit dans la page.', 'Mets en pause ton bloqueur sur ce site, puis réessaie.']);
  }
  if (f.live) return r('live', 'C\'est un direct', 'Un direct n\'a pas de fin : il n\'y a pas encore de fichier complet à télécharger.', ['Enregistre l\'onglet avec Captures, onglet Vidéo.', 'Attends le replay, s\'il est prévu.']);
  if (['html', 'json', 'empty', 'vtt'].includes(f.format)) return r('notvideo', 'Cette adresse ne mène pas à une vidéo', `Le serveur a répondu : ${formatName(f.format).toLowerCase()}. C'est souvent une page de connexion ou d'erreur envoyée à la place de la vidéo.`, ['Vérifie que tu es connecté au site.', RELOAD]);
  if (['unknown', 'flv', 'mkv'].includes(f.format)) return r('format', 'Format peu courant', `Format repéré : ${formatName(f.format)}. Le fichier peut être téléchargé, mais ne se lira pas partout.`, ['Ouvre-le avec VLC.'], false);
  return r('ok', 'Rien ne bloque le téléchargement', 'Le serveur répond, le format est connu et aucune protection n\'a été repérée.', soon ? [`Le lien expire dans ${span(soon.at - now)} : télécharge sans attendre.`] : [], false);
}

// ---------- Examen complet ----------
/**
 * Interroge l'adresse, puis la première qualité et le premier morceau d'un flux. net.sample(url, n) -> { bytes, type, status, via }.
 * Ne lit que le début de chaque fichier. Les clés annoncées par un flux ne sont jamais demandées.
 */
export async function diagnose(item, net, { service = '', pageLocked = false, Parser = globalThis.DOMParser, now = Date.now() } = {}) {
  const f = { url: item.url, service, pageLocked, format: '', type: '', live: false, duration: item.duration || 0, protection: blank(), probes: [] };
  const done = () => ({ ...f, verdict: explain(f, now), at: now });
  if (service) return done();
  const probe = async (what, url, n = 65536) => {
    const p = { what, url, status: 0, type: '', error: '', retryAfter: 0, life: linkLife(url, now), via: '', ms: 0 }, t0 = Date.now();
    f.probes.push(p);
    try { const r = await net.sample(url, n); Object.assign(p, { status: r.status || 200, type: r.type, via: r.via || '' }); return r.bytes; } catch (e) { Object.assign(p, { failed: true, status: e.status || 0, error: e.status ? '' : e.message, retryAfter: e.retryAfter || 0 }); return null; } finally { p.ms = Date.now() - t0; }
  };
  const b = await probe('adresse principale', item.url, 2e6);
  if (!b) return done();
  f.format = detectFormat(b);
  f.type = f.probes[0].type;
  const text = () => new TextDecoder().decode(b);
  let seg = null;
  try {
    if (f.format === 'hls') {
      let t = text(), base = item.url;
      f.protection = hlsProtection(t);
      if (isMaster(t)) {
        const m = parseMaster(t, base), v = m.videos[0] || m.audios[0];
        if (!v) { f.format = 'empty'; return done(); }
        const x = await probe('liste d\'une qualité', v.url, 2e6);
        if (!x) return done();
        t = new TextDecoder().decode(x);
        base = v.url;
        f.protection = mergeProtection(f.protection, hlsProtection(t));
      }
      const m = parseMedia(t, base);
      f.live = m.live; f.duration = m.duration; seg = m.segments[0];
    } else if (f.format === 'dash') {
      f.protection = dashProtection(text(), Parser);
      const m = parseMpd(text(), item.url, Parser), v = m.videos[0] || m.audios[0];
      f.live = m.live; f.duration = m.duration; seg = v && v.segments[0];
    } else f.protection = fileProtection(b);
  } catch (e) { f.probes.push({ what: 'lecture de la liste', url: item.url, status: 0, error: e.message, life: null, retryAfter: 0, via: '', ms: 0 }); return done(); }
  // Liste valide mais sans aucun morceau.
  if (!seg && !f.live && ['hls', 'dash'].includes(f.format)) f.format = 'empty';
  if (seg) {
    if (seg.init) { const i = await probe('réglages de la vidéo', seg.init.url); if (i) f.protection = mergeProtection(f.protection, fileProtection(i)); }
    const s = await probe('premier morceau', seg.url);
    if (s) { f.piece = detectFormat(s); f.protection = mergeProtection(f.protection, /^f?mp4$|webm/.test(f.piece) ? fileProtection(s) : null); }
  }
  return done();
}

/** Adresse sans ses paramètres : ils contiennent souvent un jeton personnel. */
export const safeUrl = (url) => { try { const u = new URL(url); return u.origin + u.pathname.split('/').map((s) => (/[=~]|^[\w-]{40,}$|^eyJ/.test(s) ? '…' : s)).join('/') + (u.search ? '?…' : ''); } catch { return ''; } };
export function facts(d, now = d.at) {
  const p = d.protection, life = d.probes.map((x) => x.life).find(Boolean), lvl = { none: d.pageLocked ? 'Verrou détecté dans le lecteur' : 'Aucune repérée', aes: 'Chiffrement simple', drm: 'DRM' }[p.level];
  return [
    d.format ? ['Format', formatName(d.format) + (d.piece ? ' · morceaux : ' + formatName(d.piece) : '')] : null,
    ['Protection', d.format || d.pageLocked ? lvl : 'Non vérifiée'],
    p.systems.length ? ['Système', p.systems.join(', ')] : null,
    p.methods.length || p.schemes.length ? ['Chiffrement', [...p.methods, ...p.schemes].join(', ')] : null,
    life ? ['Validité du lien', life.expired ? `expiré depuis ${span(now - life.at)}` : `encore ${span(life.at - now)}`] : null,
    ...d.probes.map((x) => ['Serveur, ' + x.what, (x.status ? (x.status < 400 ? 'répond (' + x.status + ')' : statusText(x.status)) : x.error || 'aucune réponse') + (x.via === 'page' ? ' · lu par la page' : '')]),
  ].filter(Boolean);
}
export function toText(d) {
  const v = d.verdict;
  return [`Diagnostic vidéo, ${new Date(d.at).toLocaleString('fr-FR')}`, safeUrl(d.url), '', v.title, v.why, ...(v.todo.length ? ['', 'Que faire :', ...v.todo.map((t) => '- ' + t)] : []), '', ...facts(d).map(([k, x]) => `${k} : ${x}`)].filter((l, i) => l || i > 1).join('\n');
}
