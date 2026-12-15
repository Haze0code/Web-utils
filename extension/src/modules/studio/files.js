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
  add(body, dropZone(st.items.length ? 'Add photos' : 'Choose photos', 'image/jpeg,image/png,image/webp'));
  if (!st.items.length) return void add(body, small('Shows what a photo quietly reveals (place, date, camera, author), then removes it all without quality loss.'));
  const box = h('div', { class: 'stack' });
  add(body, box);
  (async () => {
    const ready = [];
    for (const it of st.items) {
      const bytes = await bytesOf(it.blob), m = readMeta(bytes), rows = describeMeta(m);
      const name = stemOf(it.name) + '-clean.' + extFor('', it.blob.type);
      const blob = m.bytes ? new Blob([stripMeta(bytes)], { type: it.blob.type }) : null;
      if (blob) ready.push([name, blob]);
      add(box, card(trunc(it.name, 50), fmtBytes(it.blob.size),
        m.gps ? notice(`Location recorded: ${m.gps.lat}, ${m.gps.lon}${m.gps.alt != null ? ' · altitude ' + m.gps.alt + ' m' : ''}`, 'error') : null,
        rows.length ? kv(rows) : null,
        m.extras.length ? h('ul', { class: 'plain' }, m.extras.map((x) => h('li', null, x))) : null,
        blob ? null : small(m.kind ? 'No hidden information in this image.' : 'Unsupported format (JPG, PNG and WebP only).'),
        h('div', { class: 'row wrap' },
          blob ? btn('Download without this information', () => saveBlob(name, blob), { kind: 'primary', ic: 'download' }) : null,
          m.gps ? btn('See on a map', () => openUrl(`https://www.openstreetmap.org/?mlat=${m.gps.lat}&mlon=${m.gps.lon}#map=16/${m.gps.lat}/${m.gps.lon}`), { ic: 'external', title: 'Opens OpenStreetMap, which therefore receives the location' }) : null)));
    }
    if (ready.length > 1) box.prepend(btn(`Clean all (${ready.length})`, () => zipUp(ready, 'clean-photos'), { ic: 'download' }));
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
    add(out, h('div', { class: 'before-after' }, fig(s.text, 'Before · ' + fmtBytes(a)), fig(r.svg, `After · ${fmtBytes(b)} (${gain(a, b)})`)),
      r.removed.length ? small('Removed: ' + r.removed.join(', ') + '.') : null,
      h('div', { class: 'row wrap' },
        btn('Download', () => download(s.name + '.svg', r.svg, 'image/svg+xml'), { kind: 'primary', ic: 'download' }),
        btn('Copy', () => copy(ctx, r.svg, 'SVG copied'), { ic: 'copy' }),
        btn('PNG', () => toBitmap(r.svg), { ic: 'download', title: '1024 px wide' }),
        btn('For CSS', () => copy(ctx, `url("${svgToDataUri(r.svg)}")`, 'Copied for background-image'), { ic: 'copy' }),
        btn('React component', () => copy(ctx, svgToJsx(r.svg), 'Component copied'), { ic: 'copy' })),
      h('pre', { class: 'code' }, r.svg.slice(0, 20000)));
  };
  const go = debounce(run, 120);
  const ta = h('textarea', { rows: 5, class: 'mono', placeholder: '<svg …>', spellcheck: 'false', oninput: (e) => { s.text = e.target.value; go(); } });
  ta.value = s.text;
  add(body, dropZone('Choose an SVG file', '.svg,image/svg+xml', false), field('or paste its code', ta),
    h('div', { class: 'opts' }, field('Path precision', select([[1, '1 decimal (smaller)'], [2, '2 decimals'], [3, '3 decimals (faithful)']], s.digits, (v) => { s.digits = v; go(); })),
      check('Free size (keep viewBox only)', s.dims, (v) => { s.dims = v; go(); })), out);
  run();
}

export function videoView({ st, ctx, body, guard, dropZone, receive, show, zipUp, saveBlob, blobUrl }) {
  const v = st.vid;
  add(body, dropZone(v.url ? 'Change video' : 'Choose a video', 'video/*', false));
  if (!v.url) return void add(body, small('Extracts still images from a video on your computer. For a video playing on the page, use "Current frame" in the Media player.'), btn('Open Media', () => ctx.open('media'), { ic: 'media' }));
  const vid = h('video', { src: v.url, controls: true, class: 'studio-video', preload: 'auto' });
  const grid = h('div', { class: 'stack' });
  const grab = async () => {
    const c = h('canvas');
    c.width = vid.videoWidth;
    c.height = vid.videoHeight;
    if (!c.width) throw new Error('Chrome cannot read this video.');
    c.getContext('2d').drawImage(vid, 0, 0);
    const t = vid.currentTime, b = await toPng(c);
    v.frames.push({ t, blob: b, url: blobUrl(b), title: v.name + '-' + t.toFixed(2).replace('.', '_') + 's' });
    draw();
  };
  const seek = (t) => new Promise((ok, ko) => {
    if (Math.abs(vid.currentTime - t) < 0.001) return ok();
    const timer = setTimeout(() => ko(new Error('The video is not responding.')), 10000);
    vid.addEventListener('seeked', () => { clearTimeout(timer); ok(); }, { once: true });
    vid.currentTime = t;
  });
  const spread = guard(async () => {
    vid.pause();
    const d = vid.duration;
    if (!isFinite(d)) throw new Error('Unknown duration: capture the images one by one.');
    for (let i = 0; i < v.n; i++) { await seek(((i + 0.5) * d) / v.n); await grab(); }
  });
  function draw() {
    clear(grid);
    if (!v.frames.length) return;
    add(grid,
      h('div', { class: 'media-grid' }, v.frames.map((f, i) => h('div', { class: 'media-item' }, h('button', { class: 'media-thumb', title: 'View larger', 'aria-label': 'View image ' + (i + 1), onclick: () => lightbox(v.frames, i, ctx, { host: 'studio' }) }, h('img', { src: f.url, alt: '' })), h('span', { class: 'media-title' }, f.t.toFixed(2).replace('.', ',') + ' s')))),
      h('div', { class: 'row wrap' },
        btn(v.frames.length > 1 ? `Download all (${v.frames.length})` : 'Download', () => (v.frames.length === 1 ? saveBlob(v.frames[0].title + '.png', v.frames[0].blob) : zipUp(v.frames.map((f) => [f.title + '.png', f.blob]), v.name + '-images')), { kind: 'primary', ic: 'download' }),
        btn('Edit', () => { const files = v.frames.map((f) => new File([f.blob], f.title + '.png', { type: 'image/png' })); show('convert'); receive(files); }, { ic: 'studio' }),
        btn('Clear', () => { v.frames = []; draw(); })));
  }
  add(body, vid,
    h('div', { class: 'row wrap' }, btn('Capture this frame', guard(grab), { kind: 'primary', ic: 'capture' }), btn('Spread over the duration', spread, { ic: 'media' }),
      h('label', { class: 'check' }, 'Count', h('input', { type: 'number', min: 2, max: 60, value: v.n, class: 'short', oninput: (e) => (v.n = Math.min(60, Math.max(2, +e.target.value || 6))) }))), grid);
  draw();
}
