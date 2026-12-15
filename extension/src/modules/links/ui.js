// Links module: inventory, checking broken links and redirects, site tree.
import { h, clear } from '../../core/dom.js';
import { hostOf } from '../../core/page.js';
import { downloadCsv, fileStem } from '../../core/export.js';
import { add, card, stat, statsRow, notice, small, btn, seg, copy, runInPage, pageTool, trunc, fmtMs } from '../../core/ui.js';
import { checkLinks, collectLinks, linkTree, statusClass, summarize } from './lib/links.js';

const MAX_CHECK = 400;
export async function peek() { return null; }

export function mount(root, ctx) {
  const ui = { view: 'list', scope: '', filter: '', results: new Map(), checking: null, progress: '', onlyBad: false };
  const tool = pageTool(root, ctx, {
    cls: 'links',
    label: 'List links',
    collect: async (tab) => { ui.results = new Map(); return { ...(await runInPage(tab.id, collectLinks)), host: hostOf(tab.url) }; },
    render(body, d) {
      const s = summarize(d.links);
      const bad = [...ui.results.values()].filter((r) => !r.ok).length;
      add(body, statsRow(stat(s.total, 'links'), stat(s.internal, 'internal'), stat(s.external, 'external'), stat(ui.results.size ? bad : '—', 'broken')));
      const web = d.links.filter((l) => l.kind === 'web');
      add(body, card('Check', ui.progress || null, h('div', { class: 'row wrap' },
        ui.checking ? btn('Stop', () => ui.checking.abort(), { kind: 'danger', ic: 'stop' }) : btn('Check internal links', () => run(web.filter((l) => l.scope !== 'external')), { kind: 'primary', ic: 'play' }),
        ui.checking ? null : btn('Check all', () => run(web))),
        small(`One request per link (HEAD then GET), without cookies, ${MAX_CHECK} at most. Some sites refuse bots: a "403" is not necessarily broken.`)));
      add(body, seg([['list', 'List'], ['issues', 'Issues', s.brokenAnchors + s.empty + bad], ['tree', 'Site tree']], ui.view, (v) => ((ui.view = v), tool.api.redraw())));
      if (ui.view === 'list') renderList(body, d);
      else if (ui.view === 'issues') renderIssues(body, d);
      else renderTree(body, d);
      add(body, h('div', { class: 'row' }, btn('Export (CSV)', () => downloadCsv(fileStem(d.host, 'links'), d.links.map((l) => { const r = ui.results.get(l.url); return { URL: l.url, Text: l.text, Type: l.kind, Scope: l.scope, Rel: l.rel, Occurrences: l.count, Status: r ? r.status || r.error : '', Redirect: r ? r.final : '' }; })), { ic: 'download' })));
      async function run(list) {
        const urls = list.map((l) => l.url).slice(0, MAX_CHECK);
        ui.checking = new AbortController();
        ui.results = new Map();
        ui.progress = '0 / ' + urls.length;
        tool.api.redraw();
        let last = 0;
        await checkLinks(urls, { signal: ui.checking.signal, onProgress: (n, t, r) => { ui.results.set(r.url, r); ui.progress = n + ' / ' + t; if (Date.now() - last > 400) { last = Date.now(); tool.api.redraw(); } } });
        ui.checking = null;
        ui.progress = 'finished · ' + ui.results.size + ' checked';
        tool.api.redraw();
      }
    },
    foot: 'Links read from the open page (including hidden menus).',
  });

  function renderList(body, d) {
    const rows = h('div', { class: 'reqs' });
    add(body, h('div', { class: 'row filters' }, h('input', { type: 'search', placeholder: 'Filter…', value: ui.filter, oninput: (e) => ((ui.filter = e.target.value.toLowerCase()), draw()) }),
      h('select', { onchange: (e) => ((ui.scope = e.target.value), draw()) }, [['', 'All'], ['internal', 'Internal'], ['external', 'External'], ['subdomain', 'Subdomains'], ['mailto', 'Email / phone'], ['anchor', 'Anchors'], ['nofollow', 'nofollow']].map(([v, l]) => h('option', { value: v, selected: ui.scope === v }, l))),
      h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: ui.onlyBad, onchange: (e) => ((ui.onlyBad = e.target.checked), draw()) }), 'Broken only')), card('Links', null, rows));
    function draw() {
      clear(rows);
      const f = ui.filter;
      const list = d.links.filter((l) => (!f || (l.url + ' ' + l.text).toLowerCase().includes(f)) && (!ui.scope || (ui.scope === 'mailto' ? l.kind === 'mailto' || l.kind === 'tel' : ui.scope === 'anchor' ? l.kind === 'anchor' : ui.scope === 'nofollow' ? l.nofollow : l.scope === ui.scope)) && (!ui.onlyBad || (ui.results.get(l.url) && !ui.results.get(l.url).ok)));
      if (!list.length) return add(rows, notice('No links.'));
      for (const l of list.slice(0, 500)) {
        const r = ui.results.get(l.url);
        const cls = statusClass(r);
        add(rows, h('div', { class: 'req link-row' },
          h('span', { class: 'req-top' }, h('span', { class: 'status s-' + (cls === 'bad' || cls === 'err' ? '4xx' : cls === 'pending' ? 'pending' : 'ok') }, r ? (r.status || 'ERR') : l.kind === 'web' ? '' : l.kind), h('b', { class: 'grow' }, l.text || '(no text)'), l.nofollow ? h('span', { class: 'kind' }, 'nofollow') : null, l.count > 1 ? h('span', { class: 'kind' }, '×' + l.count) : null),
          h('span', { class: 'req-sub' }, h('a', { href: l.url, target: '_blank', rel: 'noopener noreferrer', class: 'mono' }, trunc(l.url, 110))),
          r && (r.final || r.error) ? h('span', { class: 'req-sub' }, r.final ? '→ ' + trunc(r.final, 100) : r.error, ' · ' + fmtMs(r.ms)) : null));
      }
      if (list.length > 500) add(rows, small('Display limited to 500 links; the export contains them all.'));
    }
    draw();
  }

  function renderIssues(body, d) {
    const broken = d.links.filter((l) => { const r = ui.results.get(l.url); return r && !r.ok; });
    const redirs = d.links.filter((l) => { const r = ui.results.get(l.url); return r && r.ok && r.redirected; });
    const list = (items, fmt) => (items.length ? h('ul', { class: 'plain' }, items.slice(0, 200).map((l) => h('li', null, fmt(l)))) : notice('None.'));
    add(body, card('Broken links', ui.results.size ? broken.length : 'not checked', ui.results.size ? list(broken, (l) => h('span', null, h('b', null, (ui.results.get(l.url).status || 'ERR') + ' '), h('span', { class: 'mono' }, trunc(l.url, 100)), l.text ? ' · ' + trunc(l.text, 50) : '')) : small('Run a check.')));
    add(body, card('Redirects', redirs.length, list(redirs, (l) => h('span', { class: 'mono' }, trunc(l.url, 60) + ' → ' + trunc(ui.results.get(l.url).final, 60)))));
    add(body, card('Anchors without a target', d.links.filter((l) => l.brokenAnchor).length, list(d.links.filter((l) => l.brokenAnchor), (l) => h('span', { class: 'mono' }, l.url))));
    add(body, card('Links without text', d.links.filter((l) => !l.text && l.kind === 'web').length, list(d.links.filter((l) => !l.text && l.kind === 'web'), (l) => h('span', { class: 'mono' }, trunc(l.url, 110)))));
  }

  function renderTree(body, d) {
    const tree = linkTree(d.links.filter((l) => l.scope === 'internal').map((l) => l.url));
    const node = (n, depth) => h('li', null, h('span', null, n.url ? h('a', { href: n.url, target: '_blank', rel: 'noopener noreferrer' }, n.name) : n.name, h('small', { class: 'stats' }, ' ' + n.count)),
      n.children.size && depth < 6 ? h('ul', { class: 'tree' }, [...n.children.values()].sort((a, b) => b.count - a.count).slice(0, 80).map((c) => node(c, depth + 1))) : null);
    add(body, h('div', { class: 'row' }, btn('Tree of the whole site', () => ctx.open('tree'), { ic: 'tree' })));
    add(body, card('Internal pages linked from this page', tree.count, h('ul', { class: 'tree' }, node(tree, 0))), h('div', { class: 'row' }, btn('Copy the list of internal URLs', () => copy(ctx, d.links.filter((l) => l.scope === 'internal').map((l) => l.url).join('\n')), { ic: 'copy' })));
  }

  return { unmount() { if (ui.checking) ui.checking.abort(); tool.unmount(); } };
}
