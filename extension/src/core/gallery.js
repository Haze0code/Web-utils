// Image gallery and viewer, shared by the Scraper and Media.
// items : [{ url, title?, link?, sel?, w?, h? }]
import { h, clear, icon } from './dom.js';
import { add, btn, copy, fmtBytes, notice, runInPage, small, trunc } from './ui.js';
import { flashElement } from './picker.js';
import { getActiveTab, isInjectable } from './page.js';
import { copyImage, downloadImages, extFor, isDataImage, isHttp, loadImageBytes, originalCandidates, toBlob } from './images.js';
import { sendTo } from './handoff.js';

const tabIdOf = async () => { const t = await getActiveTab().catch(() => null); return t && isInjectable(t.url) ? t.id : null; };
export const openUrl = (url) => chrome.tabs.create({ url, active: true });

/** Thumbnail. If the site refuses to serve the image to the panel, the page itself reads it once. */
function thumb(url) {
  const img = h('img', { src: url, alt: '', loading: 'lazy' });
  img.addEventListener('error', async () => {
    try { const src = URL.createObjectURL(toBlob(await loadImageBytes(url, { tabId: await tabIdOf() }))); img.addEventListener('load', () => URL.revokeObjectURL(src), { once: true }); img.src = src; } catch { img.replaceWith(h('span', { class: 'media-ph', title: 'Unreadable image' }, '?')); }
  }, { once: true });
  return img;
}

/** Outlines in the page the image that has this address. Self-contained function: returns a selector, or ''. */
function findImage(url) {
  const path = (el) => { const p = []; while (el && el.nodeType === 1 && el !== document.documentElement) { let i = 1; for (let s = el.previousElementSibling; s; s = s.previousElementSibling) if (s.tagName === el.tagName) i++; p.unshift(el.tagName.toLowerCase() + ':nth-of-type(' + i + ')'); el = el.parentElement; } return p.join(' > '); };
  const abs = (u) => { try { return new URL(u, location.href).href; } catch { return ''; } };
  for (const i of document.images) if (i.currentSrc === url || i.src === url || (i.srcset || '').split(',').some((s) => abs(s.trim().split(/\s+/)[0]) === url) || abs(i.dataset.src || '') === url) return path(i);
  for (const el of document.querySelectorAll('body *')) { const b = getComputedStyle(el).backgroundImage; if (b.includes('url(') && b.includes(url)) return path(el); }
  return '';
}

