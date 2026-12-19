import { french as uiFrench, trUi } from '../../../core/locale.js';
// Diagnosis of a video: format, protection, server response, link validity. Then explanation and legitimate solutions.
// This module observes and names. It requests no key or license, and never tries to lift a protection.
import { isDash, isHls, isMaster, parseMaster, parseMedia, parseMpd } from './manifest.js';

// ---------- 1. Format ----------
const ascii = (b, o, n) => String.fromCharCode(...b.subarray(o, o + n));
const FORMATS = { hls: trUi('HLS (segmented stream, Apple)', "HLS (flux découpé, Apple)"), dash: trUi('DASH (segmented stream, MPEG)', "DASH (flux découpé, MPEG)"), mp4: 'MP4', fmp4: trUi('Fragmented MP4', "MP4 fragmenté"), webm: 'WebM', mkv: 'Matroska (MKV)', ts: 'MPEG-TS', aac: trUi('AAC audio', "Son AAC"), mp3: trUi('MP3 audio', "Son MP3"), ogg: 'Ogg', flv: 'Flash Video', vtt: trUi('Subtitles', "Sous-titres"), html: trUi('Web page (not a video)', "Page web (pas une vidéo)"), json: trUi('JSON data (not a video)', "Données JSON (pas une vidéo)"), empty: trUi('Empty response', "Réponse vide"), unknown: trUi('Unknown', "Inconnu") };
export const formatName = (f) => FORMATS[f] || FORMATS.unknown;

/** Real format from the first bytes: the extension and the announced type are sometimes wrong. */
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

// ---------- 2 and 4. Encryption and protection systems ----------
const SYSTEMS = {
  'edef8ba9-79d6-4ace-a3c8-27dcd51d21ed': 'Widevine (Google)', '9a04f079-9840-4286-ab92-e65be0885f95': 'PlayReady (Microsoft)', '94ce86fb-07ff-4f43-adb8-93d2fa968ca2': 'FairPlay (Apple)',
  '1077efec-c0b2-4d02-ace3-3c1e52e2fb4b': 'Clear Key (W3C)', 'e2719d58-a985-b3c9-781a-b030af78d30e': 'Clear Key (DASH-IF)', 'f239e769-efa3-4850-9c16-a903c6932efb': 'Primetime (Adobe)',
  '5e629af5-38da-4063-8977-97ffbd9902d4': 'Marlin', '9a27dd82-fde2-4725-8cbc-4234aa06ec09': 'Verimatrix', '3d5e6d35-9b9a-41e8-b843-dd3c6e72c42c': 'WisePlay (Huawei)',
};
const SCHEMES = { cenc: 'CENC (AES-CTR)', cens: trUi('CENS (AES-CTR, pattern)', "CENS (AES-CTR, par motifs)"), cbc1: 'CBC1 (AES-CBC)', cbcs: trUi('CBCS (AES-CBC, pattern)', "CBCS (AES-CBC, par motifs)") };
export const systemName = (id) => SYSTEMS[String(id).toLowerCase()] || '';

const blank = () => ({ level: 'none', systems: [], schemes: [], methods: [] });
const push = (l, v) => { if (v && !l.includes(v)) l.push(v); };
/** Joins several findings. level: 'none' < 'aes' (simply encrypted stream) < 'drm' (locked player). */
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
    const id = /urn:uuid:([0-9a-f-]{36})/.exec(format), name = /streamingkeydelivery/.test(format) || /^skd:/i.test(get('URI')) ? 'FairPlay (Apple)' : /playready/.test(format) ? 'PlayReady (Microsoft)' : /widevine/.test(format) ? 'Widevine (Google)' : id ? systemName(id[1]) || trUi('Unlisted system', "Système non répertorié") : '';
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
    if (id) push(p.systems, systemName(id[1]) || trUi('Unlisted system', "Système non répertorié"));
    else if (/mp4protection/.test(s)) push(p.schemes, SCHEMES[(e.getAttribute('value') || '').toLowerCase()] || e.getAttribute('value'));
  }
  return p;
}

