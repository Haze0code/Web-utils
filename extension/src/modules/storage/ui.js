import { trUi } from '../../core/locale.js';
// Storage module: localStorage, sessionStorage, IndexedDB, Cache API and service workers of the page.
import { h, clear } from '../../core/dom.js';
import { hostOf } from '../../core/page.js';
import { download, fileStem } from '../../core/export.js';
import { add, card, stat, statsRow, notice, kv, small, btn, seg, copy, fmtBytes, trunc, runInPage, pageTool } from '../../core/ui.js';
import { collectStorage, storageOp } from './lib/inpage.js';
import { inspectEntry, pretty, summarize, toExport } from './lib/analyze.js';

export async function peek() { return null; }

export function mount(root, ctx) {
  const ui = { view: 'local', filter: '', open: new Set(), edit: null };
  const op = async (o) => {
    try { await runInPage(tool.api.st.tab.id, storageOp, [o], 'MAIN'); ctx.toast(trUi('Done', "Fait")); } catch (e) { ctx.toast(e.message, 'error'); }
    tool.api.analyse();
  };

  const tool = pageTool(root, ctx, {
    cls: 'storage',
    label: trUi('Read storage', "Lire le stockage"),
    collect: (tab) => runInPage(tab.id, collectStorage, [20000], 'MAIN'),
    render(body, d) {
      const s = summarize(d);
      add(body, statsRow(stat(s.local + s.session, trUi('keys', "clés")), stat(s.idb, trUi('IndexedDB databases', "bases IndexedDB")), stat(s.caches, 'caches'), stat(s.flagged, trUi('to review', "à revoir"))));
      if (d.quota) add(body, small(`Used: ${fmtBytes(d.quota.usage)} of ${fmtBytes(d.quota.quota)} · storage ${d.quota.persisted ? trUi('persistent', "persistant") : trUi('can be cleared by the browser', "effaçable par le navigateur")}`));
      add(body, seg([['local', 'localStorage', s.local], ['session', 'sessionStorage', s.session], ['idb', 'IndexedDB', s.idb], ['cache', trUi('Cache and workers', "Cache et workers"), s.caches + s.workers], ['export', trUi('Export', "Exporter")]], ui.view, (v) => ((ui.view = v), tool.api.redraw())));
      d.errors.forEach((e) => add(body, notice(e, 'error')));
      if (ui.view === 'local' || ui.view === 'session') renderKv(body, d, ui.view);
      else if (ui.view === 'idb') renderIdb(body, d);
      else if (ui.view === 'cache') renderCache(body, d);
      else renderExport(body, d);
    },
    foot: trUi('Read from the open page, with its own rights. Nothing is sent elsewhere.', "Lu dans la page ouverte, avec ses droits. Rien n'est envoyé ailleurs."),
  });

  function renderKv(body, d, area) {
    const list = d[area];
    const search = h('input', { type: 'search', placeholder: trUi('Filter…', "Filtrer…"), value: ui.filter, oninput: (e) => ((ui.filter = e.target.value.toLowerCase()), draw()) });
    const rows = h('div', { class: 'reqs' });
    const e = ui.edit && ui.edit.area === area ? ui.edit : null;
    add(body, h('div', { class: 'row filters' }, search, btn(trUi('Add', "Ajouter"), () => ((ui.edit = { area, key: '', value: '', isNew: true }), tool.api.redraw()))));
    if (e) {
      const val = h('textarea', { rows: 6, oninput: (ev) => (e.value = ev.target.value) }, e.value);
      add(body, card(e.isNew ? trUi('New key', "Nouvelle clé") : trUi('Edit " ', "Modifier « ") + e.key + trUi('"', " »"), null, e.isNew ? h('input', { type: 'text', placeholder: trUi('Key', "Clé"), value: e.key, oninput: (ev) => (e.key = ev.target.value) }) : null, val,
        h('div', { class: 'row' }, btn(trUi('Save', "Enregistrer"), () => { if (!e.key) return ctx.toast(trUi('Key required', "Clé requise"), 'error'); ui.edit = null; op({ type: 'set', area, key: e.key, value: e.value }); }, { kind: 'primary' }), btn(trUi('Cancel', "Annuler"), () => ((ui.edit = null), tool.api.redraw())))));
    }
    add(body, card(area === 'local' ? 'localStorage' : 'sessionStorage', list.length, rows), list.length ? h('div', { class: 'row' }, btn(trUi('Clear all', "Tout vider"), () => op({ type: 'clear', area }), { kind: 'danger', ic: 'trash' })) : null);
    function draw() {
      clear(rows);
      const items = list.filter((x) => !ui.filter || (x.key + ' ' + x.value).toLowerCase().includes(ui.filter));
      if (!items.length) return add(rows, notice(list.length ? trUi('No matching key.', "Aucune clé ne correspond.") : trUi('Empty.', "Vide.")));
      for (const x of items) {
        const k = area + ':' + x.key;
        const open = ui.open.has(k);
        const flags = inspectEntry(x);
        add(rows, h('div', { class: 'tech-row' },
          h('button', { class: 'req', 'aria-expanded': String(open), onclick: () => (open ? ui.open.delete(k) : ui.open.add(k), draw()) },
            h('span', { class: 'req-top' }, h('b', { class: 'mono' }, x.key), flags.some((f) => f.sev === 'warn') ? h('span', { class: 'kind danger' }, trUi('sensitive', "sensible")) : null, h('span', { class: 'status grow-right' }, fmtBytes(x.size * 2))),
            open ? null : h('span', { class: 'req-sub' }, h('span', { class: 'mono' }, trunc(x.value, 90)))),
          open ? h('div', { class: 'tech-detail stack' }, h('pre', { class: 'code' }, pretty(x.value) + (x.truncated ? trUi('\n… (truncated)', "\n… (tronqué)") : '')),
            flags.length ? h('ul', { class: 'plain' }, flags.map((f) => h('li', null, f.text))) : null,
            h('div', { class: 'row wrap' }, btn(trUi('Copy', "Copier"), () => copy(ctx, x.value), { ic: 'copy' }), x.truncated ? null : btn(trUi('Edit', "Modifier"), () => ((ui.edit = { area, key: x.key, value: x.value }), tool.api.redraw())), btn(trUi('Delete', "Supprimer"), () => op({ type: 'remove', area, key: x.key }), { kind: 'danger', ic: 'trash' }))) : null));
      }
    }
    draw();
  }

  function renderIdb(body, d) {
    if (!d.idb.length) return add(body, notice(trUi('No IndexedDB database.', "Aucune base IndexedDB.")));
    for (const db of d.idb) {
      add(body, card(db.name, 'v' + db.version, db.error ? notice(db.error, 'error') : null,
        db.stores.map((s) => h('details', { class: 'foot' }, h('summary', null, s.name + ' · ' + (s.count ?? '?') + ' enregistrements' + (s.keyPath ? trUi(' · key ', " · clé ") + s.keyPath : '')),
          s.indexes.length ? small(trUi('Index: ', "Index : ") + s.indexes.join(', ')) : null,
          s.sample.length ? h('pre', { class: 'code' }, s.sample.map((r) => r.key + ' → ' + trunc(r.value, 300)).join('\n')) : small(trUi('Empty.', "Vide.")))),
        h('div', { class: 'row' }, btn(trUi('Delete database', "Supprimer la base"), () => op({ type: 'deleteDb', name: db.name }), { kind: 'danger', ic: 'trash' }))));
    }
  }

  function renderCache(body, d) {
    add(body, card('Cache API', d.caches.length, d.caches.length ? d.caches.map((c) => h('details', { class: 'foot' }, h('summary', null, c.name + ' · ' + c.count + trUi(' responses', " réponses")), h('ul', { class: 'plain' }, c.urls.map((u) => h('li', { class: 'mono' }, trunc(u, 120)))), btn(trUi('Delete this cache', "Supprimer ce cache"), () => op({ type: 'deleteCache', name: c.name }), { kind: 'danger' }))) : notice(trUi('No cache.', "Aucun cache."))));
    add(body, card('Service workers', d.workers.length, d.workers.length ? d.workers.map((w) => h('div', { class: 'stack' }, kv([[trUi('Scope', "Portée"), w.scope], ['Script', w.script], [trUi('Status', "État"), w.state]]), btn(trUi('Unregister', "Désinscrire"), () => op({ type: 'unregister', scope: w.scope }), { kind: 'danger' }))) : notice(trUi('No service worker.', "Aucun service worker."))));
  }

  function renderExport(body, d) {
    const data = toExport(d);
    const imp = h('textarea', { rows: 4, placeholder: trUi('{"local": {"key": "value"}, "session": {…}}', "{\"local\": {\"clé\": \"valeur\"}, \"session\": {…}}") });
    add(body, card(trUi('Export', "Exporter"), null, h('div', { class: 'row' }, btn('JSON', () => download(fileStem(hostOf(d.origin), 'storage') + '.json', JSON.stringify(data, null, 2), 'application/json'), { ic: 'download' }), btn(trUi('Copy', "Copier"), () => copy(ctx, JSON.stringify(data, null, 2)), { ic: 'copy' }))),
      card(trUi('Import into localStorage / sessionStorage', "Importer dans localStorage / sessionStorage"), null, imp, btn(trUi('Import', "Importer"), () => { let o; try { o = JSON.parse(imp.value); } catch { return ctx.toast(trUi('invalid JSON', "JSON invalide"), 'error'); } op({ type: 'import', data: o }); }, { kind: 'primary' })));
  }

  return { unmount: tool.unmount };
}
