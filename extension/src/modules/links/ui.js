import { french as uiFrench, trUi } from '../../core/locale.js';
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
    label: trUi('List links', "Lister les liens"),
    collect: async (tab) => { ui.results = new Map(); return { ...(await runInPage(tab.id, collectLinks)), host: hostOf(tab.url) }; },
    render(body, d) {
      const s = summarize(d.links);
      const bad = [...ui.results.values()].filter((r) => !r.ok).length;
      add(body, statsRow(stat(s.total, trUi('links', "liens")), stat(s.internal, trUi('internal', "internes")), stat(s.external, trUi('external', "externes")), stat(ui.results.size ? bad : '—', trUi('broken', "cassés"))));
      const web = d.links.filter((l) => l.kind === 'web');
      add(body, card(trUi('Check', "Vérifier"), ui.progress || null, h('div', { class: 'row wrap' },
        ui.checking ? btn(trUi('Stop', "Arrêter"), () => ui.checking.abort(), { kind: 'danger', ic: 'stop' }) : btn(trUi('Check internal links', "Vérifier les liens internes"), () => run(web.filter((l) => l.scope !== 'external')), { kind: 'primary', ic: 'play' }),
        ui.checking ? null : btn(trUi('Check all', "Tout vérifier"), () => run(web))),
        small((uiFrench ? `Une requête par lien (HEAD puis GET), sans cookies, ${MAX_CHECK} au plus. Certains sites refusent les robots : un « 403 » n'est pas forcément cassé.` : `One request per link (HEAD then GET), without cookies, ${MAX_CHECK} at most. Some sites refuse bots: a "403" is not necessarily broken.`))));
      add(body, seg([['list', trUi('List', "Liste")], ['issues', trUi('Issues', "Problèmes"), s.brokenAnchors + s.empty + bad], ['tree', trUi('Site tree', "Arborescence")]], ui.view, (v) => ((ui.view = v), tool.api.redraw())));
      if (ui.view === 'list') renderList(body, d);
      else if (ui.view === 'issues') renderIssues(body, d);
      else renderTree(body, d);
      add(body, h('div', { class: 'row' }, btn(trUi('Export (CSV)', "Exporter (CSV)"), () => downloadCsv(fileStem(d.host, 'links'), d.links.map((l) => { const r = ui.results.get(l.url); return { URL: l.url, Text: l.text, Type: l.kind, Scope: l.scope, Rel: l.rel, Occurrences: l.count, Status: r ? r.status || r.error : '', Redirect: r ? r.final : '' }; })), { ic: 'download' })));
      async function run(list) {
        const urls = list.map((l) => l.url).slice(0, MAX_CHECK);
        ui.checking = new AbortController();
        ui.results = new Map();
        ui.progress = '0 / ' + urls.length;
        tool.api.redraw();
        let last = 0;
        await checkLinks(urls, { signal: ui.checking.signal, onProgress: (n, t, r) => { ui.results.set(r.url, r); ui.progress = n + ' / ' + t; if (Date.now() - last > 400) { last = Date.now(); tool.api.redraw(); } } });
        ui.checking = null;
        ui.progress = trUi('finished · ', "terminé · ") + ui.results.size + trUi(' checked', " vérifiés");
        tool.api.redraw();
      }
    },
    foot: trUi('Links read from the open page (including hidden menus).', "Liens lus dans la page ouverte (y compris les menus masqués)."),
  });

  function renderList(body, d) {
    const rows = h('div', { class: 'reqs' });
    add(body, h('div', { class: 'row filters' }, h('input', { type: 'search', placeholder: trUi('Filter…', "Filtrer…"), value: ui.filter, oninput: (e) => ((ui.filter = e.target.value.toLowerCase()), draw()) }),
      h('select', { onchange: (e) => ((ui.scope = e.target.value), draw()) }, [['', trUi('All', "Tous")], ['internal', trUi('Internal', "Internes")], ['external', trUi('External', "Externes")], ['subdomain', trUi('Subdomains', "Sous-domaines")], ['mailto', trUi('Email / phone', "E-mail / téléphone")], ['anchor', trUi('Anchors', "Ancres")], ['nofollow', 'nofollow']].map(([v, l]) => h('option', { value: v, selected: ui.scope === v }, l))),
      h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: ui.onlyBad, onchange: (e) => ((ui.onlyBad = e.target.checked), draw()) }), trUi('Broken only', "Cassés seulement"))), card(trUi('Links', "Liens"), null, rows));
    function draw() {
      clear(rows);
      const f = ui.filter;
      const list = d.links.filter((l) => (!f || (l.url + ' ' + l.text).toLowerCase().includes(f)) && (!ui.scope || (ui.scope === 'mailto' ? l.kind === 'mailto' || l.kind === 'tel' : ui.scope === 'anchor' ? l.kind === 'anchor' : ui.scope === 'nofollow' ? l.nofollow : l.scope === ui.scope)) && (!ui.onlyBad || (ui.results.get(l.url) && !ui.results.get(l.url).ok)));
      if (!list.length) return add(rows, notice(trUi('No links.', "Aucun lien.")));
      for (const l of list.slice(0, 500)) {
        const r = ui.results.get(l.url);
        const cls = statusClass(r);
        add(rows, h('div', { class: 'req link-row' },
          h('span', { class: 'req-top' }, h('span', { class: 'status s-' + (cls === 'bad' || cls === 'err' ? '4xx' : cls === 'pending' ? 'pending' : 'ok') }, r ? (r.status || 'ERR') : l.kind === 'web' ? '' : l.kind), h('b', { class: 'grow' }, l.text || trUi('(no text)', "(sans texte)")), l.nofollow ? h('span', { class: 'kind' }, 'nofollow') : null, l.count > 1 ? h('span', { class: 'kind' }, '×' + l.count) : null),
          h('span', { class: 'req-sub' }, h('a', { href: l.url, target: '_blank', rel: 'noopener noreferrer', class: 'mono' }, trunc(l.url, 110))),
          r && (r.final || r.error) ? h('span', { class: 'req-sub' }, r.final ? '→ ' + trunc(r.final, 100) : r.error, ' · ' + fmtMs(r.ms)) : null));
      }
      if (list.length > 500) add(rows, small(trUi('Display limited to 500 links; the export contains them all.', "Affichage limité à 500 liens ; l'export les contient tous.")));
    }
    draw();
  }

  function renderIssues(body, d) {
    const broken = d.links.filter((l) => { const r = ui.results.get(l.url); return r && !r.ok; });
    const redirs = d.links.filter((l) => { const r = ui.results.get(l.url); return r && r.ok && r.redirected; });
    const list = (items, fmt) => (items.length ? h('ul', { class: 'plain' }, items.slice(0, 200).map((l) => h('li', null, fmt(l)))) : notice(trUi('None.', "Aucun.")));
    add(body, card(trUi('Broken links', "Liens cassés"), ui.results.size ? broken.length : trUi('not checked', "non vérifié"), ui.results.size ? list(broken, (l) => h('span', null, h('b', null, (ui.results.get(l.url).status || 'ERR') + ' '), h('span', { class: 'mono' }, trunc(l.url, 100)), l.text ? ' · ' + trunc(l.text, 50) : '')) : small(trUi('Run a check.', "Lance une vérification."))));
    add(body, card(trUi('Redirects', "Redirections"), redirs.length, list(redirs, (l) => h('span', { class: 'mono' }, trunc(l.url, 60) + ' → ' + trunc(ui.results.get(l.url).final, 60)))));
    add(body, card(trUi('Anchors without a target', "Ancres sans cible"), d.links.filter((l) => l.brokenAnchor).length, list(d.links.filter((l) => l.brokenAnchor), (l) => h('span', { class: 'mono' }, l.url))));
    add(body, card(trUi('Links without text', "Liens sans texte"), d.links.filter((l) => !l.text && l.kind === 'web').length, list(d.links.filter((l) => !l.text && l.kind === 'web'), (l) => h('span', { class: 'mono' }, trunc(l.url, 110)))));
  }

  function renderTree(body, d) {
    const tree = linkTree(d.links.filter((l) => l.scope === 'internal').map((l) => l.url));
    const node = (n, depth) => h('li', null, h('span', null, n.url ? h('a', { href: n.url, target: '_blank', rel: 'noopener noreferrer' }, n.name) : n.name, h('small', { class: 'stats' }, ' ' + n.count)),
      n.children.size && depth < 6 ? h('ul', { class: 'tree' }, [...n.children.values()].sort((a, b) => b.count - a.count).slice(0, 80).map((c) => node(c, depth + 1))) : null);
    add(body, h('div', { class: 'row' }, btn(trUi('Tree of the whole site', "Arborescence de tout le site"), () => ctx.open('tree'), { ic: 'tree' })));
    add(body, card(trUi('Internal pages linked from this page', "Pages internes liées depuis cette page"), tree.count, h('ul', { class: 'tree' }, node(tree, 0))), h('div', { class: 'row' }, btn(trUi('Copy the list of internal URLs', "Copier la liste des URL internes"), () => copy(ctx, d.links.filter((l) => l.scope === 'internal').map((l) => l.url).join('\n')), { ic: 'copy' })));
  }

  return { unmount() { if (ui.checking) ui.checking.abort(); tool.unmount(); } };
}
