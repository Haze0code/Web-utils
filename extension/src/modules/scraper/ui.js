// Scraper interface: analyzes the page, suggests what can be extracted, then extracts and exports.
import { h, clear, icon } from '../../core/dom.js';
import { idleCard } from '../../core/idle.js';
import { getActiveTab, hostOf, isInjectable, callPage } from '../../core/page.js';
import { shapeRows, columnNames, downloadCsv, downloadJson, copyTsv, fileStem } from '../../core/export.js';
import { runExtraction, scanTab } from './runner.js';
import { enrich } from './enrich.js';
import { customScraper } from './custom.js';
import { imageColumns, imagesOfRows } from '../../core/images.js';
import { cell, gallery, lightbox } from '../../core/gallery.js';
import { seg } from '../../core/ui.js';
import { toCsv } from '../../core/export.js';

const KIND_LABEL = {
  'dom-list': 'List',
  table: 'Table',
  'json-ld': 'JSON-LD',
  microdata: 'Microdata',
  'embedded-json': 'Embedded JSON',
  meta: 'Metadata',
  feeds: 'Feeds',
  links: 'Links',
  images: 'Images',
  emails: 'Emails',
  phones: 'Phone numbers',
  social: 'Social',
  files: 'Files',
  headings: 'Headings',
};
const TYPE_LABEL = { text: 'text', number: 'number', price: 'price', date: 'date', time: 'time', url: 'link', image: 'image', email: 'e-mail', phone: 'phone', rating: 'rating', availability: 'stock' };
const PAGINATION_LABEL = { 'next-link': '"next" link', 'next-button': '"next" button', 'load-more': '"load more" button' };
const VISIBLE_SUGGESTIONS = 5;

/** Preview for the launcher: number of relevant suggestions on the page. */
export async function peek(ctx) {
  if (!(await ctx.auto())) return null;
  const tab = await ctx.getTab();
  if (!tab || !isInjectable(tab.url)) return null;
  const scan = await scanTab(tab.id);
  return { badge: scan.suggestions.filter((s) => s.confidence >= 45).length };
}

