// Studio image, vues « Favicons » et « Image de partage » : préremplies avec la page ouverte.
import { h, clear } from '../../core/dom.js';
import { getActiveTab, isInjectable } from '../../core/page.js';
import { add, btn, copy, runInPage, small } from '../../core/ui.js';
import { clean, drawBlob, encodeCanvas, loadImageBytes, toBlob } from '../../core/images.js';
import { ICON_SET, iconTags, makeIco, manifest, shareTags, wrapText } from './lib/ico.js';

export const toPng = (canvas) => encodeCanvas(canvas);

/** Titre, description, icône et couleur de la page (fonction autonome). */
export function pageIdentity() {
  const m = (s) => (document.querySelector(s) || {}).content || '';
  const size = (l) => (/svg/i.test(l.type || l.href) ? 9999 : parseInt((l.getAttribute('sizes') || '').split('x')[0], 10) || (/apple/i.test(l.rel) ? 180 : 16));
  const icons = [...document.querySelectorAll('link[rel~="icon" i],link[rel="apple-touch-icon" i]')].sort((a, b) => size(b) - size(a));
  return {
    title: m('meta[property="og:title"]') || document.title,
    desc: m('meta[property="og:description"]') || m('meta[name="description"]'),
    site: m('meta[property="og:site_name"]') || location.hostname.replace(/^www\./, ''),
    url: location.href.split('#')[0],
    icon: icons[0] ? icons[0].href : new URL('/favicon.ico', location.href).href,
    color: m('meta[name="theme-color"]'),
  };
}
async function identity() {
  const t = await getActiveTab();
  if (!t || !isInjectable(t.url)) throw new Error('Ouvre une page web ordinaire.');
  return { ...(await runInPage(t.id, pageIdentity)), tabId: t.id };
}

