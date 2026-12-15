// Settings module: backup and restore of the extension's data (chrome.storage.local).
import { h, clear } from '../../core/dom.js';
import { download } from '../../core/export.js';
import { add, card, notice, small, btn, kv, fmtBytes } from '../../core/ui.js';
import { AUTO_KEY } from '../../core/idle.js';
import { LABELS, groupKeys, mergeBackup, parseBackup, buildBackup } from './lib/backup.js';

export async function peek() { return null; }

export function mount(root, ctx) {
  const st = { data: {}, pick: new Set(), confirm: false, file: null };
  const el = h('div', { class: 'settings stack' });
  add(root, el);

  async function load() {
    st.data = await chrome.storage.local.get(null);
    if (!st.pick.size) groupKeys(st.data).forEach((g) => st.pick.add(g.id));
    render();
  }

  function render() {
    clear(el);
    const groups = groupKeys(st.data);
    const bytes = new Blob([JSON.stringify(st.data)]).size;
    add(el, card('Settings', null, h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: !!st.data[AUTO_KEY], onchange: async (e) => { await chrome.storage.local.set({ [AUTO_KEY]: e.target.checked }); load(); } }), 'Analyze the open page automatically'), small('Can also be set from the home screen.')));
    add(el, card('Back up', fmtBytes(bytes), h('div', { class: 'stack' }, groups.map((g) => h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: st.pick.has(g.id), onchange: (e) => (e.target.checked ? st.pick.add(g.id) : st.pick.delete(g.id)) }), g.label + ' (' + g.keys.length + ')'))),
      h('div', { class: 'row' }, btn('Download backup', () => { const b = buildBackup(st.data, [...st.pick]); download('web-utils_backup_' + new Date().toISOString().slice(0, 10) + '.json', JSON.stringify(b, null, 2), 'application/json'); ctx.toast('Backup ready'); }, { kind: 'primary', ic: 'download' })),
      small('Saved requests, history and variables may contain tokens: keep this file to yourself. Traffic captures (IndexedDB) are not included.')));
    const file = h('input', { type: 'file', accept: '.json', onchange: async (e) => { try { st.file = parseBackup(await e.target.files[0].text()); } catch (err) { st.file = null; ctx.toast(err.message, 'error'); } render(); } });
    add(el, card('Restore', null, file, st.file ? h('div', { class: 'stack' }, kv([['Created on', new Date(st.file.createdAt).toLocaleString('en-GB')], ['Version', st.file.version], ['Content', groupKeys(st.file.data).map((g) => g.label).join(', ')]]),
      h('div', { class: 'row wrap' }, btn('Merge with existing data', () => restore('merge'), { kind: 'primary' }), btn(st.confirm ? 'Confirm: replace everything' : 'Replace', () => restore('replace'), { kind: 'danger' + (st.confirm ? ' solid' : '') }))) : small('Pick a Web-utils backup file.')));
    add(el, card('Current contents', groups.length, kv(groups.map((g) => [g.label, g.keys.length + ' key(s)']))));
  }

  async function restore(mode) {
    if (mode === 'replace' && !st.confirm) { st.confirm = true; setTimeout(() => ((st.confirm = false), render()), 4000); return render(); }
    const next = mode === 'replace' ? st.file.data : mergeBackup(st.data, st.file.data);
    if (mode === 'replace') await chrome.storage.local.clear();
    await chrome.storage.local.set(next);
    st.confirm = false;
    st.file = null;
    ctx.toast('Data restored');
    load();
  }

  load();
  return {};
}

export { LABELS };
