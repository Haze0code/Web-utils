// Lecture des flux vidéo : HLS (.m3u8) et DASH (.mpd). Fonctions pures, même résultat pour les deux :
//   { type, duration, live, locked, videos: [piste], audios: [piste] }
//   piste : { id, width, height, fps, bandwidth, codecs, lang, name, muxed, load() -> segments | segments }
//   segment : { url, range?: [début, fin], dur, start, group, init?: { url, range }, pto }
// locked : raison pour laquelle le flux est protégé ('' sinon). Un flux protégé n'est jamais téléchargé.

const abs = (u, base) => new URL(u, base).href;
const attrs = (s) => Object.fromEntries([...s.matchAll(/([A-Z0-9-]+)=("[^"]*"|[^,]*)/g)].map(([, k, v]) => [k, v.replace(/^"|"$/g, '')]));
export const isHls = (t) => /^﻿?\s*#EXTM3U/.test(t);
export const isDash = (t) => /<MPD[\s>]/.test(String(t).slice(0, 3000));
const LOCK = 'Vidéo protégée par un verrou numérique (DRM) ou chiffrée : elle ne peut pas être téléchargée.';

// ---------- HLS ----------
const lines = (t) => t.replace(/^﻿/, '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
const lockOf = (l) => { const a = attrs(l); return a.METHOD && a.METHOD !== 'NONE' ? LOCK : ''; };

export const isMaster = (t) => /#EXT-X-STREAM-INF/.test(t);
export function parseMaster(text, base) {
  const videos = [], audios = [], groups = {};
  let locked = '', next = null;
  for (const l of lines(text)) {
    if (l.startsWith('#EXT-X-SESSION-KEY:')) locked ||= lockOf(l);
    else if (l.startsWith('#EXT-X-MEDIA:')) {
      const a = attrs(l);
      if (a.TYPE === 'AUDIO') (groups[a['GROUP-ID']] ||= []).push({ id: a['GROUP-ID'] + '|' + a.NAME, name: a.NAME || '', lang: a.LANGUAGE || '', main: a.DEFAULT === 'YES', url: a.URI ? abs(a.URI, base) : '' });
    } else if (l.startsWith('#EXT-X-STREAM-INF:')) next = attrs(l);
    else if (!l.startsWith('#') && next) {
      const [w, h] = (next.RESOLUTION || '').split('x').map(Number), codecs = next.CODECS || '';
      const v = { id: abs(l, base), url: abs(l, base), width: w || 0, height: h || 0, fps: Math.round(+next['FRAME-RATE'] || 0), bandwidth: +(next['AVERAGE-BANDWIDTH'] || next.BANDWIDTH) || 0, codecs, audio: next.AUDIO || '' };
      // Variante « son seul » : seulement des codecs audio.
      if (codecs && !/avc|hvc|hev|dvh|av01|vp0?9/i.test(codecs) && !h) audios.push({ ...v, name: 'Son', lang: '' }); else videos.push(v);
      next = null;
    }
  }
  // Une même qualité est parfois répétée (serveur de secours, autre groupe audio) : on garde la première.
  const seen = new Set();
  const uniq = videos.filter((v) => { const k = [v.height, v.fps, v.bandwidth, v.codecs].join(); return seen.has(k) ? false : seen.add(k); });
  return { type: 'hls', videos: uniq, audios, groups, locked };
}

export function parseMedia(text, base) {
  const segs = [];
  let dur = 0, start = 0, group = 0, range = null, at = {}, init = null, locked = '', live = true;
  for (const l of lines(text)) {
    if (l.startsWith('#EXTINF:')) dur = parseFloat(l.slice(8)) || 0;
    else if (l.startsWith('#EXT-X-KEY:')) locked ||= lockOf(l);
    else if (l.startsWith('#EXT-X-MAP:')) { const a = attrs(l), r = /^(\d+)(?:@(\d+))?/.exec(a.BYTERANGE || ''); init = { url: abs(a.URI, base), range: r ? [+(r[2] || 0), +(r[2] || 0) + +r[1] - 1] : null }; } else if (l.startsWith('#EXT-X-BYTERANGE:')) range = /(\d+)(?:@(\d+))?/.exec(l);
    else if (l === '#EXT-X-DISCONTINUITY') { if (segs.length) group++; } else if (l === '#EXT-X-ENDLIST' || /^#EXT-X-PLAYLIST-TYPE:\s*VOD/.test(l)) live = false;
    else if (!l.startsWith('#')) {
      const url = abs(l, base);
      let r = null;
      if (range) { const o = range[2] != null ? +range[2] : at[url] || 0; r = [o, o + +range[1] - 1]; at[url] = o + +range[1]; }
      segs.push({ url, range: r, dur, start, group, init, pto: 0 });
      start += dur;
      dur = 0; range = null;
    }
  }
  return { segments: segs, duration: start, live, locked };
}

// ---------- DASH ----------
const isoDur = (s) => { const m = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:([\d.]+)S)?)?/.exec(s || ''); return m ? (+m[1] || 0) * 86400 + (+m[2] || 0) * 3600 + (+m[3] || 0) * 60 + (+m[4] || 0) : 0; };
const kids = (el, name) => [...el.children].filter((c) => c.localName === name);
const kid = (el, name) => kids(el, name)[0] || null;
const num = (el, a, d = 0) => (el && el.hasAttribute(a) ? +el.getAttribute(a) : d);

function fill(tpl, v) {
  return tpl.replace(/\$(RepresentationID|Number|Time|Bandwidth)?(?:%0(\d+)d)?\$/g, (m, k, w) => (k ? String(v[k] ?? '').padStart(+w || 0, '0') : '$'));
}

/** Segments d'une représentation. chain : éléments du plus précis au plus général (Representation, AdaptationSet, Period). */
function dashSegments(chain, base, { id, bandwidth, length, start, group }) {
  // Attributs hérités : ceux du niveau le plus précis l'emportent.
  const merged = (name) => { const l = chain.map((e) => kid(e, name)).filter(Boolean); return l.length ? { get: (a) => { const e = l.find((x) => x.hasAttribute(a)); return e ? e.getAttribute(a) : null; }, child: (n) => { const e = l.find((x) => kid(x, n)); return e ? kid(e, n) : null; }, kids: (n) => { const e = l.find((x) => kid(x, n)); return e ? kids(e, n) : []; } } : null; };
  const rng = (s) => { const m = /^(\d+)-(\d+)$/.exec(s || ''); return m ? [+m[1], +m[2]] : null; };
  const t = merged('SegmentTemplate'), list = merged('SegmentList'), src = t || list;
  if (src) {
    const scale = +src.get('timescale') || 1, pto = (+src.get('presentationTimeOffset') || 0) / scale, first = src.get('startNumber') != null ? +src.get('startNumber') : 1, d = +src.get('duration') || 0;
    const v = { RepresentationID: id, Bandwidth: bandwidth };
    const it = src.child('Initialization');
    const init = t && t.get('initialization') ? { url: abs(fill(t.get('initialization'), v), base), range: null } : it ? { url: abs(it.getAttribute('sourceURL') || '', base), range: rng(it.getAttribute('range')) } : null;
    const line = src.child('SegmentTimeline'), times = [];
    if (line) {
      let time = 0;
      const s = kids(line, 'S');
      s.forEach((x, i) => {
        if (x.hasAttribute('t')) time = num(x, 't');
        const dd = num(x, 'd');
        let r = num(x, 'r');
        // r = -1 : répété jusqu'à l'entrée suivante, ou jusqu'à la fin.
        if (r < 0) { const end = s[i + 1] && s[i + 1].hasAttribute('t') ? num(s[i + 1], 't') : (length + pto) * scale; r = Math.max(0, Math.ceil((end - time) / dd) - 1); }
        for (let k = 0; k <= r; k++) { times.push([time, dd]); time += dd; }
      });
    } else if (d) { const n = Math.ceil((length * scale) / d - 1e-6); for (let i = 0; i < n; i++) times.push([i * d, d]); }
    const mk = (url, range, i) => { const [time, dd] = times[i] || [0, 0]; return { url, range, dur: dd / scale, start: start + time / scale - (line ? pto : 0), group, init, pto }; };
    if (t) return times.map(([time], i) => mk(abs(fill(t.get('media'), { ...v, Number: first + i, Time: time }), base), null, i));
    return list.kids('SegmentURL').map((u, i) => mk(abs(u.getAttribute('media') || '', base), rng(u.getAttribute('mediaRange')), i));
  }
  // Un seul fichier par qualité : il sera lu par tranches.
  const sb = merged('SegmentBase');
  return [{ url: base, range: null, whole: true, dur: length, start, group, init: null, pto: sb ? (+sb.get('presentationTimeOffset') || 0) / (+sb.get('timescale') || 1) : 0 }];
}

export function parseMpd(text, url, Parser = globalThis.DOMParser) {
  const doc = new Parser().parseFromString(text, 'application/xml'), mpd = doc.documentElement;
  if (!mpd || mpd.localName !== 'MPD') throw new Error('Ce flux DASH est illisible.');
  const baseOf = (el, b) => { const x = kid(el, 'BaseURL'); return x ? abs(x.textContent.trim(), b) : b; };
  const live = mpd.getAttribute('type') === 'dynamic', root = baseOf(mpd, url);
  const total = isoDur(mpd.getAttribute('mediaPresentationDuration'));
  const periods = kids(mpd, 'Period'), tracks = new Map();
  let locked = '', at = 0;
  const starts = periods.map((p) => { if (p.hasAttribute('start')) at = isoDur(p.getAttribute('start')); const s = at; at += isoDur(p.getAttribute('duration')); return s; });
  periods.forEach((p, i) => {
    const length = isoDur(p.getAttribute('duration')) || (starts[i + 1] ?? total) - starts[i], pb = baseOf(p, root);
    for (const set of kids(p, 'AdaptationSet')) {
      const sb = baseOf(set, pb);
      for (const r of kids(set, 'Representation')) {
        const get = (a) => r.getAttribute(a) || set.getAttribute(a) || '';
        const mime = get('mimeType'), codecs = get('codecs'), kind = /^video/.test(mime) || get('contentType') === 'video' || num(r, 'width') ? 'video' : /^audio/.test(mime) || get('contentType') === 'audio' ? 'audio' : '';
        if (!kind) continue;
        if (kid(set, 'ContentProtection') || kid(r, 'ContentProtection')) locked = LOCK;
        // Images de prévisualisation (trick mode) : pas une vraie qualité.
        if (kids(set, 'EssentialProperty').some((e) => /trickmode/.test(e.getAttribute('schemeIdUri') || ''))) continue;
        const id = r.getAttribute('id') || '', bandwidth = num(r, 'bandwidth'), [fa, fb] = get('frameRate').split('/').map(Number);
        const info = { kind, mime, codecs, bandwidth, width: +get('width') || 0, height: +get('height') || 0, fps: Math.round(fa / (fb || 1)) || 0, lang: set.getAttribute('lang') || '', name: (kid(set, 'Label') || {}).textContent || '', role: (kid(set, 'Role') && kid(set, 'Role').getAttribute('value')) || '' };
        // D'une période à l'autre, la même qualité se retrouve par ses caractéristiques.
        const key = [kind, info.height, info.lang, info.role, id].join('|'), loose = [...tracks.values()].find((x) => x.last < i && x.kind === kind && x.height === info.height && x.lang === info.lang && x.codecs.split('.')[0] === codecs.split('.')[0]);
        const segs = dashSegments([r, set, p], baseOf(r, sb), { id, bandwidth, length, start: starts[i], group: i });
        const tr = (tracks.get(key) && tracks.get(key).last < i ? tracks.get(key) : null) || loose;
        if (tr) { tr.segments.push(...segs); tr.last = i; } else tracks.set(key + '|' + i, { id: key + '|' + i, ...info, segments: segs, last: i });
      }
    }
  });
  const all = [...tracks.values()];
  return { type: 'dash', duration: total || at, live, locked, videos: all.filter((t) => t.kind === 'video'), audios: all.filter((t) => t.kind === 'audio') };
}

// ---------- Choix proposés ----------
const mp4ish = (t) => !/webm/i.test(t.mime || '') && !/vp0?8/i.test(t.codecs || '');
/** Qualités de la meilleure à la moins bonne, une par définition. H.264 d'abord : lisible partout. */
export function qualities(videos) {
  const best = new Map();
  const rank = (v) => (mp4ish(v) ? 4 : 0) + (/avc/i.test(v.codecs) || !v.codecs ? 2 : /hvc|hev/i.test(v.codecs) ? 1 : 0) - (/(^|,\s*)[ae]c-3/i.test(v.codecs) ? 1.5 : 0);
  for (const v of videos) { const k = (v.height || v.bandwidth) + '|' + (v.fps > 31 ? 1 : 0), b = best.get(k); if (!b || rank(v) > rank(b) || (rank(v) === rank(b) && v.bandwidth > b.bandwidth)) best.set(k, v); }
  return [...best.values()].sort((a, b) => b.height - a.height || b.fps - a.fps || b.bandwidth - a.bandwidth);
}
export const qualityLabel = (v) => (v.height ? v.height + 'p' + (v.fps > 31 ? ' ' + v.fps + ' i/s' : '') : v.bandwidth ? Math.round(v.bandwidth / 1000) + ' kbit/s' : 'Qualité unique');
/** Meilleure piste son par langue, AAC d'abord. */
export function languages(audios) {
  const best = new Map();
  const rank = (a) => (mp4ish(a) ? 4 : 0) + (/mp4a/i.test(a.codecs || '') || !a.codecs ? 2 : 0) + (a.main ? 1 : 0);
  for (const a of audios) { const k = [a.lang, a.role || '', a.type ? a.name : ''].join('|'), b = best.get(k); if (!b || rank(a) > rank(b) || (rank(a) === rank(b) && (a.bandwidth || 0) > (b.bandwidth || 0))) best.set(k, a); }
  return [...best.values()].sort((a, b) => (b.main ? 1 : 0) - (a.main ? 1 : 0) || (b.role === 'main' ? 1 : 0) - (a.role === 'main' ? 1 : 0));
}
