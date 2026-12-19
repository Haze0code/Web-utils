import { french as uiFrench, trUi } from '../../core/locale.js';
// Image studio, "Photo info" (EXIF), "SVG" and "Video" (still frames) views.
import { h, clear } from '../../core/dom.js';
import { download } from '../../core/export.js';
import { add, btn, card, copy, fmtBytes, kv, notice, small, trunc } from '../../core/ui.js';
import { drawBlob, extFor } from '../../core/images.js';
import { lightbox, openUrl } from '../../core/gallery.js';
import { describeMeta, readMeta, stripMeta } from './lib/meta.js';
import { optimizeSvg, svgToDataUri, svgToJsx } from './lib/svg.js';
import { toPng } from './brand.js';

export function metaView({ st, body, dropZone, zipUp, saveBlob, stemOf, bytesOf }) {
  add(body, dropZone(st.items.length ? trUi('Add photos', "Ajouter des photos") : trUi('Choose photos', "Choisir des photos"), 'image/jpeg,image/png,image/webp'));
  if (!st.items.length) return void add(body, small(trUi('Shows what a photo quietly reveals (place, date, camera, author), then removes it all without quality loss.', "Montre ce qu'une photo révèle sans qu'on le voie (lieu, date, appareil, auteur), puis retire tout sans perte de qualité.")));
  const box = h('div', { class: 'stack' });
  add(body, box);
  (async () => {
    const ready = [];
    for (const it of st.items) {
      const bytes = await bytesOf(it.blob), m = readMeta(bytes), rows = describeMeta(m);
      const name = stemOf(it.name) + trUi('-clean.', "-propre.") + extFor('', it.blob.type);
      const blob = m.bytes ? new Blob([stripMeta(bytes)], { type: it.blob.type }) : null;
      if (blob) ready.push([name, blob]);
      add(box, card(trunc(it.name, 50), fmtBytes(it.blob.size),
        m.gps ? notice((uiFrench ? `Position enregistrée : ${m.gps.lat}, ${m.gps.lon}${m.gps.alt != null ? ' · altitude ' + m.gps.alt + ' m' : ''}` : `Location recorded: ${m.gps.lat}, ${m.gps.lon}${m.gps.alt != null ? ' · altitude ' + m.gps.alt + ' m' : ''}`), 'error') : null,
        rows.length ? kv(rows) : null,
        m.extras.length ? h('ul', { class: 'plain' }, m.extras.map((x) => h('li', null, x))) : null,
        blob ? null : small(m.kind ? trUi('No hidden information in this image.', "Aucune information cachée dans cette image.") : trUi('Unsupported format (JPG, PNG and WebP only).', "Format non pris en charge (JPG, PNG et WebP seulement).")),
        h('div', { class: 'row wrap' },
          blob ? btn(trUi('Download without this information', "Télécharger sans ces infos"), () => saveBlob(name, blob), { kind: 'primary', ic: 'download' }) : null,
          m.gps ? btn(trUi('See on a map', "Voir sur une carte"), () => openUrl(`https://www.openstreetmap.org/?mlat=${m.gps.lat}&mlon=${m.gps.lon}#map=16/${m.gps.lat}/${m.gps.lon}`), { ic: 'external', title: trUi('Opens OpenStreetMap, which therefore receives the location', "Ouvre OpenStreetMap, qui reçoit donc la position") }) : null)));
    }
    if (ready.length > 1) box.prepend(btn((uiFrench ? `Tout nettoyer (${ready.length})` : `Clean all (${ready.length})`), () => zipUp(ready, trUi('clean-photos', "photos-propres")), { ic: 'download' }));
  })().catch((e) => add(box, notice(e.message, 'error')));
}

export function svgView({ st, ctx, body, guard, dropZone, saveBlob, debounce, gain, field, select, check }) {
  const s = st.svg, out = h('div', { class: 'stack' });
  const dataUrl = (t) => 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(t);
  const toBitmap = guard(async (svg) => {
    const { img } = await drawBlob(new Blob([svg], { type: 'image/svg+xml' }));
    const w = img.naturalWidth || 1, hh = img.naturalHeight || 1, k = 1024 / Math.max(w, hh);
    const c = h('canvas');
    c.width = Math.round(w * k);
    c.height = Math.round(hh * k);
    const big = new Image();
    big.src = dataUrl(svg);
    await big.decode();
    c.getContext('2d').drawImage(big, 0, 0, c.width, c.height);
    saveBlob(s.name + '.png', await toPng(c));
  });
  const run = () => {
    clear(out);
    if (!s.text.trim()) return;
    let r;
    try { r = optimizeSvg(s.text, { digits: +s.digits, dims: s.dims }); } catch (e) { return void add(out, notice(e.message, 'error')); }
    const a = new Blob([s.text]).size, b = new Blob([r.svg]).size;
    const fig = (t, label) => h('figure', null, h('img', { src: dataUrl(t), alt: '' }), h('figcaption', null, label));
    add(out, h('div', { class: 'before-after' }, fig(s.text, trUi('Before · ', "Avant · ") + fmtBytes(a)), fig(r.svg, (uiFrench ? `Après · ${fmtBytes(b)} (${gain(a, b)})` : `After · ${fmtBytes(b)} (${gain(a, b)})`))),
      r.removed.length ? small(trUi('Removed: ', "Retiré : ") + r.removed.join(', ') + '.') : null,
      h('div', { class: 'row wrap' },
        btn(trUi('Download', "Télécharger"), () => download(s.name + '.svg', r.svg, 'image/svg+xml'), { kind: 'primary', ic: 'download' }),
        btn(trUi('Copy', "Copier"), () => copy(ctx, r.svg, trUi('SVG copied', "SVG copié")), { ic: 'copy' }),
        btn('PNG', () => toBitmap(r.svg), { ic: 'download', title: trUi('1024 px wide', "1024 px de côté") }),
        btn(trUi('For CSS', "Pour le CSS"), () => copy(ctx, `url("${svgToDataUri(r.svg)}")`, trUi('Copied for background-image', "Copié pour background-image")), { ic: 'copy' }),
        btn(trUi('React component', "Composant React"), () => copy(ctx, svgToJsx(r.svg), trUi('Component copied', "Composant copié")), { ic: 'copy' })),
      h('pre', { class: 'code' }, r.svg.slice(0, 20000)));
  };
  const go = debounce(run, 120);
  const ta = h('textarea', { rows: 5, class: 'mono', placeholder: '<svg …>', spellcheck: 'false', oninput: (e) => { s.text = e.target.value; go(); } });
  ta.value = s.text;
  add(body, dropZone(trUi('Choose an SVG file', "Choisir un fichier SVG"), '.svg,image/svg+xml', false), field(trUi('or paste its code', "ou colle son code"), ta),
    h('div', { class: 'opts' }, field(trUi('Path precision', "Précision du tracé"), select([[1, trUi('1 decimal (smaller)', "1 décimale (plus léger)")], [2, trUi('2 decimals', "2 décimales")], [3, trUi('3 decimals (faithful)', "3 décimales (fidèle)")]], s.digits, (v) => { s.digits = v; go(); })),
      check(trUi('Free size (keep viewBox only)', "Taille libre (garder seulement viewBox)"), s.dims, (v) => { s.dims = v; go(); })), out);
  run();
}

