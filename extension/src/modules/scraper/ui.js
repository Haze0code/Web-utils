import { french as uiFrench, trUi } from '../../core/locale.js';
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
  'dom-list': trUi('List', "Liste"),
  table: trUi('Table', "Tableau"),
  'json-ld': 'JSON-LD',
  microdata: 'Microdata',
  'embedded-json': trUi('Embedded JSON', "JSON embarqué"),
  meta: trUi('Metadata', "Métadonnées"),
  feeds: trUi('Feeds', "Flux"),
  links: trUi('Links', "Liens"),
  images: 'Images',
  emails: trUi('Emails', "E-mails"),
  phones: trUi('Phone numbers', "Téléphones"),
  social: trUi('Social', "Réseaux"),
  files: trUi('Files', "Fichiers"),
  headings: trUi('Headings', "Titres"),
};
const TYPE_LABEL = { text: trUi('text', "texte"), number: trUi('number', "nombre"), price: trUi('price', "prix"), date: 'date', time: trUi('time', "heure"), url: trUi('link', "lien"), image: 'image', email: 'e-mail', phone: trUi('phone', "téléphone"), rating: trUi('rating', "note"), availability: 'stock' };
const PAGINATION_LABEL = { 'next-link': trUi('"next" link', "lien « suivant »"), 'next-button': trUi('"next" button', "bouton « suivant »"), 'load-more': trUi('"load more" button', "bouton « charger plus »") };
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
  root.append(container, h('details', { class: 'foot custom-wrap' }, h('summary', null, trUi('Custom selector and URL pagination', "Sélecteur personnalisé et pagination par URL")), customScraper(ctx)));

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
        st.error = trUi('This page cannot be analyzed (internal browser page, extension store or empty tab). Open an ordinary website.', "Cette page ne peut pas être analysée (page interne du navigateur, boutique d'extensions ou onglet vide). Ouvre un site web ordinaire.");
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
      st.error = trUi('Analysis failed: ', "Analyse impossible : ") + (e && e.message ? e.message : e);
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
      ctx.toast((uiFrench ? `${out.rows.length} lignes extraites` : `${out.rows.length} rows extracted`));
    } catch (e) {
      ctx.toast(trUi('Extraction failed: ', "Extraction impossible : ") + (e && e.message ? e.message : e), 'error');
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
        h('button', { class: 'icon-btn', title: trUi('Analyze the page again', "Analyser à nouveau la page"), 'aria-label': trUi('Analyze the page again', "Analyser à nouveau la page"), disabled: st.running || st.loading, onclick: () => scan(st.scan && selected() ? selected().signature : null) }, icon('refresh')),
      ),
    );
  }

  function suggestionCard(s) {
    const level = s.confidence >= 70 ? trUi('High', "Élevée") : s.confidence >= 45 ? trUi('Medium', "Moyenne") : trUi('Low', "Faible");
    return h(
      'button',
      { class: 'sugg', 'aria-pressed': String(s.id === st.selId), disabled: st.running, onclick: () => selectSource(s.id) },
      h('span', { class: 'sugg-top' }, h('span', { class: 'sugg-label' }, s.label), h('span', { class: 'kind' }, KIND_LABEL[s.kind] || s.kind)),
      h(
        'span',
        { class: 'sugg-meta' },
        h('span', { class: 'meter', title: trUi('Confidence: ', "Confiance : ") + s.confidence + ' / 100' }, h('i', null, h('b', { style: `width:${s.confidence}%` })), trUi('Confidence ', "Confiance ") + level.toLowerCase()),
        h('span', null, s.columns.length + ' colonnes'),
      ),
      s.hint ? h('span', { class: 'sugg-hint', title: s.hint }, s.hint) : null,
    );
  }

  function suggestionsSection() {
    const list = st.scan.suggestions;
    if (!list.length) {
      return h('p', { class: 'notice' }, icon('alert'), h('span', null, trUi('Nothing extractable detected on this page. Try a results page, a table or a product list.', "Rien d'extractible détecté sur cette page. Essaie une page de résultats, un tableau ou une liste de produits.")));
    }
    const shown = st.showAll ? list : list.slice(0, VISIBLE_SUGGESTIONS);
    return h(
      'section',
      { class: 'card' },
      h('div', { class: 'card-head' }, h('h2', null, trUi('To extract on this page (', "À extraire sur cette page (") + list.length + ')')),
      h('div', { class: 'suggestions' }, shown.map(suggestionCard)),
      list.length > VISIBLE_SUGGESTIONS
        ? h('button', { class: 'link-btn', onclick: () => ((st.showAll = !st.showAll), render()) }, st.showAll ? trUi('Collapse list', "Réduire la liste") : trUi('Show all ', "Voir les ") + (list.length - VISIBLE_SUGGESTIONS) + trUi(' more', " autres"))
        : null,
    );
  }

  function previewTable(rows, columns, limit) {
    const cols = columns.filter((c) => c.selected);
    if (!cols.length) return h('p', { class: 'notice' }, trUi('No columns selected.', "Aucune colonne sélectionnée."));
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
      h('div', { class: 'card-head' }, h('h2', null, trUi('Columns', "Colonnes"))),
      h(
        'div',
        { class: 'cols' },
        st.columns.map((c) =>
          h(
            'div',
            { class: 'col' + (c.selected ? '' : ' off') },
            h('input', { type: 'checkbox', checked: c.selected, 'aria-label': trUi('Include ', "Inclure ") + c.name, disabled: st.running, onchange: (e) => ((c.selected = e.target.checked), render()) }),
            h('input', { type: 'text', value: c.name, 'aria-label': trUi('Column name', "Nom de la colonne"), disabled: st.running, onchange: (e) => ((c.name = e.target.value.trim() || c.key), render()) }),
            h('span', { class: 'ty', title: c.note || (c.constant ? trUi('Same value on every row', "Valeur identique sur toutes les lignes") : trUi('Filled at ', "Remplie à ") + Math.round(c.coverage * 100) + trUi('%', " %")) }, (TYPE_LABEL[c.type] || c.type) + (c.constant ? trUi(' · constant', " · fixe") : c.note ? ' · ' + c.note : '')),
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
      h('div', { class: 'card-head' }, h('h2', null, trUi('Loading and data', "Chargement et données"))),
      h(
        'div',
        { class: 'opts' },
        h('label', { class: 'check wide' }, h('input', { type: 'checkbox', checked: can && st.opts.scroll, disabled: !can || st.running, onchange: (e) => ((st.opts.scroll = e.target.checked), render()) }), trUi('Scroll to load everything', "Faire défiler pour tout charger")),
        can && st.opts.scroll ? h('label', null, trUi('Maximum duration (s)', "Durée maximale (s)"), h('input', { type: 'number', min: 5, max: 600, value: st.opts.scrollSeconds, disabled: st.running, onchange: (e) => (st.opts.scrollSeconds = Math.max(5, Math.min(600, parseInt(e.target.value, 10) || 60))) })) : null,
        h('label', { class: 'check wide' }, h('input', { type: 'checkbox', checked: st.opts.enrich, disabled: st.running, onchange: (e) => ((st.opts.enrich = e.target.checked), render()) }), trUi('Add normalized columns (price as a number, ISO dates)', "Ajouter des colonnes normalisées (prix en nombre, dates ISO)")),
      ),
      h('p', { class: 'stats' }, can ? trUi('Scrolling loads what only appears further down: infinite scroll, virtualized lists, inner scrolling areas, "load more" buttons. The page is then put back where it was.', "Le défilement charge ce qui n'apparaît qu'en descendant : scroll infini, listes virtualisées, zones à défilement interne, boutons « charger plus ». La page est remise à sa position ensuite.") : trUi('Scrolling only applies to lists and tables.', "Le défilement ne s'applique qu'aux listes et aux tableaux.")),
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
          trUi('Scope', "Portée"),
          h(
            'select',
            { disabled: !canMulti || st.running, onchange: (e) => ((st.opts.multi = e.target.value === 'multi'), render()) },
            h('option', { value: 'single', selected: !st.opts.multi }, trUi('Current page only', "Page courante uniquement")),
            canMulti ? h('option', { value: 'multi', selected: st.opts.multi }, trUi('Follow pagination (', "Suivre la pagination (") + (PAGINATION_LABEL[pag.type] || pag.type) + ')') : null,
          ),
        ),
        st.opts.multi
          ? [
              h('label', null, trUi('Maximum pages', "Pages maximum"), h('input', { type: 'number', min: 2, max: 200, value: st.opts.maxPages, disabled: st.running, onchange: (e) => (st.opts.maxPages = Math.max(2, Math.min(200, parseInt(e.target.value, 10) || 5))) })),
              h('label', null, trUi('Delay between pages (ms)', "Délai entre pages (ms)"), h('input', { type: 'number', min: 300, max: 30000, step: 100, value: st.opts.delay, disabled: st.running, onchange: (e) => (st.opts.delay = Math.max(300, Math.min(30000, parseInt(e.target.value, 10) || 1000))) })),
            ]
          : null,
      ),
      !canMulti ? h('p', { class: 'stats' }, pag && pag.type === 'none' ? trUi('No pagination detected on this page.', "Aucune pagination détectée sur cette page.") : trUi('Pagination only applies to lists and tables.', "La pagination ne s'applique qu'aux listes et aux tableaux.")) : null,
      st.opts.multi ? h('p', { class: 'stats' }, trUi('The tab will go from page to page, then return to the starting page. Keep a reasonable delay so as not to overload the site.', "L'onglet naviguera de page en page, puis reviendra à la page de départ. Garde un délai raisonnable pour ne pas surcharger le site.")) : null,
    );
  }

  function actionBar() {
    if (st.running) {
      return h('div', { class: 'row' }, h('button', { class: 'btn danger grow', onclick: () => ((st.stop = true), render()) }, icon('stop'), trUi('Stop', "Arrêter")), h('span', { class: 'stats', id: 'progress' }, progressText()));
    }
    return h('div', { class: 'row' }, h('button', { class: 'btn primary grow', disabled: !st.columns.some((c) => c.selected), onclick: extract }, icon('play'), st.opts.multi ? trUi('Extract several pages', "Extraire plusieurs pages") : trUi('Extract this page', "Extraire cette page")));
  }

  const progressText = () => (st.progress ? (st.progress.phase ? `${st.progress.phase} · ` : '') + (uiFrench ? `page ${st.progress.pages} · ${st.progress.rows} lignes` : `page ${st.progress.pages} · ${st.progress.rows} rows`) + (st.stop ? trUi(' · stopping…', " · arrêt en cours…") : '') : '');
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
      h('div', { class: 'card-head' }, h('h2', null, trUi('Result', "Résultat"))),
      h('p', { class: 'stats' }, h('b', null, r.rows.length + trUi(' rows', " lignes")), ` · ${r.pages} page${r.pages > 1 ? 's' : ''} · ${r.reason}` + (r.restored ? trUi(' · tab returned to the starting page', " · onglet remis à la page de départ") : '')),
      h('p', { class: 'stats' }, r.host + ' · ' + r.source.label),
      r.added && r.added.length ? h('p', { class: 'stats' }, trUi('Columns added: ', "Colonnes ajoutées : ") + r.added.join(', ')) : null,
      imgs.length ? seg([['table', trUi('Table', "Tableau")], ['gallery', 'Photos', imgs.length]], st.view, (v) => ((st.view = v), render())) : null,
      imgs.length && st.view === 'gallery' ? gallery(imgs, ctx, { host: r.host, extra: withFiles, zipName: stem, state: (st.gallery ||= {}) }) : r.rows.length ? previewTable(r.rows, r.columns, 50) : h('p', { class: 'notice' }, trUi('No rows extracted.', "Aucune ligne extraite.")),
      r.rows.length > 50 && !(imgs.length && st.view === 'gallery') ? h('p', { class: 'stats' }, trUi('Preview of the first 50 rows; exports contain everything.', "Aperçu des 50 premières lignes ; les exports contiennent tout.")) : null,
      h(
        'div',
        { class: 'row' },
        h('button', { class: 'btn grow', onclick: () => copyTsv(rows).then(() => ctx.toast(trUi('Copied, ready to paste into a spreadsheet', "Copié, prêt à coller dans un tableur")), () => ctx.toast(trUi('Copy refused by the browser', "Copie refusée par le navigateur"), 'error')) }, icon('copy'), trUi('Copy', "Copier")),
        h('button', { class: 'btn grow', onclick: () => downloadCsv(stem, rows) }, icon('download'), 'CSV'),
        h('button', { class: 'btn grow', onclick: () => downloadJson(stem, rows) }, icon('download'), 'JSON'),
      ),
    );
  }

  function render() {
    clear(container);
    container.append(pageInfo());
    if (st.idle && !st.loading) return void container.append(idleCard(trUi('Analyze this page', "Analyser cette page"), () => scan(null)));
    if (st.loading) {
      container.append(h('p', { class: 'notice' }, trUi('Analyzing the page…', "Analyse de la page…")));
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
          h('div', { class: 'card-head' }, h('h2', null, trUi('Preview', "Aperçu")), s.highlightable ? h('button', { class: 'link-btn', onclick: () => callPage(st.tab.id, 'highlight', s.id).catch(() => {}) }, trUi('Highlight on page', "Surligner sur la page")) : null),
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
    if (st.scan.errors && st.scan.errors.length) container.append(h('p', { class: 'stats' }, trUi('Failed detectors: ', "Détecteurs en erreur : ") + st.scan.errors.join(' · ')));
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
