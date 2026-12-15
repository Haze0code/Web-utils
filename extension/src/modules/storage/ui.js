// Module Stockage : localStorage, sessionStorage, IndexedDB, Cache API et service workers de la page.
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
    try { await runInPage(tool.api.st.tab.id, storageOp, [o], 'MAIN'); ctx.toast('Fait'); } catch (e) { ctx.toast(e.message, 'error'); }
    tool.api.analyse();
  };

  const tool = pageTool(root, ctx, {
    cls: 'storage',
    label: 'Lire le stockage',
    collect: (tab) => runInPage(tab.id, collectStorage, [20000], 'MAIN'),
    render(body, d) {
      const s = summarize(d);
      add(body, statsRow(stat(s.local + s.session, 'clés'), stat(s.idb, 'bases IndexedDB'), stat(s.caches, 'caches'), stat(s.flagged, 'à revoir')));
      if (d.quota) add(body, small(`Utilisé : ${fmtBytes(d.quota.usage)} sur ${fmtBytes(d.quota.quota)} · stockage ${d.quota.persisted ? 'persistant' : 'effaçable par le navigateur'}`));
      add(body, seg([['local', 'localStorage', s.local], ['session', 'sessionStorage', s.session], ['idb', 'IndexedDB', s.idb], ['cache', 'Cache et workers', s.caches + s.workers], ['export', 'Exporter']], ui.view, (v) => ((ui.view = v), tool.api.redraw())));
      d.errors.forEach((e) => add(body, notice(e, 'error')));
      if (ui.view === 'local' || ui.view === 'session') renderKv(body, d, ui.view);
      else if (ui.view === 'idb') renderIdb(body, d);
      else if (ui.view === 'cache') renderCache(body, d);
      else renderExport(body, d);
    },
    foot: 'Lu dans la page ouverte, avec ses droits. Rien n\'est envoyé ailleurs.',
  });

  function renderKv(body, d, area) {
    const list = d[area];
    const search = h('input', { type: 'search', placeholder: 'Filtrer…', value: ui.filter, oninput: (e) => ((ui.filter = e.target.value.toLowerCase()), draw()) });
    const rows = h('div', { class: 'reqs' });
    const e = ui.edit && ui.edit.area === area ? ui.edit : null;
    add(body, h('div', { class: 'row filters' }, search, btn('Ajouter', () => ((ui.edit = { area, key: '', value: '', isNew: true }), tool.api.redraw()))));
    if (e) {
      const val = h('textarea', { rows: 6, oninput: (ev) => (e.value = ev.target.value) }, e.value);
      add(body, card(e.isNew ? 'Nouvelle clé' : 'Modifier « ' + e.key + ' »', null, e.isNew ? h('input', { type: 'text', placeholder: 'Clé', value: e.key, oninput: (ev) => (e.key = ev.target.value) }) : null, val,
        h('div', { class: 'row' }, btn('Enregistrer', () => { if (!e.key) return ctx.toast('Clé requise', 'error'); ui.edit = null; op({ type: 'set', area, key: e.key, value: e.value }); }, { kind: 'primary' }), btn('Annuler', () => ((ui.edit = null), tool.api.redraw())))));
    }
    add(body, card(area === 'local' ? 'localStorage' : 'sessionStorage', list.length, rows), list.length ? h('div', { class: 'row' }, btn('Tout vider', () => op({ type: 'clear', area }), { kind: 'danger', ic: 'trash' })) : null);
    function draw() {
      clear(rows);
      const items = list.filter((x) => !ui.filter || (x.key + ' ' + x.value).toLowerCase().includes(ui.filter));
      if (!items.length) return add(rows, notice(list.length ? 'Aucune clé ne correspond.' : 'Vide.'));
      for (const x of items) {
        const k = area + ':' + x.key;
        const open = ui.open.has(k);
        const flags = inspectEntry(x);
        add(rows, h('div', { class: 'tech-row' },
          h('button', { class: 'req', 'aria-expanded': String(open), onclick: () => (open ? ui.open.delete(k) : ui.open.add(k), draw()) },
            h('span', { class: 'req-top' }, h('b', { class: 'mono' }, x.key), flags.some((f) => f.sev === 'warn') ? h('span', { class: 'kind danger' }, 'sensible') : null, h('span', { class: 'status grow-right' }, fmtBytes(x.size * 2))),
            open ? null : h('span', { class: 'req-sub' }, h('span', { class: 'mono' }, trunc(x.value, 90)))),
          open ? h('div', { class: 'tech-detail stack' }, h('pre', { class: 'code' }, pretty(x.value) + (x.truncated ? '\n… (tronqué)' : '')),
            flags.length ? h('ul', { class: 'plain' }, flags.map((f) => h('li', null, f.text))) : null,
            h('div', { class: 'row wrap' }, btn('Copier', () => copy(ctx, x.value), { ic: 'copy' }), x.truncated ? null : btn('Modifier', () => ((ui.edit = { area, key: x.key, value: x.value }), tool.api.redraw())), btn('Supprimer', () => op({ type: 'remove', area, key: x.key }), { kind: 'danger', ic: 'trash' }))) : null));
      }
    }
    draw();
  }

  function renderIdb(body, d) {
    if (!d.idb.length) return add(body, notice('Aucune base IndexedDB.'));
    for (const db of d.idb) {
      add(body, card(db.name, 'v' + db.version, db.error ? notice(db.error, 'error') : null,
        db.stores.map((s) => h('details', { class: 'foot' }, h('summary', null, s.name + ' · ' + (s.count ?? '?') + ' enregistrements' + (s.keyPath ? ' · clé ' + s.keyPath : '')),
          s.indexes.length ? small('Index : ' + s.indexes.join(', ')) : null,
          s.sample.length ? h('pre', { class: 'code' }, s.sample.map((r) => r.key + ' → ' + trunc(r.value, 300)).join('\n')) : small('Vide.'))),
        h('div', { class: 'row' }, btn('Supprimer la base', () => op({ type: 'deleteDb', name: db.name }), { kind: 'danger', ic: 'trash' }))));
    }
  }

  function renderCache(body, d) {
    add(body, card('Cache API', d.caches.length, d.caches.length ? d.caches.map((c) => h('details', { class: 'foot' }, h('summary', null, c.name + ' · ' + c.count + ' réponses'), h('ul', { class: 'plain' }, c.urls.map((u) => h('li', { class: 'mono' }, trunc(u, 120)))), btn('Supprimer ce cache', () => op({ type: 'deleteCache', name: c.name }), { kind: 'danger' }))) : notice('Aucun cache.')));
    add(body, card('Service workers', d.workers.length, d.workers.length ? d.workers.map((w) => h('div', { class: 'stack' }, kv([['Portée', w.scope], ['Script', w.script], ['État', w.state]]), btn('Désinscrire', () => op({ type: 'unregister', scope: w.scope }), { kind: 'danger' }))) : notice('Aucun service worker.')));
  }

  function renderExport(body, d) {
    const data = toExport(d);
    const imp = h('textarea', { rows: 4, placeholder: '{"local": {"clé": "valeur"}, "session": {…}}' });
    add(body, card('Exporter', null, h('div', { class: 'row' }, btn('JSON', () => download(fileStem(hostOf(d.origin), 'stockage') + '.json', JSON.stringify(data, null, 2), 'application/json'), { ic: 'download' }), btn('Copier', () => copy(ctx, JSON.stringify(data, null, 2)), { ic: 'copy' }))),
      card('Importer dans localStorage / sessionStorage', null, imp, btn('Importer', () => { let o; try { o = JSON.parse(imp.value); } catch { return ctx.toast('JSON invalide', 'error'); } op({ type: 'import', data: o }); }, { kind: 'primary' })));
  }

  return { unmount: tool.unmount };
}