export function mount(root, ctx) {
  const st = {
    tab: null,
    scan: null,
    error: '',
    loading: false,
    selId: null,
    columns: [],
    showAll: false,
    opts: { multi: false, maxPages: 5, delay: 1000, scroll: true, scrollSeconds: 60, enrich: true },
    running: false,
    stop: false,
    progress: null,
    result: null,
    view: 'table',
    suppressUntil: 0,
  };

  const container = h('div', { class: 'scraper' });
  root.append(container, h('details', { class: 'foot custom-wrap' }, h('summary', null, 'Custom selector and URL pagination'), customScraper(ctx)));

  const selected = () => (st.scan ? st.scan.suggestions.find((s) => s.id === st.selId) : null);

  // ---------- Analysis ----------
  async function scan(keepSignature) {
    st.idle = false;
    st.loading = true;
    st.error = '';
    render();
    try {
      st.tab = await getActiveTab();
      if (!st.tab || !isInjectable(st.tab.url)) {
        st.scan = null;
        st.error = 'This page cannot be analyzed (internal browser page, extension store or empty tab). Open an ordinary website.';
        return;
      }
      st.scan = await scanTab(st.tab.id);
      const prev = keepSignature && st.scan.suggestions.find((s) => s.signature === keepSignature);
      const pick = prev || st.scan.suggestions[0];
      const oldCols = st.columns;
      if (pick) selectSource(pick.id, false);
      else st.selId = null;
      if (prev) {
        // Same source as before: names and checkboxes already changed are kept.
        st.columns = st.columns.map((c) => {
          const o = oldCols.find((x) => x.key === c.key);
          return o ? { ...c, name: o.name, selected: o.selected } : c;
        });
      }
    } catch (e) {
      st.scan = null;
      st.error = 'Analysis failed: ' + (e && e.message ? e.message : e);
    } finally {
      st.loading = false;
      render();
    }
  }

  function selectSource(id, redraw = true) {
    st.selId = id;
    const s = selected();
    st.columns = s ? s.columns.map((c) => ({ ...c })) : [];
    if (s && s.highlightable && st.tab) callPage(st.tab.id, 'highlight', id).catch(() => {});
    else if (st.tab) callPage(st.tab.id, 'clearHighlight').catch(() => {});
    if (redraw) render();
  }

  // ---------- Extraction ----------
  async function extract() {
    const source = selected();
    if (!source || st.running) return;
    st.running = true;
    st.stop = false;
    st.result = null;
    st.progress = { pages: 1, rows: 0 };
    render();
    const signature = source.signature;
    try {
      const out = await runExtraction({
        tab: st.tab,
        source: { ...source, columns: source.columns },
        opts: { multi: st.opts.multi, maxPages: st.opts.maxPages, delay: st.opts.delay, scroll: st.opts.scroll && canScroll(source), scrollSeconds: st.opts.scrollSeconds },
        onProgress: (p) => {
          st.progress = p;
          renderProgress();
        },
        shouldStop: () => st.stop,
      });
      const cols = st.columns.map((c) => ({ ...c }));
      const en = st.opts.enrich ? enrich(out.rows, cols) : { rows: out.rows, columns: cols, added: [] };
      st.result = { ...out, rows: en.rows, added: en.added, source: { kind: source.kind, label: source.label }, host: hostOf(st.tab.url), url: st.tab.url, columns: en.columns };
      st.gallery = {};
      // Source made of images: the gallery is more useful than the table.
      st.view = source.kind === 'images' ? 'gallery' : 'table';
      ctx.toast(`${out.rows.length} rows extracted`);
    } catch (e) {
      ctx.toast('Extraction failed: ' + (e && e.message ? e.message : e), 'error');
    } finally {
      st.running = false;
      st.progress = null;
      st.suppressUntil = Date.now() + 1500;
      await scan(signature);
    }
  }

  // ---------- Rendering ----------
  function pageInfo() {
    const tab = st.tab;
    return h(
      'section',
      { class: 'card' },
      h(
        'div',
        { class: 'page-info' },
        h('div', { class: 't' }, h('b', null, tab ? hostOf(tab.url) || tab.url : '…'), h('span', null, tab && tab.title ? tab.title : '')),
        h('button', { class: 'icon-btn', title: 'Analyze the page again', 'aria-label': 'Analyze the page again', disabled: st.running || st.loading, onclick: () => scan(st.scan && selected() ? selected().signature : null) }, icon('refresh')),
      ),
    );
  }

  function suggestionCard(s) {
    const level = s.confidence >= 70 ? 'High' : s.confidence >= 45 ? 'Medium' : 'Low';
    return h(
      'button',
      { class: 'sugg', 'aria-pressed': String(s.id === st.selId), disabled: st.running, onclick: () => selectSource(s.id) },
      h('span', { class: 'sugg-top' }, h('span', { class: 'sugg-label' }, s.label), h('span', { class: 'kind' }, KIND_LABEL[s.kind] || s.kind)),
      h(
        'span',
        { class: 'sugg-meta' },
        h('span', { class: 'meter', title: 'Confidence: ' + s.confidence + ' / 100' }, h('i', null, h('b', { style: `width:${s.confidence}%` })), 'Confidence ' + level.toLowerCase()),
        h('span', null, s.columns.length + ' colonnes'),
      ),
      s.hint ? h('span', { class: 'sugg-hint', title: s.hint }, s.hint) : null,
    );
  }

  function suggestionsSection() {
    const list = st.scan.suggestions;
    if (!list.length) {
      return h('p', { class: 'notice' }, icon('alert'), h('span', null, 'Nothing extractable detected on this page. Try a results page, a table or a product list.'));
    }
    const shown = st.showAll ? list : list.slice(0, VISIBLE_SUGGESTIONS);
    return h(
      'section',
      { class: 'card' },
      h('div', { class: 'card-head' }, h('h2', null, 'To extract on this page (' + list.length + ')')),
      h('div', { class: 'suggestions' }, shown.map(suggestionCard)),
      list.length > VISIBLE_SUGGESTIONS
        ? h('button', { class: 'link-btn', onclick: () => ((st.showAll = !st.showAll), render()) }, st.showAll ? 'Collapse list' : 'Show all ' + (list.length - VISIBLE_SUGGESTIONS) + ' more')
        : null,
    );
  }

  function previewTable(rows, columns, limit) {
    const cols = columns.filter((c) => c.selected);
    if (!cols.length) return h('p', { class: 'notice' }, 'No columns selected.');
    const names = columnNames(columns);
    const pics = new Set(imageColumns(rows, columns).map((c) => c.key));
    const imgs = imagesOfRows(rows, columns);
    const zoom = (url) => lightbox(imgs, Math.max(0, imgs.findIndex((x) => x.url === url)), ctx, { host: st.tab ? hostOf(st.tab.url) : 'images' });
    return h(
      'div',
      { class: 'tbl-wrap' },
      h(
        'table',
        null,
        h('thead', null, h('tr', null, names.map((n) => h('th', { title: n }, n)))),
        h('tbody', null, rows.slice(0, limit).map((r) => h('tr', null, cols.map((c) => h('td', { title: r[c.key] || '' }, cell(r[c.key], { image: pics.has(c.key), onImage: zoom })))))),
      ),
    );
  }

  function columnsSection(s) {
    return h(
      'section',
      { class: 'card' },
      h('div', { class: 'card-head' }, h('h2', null, 'Columns')),
      h(
        'div',
        { class: 'cols' },
        st.columns.map((c) =>
          h(
            'div',
            { class: 'col' + (c.selected ? '' : ' off') },
            h('input', { type: 'checkbox', checked: c.selected, 'aria-label': 'Include ' + c.name, disabled: st.running, onchange: (e) => ((c.selected = e.target.checked), render()) }),
            h('input', { type: 'text', value: c.name, 'aria-label': 'Column name', disabled: st.running, onchange: (e) => ((c.name = e.target.value.trim() || c.key), render()) }),
            h('span', { class: 'ty', title: c.note || (c.constant ? 'Same value on every row' : 'Filled at ' + Math.round(c.coverage * 100) + '%') }, (TYPE_LABEL[c.type] || c.type) + (c.constant ? ' · constant' : c.note ? ' · ' + c.note : '')),
          ),
        ),
      ),
    );
  }

  const canScroll = (s) => s.kind === 'dom-list' || s.kind === 'table';

  function loadSection(s) {
    const can = canScroll(s);
    return h(
      'section',
      { class: 'card' },
      h('div', { class: 'card-head' }, h('h2', null, 'Loading and data')),
      h(
        'div',
        { class: 'opts' },
        h('label', { class: 'check wide' }, h('input', { type: 'checkbox', checked: can && st.opts.scroll, disabled: !can || st.running, onchange: (e) => ((st.opts.scroll = e.target.checked), render()) }), 'Scroll to load everything'),
        can && st.opts.scroll ? h('label', null, 'Maximum duration (s)', h('input', { type: 'number', min: 5, max: 600, value: st.opts.scrollSeconds, disabled: st.running, onchange: (e) => (st.opts.scrollSeconds = Math.max(5, Math.min(600, parseInt(e.target.value, 10) || 60))) })) : null,
        h('label', { class: 'check wide' }, h('input', { type: 'checkbox', checked: st.opts.enrich, disabled: st.running, onchange: (e) => ((st.opts.enrich = e.target.checked), render()) }), 'Add normalized columns (price as a number, ISO dates)'),
      ),
      h('p', { class: 'stats' }, can ? 'Scrolling loads what only appears further down: infinite scroll, virtualized lists, inner scrolling areas, "load more" buttons. The page is then put back where it was.' : 'Scrolling only applies to lists and tables.'),
    );
  }

  function optionsSection(s) {
    const pag = st.scan.pagination;
    const canMulti = pag && pag.type !== 'none' && (s.kind === 'dom-list' || s.kind === 'table');
    if (!canMulti) st.opts.multi = false;
    return h(
      'section',
      { class: 'card' },
      h('div', { class: 'card-head' }, h('h2', null, 'Pages')),
      h(
        'div',
        { class: 'opts' },
        h(
          'label',
          { class: 'wide' },
          'Scope',
          h(
            'select',
            { disabled: !canMulti || st.running, onchange: (e) => ((st.opts.multi = e.target.value === 'multi'), render()) },
            h('option', { value: 'single', selected: !st.opts.multi }, 'Current page only'),
            canMulti ? h('option', { value: 'multi', selected: st.opts.multi }, 'Follow pagination (' + (PAGINATION_LABEL[pag.type] || pag.type) + ')') : null,
          ),
        ),
        st.opts.multi
          ? [
              h('label', null, 'Maximum pages', h('input', { type: 'number', min: 2, max: 200, value: st.opts.maxPages, disabled: st.running, onchange: (e) => (st.opts.maxPages = Math.max(2, Math.min(200, parseInt(e.target.value, 10) || 5))) })),
              h('label', null, 'Delay between pages (ms)', h('input', { type: 'number', min: 300, max: 30000, step: 100, value: st.opts.delay, disabled: st.running, onchange: (e) => (st.opts.delay = Math.max(300, Math.min(30000, parseInt(e.target.value, 10) || 1000))) })),
            ]
          : null,
      ),
      !canMulti ? h('p', { class: 'stats' }, pag && pag.type === 'none' ? 'No pagination detected on this page.' : 'Pagination only applies to lists and tables.') : null,
      st.opts.multi ? h('p', { class: 'stats' }, 'The tab will go from page to page, then return to the starting page. Keep a reasonable delay so as not to overload the site.') : null,
    );
  }

  function actionBar() {
    if (st.running) {
      return h('div', { class: 'row' }, h('button', { class: 'btn danger grow', onclick: () => ((st.stop = true), render()) }, icon('stop'), 'Stop'), h('span', { class: 'stats', id: 'progress' }, progressText()));
    }
    return h('div', { class: 'row' }, h('button', { class: 'btn primary grow', disabled: !st.columns.some((c) => c.selected), onclick: extract }, icon('play'), st.opts.multi ? 'Extract several pages' : 'Extract this page'));
  }

  const progressText = () => (st.progress ? (st.progress.phase ? `${st.progress.phase} · ` : '') + `page ${st.progress.pages} · ${st.progress.rows} rows` + (st.stop ? ' · stopping…' : '') : '');
  function renderProgress() {
    const el = container.querySelector('#progress');
    if (el) el.textContent = progressText();
  }

  function resultSection() {
    const r = st.result;
    if (!r) return null;
    const rows = shapeRows(r.rows, r.columns);
    const stem = fileStem(r.host, r.source.kind);
    const imgs = imagesOfRows(r.rows, r.columns);
    // Table added to the archive: each file name next to its row.
    const withFiles = (files) => [{ name: stem + '.csv', content: '\ufeff' + toCsv(rows.map((row, i) => ({ ...row, image_file: imgs.filter((x) => x.rows.includes(i) && files.has(x.url)).map((x) => 'images/' + files.get(x.url)).join(' ') }))) }];
    return h(
      'section',
      { class: 'card' },
      h('div', { class: 'card-head' }, h('h2', null, 'Result')),
      h('p', { class: 'stats' }, h('b', null, r.rows.length + ' rows'), ` · ${r.pages} page${r.pages > 1 ? 's' : ''} · ${r.reason}` + (r.restored ? ' · tab returned to the starting page' : '')),
      h('p', { class: 'stats' }, r.host + ' · ' + r.source.label),
      r.added && r.added.length ? h('p', { class: 'stats' }, 'Columns added: ' + r.added.join(', ')) : null,
      imgs.length ? seg([['table', 'Table'], ['gallery', 'Photos', imgs.length]], st.view, (v) => ((st.view = v), render())) : null,
      imgs.length && st.view === 'gallery' ? gallery(imgs, ctx, { host: r.host, extra: withFiles, zipName: stem, state: (st.gallery ||= {}) }) : r.rows.length ? previewTable(r.rows, r.columns, 50) : h('p', { class: 'notice' }, 'No rows extracted.'),
      r.rows.length > 50 && !(imgs.length && st.view === 'gallery') ? h('p', { class: 'stats' }, 'Preview of the first 50 rows; exports contain everything.') : null,
      h(
        'div',
        { class: 'row' },
        h('button', { class: 'btn grow', onclick: () => copyTsv(rows).then(() => ctx.toast('Copied, ready to paste into a spreadsheet'), () => ctx.toast('Copy refused by the browser', 'error')) }, icon('copy'), 'Copy'),
        h('button', { class: 'btn grow', onclick: () => downloadCsv(stem, rows) }, icon('download'), 'CSV'),
        h('button', { class: 'btn grow', onclick: () => downloadJson(stem, rows) }, icon('download'), 'JSON'),
      ),
    );
  }

  function render() {
    clear(container);
    container.append(pageInfo());
    if (st.idle && !st.loading) return void container.append(idleCard('Analyze this page', () => scan(null)));
    if (st.loading) {
      container.append(h('p', { class: 'notice' }, 'Analyzing the page…'));
      const r = resultSection();
      if (r) container.append(r);
      return;
    }
    if (st.error) {
      container.append(h('p', { class: 'notice error' }, icon('alert'), h('span', null, st.error)));
      const r = resultSection();
      if (r) container.append(r);
      return;
    }
    if (!st.scan) return;
    container.append(suggestionsSection());
    const s = selected();
    if (s) {
      container.append(
        h(
          'section',
          { class: 'card' },
          h('div', { class: 'card-head' }, h('h2', null, 'Preview'), s.highlightable ? h('button', { class: 'link-btn', onclick: () => callPage(st.tab.id, 'highlight', s.id).catch(() => {}) }, 'Highlight on page') : null),
          previewTable(s.preview, st.columns, 5),
        ),
        columnsSection(s),
        loadSection(s),
        optionsSection(s),
        actionBar(),
      );
    }
    const r = resultSection();
    if (r) container.append(r);
    if (st.scan.errors && st.scan.errors.length) container.append(h('p', { class: 'stats' }, 'Failed detectors: ' + st.scan.errors.join(' · ')));
  }

  // ---------- Life cycle ----------
  const idle = () => {
    st.scan = null;
    st.error = '';
    st.idle = true;
    render();
  };
  const off = ctx.onTabChange(async () => {
    if (st.running || Date.now() < st.suppressUntil) return;
    if (await ctx.auto()) scan(selected() ? selected().signature : null);
    else idle();
  });

  ctx.auto().then((on) => (on ? scan(null) : idle()));

  return {
    unmount() {
      off();
      st.stop = true;
      if (st.tab) callPage(st.tab.id, 'clearHighlight').catch(() => {});
    },
  };
}
