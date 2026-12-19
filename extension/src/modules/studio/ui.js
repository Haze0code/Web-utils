import { french as uiFrench, trUi } from '../../core/locale.js';
// Image studio: convert and compress in batches, favicons, share image, photo info (EXIF), SVG, images from a video.
// Everything happens in the panel: no file is sent.
import { h, clear, icon } from '../../core/dom.js';
import { getActiveTab, isInjectable } from '../../core/page.js';
import { download } from '../../core/export.js';
import { add, btn, copy, fmtBytes, notice, seg, small, trunc } from '../../core/ui.js';
import { clean, copyImage, dedupeNames, extFor, loadImageBytes, pool, sniff } from '../../core/images.js';
import { lightbox } from '../../core/gallery.js';
import { makeZip } from '../../core/zip.js';
import { take } from '../../core/handoff.js';
import { EXT, FORMATS, RATIOS, convert } from './lib/convert.js';
import { stripMeta } from './lib/meta.js';
import { faviconView, shareView } from './brand.js';
import { metaView, svgView, videoView } from './files.js';

export async function peek() { return null; }

const VIEWS = [['convert', trUi('Convert', "Convertir")], ['favicon', 'Favicons'], ['share', trUi('Share image', "Image de partage")], ['meta', trUi('Photo info', "Infos photo")], ['svg', 'SVG'], ['video', trUi('Video', "Vidéo")]];
const stemOf = (n) => clean(String(n || 'image').replace(/\.[a-z0-9]{2,5}$/i, '')) || 'image';
const bytesOf = async (b) => new Uint8Array(await b.arrayBuffer());
const debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };
const gain = (a, b) => (b < a ? '−' + Math.round((1 - b / a) * 100) + trUi('%', " %") : b === a ? trUi('same size', "même poids") : trUi('larger by ', "plus lourd de ") + Math.round((b / a - 1) * 100) + trUi('%', " %"));
const ibtn = (ic, label, on, disabled = false) => h('button', { class: 'icon-btn', title: label, 'aria-label': label, disabled, onclick: on }, icon(ic, 16));

// Fields shared by all views of the Studio.
const field = (label, node) => h('label', { class: 'field' }, label, node);
const select = (list, value, on) => h('select', { onchange: (e) => on(e.target.value) }, list.map(([v, l]) => h('option', { value: v, selected: String(v) === String(value) }, l)));
const num = (value, on, ph = trUi('any', "libre")) => h('input', { type: 'number', min: 0, max: 16000, value: value || '', placeholder: ph, oninput: (e) => on(Math.max(0, +e.target.value || 0)) });
const check = (label, value, on) => h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: value, onchange: (e) => on(e.target.checked) }), label);
const color = (label, value, on) => h('label', { class: 'field' }, label, h('input', { type: 'color', value, oninput: (e) => on(e.target.value) }));
const range = (label, value, min, max, on, unit = '') => {
  const out = h('b', null, value + unit);
  return h('label', { class: 'field' }, h('span', { class: 'row' }, h('span', { class: 'grow' }, label), out), h('input', { type: 'range', min, max, value, oninput: (e) => { out.textContent = e.target.value + unit; on(+e.target.value); } }));
};