/** Full-panel viewer: arrows to browse, Escape to close. */
export function lightbox(items, start, ctx, { host = 'images' } = {}) {
  let i = start, blob = null, run = 0;
  const before = document.activeElement;
  const pic = h('div', { class: 'lb-pic' });
  const cap = h('div', { class: 'lb-cap' });
  const acts = h('div', { class: 'row wrap' });
  const box = h('div', { class: 'lightbox', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Image preview', tabindex: '-1' });
  const pos = h('span', { class: 'stats grow' });
  const ib = (ic, label, fn) => h('button', { class: 'icon-btn', title: label, 'aria-label': label, onclick: fn }, icon(ic));
  const many = items.length > 1;
  add(box, h('div', { class: 'lb-bar' }, pos, many ? ib('back', 'Previous image', () => go(-1)) : null, many ? ib('chevron', 'Next image', () => go(1)) : null, ib('close', 'Close', close)), pic, cap, acts);

  function go(d) { i = (i + d + items.length) % items.length; draw(); }
  const bytes = async () => (blob ||= toBlob(await loadImageBytes(items[i].url, { tabId: await tabIdOf() })));
  const guard = (fn) => async () => { try { await fn(); } catch (e) { ctx.toast(e.message, 'error'); } };

  function draw() {
    const it = items[i], mine = ++run;
    blob = null;
    pos.textContent = many ? `${i + 1} of ${items.length}` : '';
    const meta = h('small', null, '');
    const info = { dim: it.w ? it.w + ' × ' + it.h : '', size: it.bytes ? fmtBytes(it.bytes) : '', type: extFor(it.url).toUpperCase() };
    const line = () => (meta.textContent = [info.dim, info.type, info.size].filter(Boolean).join(' · '));
    line();
    const img = h('img', { src: it.url, alt: it.title || '' });
    img.addEventListener('load', () => { info.dim = img.naturalWidth + ' × ' + img.naturalHeight; line(); });
    // Fallback: some sites refuse direct display, but the page itself can always read the image.
    img.addEventListener('error', guard(async () => { const b = await bytes(); if (mine === run) img.src = URL.createObjectURL(b); }), { once: true });
    bytes().then((b) => { if (mine === run) { info.size = fmtBytes(b.size); info.type = extFor(it.url, b.type).toUpperCase(); line(); } }).catch(() => {});
    clear(pic); add(pic, img);
    clear(cap); add(cap, it.title ? h('b', null, trunc(it.title, 140)) : null, meta, !isHttp(it.url) ? null : h('a', { class: 'mono', href: it.url, target: '_blank', rel: 'noopener noreferrer' }, trunc(it.url, 160)));
    clear(acts);
    add(acts,
      btn('Download', guard(async () => { const r = await downloadImages([it], { host, tabId: await tabIdOf() }); if (r.failed[0]) throw new Error(r.failed[0].error); ctx.toast('Image downloaded'); }), { kind: 'primary', ic: 'download' }),
      isHttp(it.url) ? btn('Open photo', () => openUrl(it.url), { ic: 'external' }) : null,
      it.link ? btn('Linked page', () => openUrl(it.link), { ic: 'links', title: it.link }) : null,
      btn('Copy image', guard(async () => { await copyImage(await bytes()); ctx.toast('Image copied'); }), { ic: 'copy' }),
      it.svg ? btn('Copy SVG code', () => copy(ctx, it.svg, 'SVG copied'), { ic: 'copy' }) : !isHttp(it.url) ? null : btn('Copy address', () => copy(ctx, it.url, 'Address copied'), { ic: 'links' }),
      originalCandidates(it.url).length ? btn('Original version', guard(async () => {
        const r = await loadImageBytes(it.url, { original: true, tabId: await tabIdOf() });
        if (!r.upgraded) throw new Error('No larger version found.');
        openUrl(r.url);
      }), { ic: 'search', title: 'Looks for the full-size image and opens it' }) : null,
      host === 'studio' ? null : btn('Edit', guard(async () => { const b = await bytes(); close(); sendTo(ctx, 'studio', { files: [new File([b], (it.title || 'image') + '.' + extFor(it.url, b.type), { type: b.type })] }); }), { ic: 'studio' }),
      !isHttp(it.url) ? null : btn('Show on page', guard(async () => {
        const id = await tabIdOf();
        const sel = id != null && (it.sel || (await runInPage(id, findImage, [it.url])));
        if (!sel || !(await runInPage(id, flashElement, [sel, it.title || 'Image']))) throw new Error('This image is not visible on the open page.');
      }), { ic: 'target' }));
  }
  function key(e) {
    if (e.key === 'Escape') { e.preventDefault(); close(); } else if (many && e.key === 'ArrowRight') go(1);
    else if (many && e.key === 'ArrowLeft') go(-1);
    else if (e.key === 'Tab') {
      // The keyboard stays in the viewer while it is open.
      const f = [...box.querySelectorAll('button,a')];
      if (!e.shiftKey && document.activeElement === f[f.length - 1]) { e.preventDefault(); f[0].focus(); } else if (e.shiftKey && (document.activeElement === f[0] || document.activeElement === box)) { e.preventDefault(); f[f.length - 1].focus(); }
    }
  }
  function close() { run++; box.remove(); document.removeEventListener('keydown', key); if (before && before.focus) before.focus(); }
  document.addEventListener('keydown', key);
  draw();
  document.body.append(box);
  box.focus();
  return { close };
}

/** Table cell: clickable thumbnail for an image, link for an address, text otherwise. */
export function cell(value, { image = false, onImage = null, max = 160 } = {}) {
  const v = value == null ? '' : String(value);
  if (image && (isHttp(v) || isDataImage(v))) return h('button', { class: 'cell-img', title: 'View larger', 'aria-label': 'View image larger', onclick: () => onImage && onImage(v) }, thumb(v));
  if (isHttp(v)) return h('a', { href: v, target: '_blank', rel: 'noopener noreferrer', title: v }, v.replace(/^https?:\/\/(www\.)?/, ''));
  return trunc(v, max);
}

/**
 * Gallery with selection and batch download.
 * opts: { host, extra (files added to the ZIP), zipName, limit }. The state (selection, options) is kept in opts.state.
 */
export function gallery(items, ctx, { host = 'images', extra = null, zipName = '', state = {}, limit = 60 } = {}) {
  const st = Object.assign(state, { sel: state.sel || new Set(), naming: state.naming || 'title', as: state.as || 'zip', original: !!state.original, shown: state.shown || limit, busy: false, stop: false });
  const el = h('div', { class: 'stack gallery' });
  if (!items.length) return add(el, notice('No images in these results.'));
  const grid = h('div', { class: 'media-grid' });
  const bar = h('div', { class: 'stack' });
  const chosen = () => (st.sel.size ? items.filter((x) => st.sel.has(x.url)) : items);

  async function run() {
    const list = chosen();
    st.busy = true; st.stop = false; st.text = 'Preparing…'; drawBar();
    try {
      const r = await downloadImages(list, { host, naming: st.naming, original: st.original, as: st.as, extra, zipName, tabId: await tabIdOf(), stopped: () => st.stop, onProgress: (d, t, s) => { st.text = `${d} / ${t}` + (s ? ' · ' + fmtBytes(s) : ''); const p = bar.querySelector('.dl-progress'); if (p) p.textContent = st.text; } });
      st.failed = r.failed;
      ctx.toast(r.ok ? `${r.ok} image${r.ok > 1 ? 's' : ''} in Downloads/web-utils` : 'No image could be downloaded', r.ok ? 'info' : 'error');
    } catch (e) { ctx.toast('Download failed: ' + e.message, 'error'); }
    st.busy = false;
    drawBar();
  }

  function drawBar() {
    clear(bar);
    const n = st.sel.size;
    if (st.busy) return add(bar, h('div', { class: 'row' }, btn('Stop', () => (st.stop = true), { kind: 'danger', ic: 'stop' }), h('span', { class: 'stats dl-progress', role: 'status' }, st.text)));
    const opt = (key, list) => h('select', { onchange: (e) => (st[key] = e.target.value) }, list.map(([v, l]) => h('option', { value: v, selected: st[key] === v }, l)));
    add(bar,
      h('div', { class: 'row wrap' },
        btn(n ? `Download selection (${n})` : `Download all ${items.length} images`, run, { kind: 'primary', ic: 'download' }),
        n ? btn('Deselect all', () => { st.sel.clear(); drawBar(); drawGrid(); }) : null,
        btn('Edit', async () => {
          const list = chosen().slice(0, 100);
          st.busy = true; st.text = 'Reading images…'; drawBar();
          const tabId = await tabIdOf(), files = [];
          for (const [i, it] of list.entries()) { if (st.stop) break; try { const r = await loadImageBytes(it.url, { tabId, original: st.original }); files.push(new File([r.bytes], (it.title || 'image-' + (i + 1)) + '.' + extFor(it.url, r.type), { type: r.type })); } catch { /* unreadable image: ignored */ } }
          st.busy = false; st.stop = false;
          if (!files.length) { drawBar(); return ctx.toast('No readable image', 'error'); }
          sendTo(ctx, 'studio', { files });
        }, { ic: 'studio', title: 'Compress, resize or convert in Image studio' })),
      h('details', { class: 'foot' }, h('summary', null, 'Download options'),
        h('div', { class: 'opts' },
          h('label', null, 'Format', opt('as', [['zip', 'One ZIP archive'], ['files', 'Separate files']])),
          h('label', null, 'Names', opt('naming', [['title', 'Row title'], ['file', 'Original name'], ['number', 'Numbers']])),
          h('label', { class: 'check wide' }, h('input', { type: 'checkbox', checked: st.original, onchange: (e) => (st.original = e.target.checked) }), 'Look for the original (larger) version of each image')),
        extra ? small('The archive also includes the table (CSV), with the file name next to each row.') : null),
      st.failed && st.failed.length ? h('details', { class: 'foot' }, h('summary', null, st.failed.length + ' image(s) not downloaded'), h('ul', { class: 'plain' }, st.failed.slice(0, 50).map((f) => h('li', null, h('a', { href: f.url, target: '_blank', rel: 'noopener noreferrer' }, trunc(f.url, 90)), ': ' + f.error)))) : null);
  }

  function drawGrid() {
    clear(grid);
    items.slice(0, st.shown).forEach((x, i) => {
      const box = h('input', { type: 'checkbox', checked: st.sel.has(x.url), 'aria-label': 'Select ' + (x.title || 'image ' + (i + 1)), onchange: (e) => { if (e.target.checked) st.sel.add(x.url); else st.sel.delete(x.url); item.classList.toggle('on', e.target.checked); drawBar(); } });
      const item = h('div', { class: 'media-item' + (st.sel.has(x.url) ? ' on' : '') },
        h('label', { class: 'media-check' }, box),
        h('button', { class: 'media-thumb', title: 'View larger', 'aria-label': 'View larger: ' + (x.title || 'image ' + (i + 1)), onclick: () => lightbox(items, i, ctx, { host }) }, thumb(x.url)),
        x.title ? h('span', { class: 'media-title', title: x.title }, x.title) : null);
      add(grid, item);
    });
  }
  const more = h('div');
  const drawMore = () => { clear(more); if (items.length > st.shown) add(more, btn(`Show more (${items.length - st.shown} left)`, () => { st.shown += limit; drawGrid(); drawMore(); })); };
  drawBar(); drawGrid(); drawMore();
  return add(el, bar, grid, more);
}
