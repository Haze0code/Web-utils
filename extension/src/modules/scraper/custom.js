import { french as uiFrench, trUi } from '../../core/locale.js';
// Scraper: extraction by custom selector (CSS or XPath) and pagination by URL pattern.
import { h, clear, icon } from '../../core/dom.js';
import { getActiveTab, hostOf, isInjectable } from '../../core/page.js';
import { parseHtml } from '../../core/parse.js';
import { downloadCsv, downloadJson, copyTsv, fileStem } from '../../core/export.js';
import { pickElement } from '../../core/picker.js';
import { imageColumns, imagesOfRows } from '../../core/images.js';
import { cell, gallery, lightbox } from '../../core/gallery.js';
import { toCsv } from '../../core/export.js';
import { seg } from '../../core/ui.js';

/**
 * Self-contained extraction (injectable): spec = { item, fields: [{ name, sel, attr }] }.
 * item: selector of the repeated elements (CSS or XPath). sel: relative selector (empty = the element itself).
 * attr: 'text' | 'html' | attribute name (href, src…). Relative URLs are made absolute.
 */
export function extractCustom(spec, doc, baseUrl) {
  const d = doc || document;
  const base = baseUrl || (d.location ? d.location.href : '');
  const isX = (s) => /^(\.\.?\/|\/|\()/.test(String(s || '').trim());
  const all = (sel, ctx) => {
    if (!sel) return [ctx];
    if (isX(sel)) { const r = d.evaluate(sel, ctx, null, 7, null); const o = []; for (let i = 0; i < r.snapshotLength; i++) o.push(r.snapshotItem(i)); return o; }
    return [...ctx.querySelectorAll(sel)];
  };
  const val = (el, attr) => {
    if (!el) return '';
    if (!attr || attr === 'text') return (typeof document !== 'undefined' && d === document && el.innerText != null ? el.innerText : el.textContent || '').replace(/\s+/g, ' ').trim();
    if (attr === 'html') return el.innerHTML.trim();
    const v = el.getAttribute(attr) || '';
    if (/^(href|src|action|poster|data-src)$/.test(attr) && v) { try { return new URL(v, base).href; } catch { return v; } }
    return v.trim();
  };
  const items = all(spec.item, d.documentElement || d);
  const fields = spec.fields && spec.fields.length ? spec.fields : [{ name: 'text', sel: '', attr: 'text' }];
  return items.slice(0, 5000).map((it) => Object.fromEntries(fields.map((f) => [f.name || 'field', val(all(f.sel, it)[0], f.attr)])));
}

/** Generic selector for "all elements like this one": removes the last :nth-child. */
export function generalize(css) {
  const parts = String(css).split(' > ');
  for (let i = parts.length - 1; i >= 0; i--) if (/:nth-child\(\d+\)$/.test(parts[i])) { parts[i] = parts[i].replace(/:nth-child\(\d+\)$/, ''); return parts.join(' > '); }
  return css;
}

/** Page URLs: pattern with {page} (e.g. https://site.com/list?page={page}). */
export function pageUrls(pattern, from, to, step = 1) {
  const out = [];
  const a = Math.max(0, +from || 1), b = Math.max(a, +to || a), s = Math.max(1, +step || 1);
  for (let p = a; p <= b && out.length < 200; p += s) out.push(pattern.replace(/\{page\}/g, String(p)));
  return out;
}

export function customScraper(ctx) {
  const st = { item: '', fields: [{ name: trUi('text', "texte"), sel: '', attr: 'text' }], preview: null, pages: { on: false, pattern: '', from: 1, to: 5, step: 1 }, running: false, stop: false, rows: null, progress: '', error: '', view: 'table', gallery: {}, host: 'images' };
  const el = h('section', { class: 'card custom-scraper' });

  async function tab() { const t = await getActiveTab(); if (!t || !isInjectable(t.url)) throw new Error(trUi('Open an ordinary web page.', "Ouvre une page web ordinaire.")); st.host = hostOf(t.url); return t; }
  const colsOf = (rows) => Object.keys(rows[0] || {}).map((k) => ({ key: k, name: k }));
  const spec = () => ({ item: st.item.trim(), fields: st.fields.filter((f) => f.name.trim()) });

  async function pick() {
    try {
      const t = await tab();
      ctx.toast(trUi('Click one of the elements to extract', "Clique sur un des éléments à extraire"));
      const r = await chrome.scripting.executeScript({ target: { tabId: t.id }, func: pickElement, args: [trUi('Click an item in the list · Esc to cancel', "Clique sur un élément de la liste · Échap pour annuler")] });
      const p = r && r[0] && r[0].result;
      if (!p) return;
      st.item = generalize(p.css);
      await test();
    } catch (e) { ctx.toast(e.message, 'error'); }
  }

  async function test() {
    st.error = '';
    try {
      if (!st.item.trim()) throw new Error(trUi('Enter an element selector.', "Indique un sélecteur d'éléments."));
      const t = await tab();
      const r = await chrome.scripting.executeScript({ target: { tabId: t.id }, func: extractCustom, args: [spec()] });
      st.preview = (r && r[0] && r[0].result) || [];
    } catch (e) { st.preview = null; st.error = e.message; }
    render();
  }

  async function run() {
    st.error = '';
    st.running = true;
    st.stop = false;
    st.rows = [];
    st.gallery = {};
    try {
      const t = await tab();
      if (!st.pages.on) {
        const r = await chrome.scripting.executeScript({ target: { tabId: t.id }, func: extractCustom, args: [spec()] });
        st.rows = (r && r[0] && r[0].result) || [];
      } else {
        if (!/\{page\}/.test(st.pages.pattern)) throw new Error(trUi('The URL pattern must contain {page}.', "Le motif d'URL doit contenir {page}."));
        const urls = pageUrls(st.pages.pattern, st.pages.from, st.pages.to, st.pages.step);
        for (let i = 0; i < urls.length && !st.stop; i++) {
          st.progress = (uiFrench ? `Page ${i + 1} / ${urls.length} · ${st.rows.length} lignes` : `Page ${i + 1} / ${urls.length} · ${st.rows.length} rows`);
          render();
          try {
            const res = await fetch(urls[i], { credentials: 'include' });
            const doc = parseHtml(await res.text());
            const rows = extractCustom(spec(), doc, urls[i]).map((r) => ({ ...r, page_url: urls[i] }));
            st.rows.push(...rows);
            if (!rows.length && i > 0) { st.progress = trUi('Empty page: stopping.', "Page vide : arrêt."); break; }
          } catch (e) { st.error = 'Page ' + urls[i] + trUi(': ', " : ") + e.message; }
          await new Promise((ok) => setTimeout(ok, 800));
        }
      }
    } catch (e) { st.error = e.message; }
    st.running = false;
    st.progress = '';
    render();
  }

  function render() {
    clear(el);
    const field = (f, i) => h('div', { class: 'kvedit-row custom-field' },
      h('input', { type: 'text', value: f.name, placeholder: trUi('Column', "Colonne"), oninput: (e) => (f.name = e.target.value) }),
      h('input', { type: 'text', class: 'mono', value: f.sel, placeholder: trUi('Sub-selector (empty = element)', "Sous-sélecteur (vide = élément)"), oninput: (e) => (f.sel = e.target.value) }),
      h('select', { onchange: (e) => (f.attr = e.target.value) }, [['text', trUi('Text', "Texte")], ['href', trUi('Link (href)', "Lien (href)")], ['src', 'Image (src)'], ['html', 'HTML'], ['title', 'title'], ['alt', 'alt'], ['content', 'content'], ['datetime', 'datetime'], ['data-id', 'data-id']].map(([v, l]) => h('option', { value: v, selected: f.attr === v }, l))),
      h('button', { class: 'icon-btn', title: trUi('Remove', "Retirer"), 'aria-label': trUi('Remove', "Retirer"), onclick: () => (st.fields.splice(i, 1), render()) }, '×'));
    el.append(
      h('div', { class: 'card-head' }, h('h2', null, trUi('Custom selector', "Sélecteur personnalisé"))),
      h('p', { class: 'stats' }, trUi('To extract exactly what you want: point to the repeated elements (cards, rows…), then the columns to read in each one. CSS or XPath.', "Pour extraire exactement ce que tu veux : désigne les éléments répétés (cartes, lignes…), puis les colonnes à lire dans chacun. CSS ou XPath.")),
      h('div', { class: 'row' }, h('input', { type: 'text', class: 'mono grow', value: st.item, placeholder: trUi('.product-card  or  //ul[@id="list"]/li', ".product-card  ou  //ul[@id=\"list\"]/li"), oninput: (e) => (st.item = e.target.value) }), h('button', { class: 'btn', onclick: pick }, icon('target', 14), trUi('Choose', "Choisir"))),
      h('div', { class: 'kvedit' }, st.fields.map(field), h('button', { class: 'link-btn', onclick: () => (st.fields.push({ name: trUi('column ', "colonne ") + (st.fields.length + 1), sel: '', attr: 'text' }), render()) }, trUi('+ Add a column', "+ Ajouter une colonne"))),
      h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: st.pages.on, onchange: (e) => ((st.pages.on = e.target.checked), render()) }), trUi('Several pages (URL pattern)', "Plusieurs pages (motif d'URL)")),
      st.pages.on ? h('div', { class: 'stack' }, h('input', { type: 'text', class: 'mono', value: st.pages.pattern, placeholder: trUi('https://example.com/products?page={page}', "https://exemple.fr/produits?page={page}"), oninput: (e) => (st.pages.pattern = e.target.value) }),
        h('div', { class: 'opts3' }, ...[['from', trUi('From', "De")], ['to', trUi('To', "À")], ['step', trUi('Step', "Pas")]].map(([k, l]) => h('label', { class: 'field' }, l, h('input', { type: 'number', min: 0, value: st.pages[k], oninput: (e) => (st.pages[k] = +e.target.value) })))),
        h('p', { class: 'stats' }, trUi('Each page is downloaded with your cookies, one every 0.8 s (200 at most). Content added by JavaScript after loading is not seen.', "Chaque page est téléchargée avec tes cookies, une toutes les 0,8 s (200 au plus). Le contenu ajouté par JavaScript après chargement n'est pas vu."))) : null,
      st.error ? h('p', { class: 'notice error' }, icon('alert'), h('span', null, st.error)) : null,
      h('div', { class: 'row' }, h('button', { class: 'btn', onclick: test, disabled: st.running }, trUi('Test on this page', "Tester sur cette page")), st.running ? h('button', { class: 'btn danger', onclick: () => (st.stop = true) }, icon('stop'), trUi('Stop', "Arrêter")) : h('button', { class: 'btn primary', onclick: run }, icon('play'), trUi('Extract', "Extraire"))),
      st.progress ? h('p', { class: 'stats' }, st.progress) : null,
      st.preview && !st.rows ? table(st.preview, 5, st.preview.length + trUi(' element(s) found on this page', " élément(s) trouvé(s) sur cette page")) : null,
      st.rows && !st.running ? h('div', { class: 'stack' }, results(), st.rows.length ? h('div', { class: 'row' },
        h('button', { class: 'btn grow', onclick: async () => downloadCsv(fileStem(hostOf((await getActiveTab()).url), 'selection'), st.rows) }, icon('download'), 'CSV'),
        h('button', { class: 'btn grow', onclick: async () => downloadJson(fileStem(hostOf((await getActiveTab()).url), 'selection'), st.rows) }, icon('download'), 'JSON'),
        h('button', { class: 'btn grow', onclick: () => copyTsv(st.rows).then(() => ctx.toast(trUi('Copied for a spreadsheet', "Copié pour un tableur"))) }, icon('copy'), trUi('Copy', "Copier"))) : null) : null,
    );
  }

  /** Results: table, or photos when a column contains some. */
  function results() {
    const imgs = st.rows.length ? imagesOfRows(st.rows, colsOf(st.rows)) : [];
    if (!imgs.length) return table(st.rows, 20, st.rows.length + trUi(' row(s) extracted', " ligne(s) extraite(s)"));
    const withFiles = (files) => [{ name: trUi('table.csv', "tableau.csv"), content: '\ufeff' + toCsv(st.rows.map((row, i) => ({ ...row, image_file: imgs.filter((x) => x.rows.includes(i) && files.has(x.url)).map((x) => 'images/' + files.get(x.url)).join(' ') }))) }];
    return h('div', { class: 'stack' }, seg([['table', trUi('Table', "Tableau")], ['gallery', 'Photos', imgs.length]], st.view, (v) => ((st.view = v), render())),
      st.view === 'gallery' ? gallery(imgs, ctx, { host: st.host, extra: withFiles, state: st.gallery }) : table(st.rows, 20, st.rows.length + trUi(' row(s) extracted', " ligne(s) extraite(s)")));
  }

  function table(rows, limit, caption) {
    if (!rows.length) return h('p', { class: 'notice' }, trUi('No matching element.', "Aucun élément ne correspond."));
    const cols = Object.keys(rows[0]);
    const pics = new Set(imageColumns(rows, colsOf(rows)).map((c) => c.key));
    const imgs = imagesOfRows(rows, colsOf(rows));
    const zoom = (url) => lightbox(imgs, Math.max(0, imgs.findIndex((x) => x.url === url)), ctx, { host: st.host });
    return h('div', { class: 'stack' }, h('p', { class: 'stats' }, caption), h('div', { class: 'tbl-wrap' }, h('table', null, h('thead', null, h('tr', null, cols.map((c) => h('th', null, c)))), h('tbody', null, rows.slice(0, limit).map((r) => h('tr', null, cols.map((c) => h('td', null, cell(r[c], { image: pics.has(c), onImage: zoom, max: 120 })))))))));
  }

  render();
  // Table or list chosen through the "Scrape this table or list" context menu.
  chrome.storage.local.get('scraper:pendingCustom').then(async (r) => {
    const p = r['scraper:pendingCustom'];
    if (!p) return;
    await chrome.storage.local.remove('scraper:pendingCustom');
    if (Date.now() - p.at > 60000) return;
    st.item = p.item;
    st.fields = p.fields && p.fields.length ? p.fields : st.fields;
    const d = el.closest('details');
    if (d) d.open = true;
    await test();
    el.scrollIntoView({ block: 'start' });
  });
  return el;
}
