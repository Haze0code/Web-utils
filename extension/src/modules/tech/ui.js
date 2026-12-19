import { trUi } from '../../core/locale.js';
// Interface of the Technologies module: analyzes the open page and lists what it uses, with the evidence.
import { h, clear, icon } from '../../core/dom.js';
import { getActiveTab, hostOf, isInjectable } from '../../core/page.js';
import { parseHtml } from '../../core/parse.js';
import { idleCard } from '../../core/idle.js';
import { downloadCsv, downloadJson, fileStem } from '../../core/export.js';
import { CATEGORIES } from './lib/techs.js';
import { collectInPage, fetchHeaders } from './lib/collect.js';
import { countTrackers, detect, globalPaths, groupByCategory, securityHeaders } from './lib/detect.js';

const HTML_LIMIT = 1_500_000;
const add = (parent, ...nodes) => (parent.append(...nodes.flat().filter(Boolean)), parent);

export async function peek() {
  return null; // the analysis (page variables + header request) runs when the module opens, not in the background
}

export function mount(root, ctx) {
  const st = { idle: false, run: 0, loading: false, error: '', tab: null, data: null, filter: '', open: new Set() };

  const statusEl = h('div', { class: 'stack' });
  const summaryEl = h('div', { class: 'stats-row' });
  const searchEl = h('input', { type: 'search', placeholder: trUi('Filter technologies…', "Filtrer les technologies…"), 'aria-label': trUi('Filter', "Filtrer"), oninput: (e) => ((st.filter = e.target.value.trim().toLowerCase()), renderResults()) });
  const resultsEl = h('div', { class: 'stack' });
  const securityEl = h('div', { class: 'stack' });
  const exportEl = h('section', { class: 'card', hidden: true }, h('div', { class: 'card-head' }, h('h2', null, trUi('Export', "Exporter"))), h('div', { class: 'row' }, h('button', { class: 'btn grow', onclick: () => doExport('csv') }, icon('download'), 'CSV'), h('button', { class: 'btn grow', onclick: () => doExport('json') }, icon('download'), 'JSON'), h('button', { class: 'btn grow', onclick: copyList }, icon('copy'), trUi('Copy', "Copier"))));
  const refreshBtn = h('button', { class: 'btn', onclick: analyse }, icon('refresh'), trUi('Analyze again', "Analyser à nouveau"));
  const filterWrap = h('div', { class: 'filters', hidden: true }, searchEl);
  add(root, h('div', { class: 'tech stack' }, statusEl, summaryEl, filterWrap, resultsEl, securityEl, exportEl, h('p', { class: 'stats' }, trUi('Detection from visible clues (page code, variables, headers, readable cookies): a hidden or customized technology may not appear, and a single clue is only a probability.', "Détection par indices visibles (code de la page, variables, en-têtes, cookies lisibles) : une technologie masquée ou personnalisée peut ne pas apparaître, et un indice isolé reste une probabilité."))));

  async function analyse() {
    st.idle = false;
    const run = ++st.run;
    const tab = await getActiveTab();
    st.tab = tab;
    st.error = '';
    if (!tab || !isInjectable(tab.url)) {
      st.data = null;
      st.error = trUi('This page cannot be analyzed. Open an ordinary website (http or https).', "Cette page ne peut pas être analysée. Ouvre un site web ordinaire (http ou https).");
      return render();
    }
    st.loading = true;
    render();
    try {
      const [injected, resp] = await Promise.all([
        chrome.scripting.executeScript({ target: { tabId: tab.id }, world: 'MAIN', func: collectInPage, args: [globalPaths(), HTML_LIMIT] }),
        fetchHeaders(tab.url),
      ]);
      if (run !== st.run) return; // a more recent analysis took over
      const sig = injected && injected[0] && injected[0].result;
      if (!sig) throw new Error(trUi('The page did not respond (still reloading?). Try again in a moment.', "La page n'a pas répondu (rechargement en cours ?). Réessaie dans un instant."));
      const doc = parseHtml(sig.html);
      const results = detect({ ...sig, doc, headers: resp.headers });
      st.data = { results, host: hostOf(tab.url), url: tab.url, title: sig.title, headersOk: Object.keys(resp.headers).length > 0, headersError: resp.error || '', security: securityHeaders(resp.headers), truncated: sig.truncated, at: Date.now() };
    } catch (e) {
      if (run !== st.run) return;
      st.data = null;
      st.error = trUi('Analysis failed: ', "Analyse impossible : ") + ((e && e.message) || e);
    }
    st.loading = false;
    render();
  }

  // ---------- Rendering ----------
  function render() {
    clear(statusEl);
    if (st.idle && !st.loading) return add(statusEl, idleCard(trUi('Analyze this page', "Analyser cette page"), analyse));
    if (st.loading) add(statusEl, h('p', { class: 'notice' }, icon('refresh'), h('span', null, trUi('Analyzing ', "Analyse de ") + (st.tab ? hostOf(st.tab.url) : trUi('the page', "la page")) + '…')));
    else add(statusEl, h('div', { class: 'row' }, h('span', { class: 'stats grow' }, st.data ? st.data.host + (st.data.title ? ' · ' + st.data.title : '') : ''), refreshBtn));
    if (st.error) add(statusEl, h('p', { class: 'notice error' }, icon('alert'), h('span', null, st.error)));
    if (st.data && !st.data.headersOk) add(statusEl, h('p', { class: 'notice' }, icon('alert'), h('span', null, trUi('Server headers unavailable', "En-têtes du serveur indisponibles") + (st.data.headersError ? ' (' + st.data.headersError + ')' : '') + trUi(': server, CDN and language are only detected if they show in the page.', " : serveur, CDN et langage ne sont détectés que s'ils apparaissent dans la page."))));
    if (st.data && st.data.truncated) add(statusEl, h('p', { class: 'stats' }, trUi('Very large page: only the beginning of the HTML was analyzed.', "Page très volumineuse : seul le début du code HTML a été analysé.")));

    clear(summaryEl);
    const d = st.data;
    if (d && !st.loading) {
      const real = d.results.filter((r) => !r.implied);
      const stat = (v, l) => h('div', { class: 'stat' }, h('b', null, v), h('span', null, l));
      add(summaryEl, stat(real.length, trUi('detected', "détectées")), stat(new Set(real.map((r) => r.category)).size, trUi('categories', "catégories")), stat(countTrackers(d.results), trUi('trackers', "traceurs")), stat(d.results.filter((r) => r.implied).length, trUi('implied', "impliquées")));
    }
    summaryEl.hidden = !(d && !st.loading);
    filterWrap.hidden = !(d && d.results.length > 8);
    exportEl.hidden = !(d && d.results.length);
    renderResults();
    renderSecurity();
  }

  function renderResults() {
    clear(resultsEl);
    const d = st.data;
    if (!d || st.loading) return;
    if (!d.results.length) return void add(resultsEl, h('p', { class: 'notice' }, trUi('No technology recognized on this page. It may be very simple, or use tools that leave no visible clue.', "Aucune technologie reconnue sur cette page. Elle peut être très simple, ou utiliser des outils qui ne laissent pas d'indice visible.")));
    const f = st.filter;
    const groups = groupByCategory(d.results.filter((r) => !f || r.name.toLowerCase().includes(f) || CATEGORIES[r.category].toLowerCase().includes(f)));
    if (!groups.length) return void add(resultsEl, h('p', { class: 'notice' }, trUi('No technology matches the filter.', "Aucune technologie ne correspond au filtre.")));
    for (const g of groups) {
      add(resultsEl, h('section', { class: 'card tech-group' }, h('div', { class: 'card-head' }, h('h2', null, g.label), h('span', { class: 'stats' }, String(g.items.length))), h('div', { class: 'reqs' }, g.items.map(techRow))));
    }
  }

  function techRow(r) {
    const open = st.open.has(r.name);
    return h(
      'div',
      { class: 'tech-row' },
      h(
        'button',
        { class: 'req', 'aria-expanded': String(open), onclick: () => (open ? st.open.delete(r.name) : st.open.add(r.name), renderResults()) },
        h('span', { class: 'req-top' }, h('b', null, r.name), r.version ? h('span', { class: 'kind' }, 'v' + r.version) : null, r.implied ? h('span', { class: 'kind' }, trUi('implied', "impliquée")) : null, h('span', { class: 'status grow-right' }, r.confidence + trUi('%', " %"))),
        open ? null : h('span', { class: 'req-sub' }, h('span', null, r.evidence[0] + (r.evidence.length > 1 ? ' +' + (r.evidence.length - 1) : ''))),
      ),
      open
        ? h('div', { class: 'tech-detail' }, h('ul', null, r.evidence.map((e) => h('li', null, e))), r.site ? h('a', { href: r.site, target: '_blank', rel: 'noopener noreferrer', class: 'link-btn' }, trUi('Official site', "Site officiel")) : null)
        : null,
    );
  }

  function renderSecurity() {
    clear(securityEl);
    const d = st.data;
    if (!d || st.loading || !d.headersOk) return;
    const present = d.security.filter((s) => s.present).length;
    add(
      securityEl,
      h(
        'section',
        { class: 'card' },
        h('div', { class: 'card-head' }, h('h2', null, trUi('Security headers', "En-têtes de sécurité")), h('span', { class: 'stats' }, present + ' / ' + d.security.length)),
        h('div', { class: 'kv' }, d.security.map((s) => h('div', { class: 'kv-row' }, h('span', { class: 'k', title: s.help }, s.label), h('span', { class: 'v' }, s.present ? trUi('Present', "Présent") : trUi('Missing', "Absent"))))),
        h('p', { class: 'stats' }, trUi('Read from a request to the page without cookies: a logged-in page may return others.', "Lus sur une requête de la page sans cookies : une page connectée peut en renvoyer d'autres.")),
      ),
    );
  }

  // ---------- Exports ----------
  function rows() {
    return st.data.results.map((r) => ({ Technology: r.name, Category: CATEGORIES[r.category], Version: r.version, Confidence: r.confidence + '%', Implied: r.implied ? 'yes' : 'no', Evidence: r.evidence.join(' | '), Site: r.site }));
  }
  const doExport = (kind) => {
    if (!st.data || !st.data.results.length) return;
    const name = fileStem(st.data.host, 'technologies');
    if (kind === 'csv') downloadCsv(name, rows());
    else downloadJson(name, { url: st.data.url, analyzed: new Date(st.data.at).toISOString(), technologies: st.data.results });
    ctx.toast(trUi('Export ready', "Export prêt"));
  };
  function copyList() {
    const text = st.data.results.map((r) => `${r.name}${r.version ? ' ' + r.version : ''} (${CATEGORIES[r.category]})`).join('\n');
    navigator.clipboard.writeText(text).then(() => ctx.toast(trUi('List copied', "Liste copiée")), () => ctx.toast(trUi('Copy refused by the browser', "Copie refusée par le navigateur"), 'error'));
  }

  // New analysis when the tab or the page changes.
  const start = async () => {
    if (await ctx.auto()) return analyse();
    st.run++;
    st.data = null;
    st.error = '';
    st.loading = false;
    st.idle = true;
    render();
    renderResults();
  };
  const off = ctx.onTabChange(start);
  render();
  start();
  return {
    unmount() {
      st.run++;
      off();
    },
  };
}
