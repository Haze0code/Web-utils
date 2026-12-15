// Repérage des vidéos : lecture de la page et de ses cadres, puis tri. collectVideos est injectée (fonction autonome).
import { isDash, isHls, isMaster, languages, parseMaster, parseMedia, parseMpd, qualities } from './manifest.js';

/** Vidéos d'un cadre : éléments, adresses vues par le navigateur, adresses écrites dans le code, sous-titres. */
export function collectVideos() {
  const abs = (u) => { try { return u ? new URL(u, location.href).href : ''; } catch { return ''; } };
  const found = new Map();
  const put = (url, how, extra = {}) => {
    const u = abs(url);
    if (!/^https?:/.test(u)) return;
    const k = found.get(u);
    if (k) Object.assign(k, Object.fromEntries(Object.entries(extra).filter(([, v]) => v)));
    else found.set(u, { url: u, how, ...extra });
  };
  const players = [], subs = [];
  const roots = [document];
  for (let i = 0; i < roots.length; i++) for (const e of roots[i].querySelectorAll('*')) {
    if (e.shadowRoot) roots.push(e.shadowRoot);
    if (e.tagName !== 'VIDEO') continue;
    const d = isFinite(e.duration) ? e.duration : 0, src = e.currentSrc || e.src || '';
    const p = { poster: abs(e.poster || '') || '', duration: d, width: e.videoWidth, height: e.videoHeight, locked: !!e.mediaKeys, stream: /^blob:/.test(src), area: e.clientWidth * e.clientHeight, live: e.duration === Infinity };
    players.push(p);
    if (src && !p.stream) put(src, 'lecteur', { duration: d, height: e.videoHeight, poster: p.poster });
    for (const s of e.querySelectorAll('source')) put(s.src, 'lecteur', { type: s.type, height: +(s.getAttribute('size') || s.getAttribute('res') || '').replace(/\D/g, '') || 0, poster: p.poster, duration: d });
    for (const t of e.querySelectorAll('track[src]')) subs.push({ url: abs(t.src), lang: t.srclang || '', label: t.label || t.srclang || 'Sous-titres' });
  }
  const VID = /\.(m3u8|mpd|mp4|m4v|webm|mov|ogv)(?=$|[?#])/i;
  for (const e of performance.getEntriesByType('resource')) { let p; try { p = new URL(e.name).pathname; } catch { continue; } if (VID.test(p)) put(e.name, 'réseau'); }
  for (const m of document.querySelectorAll('meta[property^="og:video"],meta[name="twitter:player:stream"]')) if (VID.test(m.content || '')) put(m.content, 'page');
  for (const a of document.querySelectorAll('a[href]')) { let p; try { p = new URL(a.href).pathname; } catch { continue; } if (VID.test(p)) put(a.href, 'lien', { label: (a.textContent || '').trim().slice(0, 100) }); }
  // Adresses écrites dans les scripts de la page (configuration du lecteur, JSON-LD).
  const html = [...document.scripts].filter((s) => !s.src).map((s) => s.textContent).join('\n').slice(0, 6e6).replace(/\\u002[fF]/g, '/').replace(/\\\//g, '/').replace(/\\u0026/g, '&').replace(/&amp;/g, '&');
  for (const m of html.matchAll(/https?:\/\/[^\s"'<>\\`]+?\.(?:m3u8|mpd|mp4|webm)(?:\?[^\s"'<>\\`]*)?(?=["'\s<>\\`])/gi)) put(m[0], 'code');
  const meta = (s) => (document.querySelector(s) || {}).content || '';
  const ses = navigator.mediaSession && navigator.mediaSession.metadata;
  return { page: location.href, title: meta('meta[property="og:title"]') || (ses && ses.title) || document.title, poster: abs(meta('meta[property="og:image"]')), players, subs, items: [...found.values()].slice(0, 300) };
}

/** Services dont les conditions interdisent le téléchargement, ou qui verrouillent leurs vidéos. */
const CLOSED = [[/(^|\.)(youtube\.com|youtube-nocookie\.com|youtu\.be|googlevideo\.com)$/, 'YouTube'], [/(^|\.)(netflix\.com|nflxvideo\.net)$/, 'Netflix'], [/(^|\.)(primevideo\.com|aiv-cdn\.net)$/, 'Prime Video'], [/(^|\.)(disneyplus\.com|dssott\.com)$/, 'Disney+'], [/(^|\.)(max\.com|hbomax\.com)$/, 'Max'], [/(^|\.)(canalplus\.com|canal-plus\.com)$/, 'Canal+'], [/(^|\.)spotify\.com$/, 'Spotify'], [/(^|\.)(crunchyroll\.com)$/, 'Crunchyroll'], [/(^|\.)(hulu\.com)$/, 'Hulu'], [/^tv\.apple\.com$/, 'Apple TV']];
export const closedService = (url) => { try { const h = new URL(url).hostname; const c = CLOSED.find(([r]) => r.test(h)); return c ? c[1] : ''; } catch { return ''; } };

export const kindOf = (url) => { const p = (() => { try { return new URL(url).pathname.toLowerCase(); } catch { return ''; } })(); return /\.m3u8$/.test(p) ? 'hls' : /\.mpd$/.test(p) ? 'dash' : 'file'; };
/** Morceau d'un flux (init, segment numéroté), à ne pas présenter comme une vidéo. */
const PIECE = /(^|[/_.-])(init|seg(ment)?|frag(ment)?|chunk|part)[/_.-]?\d*|[_-]\d{3,}\.(mp4|m4v)$|\/range\//i;

/** Réunit les cadres : liste sans doublon, flux d'abord. frames : [{ frameId, data }]. */
export function sortFound(frames) {
  const out = new Map();
  for (const { frameId, data } of frames) for (const it of data ? data.items : []) {
    if (closedService(it.url)) continue;
    const k = it.url.split('#')[0], kind = kindOf(it.url);
    const old = out.get(k);
    if (old) { for (const [a, b] of Object.entries(it)) old[a] ||= b; continue; }
    const big = [...data.players].sort((a, b) => b.area - a.area)[0] || {};
    out.set(k, { ...it, url: k, kind, frameId, title: it.label || data.title, poster: it.poster || big.poster || data.poster, duration: it.duration || 0, referer: data.page });
  }
  const all = [...out.values()], streams = all.filter((x) => x.kind !== 'file');
  return [...streams, ...all.filter((x) => x.kind === 'file' && !(streams.length && x.how === 'réseau' && PIECE.test(new URL(x.url).pathname)))];
}

/**
 * Ouvre un flux ou interroge un fichier. net : { text(url), head(url) }.
 * Renvoie l'élément complété : { qualities, langs, duration, live, locked, size, master, children }.
 */
export async function inspect(item, net, Parser = globalThis.DOMParser) {
  if (item.kind === 'file') {
    const h = await net.head(item.url);
    if (h.type && !/^(video|audio)\/|octet-stream|mp4/i.test(h.type)) throw new Error('Cette adresse ne mène pas à une vidéo (' + h.type.split(';')[0] + ').');
    if (/mpegurl/i.test(h.type)) return inspect({ ...item, kind: 'hls' }, net, Parser);
    return { ...item, size: h.size, mime: h.type, direct: h.direct };
  }
  const t = await net.text(item.url);
  if (isDash(t)) { const m = parseMpd(t, item.url, Parser); return { ...item, kind: 'dash', duration: m.duration, live: m.live, locked: m.locked, qualities: qualities(m.videos), langs: languages(m.audios) }; }
  if (!isHls(t)) throw new Error('Ce flux est illisible ou n\'existe plus.');
  if (!isMaster(t)) { const m = parseMedia(t, item.url); return { ...item, duration: m.duration, live: m.live, locked: m.locked, qualities: [{ id: item.url, url: item.url, height: item.height || 0, bandwidth: 0, codecs: '', segments: m.segments }], langs: [] }; }
  const m = parseMaster(t, item.url), q = qualities(m.videos.length ? m.videos : m.audios);
  // Durée, direct et verrou ne sont écrits que dans les listes de chaque qualité : on en ouvre une.
  const one = q[0] ? parseMedia(await net.text(q[0].url), q[0].url) : { duration: 0, live: false, locked: '' };
  if (q[0]) q[0].segments = one.segments;
  return { ...item, master: true, duration: one.duration, live: one.live, locked: m.locked || one.locked, qualities: q, groups: m.groups, sounds: m.audios, soundOnly: !m.videos.length, langs: q[0] && q[0].audio ? languages((m.groups[q[0].audio] || []).filter((a) => a.url)) : [], children: [...m.videos, ...m.audios].map((v) => v.url).concat(Object.values(m.groups).flat().map((a) => a.url)) };
}

/** Pistes à télécharger pour un choix de qualité et de langue : [{ kind, segments }]. */
export async function pickTracks(item, quality, lang, net) {
  const media = async (t) => { if (!t.segments) { const m = parseMedia(await net.text(t.url), t.url); if (m.locked) throw new Error(m.locked); t.segments = m.segments; } return t.segments; };
  const out = [{ kind: 'video', segments: await media(quality) }];
  let a = null;
  if (item.kind === 'dash') a = item.langs.find((l) => l.id === lang) || item.langs[0];
  else if (quality.audio) { const g = (item.groups[quality.audio] || []).filter((x) => x.url); const want = item.langs.find((l) => l.id === lang); a = (want && g.find((x) => x.lang === want.lang && x.name === want.name)) || languages(g)[0]; }
  if (a) out.push({ kind: 'audio', segments: await media(a) });
  return out;
}
/** Pour le son seul : variante sans image si elle existe, sinon la plus légère des qualités correctes (image et son y sont mêlés). */
export function soundSource(item, q) {
  if (item.kind !== 'hls' || !q || q.audio) return q;
  const only = [...(item.sounds || [])].sort((a, b) => b.bandwidth - a.bandwidth)[0];
  return only || [...item.qualities].reverse().find((v) => v.height >= 360 && v.bandwidth <= q.bandwidth) || q;
}
export const estimate = (item, q) => (q && q.bandwidth && item.duration ? ((q.bandwidth + (item.kind === 'dash' && item.langs[0] ? item.langs[0].bandwidth : 0)) * item.duration) / 8 : 0);