export function videoView({ st, ctx, body, guard, dropZone, receive, show, zipUp, saveBlob, blobUrl }) {
  const v = st.vid;
  add(body, dropZone(v.url ? trUi('Change video', "Changer de vidéo") : trUi('Choose a video', "Choisir une vidéo"), 'video/*', false));
  if (!v.url) return void add(body, small(trUi('Extracts still images from a video on your computer. For a video playing on the page, use "Current frame" in the Media player.', "Extrait des images fixes d'une vidéo de ton ordinateur. Pour une vidéo en cours dans la page, utilise « Image actuelle » dans le lecteur de Médias.")), btn(trUi('Open Media', "Ouvrir Médias"), () => ctx.open('media'), { ic: 'media' }));
  const vid = h('video', { src: v.url, controls: true, class: 'studio-video', preload: 'auto' });
  const grid = h('div', { class: 'stack' });
  const grab = async () => {
    const c = h('canvas');
    c.width = vid.videoWidth;
    c.height = vid.videoHeight;
    if (!c.width) throw new Error(trUi('Chrome cannot read this video.', "Chrome ne sait pas lire cette vidéo."));
    c.getContext('2d').drawImage(vid, 0, 0);
    const t = vid.currentTime, b = await toPng(c);
    v.frames.push({ t, blob: b, url: blobUrl(b), title: v.name + '-' + t.toFixed(2).replace('.', '_') + 's' });
    draw();
  };
  const seek = (t) => new Promise((ok, ko) => {
    if (Math.abs(vid.currentTime - t) < 0.001) return ok();
    const timer = setTimeout(() => ko(new Error(trUi('The video is not responding.', "La vidéo ne répond pas."))), 10000);
    vid.addEventListener('seeked', () => { clearTimeout(timer); ok(); }, { once: true });
    vid.currentTime = t;
  });
  const spread = guard(async () => {
    vid.pause();
    const d = vid.duration;
    if (!isFinite(d)) throw new Error(trUi('Unknown duration: capture the images one by one.', "Durée inconnue : capture les images une par une."));
    for (let i = 0; i < v.n; i++) { await seek(((i + 0.5) * d) / v.n); await grab(); }
  });
  function draw() {
    clear(grid);
    if (!v.frames.length) return;
    add(grid,
      h('div', { class: 'media-grid' }, v.frames.map((f, i) => h('div', { class: 'media-item' }, h('button', { class: 'media-thumb', title: trUi('View larger', "Voir en grand"), 'aria-label': trUi('View image ', "Voir l'image ") + (i + 1), onclick: () => lightbox(v.frames, i, ctx, { host: 'studio' }) }, h('img', { src: f.url, alt: '' })), h('span', { class: 'media-title' }, f.t.toFixed(2).replace('.', ',') + ' s')))),
      h('div', { class: 'row wrap' },
        btn(v.frames.length > 1 ? (uiFrench ? `Tout télécharger (${v.frames.length})` : `Download all (${v.frames.length})`) : trUi('Download', "Télécharger"), () => (v.frames.length === 1 ? saveBlob(v.frames[0].title + '.png', v.frames[0].blob) : zipUp(v.frames.map((f) => [f.title + '.png', f.blob]), v.name + '-images')), { kind: 'primary', ic: 'download' }),
        btn(trUi('Edit', "Retoucher"), () => { const files = v.frames.map((f) => new File([f.blob], f.title + '.png', { type: 'image/png' })); show('convert'); receive(files); }, { ic: 'studio' }),
        btn(trUi('Clear', "Vider"), () => { v.frames = []; draw(); })));
  }
  add(body, vid,
    h('div', { class: 'row wrap' }, btn(trUi('Capture this frame', "Capturer cette image"), guard(grab), { kind: 'primary', ic: 'capture' }), btn(trUi('Spread over the duration', "Répartir sur la durée"), spread, { ic: 'media' }),
      h('label', { class: 'check' }, trUi('Count', "Nombre"), h('input', { type: 'number', min: 2, max: 60, value: v.n, class: 'short', oninput: (e) => (v.n = Math.min(60, Math.max(2, +e.target.value || 6))) }))), grid);
  draw();
}