/** Encryption marks in the file itself (start of an MP4 or a WebM). */
export function fileProtection(b) {
  const p = blank(), s = latin(b);
  for (let i = s.indexOf('pssh'); i >= 4; i = s.indexOf('pssh', i + 4)) {
    const size = (b[i - 4] << 24) | (b[i - 3] << 16) | (b[i - 2] << 8) | b[i - 1];
    if (size < 32 || size > 1e6 || b[i + 4] > 1 || i + 24 > b.length) continue;
    const h = [...b.subarray(i + 8, i + 24)].map((x) => x.toString(16).padStart(2, '0')).join('');
    p.level = 'drm';
    push(p.systems, systemName(h.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5')) || trUi('Unlisted system', "Système non répertorié"));
  }
  if (/enc[va]/.test(s) && /sinf/.test(s)) { p.level = 'drm'; const m = /schm[\s\S]{4}(cenc|cens|cbc1|cbcs)/.exec(s); if (m) push(p.schemes, SCHEMES[m[1]]); }
  // WebM: ContentEncryption (50 35) followed by the key identifier (47 E2).
  if (/^\x1a\x45\xdf\xa3/.test(s) && /\x50\x35[\s\S]{1,40}\x47\xe2/.test(s)) { p.level = 'drm'; push(p.schemes, trUi('WebM encryption (AES-CTR)', "Chiffrement WebM (AES-CTR)")); }
  return p;
}

// ---------- 3. Network and link validity ----------
const NAMES = 'exp|expires?|expiry|expiration|expires_at|token_expires|deadline|validto|valid_to|endtime|e|ttl';
const plausible = (n) => n > 1.4e9 && n < 4.1e9;
/** Deadline written in a signed address: { at (ms), expired } or null. */
export function linkLife(url, now = Date.now()) {
  let u;
  try { u = new URL(url); } catch { return null; }
  const found = [], q = u.searchParams, add = (sec) => { if (plausible(sec)) found.push(sec * 1000); };
  let all = u.href;
  try { all = decodeURIComponent(all); } catch { /* address read as is */ }
  for (const m of all.matchAll(new RegExp(`[?&~/;,=](?:${NAMES})=(\\d{10})(\\d{3})?(?!\\d)`, 'gi'))) add(+m[1]);
  const d = /^(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)Z$/.exec(q.get('X-Amz-Date') || q.get('X-Goog-Date') || ''), life = +(q.get('X-Amz-Expires') || q.get('X-Goog-Expires') || 0);
  if (d && life) add(Date.UTC(d[1], d[2] - 1, d[3], d[4], d[5], d[6]) / 1000 + life);
  const json = (s) => { try { return JSON.parse(atob(s.replace(/-/g, '+').replace(/_/g, '/').replace(/~/g, '/'))); } catch { return null; } };
  const pol = q.get('Policy');
  if (pol) { let t = ''; try { t = atob(pol.replace(/-/g, '+').replace(/_/g, '=').replace(/~/g, '/')); } catch { /* unreadable */ } const m = /DateLessThan[^\d]*(\d{10})/.exec(t); if (m) add(+m[1]); }
  for (const m of all.matchAll(/eyJ[\w-]+\.(eyJ[\w-]+)\./g)) { const j = json(m[1]); if (j && j.exp) add(+j.exp); }
  if (!found.length) return null;
  const at = Math.min(...found);
  return { at, expired: at <= now };
}
export const span = (ms) => { const m = Math.round(Math.abs(ms) / 60000); return m < 1 ? trUi('less than a minute', "moins d'une minute") : m < 90 ? m + ' min' : m < 2880 ? Math.round(m / 60) + ' h' : Math.round(m / 1440) + trUi(' days', " jours"); };

const STATUS = { 400: trUi('request refused', "demande refusée"), 401: trUi('login required', "connexion requise"), 402: trUi('payment required', "paiement requis"), 403: trUi('access refused', "accès refusé"), 404: trUi('not found', "introuvable"), 407: trUi('proxy authentication required', "proxy à authentifier"), 410: trUi('deleted', "supprimée"), 416: trUi('range refused', "plage refusée"), 429: trUi('too many requests', "trop de demandes"), 451: trUi('blocked for legal reasons', "bloquée pour raison légale"), 500: trUi('server error', "erreur du serveur"), 502: trUi('gateway down', "passerelle en panne"), 503: trUi('server busy', "serveur occupé"), 504: trUi('server too slow', "serveur trop lent") };
export const statusText = (s) => (s ? `${s}${STATUS[s] ? trUi(': ', " : ") + STATUS[s] : ''}` : trUi('no response', "aucune réponse"));

// ---------- 5. Explanation ----------
const ASK = trUi('Ask the author or publisher of the site for the file: many provide it on request.', "Demande le fichier à l'auteur ou à l'éditeur du site : beaucoup le fournissent sur demande.");
const APPS = {
  YouTube: [trUi('YouTube Premium lets you keep videos offline in the app.', "YouTube Premium permet de garder les vidéos hors ligne dans l'application."), trUi('For your own videos: YouTube Studio, then "Download".', "Pour tes propres vidéos : YouTube Studio, puis « Télécharger ».")],
  Spotify: [trUi('Spotify Premium allows offline listening in the app.', "Spotify Premium permet l'écoute hors connexion dans l'application.")],
  'Apple TV': [trUi('The Apple TV app offers downloads of titles you bought or that your subscription includes.', "L'application Apple TV propose le téléchargement des titres achetés ou inclus dans l'abonnement.")],
};
const appOf = (s) => APPS[s] || [(uiFrench ? `Vérifie si l'application ${s} propose le visionnage hors connexion avec ton abonnement.` : `Check whether the ${s} app offers offline viewing with your subscription.`)];
const RELOAD = trUi('Reload the video\'s page, start playback, then search again.', "Recharge la page de la vidéo, lance la lecture, puis relance la recherche.");

/**
 * Main cause and solutions. f: { service, format, protection, pageLocked, live, probes: [{ what, status, error, retryAfter, life }] }.
 * Returns { code, blocked, title, why, todo: [text] }.
 */
export function explain(f, now = Date.now()) {
  const r = (code, title, why, todo, blocked = true) => ({ code, blocked, title, why, todo });
  const p = f.protection || blank();
  if (f.service) return r('service', (uiFrench ? `${f.service} ne permet pas le téléchargement` : `${f.service} does not allow downloads`), trUi('Its terms forbid it, or its videos are locked. The tool does not offer them.', "Ses conditions l'interdisent, ou ses vidéos sont verrouillées. L'outil ne les propose pas."), appOf(f.service));
  if (p.level === 'drm' || f.pageLocked) {
    const names = p.systems.filter((s) => !/Unlisted/.test(s));
    return r('drm', trUi('Video protected by a digital lock (DRM)', "Vidéo protégée par un verrou numérique (DRM)"), `${names.length ? trUi('Protection found: ', "Protection repérée : ") + names.join(', ') + '. ' : ''}The video is encrypted and only an approved player can ask for permission to show it. The downloaded segments would be unreadable, and removing this lock is illegal in many countries.`, [trUi('Look for a "Download" or "Offline" button in the service\'s official app.', "Cherche un bouton « Télécharger » ou « Hors connexion » dans l'application officielle du service."), trUi('See whether the title is sold or rented elsewhere, as a file or on disc.', "Regarde si le titre se vend ou se loue ailleurs, en fichier ou en disque."), ASK]);
  }
  if (p.level === 'aes') return r('aes', trUi('Stream encrypted by the site', "Flux chiffré par le site"), (uiFrench ? `Méthode repérée : ${p.methods.join(', ') || 'AES'}. Ce n'est pas un DRM complet, mais le site a choisi de chiffrer sa vidéo. L'outil respecte ce choix et ne la déchiffre pas.` : `Method found: ${p.methods.join(', ') || 'AES'}. This is not full DRM, but the site chose to encrypt its video. The tool respects that choice and does not decrypt it.`), [trUi('Look for a download button provided by the site (online course, replay…).', "Cherche un bouton de téléchargement prévu par le site (cours en ligne, replay…)."), ASK]);
  const soon = f.probes.map((x) => x.life).find((l) => l && !l.expired && l.at - now < 15 * 60000);
  const bad = f.probes.find((x) => x.failed || x.status >= 400 || x.error), life = (bad && bad.life) || null;
  if (bad) {
    const s = bad.status, on = ` (${bad.what})`;
    if (life && life.expired && [400, 401, 403, 404, 410].includes(s)) return r('expired', trUi('The video link has expired', "Le lien de la vidéo a expiré"), (uiFrench ? `Ce lien n'était valable que pour un temps limité. Il a expiré il y a ${span(now - life.at)}.` : `This link was only valid for a limited time. It expired ${span(now - life.at)} ago.`), [RELOAD + trUi(' A fresh link will be created.', " Un lien neuf sera créé."), trUi('Start the download right after: some links only last a few minutes.', "Lance le téléchargement tout de suite après : certains liens ne durent que quelques minutes.")]);
    if (s === 401) return r('auth', trUi('You need to be logged in', "Il faut être connecté"), (uiFrench ? `Le serveur demande une connexion${on}.` : `The server asks for a login${on}.`), [trUi('Log in to the site in this tab.', "Connecte-toi au site dans cet onglet."), RELOAD]);
    if (s === 402) return r('paid', trUi('Paid access', "Accès payant"), (uiFrench ? `Le serveur demande un paiement ou un abonnement${on}.` : `The server asks for a payment or a subscription${on}.`), [trUi('Check that your subscription includes this video.', "Vérifie que ton abonnement donne accès à cette vidéo."), RELOAD]);
    if (s === 403) return r('forbidden', trUi('The server refuses access', "Le serveur refuse l'accès"), (uiFrench ? `La vidéo existe, mais le serveur ne veut pas la donner${on}. Causes habituelles : lien périmé ou réservé à ta session, vidéo non disponible dans ton pays, ou compte sans les droits.` : `The video exists, but the server will not serve it${on}. Usual causes: a link that expired or is tied to your session, a video not available in your country, or an account without the rights.`), [trUi('Check that the video plays on the page.', "Vérifie que la vidéo se lit bien dans la page."), RELOAD, trUi('If it does not play on the page either, contact the site: the block comes from them.', "Si elle ne se lit pas non plus dans la page, vois avec le site : le blocage vient de lui.")]);
    if (s === 404 || s === 410) return r('gone', trUi('The video is no longer at this address', "La vidéo n'est plus à cette adresse"), s === 410 ? (uiFrench ? `Le site l'a supprimée${on}.` : `The site deleted it${on}.`) : (uiFrench ? `Elle a été déplacée ou supprimée${on}.` : `It was moved or deleted${on}.`), [RELOAD, trUi('If it has disappeared from the site, contact the author.', "Si elle a disparu du site, contacte l'auteur.")]);
    if (s === 429) return r('busy', trUi('Too many requests in a short time', "Trop de demandes en peu de temps"), (uiFrench ? `Le site limite le nombre de demandes${on}.${bad.retryAfter ? ` It asks to wait ${span(bad.retryAfter * 1000)}.` : ''}` : `The site limits the number of requests${on}.${bad.retryAfter ? ` It asks to wait ${span(bad.retryAfter * 1000)}.` : ''}`), [bad.retryAfter ? (uiFrench ? `Réessaie dans ${span(bad.retryAfter * 1000)}.` : `Try again in ${span(bad.retryAfter * 1000)}.`) : trUi('Wait a few minutes, then try again.', "Attends quelques minutes, puis réessaie."), trUi('Run only one download at a time on this site.', "Ne lance qu'un téléchargement à la fois sur ce site.")]);
    if (s === 451) return r('legal', trUi('Video blocked for a legal reason', "Vidéo bloquée pour une raison légale"), (uiFrench ? `Le serveur l'indique lui-même${on}.` : `The server says so itself${on}.`), [trUi('Look for an official broadcaster in your country.', "Cherche un diffuseur officiel dans ton pays.")]);
    if (s >= 500) return r('server', trUi('The server is down or overloaded', "Le serveur est en panne ou surchargé"), (uiFrench ? `Erreur ${s}${on}. Le problème vient du site, pas de toi.` : `Error ${s}${on}. The problem comes from the site, not from you.`), [trUi('Try again in a few minutes.', "Réessaie dans quelques minutes.")]);
    if (s) return r('http', trUi('The server refuses the request', "Le serveur refuse la demande"), (uiFrench ? `Réponse ${statusText(s)}${on}.` : `Response ${statusText(s)}${on}.`), [RELOAD]);
    return r('network', trUi('No response from the server', "Aucune réponse du serveur"), (uiFrench ? `${bad.error ? bad.error + ' ' : ''}Connexion coupée, adresse inexistante, ou demande bloquée par un pare-feu ou un bloqueur de publicité.` : `${bad.error ? bad.error + ' ' : ''}Connection lost, address that does not exist, or request blocked by a firewall or an ad blocker.`), [trUi('Check your connection and that the video plays on the page.', "Vérifie ta connexion et que la vidéo se lit dans la page."), trUi('Pause your blocker on this site, then try again.', "Mets en pause ton bloqueur sur ce site, puis réessaie.")]);
  }
  if (f.live) return r('live', trUi('This is a live stream', "C'est un direct"), trUi('A live stream has no end: there is no complete file to download yet.', "Un direct n'a pas de fin : il n'y a pas encore de fichier complet à télécharger."), [trUi('Record the tab with Capture, Video tab.', "Enregistre l'onglet avec Captures, onglet Vidéo."), trUi('Wait for the replay, if there is one.', "Attends le replay, s'il est prévu.")]);
  if (['html', 'json', 'empty', 'vtt'].includes(f.format)) return r('notvideo', trUi('This address does not lead to a video', "Cette adresse ne mène pas à une vidéo"), (uiFrench ? `Le serveur a répondu : ${formatName(f.format).toLowerCase()}. C'est souvent une page de connexion ou d'erreur envoyée à la place de la vidéo.` : `The server replied: ${formatName(f.format).toLowerCase()}. It is often a login or error page sent instead of the video.`), [trUi('Check that you are logged in to the site.', "Vérifie que tu es connecté au site."), RELOAD]);
  if (['unknown', 'flv', 'mkv'].includes(f.format)) return r('format', trUi('Uncommon format', "Format peu courant"), (uiFrench ? `Format repéré : ${formatName(f.format)}. Le fichier peut être téléchargé, mais ne se lira pas partout.` : `Format found: ${formatName(f.format)}. The file can be downloaded, but will not play everywhere.`), [trUi('Open it with VLC.', "Ouvre-le avec VLC.")], false);
  return r('ok', trUi('Nothing is blocking the download', "Rien ne bloque le téléchargement"), trUi('The server responds, the format is known and no protection was found.', "Le serveur répond, le format est connu et aucune protection n'a été repérée."), soon ? [(uiFrench ? `Le lien expire dans ${span(soon.at - now)} : télécharge sans attendre.` : `The link expires in ${span(soon.at - now)}: download without delay.`)] : [], false);
}

// ---------- Full examination ----------
/**
 * Queries the address, then the first quality and the first segment of a stream. net.sample(url, n) -> { bytes, type, status, via }.
 * Reads only the start of each file. Keys announced by a stream are never requested.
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
  const b = await probe(trUi('main address', "adresse principale"), item.url, 2e6);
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
        const x = await probe(trUi('playlist of one quality', "liste d'une qualité"), v.url, 2e6);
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
  } catch (e) { f.probes.push({ what: trUi('reading the playlist', "lecture de la liste"), url: item.url, status: 0, error: e.message, life: null, retryAfter: 0, via: '', ms: 0 }); return done(); }
  // Valid list but without any segment.
  if (!seg && !f.live && ['hls', 'dash'].includes(f.format)) f.format = 'empty';
  if (seg) {
    if (seg.init) { const i = await probe(trUi('video settings', "réglages de la vidéo"), seg.init.url); if (i) f.protection = mergeProtection(f.protection, fileProtection(i)); }
    const s = await probe(trUi('first segment', "premier morceau"), seg.url);
    if (s) { f.piece = detectFormat(s); f.protection = mergeProtection(f.protection, /^f?mp4$|webm/.test(f.piece) ? fileProtection(s) : null); }
  }
  return done();
}

/** Address without its parameters: they often contain a personal token. */
export const safeUrl = (url) => { try { const u = new URL(url); return u.origin + u.pathname.split('/').map((s) => (/[=~]|^[\w-]{40,}$|^eyJ/.test(s) ? '…' : s)).join('/') + (u.search ? '?…' : ''); } catch { return ''; } };
export function facts(d, now = d.at) {
  const p = d.protection, life = d.probes.map((x) => x.life).find(Boolean), lvl = { none: d.pageLocked ? trUi('Lock detected in the player', "Verrou détecté dans le lecteur") : trUi('None found', "Aucune repérée"), aes: trUi('Simple encryption', "Chiffrement simple"), drm: 'DRM' }[p.level];
  return [
    d.format ? ['Format', formatName(d.format) + (d.piece ? trUi(' · segments: ', " · morceaux : ") + formatName(d.piece) : '')] : null,
    ['Protection', d.format || d.pageLocked ? lvl : trUi('Not checked', "Non vérifiée")],
    p.systems.length ? [trUi('System', "Système"), p.systems.join(', ')] : null,
    p.methods.length || p.schemes.length ? [trUi('Encryption', "Chiffrement"), [...p.methods, ...p.schemes].join(', ')] : null,
    life ? ['Link validity', life.expired ? `expired ${span(now - life.at)} ago` : `${span(life.at - now)} left`] : null,
    ...d.probes.map((x) => ['Server, ' + x.what, (x.status ? (x.status < 400 ? 'responds (' + x.status + ')' : statusText(x.status)) : x.error || trUi('no response', "aucune réponse")) + (x.via === 'page' ? trUi(' · read by the page', " · lu par la page") : '')]),
  ].filter(Boolean);
}
export function toText(d) {
  const v = d.verdict;
  return [`Video diagnosis, ${new Date(d.at).toLocaleString(trUi('en-GB', "fr-FR"))}`, safeUrl(d.url), '', v.title, v.why, ...(v.todo.length ? ['', trUi('What to do:', "Que faire :"), ...v.todo.map((t) => '- ' + t)] : []), '', ...facts(d).map(([k, x]) => (uiFrench ? `${k} : ${x}` : `${k}: ${x}`))].filter((l, i) => l || i > 1).join('\n');
}
