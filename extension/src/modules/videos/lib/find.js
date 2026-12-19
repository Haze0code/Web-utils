// Find videos in the page and its frames, then sort the results.
import {
  isDash, isHls, isMaster, languages,
  parseMaster, parseMedia, parseMpd, qualities
} from './manifest.js';

/** Collect players, streams, links and subtitles from a frame. */
export function collectVideos(quick = false) {
  const abs = (u) => {
    try { return u ? new URL(u, location.href).href : ''; }
    catch { return ''; }
  };

  const found = new Map();

  const put = (url, how, extra = {}) => {
    const u = abs(url);
    if (!/^https?:/.test(u)) return;

    const k = found.get(u);
    if (k) {
      Object.assign(k, Object.fromEntries(
        Object.entries(extra).filter(([, v]) => v)
      ));
    } else {
      found.set(u, { url: u, how, ...extra });
    }
  };

  const players = [];
  const subs = [];
  const roots = [document];
  let previewPlayer = null;
  let previewArea = -1;

  for (let i = 0; i < roots.length; i++) {
    for (const e of roots[i].querySelectorAll(quick ? 'video' : '*')) {
      if (e.shadowRoot) roots.push(e.shadowRoot);
      if (e.tagName !== 'VIDEO') continue;

      const d = isFinite(e.duration) ? e.duration : 0;
      const src = e.currentSrc || e.src || '';

      const p = {
        poster: abs(e.poster || '') || '',
        duration: d,
        width: e.videoWidth,
        height: e.videoHeight,
        locked: !!e.mediaKeys,
        stream: /^blob:/.test(src),
        area: e.clientWidth * e.clientHeight,
        live: e.duration === Infinity
      };

      players.push(p);
      if (p.area > previewArea) {
        previewArea = p.area;
        previewPlayer = e;
      }

      const tracks = [...e.querySelectorAll('track[src]')].flatMap((t) => {
        const url = abs(t.getAttribute('src'));
        if (!['subtitles', 'captions'].includes(t.kind) || !/^https?:/.test(url)) return [];
        return [{ url, lang: t.srclang || '', label: t.label || t.srclang || 'Subtitles' }];
      });
      subs.push(...tracks);
      const subtitles = tracks.length ? tracks : undefined;

      if (src && !p.stream) {
        put(src, 'player', {
          duration: d,
          height: e.videoHeight,
          measuredHeight: e.videoHeight,
          poster: p.poster,
          subtitles
        });
      }

      for (const s of e.querySelectorAll('source')) {
        put(s.src, 'player', {
          type: s.type,
          height: +(s.getAttribute('size') || s.getAttribute('res') || '').replace(/\D/g, '') || 0,
          poster: p.poster,
          duration: d,
          subtitles
        });
      }

    }
  }

  const VID = /\.(m3u8|mpd|mp4|m4v|webm|mov|ogv|mkv|avi|flv|wmv|mpg|mpeg|3gp)(?=$|[?#])/i;

  for (const e of performance.getEntriesByType('resource')) {
    let p;
    try { p = new URL(e.name).pathname; }
    catch { continue; }

    if (VID.test(p)) put(e.name, 'network');
  }

  for (const m of document.querySelectorAll(
    'meta[property^="og:video"],meta[name="twitter:player:stream"]'
  )) {
    if (VID.test(m.content || '')) put(m.content, 'page');
  }

  for (const meta of document.querySelectorAll('meta[property="og:video:type"],meta[name="twitter:player:stream:content_type"]')) {
    if (!/^(video\/|application\/(?:dash\+xml|(?:vnd\.apple\.|x-)?mpegurl))/i.test(meta.content)) continue;
    const source = meta.name
      ? document.querySelector('meta[name="twitter:player:stream"]')
      : document.querySelector('meta[property="og:video:secure_url"],meta[property="og:video:url"],meta[property="og:video"]');
    put(source?.content, 'page', { type: meta.content });
  }

  if (!quick) {
    for (const a of document.querySelectorAll('a[href]')) {
      let p;
      try { p = new URL(a.href).pathname; }
      catch { continue; }

      if (VID.test(p)) {
        put(a.href, 'link', {
          label: (a.textContent || '').trim().slice(0, 100)
        });
      }
    }

    const html = [...document.scripts]
      .filter((s) => !s.src)
      .map((s) => s.textContent)
      .join('\n')
      .slice(0, 6e6)
      .replace(/\\u002[fF]/g, '/')
      .replace(/\\\//g, '/')
      .replace(/\\u0026/g, '&')
      .replace(/&amp;/g, '&');

    for (const m of html.matchAll(
      /https?:\/\/[^\s"'<>\\`]+?\.(?:m3u8|mpd|mp4|webm)(?:\?[^\s"'<>\\`]*)?(?=["'\s<>\\`])/gi
    )) {
      put(m[0], 'code');
    }
  }

  const meta = (s) => (document.querySelector(s) || {}).content || '';
  const ses = navigator.mediaSession?.metadata;
  const hasVideo = Boolean(players.length || found.size || document.querySelector(
    'meta[property^="og:video"],meta[name="twitter:player"],meta[itemprop="thumbnailUrl"]'
  ));

  let poster = abs(previewPlayer?.poster || meta('meta[property="og:image"]') ||
    meta('meta[itemprop="thumbnailUrl"]') || meta('meta[name="twitter:image"]') || ses?.artwork?.[0]?.src);
  if (!poster && previewPlayer?.readyState >= 2 && previewPlayer.videoWidth && previewPlayer.videoHeight && !previewPlayer.mediaKeys) {
    try {
      const canvas = document.createElement('canvas');
      const scale = Math.min(1, 200 / previewPlayer.videoWidth, 112 / previewPlayer.videoHeight);
      canvas.width = Math.max(1, Math.round(previewPlayer.videoWidth * scale));
      canvas.height = Math.max(1, Math.round(previewPlayer.videoHeight * scale));
      canvas.getContext('2d').drawImage(previewPlayer, 0, 0, canvas.width, canvas.height);
      poster = canvas.toDataURL('image/jpeg', 0.75);
    } catch { /* Some videos prevent access to the frame pixels. */ }
  }

  return {
    page: location.href,
    title: ses?.title || meta('meta[property="og:title"]') || document.title,
    poster,
    hasVideo,
    players,
    subs,
    items: [...found.values()].slice(0, 300)
  };
}

/** Services whose terms forbid downloading, or which lock their videos. */
const CLOSED = [[/(^|\.)(youtube\.com|youtube-nocookie\.com|youtu\.be|googlevideo\.com)$/, 'YouTube'], [/(^|\.)(netflix\.com|nflxvideo\.net)$/, 'Netflix'], [/(^|\.)(primevideo\.com|aiv-cdn\.net)$/, 'Prime Video'], [/(^|\.)(disneyplus\.com|dssott\.com)$/, 'Disney+'], [/(^|\.)(max\.com|hbomax\.com)$/, 'Max'], [/(^|\.)(canalplus\.com|canal-plus\.com)$/, 'Canal+'], [/(^|\.)spotify\.com$/, 'Spotify'], [/(^|\.)(crunchyroll\.com)$/, 'Crunchyroll'], [/(^|\.)(hulu\.com)$/, 'Hulu'], [/^tv\.apple\.com$/, 'Apple TV']];
export const closedService = (url) => { try { const h = new URL(url).hostname; const c = CLOSED.find(([r]) => r.test(h)); return c ? c[1] : ''; } catch { return ''; } };

export function httpUrl(value) {
  try {
    const url = new URL(value.trim());
    if (['http:', 'https:'].includes(url.protocol) && !url.username && !url.password) return url.href;
  } catch { /* Incomplete address. */ }
  return '';
}

export function kindOf(url, type = '') {
  const mime = type.split(';', 1)[0].trim().toLowerCase();
  if (/^(application|audio|video)\/(?:vnd\.apple\.|x-)?mpegurl$/.test(mime)) return 'hls';
  if (mime === 'application/dash+xml') return 'dash';

  let path;
  try { path = new URL(url).pathname.toLowerCase(); }
  catch { return 'file'; }
  if (path.endsWith('.m3u8')) return 'hls';
  if (path.endsWith('.mpd')) return 'dash';
  return 'file';
}

/** Stream segments should be excluded from standalone results. */
const PIECE =
  /(^|[/_.-])(init|seg(ment)?|frag(ment)?|chunk|part)[/_.-]?\d*|[_-]\d{3,}\.(mp4|m4v)$|\/range\//i;

/** Deduplicate sources across frames and show streams first. */
export function sortFound(frames) {
  const out = new Map();

  for (const { frameId, data } of frames) {
    for (const it of data ? data.items : []) {
      if (closedService(it.url)) continue;

      let host = '';
      try { host = new URL(it.url).hostname; }
      catch { continue; }

      // Googlevideo URLs are transport segments.
      // yt-dlp uses the source page to select and assemble the video.
      if (/(^|\.)googlevideo\.com$/i.test(host)) continue;

      const k = it.url.split('#')[0];
      const kind = kindOf(it.url, it.type);
      const subtitles = it.subtitles || (data.players.length === 1 && data.subs?.length ? data.subs : undefined);
      const old = out.get(k);

      if (old) {
        for (const [a, b] of Object.entries(it)) old[a] ||= b;
        if (kind !== 'file') old.kind = kind;
        old.subtitles ||= subtitles;
        continue;
      }

      const big = [...data.players].sort((a, b) => b.area - a.area)[0] || {};

      out.set(k, {
        ...it,
        url: k,
        kind,
        subtitles,
        frameId,
        title: it.label || data.title,
        poster: it.poster || big.poster || data.poster,
        duration: it.duration || 0,
        referer: data.page
      });
    }
  }

  const all = [...out.values()];
  const streams = all.filter((x) => x.kind !== 'file');

  return [
    ...streams,
    ...all.filter((x) =>
      x.kind === 'file' &&
      !(streams.length && x.how === 'network' &&
        PIECE.test(new URL(x.url).pathname))
    )
  ];
}

/**
 * Read a stream manifest or look up a file.
 * net : { manifest(url), head(url) }.
 */
export async function inspect(item, net, Parser = globalThis.DOMParser) {
  if (item.kind === 'file') {
    const h = await net.head(item.url);

    const kind = kindOf(item.url, h.type);
    if (kind !== 'file') return inspect({ ...item, kind }, net, Parser);

    if (h.type && !/^(video|audio)\/|octet-stream|mp4/i.test(h.type)) {
      throw new Error(
        'This address does not lead to a video (' + h.type.split(';')[0] + ').'
      );
    }

    return { ...item, size: h.size || item.observedSize, mime: h.type, direct: h.direct };
  }

  const { text: t, url: base } = await net.manifest(item.url);

  if (isDash(t)) {
    const m = parseMpd(t, base, Parser);

    return {
      ...item,
      kind: 'dash',
      duration: m.duration,
      live: m.live,
      locked: m.locked,
      qualities: qualities(m.videos),
      langs: languages(m.audios)
    };
  }

  if (!isHls(t)) {
    throw new Error('This stream is unreadable or has expired.');
  }

  if (!isMaster(t)) {
    const m = parseMedia(t, base);

    return {
      ...item,
      kind: 'hls',
      duration: m.duration,
      live: m.live,
      locked: m.locked,
      qualities: [{
        id: item.url,
        url: item.url,
        height: item.height || 0,
        bandwidth: 0,
        codecs: '',
        segments: m.segments
      }],
      langs: []
    };
  }

  const m = parseMaster(t, base);
  const q = qualities(m.videos.length ? m.videos : m.audios);

  const first = q[0] && await net.manifest(q[0].url);
  const one = first
    ? parseMedia(first.text, first.url)
    : { duration: 0, live: false, locked: '' };

  if (q[0]) q[0].segments = one.segments;

  return {
    ...item,
    kind: 'hls',
    master: true,
    duration: one.duration,
    live: one.live,
    locked: m.locked || one.locked,
    qualities: q,
    groups: m.groups,
    sounds: m.audios,
    soundOnly: !m.videos.length,
    langs: q[0] && q[0].audio
      ? languages((m.groups[q[0].audio] || []).filter((a) => a.url))
      : [],
    children: [...m.videos, ...m.audios]
      .map((v) => v.url)
      .concat(Object.values(m.groups).flat().map((a) => a.url))
  };
}

/** Tracks to download for the selected quality and language. */
export async function pickTracks(item, quality, lang, net) {
  const media = async (t) => {
    if (!t.segments) {
      const { text, url } = await net.manifest(t.url);
      const m = parseMedia(text, url);
      if (m.locked) throw new Error(m.locked);
      t.segments = m.segments;
    }

    return t.segments;
  };

  const out = [{
    kind: 'video',
    segments: await media(quality)
  }];

  let a = null;

  if (item.kind === 'dash') {
    a = item.langs.find((l) => l.id === lang) || item.langs[0];
  } else if (quality.audio) {
    const g = (item.groups[quality.audio] || []).filter((x) => x.url);
    const want = item.langs.find((l) => l.id === lang);

    a = (want && g.find(
      (x) => x.lang === want.lang && x.name === want.name
    )) || languages(g)[0];
  }

  if (a) {
    out.push({
      kind: 'audio',
      segments: await media(a)
    });
  }

  return out;
}

/** Use an audio-only source where available, or choose a compatible video quality. */
export function soundSource(item, q) {
  if (item.kind !== 'hls' || !q || q.audio) return q;

  const only = [...(item.sounds || [])]
    .sort((a, b) => b.bandwidth - a.bandwidth)[0];

  return only ||
    [...item.qualities].reverse().find(
      (v) => v.height >= 360 && v.bandwidth <= q.bandwidth
    ) ||
    q;
}

export function estimate(item, quality, lang) {
  if (!quality) return 0;
  if (quality.bandwidth && item.duration) {
    const audio = item.kind === 'dash' && (item.langs.find((track) => track.id === lang) || item.langs[0]);
    return (quality.bandwidth + (audio?.bandwidth || 0)) * item.duration / 8;
  }
  if (!quality.audio && !item.langs?.length && quality.segments?.every((segment) => segment.range)) {
    return quality.segments.reduce((bytes, { range }) => bytes + range[1] - range[0] + 1, 0);
  }
  return 0;
}