// Médias : inventaire injecté dans la page (fonction autonome) et utilitaires purs.

export function collectMedia(maxBg) {
  const abs = (u) => { try { return new URL(u, location.href).href; } catch { return ''; } };
  const out = new Map();
  const put = (url, kind, extra = {}) => {
    if (!url || /^(javascript|about):/i.test(url)) return;
    const u = url.startsWith('data:') ? url : abs(url);
    if (!u) return;
    const cur = out.get(u);
    if (cur) { cur.count++; Object.assign(cur, Object.fromEntries(Object.entries(extra).filter(([, v]) => v))); return; }
    out.set(u, { url: u, kind, count: 1, ...extra });
  };
  for (const img of document.images) {
    put(img.currentSrc || img.src, 'image', { alt: img.alt || '', w: img.naturalWidth, h: img.naturalHeight, lazy: img.loading === 'lazy' });
    for (const c of (img.srcset || '').split(',')) { const u = c.trim().split(/\s+/)[0]; if (u) put(u, 'image', { variant: true }); }
  }
  for (const s of document.querySelectorAll('picture source[srcset]')) for (const c of s.srcset.split(',')) { const u = c.trim().split(/\s+/)[0]; if (u) put(u, 'image', { variant: true, mime: s.type || '' }); }
  for (const el of document.querySelectorAll('[data-src],[data-lazy-src],[data-original],[data-bg]')) put(el.dataset.src || el.dataset.lazySrc || el.dataset.original || el.dataset.bg, 'image', { lazy: true });
  let n = 0;
  for (const el of document.querySelectorAll('body *')) {
    if (n++ > maxBg) break;
    const bg = getComputedStyle(el).backgroundImage;
    if (bg && bg !== 'none') for (const m of bg.matchAll(/url\(["']?([^"')]+)["']?\)/g)) put(m[1], 'image', { css: true });
  }
  for (const v of document.querySelectorAll('video')) {
    put(v.currentSrc || v.src, 'video', { w: v.videoWidth, h: v.videoHeight, duration: isFinite(v.duration) ? Math.round(v.duration) : null });
    for (const s of v.querySelectorAll('source[src]')) put(s.src, 'video', { mime: s.type || '' });
    if (v.poster) put(v.poster, 'image', { poster: true });
  }
  for (const a of document.querySelectorAll('audio')) { put(a.currentSrc || a.src, 'audio'); for (const s of a.querySelectorAll('source[src]')) put(s.src, 'audio', { mime: s.type || '' }); }
  for (const l of document.querySelectorAll('link[rel~="icon" i],link[rel="apple-touch-icon" i],link[rel="mask-icon" i]')) put(l.href, 'icon', { sizes: l.sizes ? String(l.sizes) : '' });
  for (const m of document.querySelectorAll('meta[property="og:image"],meta[name="twitter:image"]')) put(m.content, 'image', { social: true });
  for (const e of performance.getEntriesByType('resource')) {
    if (/\.(woff2?|ttf|otf|eot)(\?|$)/i.test(e.name)) put(e.name, 'font');
    else if (/\.(mp4|webm|m3u8|mpd|mp3|ogg|wav)(\?|$)/i.test(e.name)) put(e.name, /mp3|ogg|wav/i.test(e.name) ? 'audio' : 'video');
    else if (e.initiatorType === 'img' || e.initiatorType === 'css' && /\.(png|jpe?g|gif|webp|avif|svg)(\?|$)/i.test(e.name)) put(e.name, 'image');
  }
  const sizes = {};
  for (const e of performance.getEntriesByType('resource')) sizes[e.name] = e.encodedBodySize || e.transferSize || 0;
  for (const m of out.values()) if (sizes[m.url]) m.bytes = sizes[m.url];
  const svgs = [...document.querySelectorAll('svg')].filter((s) => !s.closest('svg svg') && s.getBoundingClientRect().width > 8).slice(0, 200).map((s, i) => {
    const c = s.cloneNode(true);
    if (!c.getAttribute('xmlns')) c.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    return { kind: 'svg', url: 'inline-svg-' + (i + 1), svg: c.outerHTML.slice(0, 200000), w: Math.round(s.getBoundingClientRect().width), h: Math.round(s.getBoundingClientRect().height), label: s.getAttribute('aria-label') || (s.querySelector('title') || {}).textContent || '' };
  });
  return { url: location.href, items: [...out.values()], svgs };
}

export const KIND_LABELS = { image: 'Images', video: 'Vidéos', audio: 'Audio', icon: 'Icônes', font: 'Polices', svg: 'SVG en ligne' };

export function extOf(url, mime = '') {
  if (url.startsWith('data:')) return (/^data:[^/]+\/([\w+.-]+)/.exec(url) || [])[1]?.replace('svg+xml', 'svg') || 'bin';
  const m = /\.([a-z0-9]{2,5})(?:[?#]|$)/i.exec(new URL(url).pathname);
  if (m) return m[1].toLowerCase();
  if (mime) return mime.split('/')[1];
  return 'bin';
}

/** Nom de fichier sûr pour chrome.downloads (dossier web-utils/<hôte>/). */
export function fileNameFor(item, host, i) {
  let base = 'fichier';
  if (!item.url.startsWith('data:')) {
    try { base = decodeURIComponent(new URL(item.url).pathname.split('/').filter(Boolean).pop() || 'index'); } catch { base = 'fichier'; }
  } else base = item.kind + '-' + (i + 1);
  base = base.replace(/\.[a-z0-9]{2,5}$/i, '').replace(/[^\w.-]+/g, '_').slice(0, 80) || 'fichier';
  const ext = extOf(item.url, item.mime);
  return `web-utils/${host.replace(/[^\w.-]+/g, '_')}/${base}.${ext}`;
}

/** Évite les doublons de nom dans un lot. */
export function uniqueNames(names) {
  const seen = new Map();
  return names.map((n) => { const k = (seen.get(n) || 0) + 1; seen.set(n, k); return k === 1 ? n : n.replace(/(\.[^./]+)$/, `-${k}$1`); });
}
