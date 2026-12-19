import { trUi } from '../../core/locale.js';
// History module: how each site's scores change (SEO, Security, Performance, Accessibility, GDPR).
import { h, clear } from '../../core/dom.js';
import { getActiveTab } from '../../core/page.js';
import { downloadCsv } from '../../core/export.js';
import { add, card, notice, small, btn } from '../../core/ui.js';
import { HISTORY_KEY, KINDS, latest } from '../../core/history.js';

export async function peek() { return null; }

/** Small SVG curve (0 to 100). */
function spark(series) {
  const w = 120, hgt = 28, n = series.length;
  const pts = series.map((v, i) => `${n === 1 ? w / 2 : (i / (n - 1)) * w},${hgt - (v / 100) * (hgt - 4) - 2}`).join(' ');
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', `0 0 ${w} ${hgt}`);
  svg.setAttribute('class', 'spark');
  const pl = document.createElementNS(svg.namespaceURI, 'polyline');
  pl.setAttribute('points', pts);
  svg.append(pl);
  return svg;
}

export function mount(root, ctx) {
  const st = { all: {}, host: '', filter: '', confirm: '' };
  const el = h('div', { class: 'history stack' });
  add(root, el);

  async function load() {
    st.all = (await chrome.storage.local.get(HISTORY_KEY))[HISTORY_KEY] || {};
    const tab = await getActiveTab();
    try { const hst = new URL(tab.url).hostname.replace(/^www\./, ''); if (!st.host && st.all[hst]) st.host = hst; } catch { /* internal page */ }
    render();
  }

  const refocus = () => { const s = el.querySelector('input[type=search]'); if (s) { s.focus(); s.setSelectionRange(s.value.length, s.value.length); } };

  function render() {
    clear(el);
    const hosts = Object.keys(st.all).sort((a, b) => Math.max(...st.all[b].map((e) => e.at)) - Math.max(...st.all[a].map((e) => e.at)));
    if (!hosts.length) return add(el, notice(trUi('No scores recorded. Every SEO, Security, Performance, Accessibility or GDPR analysis is kept here so you can follow its progress.', "Aucun score enregistré. Chaque analyse SEO, Sécurité, Performance, Accessibilité ou RGPD est gardée ici pour suivre son évolution.")));
    add(el, h('input', { type: 'search', placeholder: trUi('Filter sites…', "Filtrer les sites…"), value: st.filter, oninput: (e) => { st.filter = e.target.value.toLowerCase(); render(); refocus(); } }));
    if (st.host && st.all[st.host]) renderHost(st.host);
    add(el, card(trUi('Tracked sites', "Sites suivis"), hosts.length, h('div', { class: 'reqs' }, hosts.filter((x) => !st.filter || x.includes(st.filter)).map((x) => {
      const l = latest(st.all[x]);
      return h('button', { class: 'req' + (x === st.host ? ' on' : ''), onclick: () => ((st.host = x), render()) },
        h('span', { class: 'req-top' }, h('b', { class: 'grow' }, x), h('span', { class: 'stats' }, st.all[x].length + trUi(' scan(s)', " analyse(s)"))),
        h('span', { class: 'req-sub' }, Object.entries(l).map(([k, v]) => KINDS[k] + ' ' + v.score).join(' · ')));
    }))));
  }

  function renderHost(hst) {
    const list = st.all[hst];
    const l = latest(list);
    add(el, card(hst, list.length + trUi(' scan(s)', " analyse(s)"),
      h('div', { class: 'stack' }, Object.entries(l).map(([k, v]) => h('div', { class: 'hist-row' }, h('b', null, KINDS[k]), spark(v.series), h('span', { class: 'hist-score' }, String(v.score)), h('span', { class: 'stats' }, v.delta == null ? '' : (v.delta > 0 ? '+' : '') + v.delta), h('small', { class: 'stats' }, new Date(v.at).toLocaleDateString(trUi('en-GB', "fr-FR")))))),
      h('details', { class: 'foot' }, h('summary', null, trUi('All analyses', "Toutes les analyses")), h('div', { class: 'tbl-wrap' }, h('table', null, h('thead', null, h('tr', null, ['Date', trUi('Tool', "Outil"), 'Score', 'Page'].map((x) => h('th', null, x)))), h('tbody', null, [...list].reverse().slice(0, 200).map((e) => h('tr', null, h('td', null, new Date(e.at).toLocaleString(trUi('en-GB', "fr-FR"))), h('td', null, KINDS[e.kind] + (e.cold ? trUi(' (cold)', " (à froid)") : '')), h('td', null, String(e.score)), h('td', { class: 'mono' }, e.path || '/'))))))),
      h('div', { class: 'row wrap' }, btn(trUi('Export (CSV)', "Exporter (CSV)"), () => downloadCsv('web-utils_historique_' + hst, list.map((e) => ({ Date: new Date(e.at).toISOString(), Tool: KINDS[e.kind], Score: e.score, Page: e.path || '/' }))), { ic: 'download' }),
        btn(st.confirm === hst ? trUi('Confirm deletion', "Confirmer l'effacement") : trUi('Clear this site\'s history', "Effacer l'historique de ce site"), async () => {
          if (st.confirm !== hst) { st.confirm = hst; setTimeout(() => { st.confirm = ''; render(); }, 4000); return render(); }
          delete st.all[hst]; st.confirm = ''; st.host = '';
          await chrome.storage.local.set({ [HISTORY_KEY]: st.all });
          render();
        }, { kind: 'danger' + (st.confirm === hst ? ' solid' : ''), ic: 'trash' })),
      small(trUi('Scores depend on the page analyzed (shown in the table): compare like with like.', "Les scores dépendent de la page analysée (indiquée dans le tableau) : compare des pages comparables."))));
  }

  load();
  return {};
}