// ---------- Favicons ----------
async function iconCanvas(f, size, { maskable = false, opaque = false } = {}) {
  const c = h('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  g.imageSmoothingQuality = 'high';
  const solid = maskable || opaque || f.fill || !f.src;
  if (solid) {
    // iPhone et Android arrondissent eux-mêmes : on leur donne un carré plein.
    const r = maskable || opaque ? 0 : (size * f.round) / 100;
    g.fillStyle = f.bg;
    g.beginPath();
    g.roundRect(0, 0, size, size, r);
    g.fill();
    if (r) g.clip();
  }
  // Zone sûre d'une icône « maskable » : le système peut rogner 10 % de chaque côté, en rond.
  const pad = Math.max(maskable ? 0.18 : 0, solid ? f.pad / 100 : 0) * size, inner = size - pad * 2;
  if (f.src) {
    if (!f.drawn || f.drawn.blob !== f.src) f.drawn = { blob: f.src, ...(await drawBlob(f.src)) };
    const { canvas } = f.drawn;
    const k = Math.min(inner / canvas.width, inner / canvas.height);
    g.drawImage(canvas, (size - canvas.width * k) / 2, (size - canvas.height * k) / 2, canvas.width * k, canvas.height * k);
  } else {
    const t = f.text || 'W';
    const font = (px) => (g.font = `700 ${px}px Inter, system-ui, sans-serif`);
    g.fillStyle = f.fg;
    g.textAlign = 'center';
    g.textBaseline = 'alphabetic';
    font(inner);
    font(inner * Math.min(1, (inner * 0.92) / g.measureText(t).width));
    const m = g.measureText(t);
    g.fillText(t, size / 2, size / 2 + (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2);
  }
  return c;
}

export function faviconView({ st, ctx, body, guard, dropZone, show, zipUp, bytesOf, debounce, field, check, color, range }) {
  const f = st.fav;
  const prev = h('div', { class: 'icons-preview' });
  const redraw = debounce(guard(async () => {
    const parts = [];
    for (const [label, size, o, cls] of [['Onglet', 16, {}, ''], ['32 px', 32, {}, ''], ['iPhone', 180, { opaque: true }, 'ic-big ic-ios'], ['Android', 512, { maskable: true }, 'ic-big ic-round']]) {
      const c = await iconCanvas(f, size, o);
      c.className = cls;
      parts.push(h('figure', null, c, h('figcaption', null, label)));
    }
    clear(prev);
    add(prev, parts);
  }), 60);
  const set = (k) => (v) => { f[k] = v; redraw(); };
  const solid = !f.src || f.fill;
  add(body, dropZone(f.src ? 'Changer de logo' : 'Choisir un logo', 'image/*', false),
    h('div', { class: 'row wrap' },
      btn('Reprendre l\'icône de la page', guard(async () => { const p = await identity(); f.src = toBlob(await loadImageBytes(p.icon, { tabId: p.tabId })); f.name ||= p.site; show('favicon'); }), { ic: 'refresh' }),
      f.src ? btn('Utiliser des lettres', () => { f.src = null; show('favicon'); }) : null),
    h('section', { class: 'card' }, prev,
      f.src ? check('Ajouter un fond de couleur', f.fill, (v) => { f.fill = v; show('favicon'); }) : null,
      h('div', { class: 'opts' },
        f.src ? null : field('Lettres', h('input', { type: 'text', maxlength: 3, value: f.text, placeholder: 'W', oninput: (e) => set('text')(e.target.value) })),
        f.src ? null : color('Couleur du texte', f.fg, set('fg')),
        color(solid ? 'Fond' : 'Fond (iPhone et Android)', f.bg, set('bg')),
        field('Nom du site', h('input', { type: 'text', value: f.name, placeholder: 'Mon site', oninput: (e) => (f.name = e.target.value) }))),
      solid ? range('Marge', f.pad, 0, 35, set('pad'), ' %') : null,
      solid ? range('Arrondi', f.round, 0, 50, set('round'), ' %') : null),
    h('div', { class: 'row wrap' },
      btn('Télécharger le jeu complet', guard(async () => {
        const files = [], ico = [];
        for (const [name, size] of ICON_SET) {
          const b = await toPng(await iconCanvas(f, size, { maskable: /maskable/.test(name), opaque: /apple/.test(name) }));
          files.push([name, b]);
          if (size <= 48) ico.push({ size, png: await bytesOf(b) });
        }
        await zipUp([['favicon.ico', new Blob([makeIco(ico)], { type: 'image/x-icon' })], ...files, ['site.webmanifest', manifest({ name: f.name || 'Mon site', color: f.bg })], ['balises.html', iconTags(f.bg)]], 'favicons');
      }), { kind: 'primary', ic: 'download' }),
      btn('Copier les balises', () => copy(ctx, iconTags(f.bg), 'Balises copiées'), { ic: 'copy' })),
    small('L\'archive contient favicon.ico, les PNG de 16 à 512 px, le manifeste et les balises à coller dans <head>. Dépose les fichiers à la racine du site.'));
  redraw();
}

// ---------- Image de partage (Open Graph) ----------
async function drawShare(c, o) {
  const g = c.getContext('2d'), W = (c.width = 1200), H = (c.height = 630), M = 80;
  g.fillStyle = o.bg;
  g.fillRect(0, 0, W, H);
  if (o.photo) {
    const { canvas: p } = await drawBlob(o.photo);
    const k = Math.max(W / p.width, H / p.height);
    g.drawImage(p, (W - p.width * k) / 2, (H - p.height * k) / 2, p.width * k, p.height * k);
    g.globalAlpha = o.veil / 100;
    g.fillRect(0, 0, W, H);
    g.globalAlpha = 1;
  }
  const mid = o.align === 'center', x = mid ? W / 2 : M;
  const font = (w, s) => (g.font = `${w} ${s}px Inter, system-ui, sans-serif`);
  const wide = (s) => g.measureText(s).width;
  const size = o.title.length > 70 ? 54 : o.title.length > 36 ? 68 : 84;
  font(700, size);
  const title = wrapText(o.title, W - M * 2, wide, 3);
  font(400, 32);
  const desc = wrapText(o.desc, W - M * 2, wide, 2);
  const total = title.length * size * 1.12 + (desc.length ? 8 + desc.length * 44 : 0);
  let y = (H - (o.site || o.logo ? 70 : 0) - total) / 2 + size * 0.85;
  g.fillStyle = o.fg;
  g.textBaseline = 'alphabetic';
  g.textAlign = mid ? 'center' : 'left';
  font(700, size);
  for (const l of title) { g.fillText(l, x, y); y += size * 1.12; }
  y += 8;
  font(400, 32);
  g.globalAlpha = 0.8;
  for (const l of desc) { g.fillText(l, x, y); y += 44; }
  g.globalAlpha = 1;
  font(600, 28);
  let sx = mid ? (W - wide(o.site) - (o.logo ? 62 : 0)) / 2 : M;
  g.textAlign = 'left';
  if (o.logo) {
    try {
      const { canvas: l } = await drawBlob(o.logo);
      const k = 44 / Math.max(l.width, l.height);
      g.drawImage(l, sx, H - M - 34, l.width * k, l.height * k);
      sx += 62;
    } catch { /* logo illisible : on s'en passe */ }
  }
  g.fillText(o.site, sx, H - M - 2);
}

export function shareView({ st, ctx, body, guard, dropZone, show, saveBlob, debounce, field, select, color, range }) {
  const o = st.og;
  const c = h('canvas', { class: 'share-canvas', role: 'img', 'aria-label': 'Aperçu de l\'image de partage' });
  // Chaque rendu se fait à part puis est copié : deux rendus rapprochés ne peuvent pas se mélanger.
  let run = 0;
  const render = async () => { const t = h('canvas'); await drawShare(t, o); return t; };
  const redraw = debounce(guard(async () => { const mine = ++run, t = await render(); if (mine === run) { c.width = t.width; c.height = t.height; c.getContext('2d').drawImage(t, 0, 0); } }), 60);
  const set = (k) => (v) => { o[k] = v; redraw(); };
  const text = (k, label, area) => field(label, h(area ? 'textarea' : 'input', { type: area ? null : 'text', rows: area ? 2 : null, value: o[k], oninput: (e) => set(k)(e.target.value) }));
  const prefill = async () => {
    const p = await identity();
    Object.assign(o, { title: p.title, desc: p.desc, site: p.site, url: p.url, logo: null });
    if (/^#[0-9a-f]{6}$/i.test(p.color)) {
      o.bg = p.color;
      // Texte noir sur un fond clair, blanc sinon.
      const [r, v, b] = [1, 3, 5].map((i) => parseInt(p.color.slice(i, i + 2), 16));
      o.fg = r * 0.299 + v * 0.587 + b * 0.114 > 150 ? '#0a0a0a' : '#ffffff';
    }
    try { o.logo = toBlob(await loadImageBytes(p.icon, { tabId: p.tabId })); } catch { /* pas d'icône */ }
    if (st.view === 'share') show('share');
  };
  const imageUrl = () => { try { return new URL('/partage.png', o.url).href; } catch { return 'https://exemple.fr/partage.png'; } };
  add(body, c,
    h('div', { class: 'row wrap' },
      btn('Télécharger (PNG)', guard(async () => saveBlob((clean(o.site) || 'site') + '-partage.png', await toPng(await render()))), { kind: 'primary', ic: 'download' }),
      btn('Copier les balises', () => copy(ctx, shareTags({ ...o, image: imageUrl() }), 'Balises copiées'), { ic: 'copy' }),
      btn('Reprendre la page', guard(prefill), { ic: 'refresh' })),
    h('section', { class: 'card' }, text('title', 'Titre'), text('desc', 'Description', true),
      h('div', { class: 'opts' }, text('site', 'Nom du site'), field('Alignement', select([['left', 'À gauche'], ['center', 'Centré']], o.align, set('align'))), color('Fond', o.bg, set('bg')), color('Texte', o.fg, set('fg')))),
    dropZone(o.photo ? 'Changer la photo de fond' : 'Ajouter une photo de fond', 'image/*', false),
    o.photo ? h('section', { class: 'card' }, range('Voile sur la photo', o.veil, 0, 90, set('veil'), ' %'), btn('Retirer la photo', () => { o.photo = null; show('share'); })) : null,
    small('1200 × 630 px, la taille attendue par Facebook, LinkedIn, X, WhatsApp et Discord. Les balises supposent le fichier à la racine du site, sous le nom partage.png.'));
  redraw();
  if (!o.filled) { o.filled = true; prefill().catch(() => { o.title ||= 'Titre de la page'; if (st.view === 'share') show('share'); }); }
}
