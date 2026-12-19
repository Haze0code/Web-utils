import { trUi } from '../../core/locale.js';
// Archive module: versions of the page in the Wayback Machine and comparison with the current version.
import { h, clear } from '../../core/dom.js';
import { parseHtml } from '../../core/parse.js';
import { add, card, stat, statsRow, notice, small, btn, seg, runInPage, pageTool, fmtBytes } from '../../core/ui.js';
import { lineDiff } from '../toolbox/lib/diff.js';
import { byYear, docText, fetchSnapshots, rawUrl, saveUrl, snapshotUrl } from './lib/wayback.js';

export async function peek() { return null; }

export function mount(root, ctx) {
  const ui = { scope: 'page', year: null, diff: null, diffing: '' };
  const target = (tab) => { const u = new URL(tab.url); u.hash = ''; return ui.scope === 'site' ? u.hostname + '/*' : u.href; };
  const tool = pageTool(root, ctx, {
    cls: 'archive',
    manual: true,
    label: trUi('Query archive.org', "Interroger archive.org"),
    idleText: trUi('Looks for archived versions of this page in the Wayback Machine (Internet Archive). The page address is sent to archive.org.', "Recherche les versions archivées de cette page dans la Wayback Machine (Internet Archive). L'adresse de la page est envoyée à archive.org."),
    collect: async (tab) => ({ url: tab.url, snaps: await fetchSnapshots(target(tab)) }),
    render(body, d) {
      const years = byYear(d.snaps);
      add(body, seg([['page', trUi('This page', "Cette page")], ['site', trUi('Whole domain', "Tout le domaine")]], ui.scope, (v) => ((ui.scope = v), (ui.year = null), tool.api.analyse())));
      if (!d.snaps.length) return add(body, notice(trUi('No snapshot found.', "Aucune capture trouvée.")), h('div', { class: 'row' }, h('a', { class: 'btn primary', href: saveUrl(d.url), target: '_blank', rel: 'noopener noreferrer' }, trUi('Archive now on archive.org', "Archiver maintenant sur archive.org"))));
      const first = d.snaps[d.snaps.length - 1], last = d.snaps[0];
      add(body, statsRow(stat(d.snaps.length, 'versions'), stat(years.length, trUi('years', "années")), stat(first.date.getUTCFullYear(), trUi('first', "première")), stat(last.date.toLocaleDateString(trUi('en-GB', "fr-FR")), trUi('last', "dernière"))));
      add(body, small(trUi('Only versions with different content (duplicates grouped), last 1,000 at most.', "Versions au contenu différent uniquement (doublons regroupés), 1 000 dernières au plus.")));
      const max = Math.max(...years.map((y) => y.items.length));
      add(body, card(trUi('By year', "Par année"), null, h('div', { class: 'bars' }, years.map((y) => h('button', { class: 'bar-row' + (ui.year === y.year ? ' on' : ''), onclick: () => ((ui.year = ui.year === y.year ? null : y.year), tool.api.redraw()) }, h('span', null, String(y.year)), h('i', null, h('b', { style: `width:${(y.items.length / max) * 100}%` })), h('span', { class: 'mono' }, String(y.items.length)))))));
      const shown = ui.year ? years.find((y) => y.year === ui.year).items : d.snaps.slice(0, 30);
      add(body, card(ui.year ? trUi('Versions of ', "Versions de ") + ui.year : trUi('last 30 versions', "30 dernières versions"), shown.length, h('div', { class: 'reqs' }, shown.map((s) => h('div', { class: 'req' },
        h('span', { class: 'req-top' }, h('span', { class: 'status' + (+s.status >= 400 ? ' s-4xx' : '') }, s.status), h('b', { class: 'grow' }, s.date.toLocaleString(trUi('en-GB', "fr-FR"))), h('span', { class: 'stats' }, fmtBytes(s.length))),
        h('span', { class: 'req-sub' }, ui.scope === 'site' ? h('span', { class: 'mono' }, s.url) : null, h('a', { href: snapshotUrl(s.ts, s.url), target: '_blank', rel: 'noopener noreferrer', class: 'link-btn' }, trUi('Open', "Ouvrir")), ui.scope === 'page' && /html/.test(s.mime) ? h('button', { class: 'link-btn', onclick: () => compare(s) }, ui.diffing === s.ts ? trUi('Comparing…', "Comparaison…") : trUi('Compare with today', "Comparer avec aujourd'hui")) : null))))));
      if (ui.diff) {
        const added = ui.diff.lines.filter((l) => l.op === 'add').length, removed = ui.diff.lines.filter((l) => l.op === 'del').length;
        add(body, card(trUi('Text differences', "Différences de texte"), `+${added} / −${removed}`, small(trUi('Version of ', "Version du ") + ui.diff.date + trUi(' → current page.', " → page actuelle.")), h('div', { class: 'diff' }, ui.diff.lines.filter((l) => l.op !== 'eq').slice(0, 400).map((l) => h('div', { class: 'diff-line ' + l.op }, h('span', { class: 'diff-mark' }, l.op === 'add' ? '+' : '−'), h('span', { class: 'diff-text' }, l.text)))), h('button', { class: 'link-btn', onclick: () => ((ui.diff = null), tool.api.redraw()) }, trUi('Close', "Fermer"))));
      }
      add(body, h('div', { class: 'row' }, h('a', { class: 'btn', href: saveUrl(d.url), target: '_blank', rel: 'noopener noreferrer' }, trUi('Archive the current version', "Archiver la version actuelle"))));
      async function compare(s) {
        ui.diffing = s.ts;
        tool.api.redraw();
        try {
          const r = await fetch(rawUrl(s.ts, s.url), { credentials: 'omit' });
          const old = docText(parseHtml(await r.text()));
          const now = await runInPage(tool.api.st.tab.id, () => { const d = document.cloneNode(true); d.querySelectorAll('script,style,noscript,template,svg').forEach((e) => e.remove()); const out = []; const w = d.createTreeWalker(d.body, NodeFilter.SHOW_TEXT); while (w.nextNode()) { const t = w.currentNode.textContent.replace(/\s+/g, ' ').trim(); if (t) out.push(t); } return out.join('\n'); });
          const cap = (t) => t.split('\n').slice(0, 2500).join('\n');
          const res = lineDiff(cap(old), cap(now), { ignoreWhitespace: true });
          ui.diff = { date: s.date.toLocaleDateString(trUi('en-GB', "fr-FR")), lines: normalizeDiff(res) };
        } catch (e) {
          ctx.toast(trUi('Comparison failed: ', "Comparaison impossible : ") + e.message, 'error');
        }
        ui.diffing = '';
        tool.api.redraw();
      }
    },
    foot: trUi('Data from the Internet Archive (web.archive.org). Very dynamic pages may be poorly archived.', "Données de l'Internet Archive (web.archive.org). Les pages très dynamiques peuvent être mal archivées."),
  });
  return { unmount: tool.unmount };
}

/** Adapts the output of lineDiff (Toolbox) to the { op: add|del|eq, text } format. */
function normalizeDiff(res) {
  const lines = Array.isArray(res) ? res : res.lines || res.ops || [];
  return lines.map((l) => ({ op: l.op === 'add' || l.type === 'add' || l.t === '+' ? 'add' : l.op === 'del' || l.type === 'del' || l.t === '-' ? 'del' : 'eq', text: l.text ?? l.line ?? l.value ?? '' }));
}