export function mount(root, ctx) {
  const st = {
    view: 'convert', items: [], run: 0,
    opt: { format: 'image/webp', quality: 82, maxW: 0, maxH: 0, ratio: '', maxKo: 0, rotate: 0, background: '', strip: true },
    fav: { src: null, text: '', bg: '#0a0a0a', fg: '#ffffff', fill: false, pad: 10, round: 18, name: '' },
    og: { title: '', desc: '', site: '', url: '', bg: '#0a0a0a', fg: '#ffffff', align: 'left', photo: null, logo: null, veil: 55, filled: false },
    svg: { text: '', digits: 2, dims: false, name: 'image' },
    vid: { url: '', name: '', n: 6, frames: [] },
  };
  const urls = new Set();
  const blobUrl = (b) => { const u = URL.createObjectURL(b); urls.add(u); return u; };
  const file = h('input', { type: 'file', hidden: true, onchange: () => { receive([...file.files]); file.value = ''; } });
  const nav = h('div');
  const body = h('div', { class: 'stack' });
  const el = h('div', { class: 'studio stack' }, nav, body, file);
  add(root, el);
  const guard = (fn) => async (...a) => { try { return await fn(...a); } catch (e) { ctx.toast((e && e.message) || String(e), 'error'); } };

  // ---------- File input: picking, drag and drop, pasting ----------
  const dropZone = (text, accept, multiple = true) => h('button', { class: 'drop', onclick: () => { file.accept = accept; file.multiple = multiple; file.click(); } }, icon('upload', 20), h('span', null, h('b', null, text), h('small', null, trUi('Drop, paste (Ctrl+V) or click to choose', "Glisse, colle (Ctrl+V) ou clique pour choisir"))));

  async function receive(files) {
    files = files.filter(Boolean);
    if (!files.length) return;
    const v = st.view;
    if (files[0].type.startsWith('video/') || v === 'video') {
      const f = files.find((x) => x.type.startsWith('video/'));
      if (!f) return ctx.toast(trUi('Choose a video file', "Choisis un fichier vidéo"), 'error');
      Object.assign(st.vid, { url: blobUrl(f), name: stemOf(f.name), frames: [] });
      return show('video');
    }
    const good = [];
    for (const f of files) { const b = await bytesOf(f); const type = sniff(b); if (type) good.push({ name: f.name || 'image', blob: new Blob([b], { type }) }); }
    if (!good.length) return ctx.toast(trUi('No image recognized in these files', "Aucune image reconnue dans ces fichiers"), 'error');
    if (good.length < files.length) ctx.toast(files.length - good.length + trUi(' file(s) ignored: not images', " fichier(s) ignoré(s) : ce ne sont pas des images"), 'error');
    if (v === 'svg') {
      const s = good.find((x) => x.blob.type === 'image/svg+xml');
      if (!s) return ctx.toast(trUi('This file is not an SVG', "Ce fichier n'est pas un SVG"), 'error');
      Object.assign(st.svg, { text: await s.blob.text(), name: stemOf(s.name) });
    } else if (v === 'favicon') st.fav.src = good[0].blob;
    else if (v === 'share') st.og.photo = good[0].blob;
    else st.items.push(...good.map((g) => ({ ...g, url: blobUrl(g.blob), crop: null, out: null, error: '' })));
    show(v);
  }
  const fromUrl = guard(async (u) => {
    const t = await getActiveTab();
    const r = await loadImageBytes(u, { tabId: t && isInjectable(t.url) ? t.id : null });
    let name = 'image';
    try { name = decodeURIComponent(new URL(u).pathname.split('/').pop()) || name; } catch { /* unreadable name */ }
    await receive([new File([r.bytes], name, { type: r.type })]);
  });
  const onPaste = (e) => {
    const files = [...(e.clipboardData ? e.clipboardData.files : [])];
    if (files.length) { e.preventDefault(); receive(files); return; }
    const t = ((e.clipboardData && e.clipboardData.getData('text')) || '').trim();
    if (/^https?:\/\/\S+$/.test(t) && !/^(INPUT|TEXTAREA)$/.test(e.target.tagName)) { e.preventDefault(); fromUrl(t); }
  };
  document.addEventListener('paste', onPaste);
  el.addEventListener('dragover', (e) => { if ([...(e.dataTransfer ? e.dataTransfer.types : [])].includes('Files')) { e.preventDefault(); el.classList.add('dragging'); } });
  el.addEventListener('dragleave', (e) => { if (!el.contains(e.relatedTarget)) el.classList.remove('dragging'); });
  el.addEventListener('drop', (e) => { el.classList.remove('dragging'); if (e.dataTransfer.files.length) { e.preventDefault(); receive([...e.dataTransfer.files]); } });

  const zipUp = guard(async (files, name) => {
    const names = dedupeNames(files.map(([n]) => n));
    const zip = makeZip(await Promise.all(files.map(async ([, b], i) => ({ name: names[i], content: typeof b === 'string' ? b : await bytesOf(b) }))));
    download(name + '.zip', zip, 'application/zip');
  });
  const saveBlob = (name, blob) => download(name, blob, blob.type);

  // ---------- Convert ----------
  function convertView() {
    const o = st.opt;
    const list = h('div', { class: 'stack' });
    const foot = h('div', { class: 'row wrap' });
    const qual = range(trUi('Quality', "Qualité"), o.quality, 10, 100, (v) => { o.quality = v; redo(); }, trUi('%', " %"));
    const sync = () => (qual.hidden = o.format === 'image/png');
    const outName = (it) => stemOf(it.name) + '.' + (EXT[it.out.type] || extFor('', it.out.type));

    async function convertAll() {
      const run = ++st.run;
      for (const it of st.items) { it.out = null; it.error = ''; }
      drawList();
      await pool(st.items.slice(), 3, async (it) => {
        if (run !== st.run) return;
        try {
          const r = await convert(it.blob, { ...o, quality: o.quality / 100, crop: it.crop });
          if (r.kept && o.strip) { try { r.blob = new Blob([stripMeta(await bytesOf(r.blob))], { type: r.blob.type }); } catch { /* format with no known metadata */ } }
          if (run === st.run) it.out = r;
        } catch (e) { if (run === st.run) it.error = e.message; }
        if (run === st.run) drawList();
      });
    }
    const redo = debounce(convertAll, 250);
    const set = (k) => (v) => { o[k] = v; sync(); redo(); };

    function row(it) {
      const out = it.out;
      const zoom = () => lightbox(st.items.map((x) => ({ url: x.out ? (x.out.url ||= blobUrl(x.out.blob)) : x.url, title: stemOf(x.name) })), st.items.indexOf(it), ctx, { host: 'studio' });
      return h('div', { class: 'conv' },
        h('button', { class: 'cell-img big', title: trUi('View larger', "Voir en grand"), 'aria-label': trUi('View ', "Voir ") + it.name + trUi(' larger', " en grand"), onclick: zoom }, h('img', { src: it.url, alt: '' })),
        h('div', { class: 'conv-text' }, h('b', null, trunc(it.name, 60)),
          it.error ? h('small', { class: 'danger-text' }, it.error)
            : out ? h('small', null, `${out.w} × ${out.h} · ${fmtBytes(it.blob.size)} → ${fmtBytes(out.blob.size)} · ${out.kept ? trUi('already optimal, kept', "déjà optimale, gardée") : gain(it.blob.size, out.blob.size)}`) : h('small', null, trUi('Converting…', "Conversion…")),
          o.maxKo && out && out.blob.size > o.maxKo * 1024 ? h('small', { class: 'danger-text' }, trUi('Above the requested size', "Au-dessus du poids demandé")) : null),
        h('div', { class: 'conv-acts' },
          ibtn('download', trUi('Download', "Télécharger"), () => saveBlob(outName(it), it.out.blob), !out),
          ibtn('studio', it.crop ? trUi('Change crop', "Modifier le recadrage") : trUi('Crop by hand', "Recadrer à la main"), () => cropper(it, redo)),
          ibtn('close', trUi('Remove from list', "Retirer de la liste"), () => { st.items.splice(st.items.indexOf(it), 1); if (st.items.length) drawList(); else show('convert'); })));
    }
    function drawList() {
      clear(list); clear(foot);
      if (!st.items.length) return;
      const done = st.items.filter((x) => x.out), all = done.length === st.items.length;
      const settled = st.items.every((x) => x.out || x.error);
      const before = done.reduce((n, x) => n + x.blob.size, 0), after = done.reduce((n, x) => n + x.out.blob.size, 0);
      add(list, h('p', { class: 'stats', role: 'status' }, settled ? [h('b', null, fmtBytes(before) + ' → ' + fmtBytes(after)), ' · ' + gain(before, after), all ? '' : (uiFrench ? ` · ${st.items.length - done.length} en échec` : ` · ${st.items.length - done.length} failed`)] : (uiFrench ? `Conversion ${done.length} / ${st.items.length}…` : `Converting ${done.length} / ${st.items.length}…`)), st.items.map(row));
      add(foot,
        btn(done.length > 1 ? (uiFrench ? `Tout télécharger (${done.length})` : `Download all (${done.length})`) : trUi('Download', "Télécharger"), () => (done.length === 1 ? saveBlob(outName(done[0]), done[0].out.blob) : zipUp(done.map((it) => [outName(it), it.out.blob]), 'images')), { kind: 'primary', ic: 'download', disabled: !settled || !done.length }),
        st.items.length === 1 ? btn(trUi('Copy image', "Copier l'image"), guard(async () => { await copyImage(done[0].out.blob); ctx.toast(trUi('Image copied', "Image copiée")); }), { ic: 'copy', disabled: !all }) : null,
        btn(trUi('Remove all', "Tout retirer"), () => { st.run++; st.items = []; show('convert'); }));
    }

    add(body, dropZone(st.items.length ? trUi('Add images', "Ajouter des images") : trUi('Choose images', "Choisir des images"), 'image/*'));
    if (!st.items.length) return add(body, small(trUi('Compress, resize and convert one or a hundred images at once. From the Scraper or Media, the "Edit" button sends them straight here.', "Compresse, redimensionne et convertit une ou cent images d'un coup. Depuis le Scraper ou Médias, le bouton « Retoucher » les envoie directement ici.")));
    add(body, h('section', { class: 'card' },
      h('div', { class: 'opts' }, field('Format', select(FORMATS, o.format, set('format'))), field(trUi('Max width (px)', "Largeur max (px)"), num(o.maxW, set('maxW')))),
      qual,
      h('details', { class: 'foot' }, h('summary', null, trUi('More options', "Plus d'options")), h('div', { class: 'opts' },
        field('Proportions', select(RATIOS, o.ratio, set('ratio'))),
        field(trUi('Max height (px)', "Hauteur max (px)"), num(o.maxH, set('maxH'))),
        field(trUi('Max size (KB)', "Poids max (Ko)"), num(o.maxKo, set('maxKo'))),
        field('Rotation', select([[0, trUi('None', "Aucune")], [90, trUi('90° right', "90° à droite")], [180, '180°'], [270, trUi('90° left', "90° à gauche")]], o.rotate, (v) => set('rotate')(+v))),
        field(trUi('Background behind transparency', "Fond derrière la transparence"), select([['', trUi('Keep (white for JPG)', "Garder (blanc en JPG)")], ['#ffffff', trUi('White', "Blanc")], ['#000000', trUi('Black', "Noir")]], o.background, set('background')))),
      check(trUi('Remove hidden information (GPS, camera)', "Retirer les infos cachées (GPS, appareil)"), o.strip, set('strip')))), list, foot);
    if (st.items.some((x) => x.blob.type === 'image/gif')) add(body, small(trUi('Animated GIF: only the first frame is converted.', "GIF animé : seule la première image est convertie.")));
    sync();
    if (st.items.some((x) => !x.out)) convertAll(); else drawList();
  }

  /** Manual crop: draw a rectangle on the image; the chosen proportion is respected. */
  function cropper(it, done) {
    let rect = it.crop ? { ...it.crop } : null, from = null;
    const img = h('img', { src: it.url, alt: '', draggable: 'false' });
    const sel = h('div', { class: 'crop-sel' });
    const pad = h('div', { class: 'crop-pad' }, img, sel);
    const info = h('span', { class: 'stats grow' });
    const draw = () => {
      sel.hidden = !rect;
      if (rect) Object.assign(sel.style, { left: rect.x * 100 + '%', top: rect.y * 100 + '%', width: rect.w * 100 + '%', height: rect.h * 100 + '%' });
      info.textContent = rect ? `${Math.round(rect.w * img.naturalWidth)} × ${Math.round(rect.h * img.naturalHeight)} px` : trUi('Draw a rectangle on the image', "Trace un rectangle sur l'image");
    };
    const unit = (v) => Math.min(1, Math.max(0, v));
    const at = (e) => { const r = pad.getBoundingClientRect(); return [unit((e.clientX - r.left) / r.width), unit((e.clientY - r.top) / r.height)]; };
    pad.addEventListener('pointerdown', (e) => { e.preventDefault(); pad.setPointerCapture(e.pointerId); from = at(e); });
    pad.addEventListener('pointermove', (e) => {
      if (!from) return;
      const p = at(e);
      let w = Math.abs(p[0] - from[0]), hh = Math.abs(p[1] - from[1]);
      const [a, b] = st.opt.ratio.split(':').map(Number);
      const room = [p[0] < from[0] ? from[0] : 1 - from[0], p[1] < from[1] ? from[1] : 1 - from[1]];
      if (a && b) { const k = (a / b) * (img.naturalHeight / img.naturalWidth); w = Math.min(Math.max(w, hh * k), room[0], room[1] * k); hh = w / k; }
      rect = { x: p[0] < from[0] ? from[0] - w : from[0], y: p[1] < from[1] ? from[1] - hh : from[1], w, h: hh };
      draw();
    });
    pad.addEventListener('pointerup', () => { from = null; if (rect && (rect.w < 0.01 || rect.h < 0.01)) rect = null; draw(); });
    img.addEventListener('load', draw);
    const box = h('div', { class: 'lightbox', role: 'dialog', 'aria-modal': 'true', 'aria-label': trUi('Crop', "Recadrer"), tabindex: '-1', onkeydown: (e) => e.key === 'Escape' && box.remove() },
      h('div', { class: 'lb-bar' }, info, ibtn('close', trUi('Close', "Fermer"), () => box.remove())), h('div', { class: 'lb-pic' }, pad),
      h('div', { class: 'row wrap' }, btn(trUi('Apply', "Appliquer"), () => { it.crop = rect; box.remove(); done(); }, { kind: 'primary', ic: 'check' }), btn(trUi('Whole image', "Image entière"), () => { rect = null; draw(); })));
    document.body.append(box);
    box.focus();
    draw();
  }

  // ---------- Assembly ----------
  // Tools shared with the other views (brand.js, files.js).
  const kit = { st, ctx, body, guard, dropZone, receive, show, zipUp, saveBlob, blobUrl, stemOf, bytesOf, debounce, gain, field, select, num, check, color, range };
  const DRAW = { convert: convertView, favicon: () => faviconView(kit), share: () => shareView(kit), meta: () => metaView(kit), svg: () => svgView(kit), video: () => videoView(kit) };
  function show(v) {
    st.view = DRAW[v] ? v : 'convert';
    clear(nav);
    add(nav, seg(VIEWS, st.view, show));
    clear(body);
    try { DRAW[st.view](); } catch (e) { add(body, notice(e.message, 'error')); }
  }
  const sent = take('studio');
  if (sent && sent.view) st.view = sent.view;
  if (sent && sent.text) st.svg.text = sent.text;
  show(st.view);
  if (sent && sent.files) receive(sent.files);
  if (sent && (sent.url || sent.dataUrl)) fromUrl(sent.url || sent.dataUrl);
  // Image chosen through the "Edit this image" context menu.
  chrome.storage.local.get('studio:pending').then(async (r) => {
    const p = r['studio:pending'];
    if (!p) return;
    await chrome.storage.local.remove('studio:pending');
    if (Date.now() - p.at < 60000) fromUrl(p.url);
  });
  return { unmount() { st.run++; document.removeEventListener('paste', onPaste); for (const u of urls) URL.revokeObjectURL(u); } };
}
