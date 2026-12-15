// Favicons : fichier .ico, jeu d'icônes, manifeste et balises à coller.
export const ICON_SET = [['favicon-16x16.png', 16], ['favicon-32x32.png', 32], ['favicon-48x48.png', 48], ['apple-touch-icon.png', 180], ['icon-192.png', 192], ['icon-512.png', 512], ['icon-maskable-512.png', 512]];

/** images : [{ size, png: Uint8Array }] -> .ico contenant des PNG (lu par tous les navigateurs actuels). */
export function makeIco(images) {
  const head = 6 + images.length * 16;
  const out = new Uint8Array(head + images.reduce((n, i) => n + i.png.length, 0));
  const d = new DataView(out.buffer);
  d.setUint16(2, 1, true);
  d.setUint16(4, images.length, true);
  let at = head;
  images.forEach(({ size, png }, i) => {
    const p = 6 + i * 16;
    out[p] = out[p + 1] = size >= 256 ? 0 : size;
    d.setUint16(p + 4, 1, true);
    d.setUint16(p + 6, 32, true);
    d.setUint32(p + 8, png.length, true);
    d.setUint32(p + 12, at, true);
    out.set(png, at);
    at += png.length;
  });
  return out;
}

export function manifest({ name = 'Mon site', color = '#ffffff' } = {}) {
  return JSON.stringify({ name, short_name: name.slice(0, 12), icons: [{ src: '/icon-192.png', sizes: '192x192', type: 'image/png' }, { src: '/icon-512.png', sizes: '512x512', type: 'image/png' }, { src: '/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' }], theme_color: color, background_color: color, display: 'standalone' }, null, 2);
}

export const iconTags = (color = '#ffffff') => `<link rel="icon" href="/favicon.ico" sizes="48x48">
<link rel="icon" type="image/png" sizes="32x32" href="/favicon-32x32.png">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<link rel="manifest" href="/site.webmanifest">
<meta name="theme-color" content="${color}">`;

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
export const shareTags = ({ title = '', desc = '', url = '', image = '' }) => `<meta property="og:type" content="website">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:url" content="${esc(url)}">
<meta property="og:image" content="${esc(image)}">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image">`;

/** Coupe un texte en lignes selon une fonction de mesure ; la dernière ligne reçoit « … » si le texte dépasse. */
export function wrapText(text, width, measure, maxLines = 3) {
  const lines = [];
  let cur = '';
  for (const w of String(text).split(/\s+/).filter(Boolean)) {
    const next = cur ? cur + ' ' + w : w;
    if (cur && measure(next) > width) { lines.push(cur); cur = w; } else cur = next;
  }
  if (cur) lines.push(cur);
  if (lines.length <= maxLines) return lines;
  let last = lines[maxLines - 1];
  while (last && measure(last + '…') > width) last = last.slice(0, -1).trimEnd();
  return [...lines.slice(0, maxLines - 1), last + '…'];
}
