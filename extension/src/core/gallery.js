import { french as uiFrench, trUi } from './locale.js';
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
    try { const src = URL.createObjectURL(toBlob(await loadImageBytes(url, { tabId: await tabIdOf() }))); img.addEventListener('load', () => URL.revokeObjectURL(src), { once: true }); img.src = src; } catch { img.replaceWith(h('span', { class: 'media-ph', title: trUi('Unreadable image', "Image illisible") }, '?')); }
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
  const box = h('div', { class: 'lightbox', role: 'dialog', 'aria-modal': 'true', 'aria-label': trUi('Image preview', "Aperçu de l'image"), tabindex: '-1' });
  const pos = h('span', { class: 'stats grow' });
  const ib = (ic, label, fn) => h('button', { class: 'icon-btn', title: label, 'aria-label': label, onclick: fn }, icon(ic));
  const many = items.length > 1;
  add(box, h('div', { class: 'lb-bar' }, pos, many ? ib('back', trUi('Previous image', "Image précédente"), () => go(-1)) : null, many ? ib('chevron', trUi('Next image', "Image suivante"), () => go(1)) : null, ib('close', trUi('Close', "Fermer"), close)), pic, cap, acts);

  function go(d) { i = (i + d + items.length) % items.length; draw(); }
  const bytes = async () => (blob ||= toBlob(await loadImageBytes(items[i].url, { tabId: await tabIdOf() })));
  const guard = (fn) => async () => { try { await fn(); } catch (e) { ctx.toast(e.message, 'error'); } };

  function draw() {
    const it = items[i], mine = ++run;
    blob = null;
    pos.textContent = many ? (uiFrench ? `${i + 1} sur ${items.length}` : `${i + 1} of ${items.length}`) : '';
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
      btn(trUi('Download', "Télécharger"), guard(async () => { const r = await downloadImages([it], { host, tabId: await tabIdOf() }); if (r.failed[0]) throw new Error(r.failed[0].error); ctx.toast(trUi('Image downloaded', "Image téléchargée")); }), { kind: 'primary', ic: 'download' }),
      isHttp(it.url) ? btn(trUi('Open photo', "Ouvrir la photo"), () => openUrl(it.url), { ic: 'external' }) : null,
      it.link ? btn(trUi('Linked page', "Page liée"), () => openUrl(it.link), { ic: 'links', title: it.link }) : null,
      btn(trUi('Copy image', "Copier l'image"), guard(async () => { await copyImage(await bytes()); ctx.toast(trUi('Image copied', "Image copiée")); }), { ic: 'copy' }),
      it.svg ? btn(trUi('Copy SVG code', "Copier le code SVG"), () => copy(ctx, it.svg, trUi('SVG copied', "SVG copié")), { ic: 'copy' }) : !isHttp(it.url) ? null : btn(trUi('Copy address', "Copier l'adresse"), () => copy(ctx, it.url, trUi('Address copied', "Adresse copiée")), { ic: 'links' }),
      originalCandidates(it.url).length ? btn(trUi('Original version', "Version d'origine"), guard(async () => {
        const r = await loadImageBytes(it.url, { original: true, tabId: await tabIdOf() });
        if (!r.upgraded) throw new Error(trUi('No larger version found.', "Pas de version plus grande trouvée."));
        openUrl(r.url);
      }), { ic: 'search', title: trUi('Looks for the full-size image and opens it', "Cherche l'image non réduite et l'ouvre") }) : null,
      host === 'studio' ? null : btn(trUi('Edit', "Retoucher"), guard(async () => { const b = await bytes(); close(); sendTo(ctx, 'studio', { files: [new File([b], (it.title || 'image') + '.' + extFor(it.url, b.type), { type: b.type })] }); }), { ic: 'studio' }),
      !isHttp(it.url) ? null : btn(trUi('Show on page', "Voir dans la page"), guard(async () => {
        const id = await tabIdOf();
        const sel = id != null && (it.sel || (await runInPage(id, findImage, [it.url])));
        if (!sel || !(await runInPage(id, flashElement, [sel, it.title || 'Image']))) throw new Error(trUi('This image is not visible on the open page.', "Cette image n'est pas visible dans la page ouverte."));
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
  if (image && (isHttp(v) || isDataImage(v))) return h('button', { class: 'cell-img', title: trUi('View larger', "Voir en grand"), 'aria-label': trUi('View image larger', "Voir l'image en grand"), onclick: () => onImage && onImage(v) }, thumb(v));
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
  if (!items.length) return add(el, notice(trUi('No images in these results.', "Aucune image dans ces résultats.")));
  const grid = h('div', { class: 'media-grid' });
  const bar = h('div', { class: 'stack' });
  const chosen = () => (st.sel.size ? items.filter((x) => st.sel.has(x.url)) : items);

  async function run() {
    const list = chosen();
    st.busy = true; st.stop = false; st.text = trUi('Preparing…', "Préparation…"); drawBar();
    try {
      const r = await downloadImages(list, { host, naming: st.naming, original: st.original, as: st.as, extra, zipName, tabId: await tabIdOf(), stopped: () => st.stop, onProgress: (d, t, s) => { st.text = `${d} / ${t}` + (s ? ' · ' + fmtBytes(s) : ''); const p = bar.querySelector('.dl-progress'); if (p) p.textContent = st.text; } });
      st.failed = r.failed;
      ctx.toast(r.ok ? (uiFrench ? `${r.ok} image${r.ok > 1 ? 's' : ''} dans Téléchargements/web-utils` : `${r.ok} image${r.ok > 1 ? 's' : ''} in Downloads/web-utils`) : trUi('No image could be downloaded', "Aucune image n'a pu être téléchargée"), r.ok ? 'info' : 'error');
    } catch (e) { ctx.toast(trUi('Download failed: ', "Téléchargement impossible : ") + e.message, 'error'); }
    st.busy = false;
    drawBar();
  }

  function drawBar() {
    clear(bar);
    const n = st.sel.size;
    if (st.busy) return add(bar, h('div', { class: 'row' }, btn(trUi('Stop', "Arrêter"), () => (st.stop = true), { kind: 'danger', ic: 'stop' }), h('span', { class: 'stats dl-progress', role: 'status' }, st.text)));
    const opt = (key, list) => h('select', { onchange: (e) => (st[key] = e.target.value) }, list.map(([v, l]) => h('option', { value: v, selected: st[key] === v }, l)));
    add(bar,
      h('div', { class: 'row wrap' },
        btn(n ? (uiFrench ? `Télécharger la sélection (${n})` : `Download selection (${n})`) : (uiFrench ? `Télécharger les ${items.length} images` : `Download all ${items.length} images`), run, { kind: 'primary', ic: 'download' }),
        n ? btn(trUi('Deselect all', "Tout désélectionner"), () => { st.sel.clear(); drawBar(); drawGrid(); }) : null,
        btn(trUi('Edit', "Retoucher"), async () => {
          const list = chosen().slice(0, 100);
          st.busy = true; st.text = trUi('Reading images…', "Lecture des images…"); drawBar();
          const tabId = await tabIdOf(), files = [];
          for (const [i, it] of list.entries()) { if (st.stop) break; try { const r = await loadImageBytes(it.url, { tabId, original: st.original }); files.push(new File([r.bytes], (it.title || 'image-' + (i + 1)) + '.' + extFor(it.url, r.type), { type: r.type })); } catch { /* unreadable image: ignored */ } }
          st.busy = false; st.stop = false;
          if (!files.length) { drawBar(); return ctx.toast(trUi('No readable image', "Aucune image lisible"), 'error'); }
          sendTo(ctx, 'studio', { files });
        }, { ic: 'studio', title: trUi('Compress, resize or convert in Image studio', "Compresser, redimensionner ou convertir dans le Studio image") })),
      h('details', { class: 'foot' }, h('summary', null, trUi('Download options', "Options de téléchargement")),
        h('div', { class: 'opts' },
          h('label', null, 'Format', opt('as', [['zip', trUi('One ZIP archive', "Une archive ZIP")], ['files', trUi('Separate files', "Des fichiers séparés")]])),
          h('label', null, trUi('Names', "Noms"), opt('naming', [['title', trUi('Row title', "Titre de la ligne")], ['file', trUi('Original name', "Nom d'origine")], ['number', trUi('Numbers', "Numéros")]])),
          h('label', { class: 'check wide' }, h('input', { type: 'checkbox', checked: st.original, onchange: (e) => (st.original = e.target.checked) }), trUi('Look for the original (larger) version of each image', "Chercher la version d'origine (plus grande) de chaque image"))),
        extra ? small(trUi('The archive also includes the table (CSV), with the file name next to each row.', "L'archive contient aussi le tableau (CSV), avec le nom du fichier en face de chaque ligne.")) : null),
      st.failed && st.failed.length ? h('details', { class: 'foot' }, h('summary', null, st.failed.length + trUi(' image(s) not downloaded', " image(s) non téléchargée(s)")), h('ul', { class: 'plain' }, st.failed.slice(0, 50).map((f) => h('li', null, h('a', { href: f.url, target: '_blank', rel: 'noopener noreferrer' }, trunc(f.url, 90)), trUi(': ', " : ") + f.error)))) : null);
  }

  function drawGrid() {
    clear(grid);
    items.slice(0, st.shown).forEach((x, i) => {
      const box = h('input', { type: 'checkbox', checked: st.sel.has(x.url), 'aria-label': trUi('Select ', "Sélectionner ") + (x.title || trUi('image ', "l'image ") + (i + 1)), onchange: (e) => { if (e.target.checked) st.sel.add(x.url); else st.sel.delete(x.url); item.classList.toggle('on', e.target.checked); drawBar(); } });
      const item = h('div', { class: 'media-item' + (st.sel.has(x.url) ? ' on' : '') },
        h('label', { class: 'media-check' }, box),
        h('button', { class: 'media-thumb', title: trUi('View larger', "Voir en grand"), 'aria-label': trUi('View larger: ', "Voir en grand : ") + (x.title || 'image ' + (i + 1)), onclick: () => lightbox(items, i, ctx, { host }) }, thumb(x.url)),
        x.title ? h('span', { class: 'media-title', title: x.title }, x.title) : null);
      add(grid, item);
    });
  }
  const more = h('div');
  const drawMore = () => { clear(more); if (items.length > st.shown) add(more, btn((uiFrench ? `Afficher plus (${items.length - st.shown} restantes)` : `Show more (${items.length - st.shown} left)`), () => { st.shown += limit; drawGrid(); drawMore(); })); };
  drawBar(); drawGrid(); drawMore();
  return add(el, bar, grid, more);
}
