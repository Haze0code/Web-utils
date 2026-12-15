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
    try { await runInPage(tool.api.st.tab.id, storageOp, [o], 'MAIN'); ctx.toast('Done'); } catch (e) { ctx.toast(e.message, 'error'); }
    tool.api.analyse();
  };

  const tool = pageTool(root, ctx, {
    cls: 'storage',
    label: 'Read storage',
    collect: (tab) => runInPage(tab.id, collectStorage, [20000], 'MAIN'),
    render(body, d) {
      const s = summarize(d);
      add(body, statsRow(stat(s.local + s.session, 'keys'), stat(s.idb, 'IndexedDB databases'), stat(s.caches, 'caches'), stat(s.flagged, 'to review')));
      if (d.quota) add(body, small(`Used: ${fmtBytes(d.quota.usage)} of ${fmtBytes(d.quota.quota)} · storage ${d.quota.persisted ? 'persistent' : 'can be cleared by the browser'}`));
      add(body, seg([['local', 'localStorage', s.local], ['session', 'sessionStorage', s.session], ['idb', 'IndexedDB', s.idb], ['cache', 'Cache and workers', s.caches + s.workers], ['export', 'Export']], ui.view, (v) => ((ui.view = v), tool.api.redraw())));
      d.errors.forEach((e) => add(body, notice(e, 'error')));
      if (ui.view === 'local' || ui.view === 'session') renderKv(body, d, ui.view);
      else if (ui.view === 'idb') renderIdb(body, d);
      else if (ui.view === 'cache') renderCache(body, d);
      else renderExport(body, d);
    },
    foot: 'Read from the open page, with its own rights. Nothing is sent elsewhere.',
  });

  function renderKv(body, d, area) {
    const list = d[area];
    const search = h('input', { type: 'search', placeholder: 'Filter…', value: ui.filter, oninput: (e) => ((ui.filter = e.target.value.toLowerCase()), draw()) });
    const rows = h('div', { class: 'reqs' });
    const e = ui.edit && ui.edit.area === area ? ui.edit : null;
    add(body, h('div', { class: 'row filters' }, search, btn('Add', () => ((ui.edit = { area, key: '', value: '', isNew: true }), tool.api.redraw()))));
    if (e) {
      const val = h('textarea', { rows: 6, oninput: (ev) => (e.value = ev.target.value) }, e.value);
      add(body, card(e.isNew ? 'New key' : 'Edit " ' + e.key + '"', null, e.isNew ? h('input', { type: 'text', placeholder: 'Key', value: e.key, oninput: (ev) => (e.key = ev.target.value) }) : null, val,
        h('div', { class: 'row' }, btn('Save', () => { if (!e.key) return ctx.toast('Key required', 'error'); ui.edit = null; op({ type: 'set', area, key: e.key, value: e.value }); }, { kind: 'primary' }), btn('Cancel', () => ((ui.edit = null), tool.api.redraw())))));
    }
    add(body, card(area === 'local' ? 'localStorage' : 'sessionStorage', list.length, rows), list.length ? h('div', { class: 'row' }, btn('Clear all', () => op({ type: 'clear', area }), { kind: 'danger', ic: 'trash' })) : null);
    function draw() {
      clear(rows);
      const items = list.filter((x) => !ui.filter || (x.key + ' ' + x.value).toLowerCase().includes(ui.filter));
      if (!items.length) return add(rows, notice(list.length ? 'No matching key.' : 'Empty.'));
      for (const x of items) {
        const k = area + ':' + x.key;
        const open = ui.open.has(k);
        const flags = inspectEntry(x);
        add(rows, h('div', { class: 'tech-row' },
          h('button', { class: 'req', 'aria-expanded': String(open), onclick: () => (open ? ui.open.delete(k) : ui.open.add(k), draw()) },
            h('span', { class: 'req-top' }, h('b', { class: 'mono' }, x.key), flags.some((f) => f.sev === 'warn') ? h('span', { class: 'kind danger' }, 'sensitive') : null, h('span', { class: 'status grow-right' }, fmtBytes(x.size * 2))),
            open ? null : h('span', { class: 'req-sub' }, h('span', { class: 'mono' }, trunc(x.value, 90)))),
          open ? h('div', { class: 'tech-detail stack' }, h('pre', { class: 'code' }, pretty(x.value) + (x.truncated ? '\n… (truncated)' : '')),
            flags.length ? h('ul', { class: 'plain' }, flags.map((f) => h('li', null, f.text))) : null,
            h('div', { class: 'row wrap' }, btn('Copy', () => copy(ctx, x.value), { ic: 'copy' }), x.truncated ? null : btn('Edit', () => ((ui.edit = { area, key: x.key, value: x.value }), tool.api.redraw())), btn('Delete', () => op({ type: 'remove', area, key: x.key }), { kind: 'danger', ic: 'trash' }))) : null));
      }
    }
    draw();
  }

  function renderIdb(body, d) {
    if (!d.idb.length) return add(body, notice('No IndexedDB database.'));
    for (const db of d.idb) {
      add(body, card(db.name, 'v' + db.version, db.error ? notice(db.error, 'error') : null,
        db.stores.map((s) => h('details', { class: 'foot' }, h('summary', null, s.name + ' · ' + (s.count ?? '?') + ' enregistrements' + (s.keyPath ? ' · key ' + s.keyPath : '')),
          s.indexes.length ? small('Index: ' + s.indexes.join(', ')) : null,
          s.sample.length ? h('pre', { class: 'code' }, s.sample.map((r) => r.key + ' → ' + trunc(r.value, 300)).join('\n')) : small('Empty.'))),
        h('div', { class: 'row' }, btn('Delete database', () => op({ type: 'deleteDb', name: db.name }), { kind: 'danger', ic: 'trash' }))));
    }
  }

  function renderCache(body, d) {
    add(body, card('Cache API', d.caches.length, d.caches.length ? d.caches.map((c) => h('details', { class: 'foot' }, h('summary', null, c.name + ' · ' + c.count + ' responses'), h('ul', { class: 'plain' }, c.urls.map((u) => h('li', { class: 'mono' }, trunc(u, 120)))), btn('Delete this cache', () => op({ type: 'deleteCache', name: c.name }), { kind: 'danger' }))) : notice('No cache.')));
    add(body, card('Service workers', d.workers.length, d.workers.length ? d.workers.map((w) => h('div', { class: 'stack' }, kv([['Scope', w.scope], ['Script', w.script], ['Status', w.state]]), btn('Unregister', () => op({ type: 'unregister', scope: w.scope }), { kind: 'danger' }))) : notice('No service worker.')));
  }

  function renderExport(body, d) {
    const data = toExport(d);
    const imp = h('textarea', { rows: 4, placeholder: '{"local": {"key": "value"}, "session": {…}}' });
    add(body, card('Export', null, h('div', { class: 'row' }, btn('JSON', () => download(fileStem(hostOf(d.origin), 'storage') + '.json', JSON.stringify(data, null, 2), 'application/json'), { ic: 'download' }), btn('Copy', () => copy(ctx, JSON.stringify(data, null, 2)), { ic: 'copy' }))),
      card('Import into localStorage / sessionStorage', null, imp, btn('Import', () => { let o; try { o = JSON.parse(imp.value); } catch { return ctx.toast('invalid JSON', 'error'); } op({ type: 'import', data: o }); }, { kind: 'primary' })));
  }

  return { unmount: tool.unmount };
}
