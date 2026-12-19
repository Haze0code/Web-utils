import { trUi } from '../../core/locale.js';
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
    add(el, card(trUi('Settings', "Réglages"), null, h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: !!st.data[AUTO_KEY], onchange: async (e) => { await chrome.storage.local.set({ [AUTO_KEY]: e.target.checked }); load(); } }), trUi('Analyze the open page automatically', "Analyser automatiquement la page ouverte")), small(trUi('Can also be set from the home screen.', "Aussi réglable depuis l'accueil."))));
    add(el, card(trUi('Back up', "Sauvegarder"), fmtBytes(bytes), h('div', { class: 'stack' }, groups.map((g) => h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: st.pick.has(g.id), onchange: (e) => (e.target.checked ? st.pick.add(g.id) : st.pick.delete(g.id)) }), g.label + ' (' + g.keys.length + ')'))),
      h('div', { class: 'row' }, btn(trUi('Download backup', "Télécharger la sauvegarde"), () => { const b = buildBackup(st.data, [...st.pick]); download(trUi('web-utils_backup_', "web-utils_sauvegarde_") + new Date().toISOString().slice(0, 10) + '.json', JSON.stringify(b, null, 2), 'application/json'); ctx.toast(trUi('Backup ready', "Sauvegarde prête")); }, { kind: 'primary', ic: 'download' })),
      small(trUi('Saved requests, history and variables may contain tokens: keep this file to yourself. Traffic captures (IndexedDB) are not included.', "Les requêtes enregistrées, l'historique et les variables peuvent contenir des jetons : garde ce fichier pour toi. Les captures de Trafic (IndexedDB) ne sont pas incluses."))));
    const file = h('input', { type: 'file', accept: '.json', onchange: async (e) => { try { st.file = parseBackup(await e.target.files[0].text()); } catch (err) { st.file = null; ctx.toast(err.message, 'error'); } render(); } });
    add(el, card(trUi('Restore', "Restaurer"), null, file, st.file ? h('div', { class: 'stack' }, kv([[trUi('Created on', "Créée le"), new Date(st.file.createdAt).toLocaleString(trUi('en-GB', "fr-FR"))], ['Version', st.file.version], [trUi('Content', "Contenu"), groupKeys(st.file.data).map((g) => g.label).join(', ')]]),
      h('div', { class: 'row wrap' }, btn(trUi('Merge with existing data', "Fusionner avec l'existant"), () => restore('merge'), { kind: 'primary' }), btn(st.confirm ? trUi('Confirm: replace everything', "Confirmer : tout remplacer") : trUi('Replace', "Remplacer"), () => restore('replace'), { kind: 'danger' + (st.confirm ? ' solid' : '') }))) : small(trUi('Pick a Web-utils backup file.', "Choisis un fichier de sauvegarde Web-utils."))));
    add(el, card(trUi('Current contents', "Contenu actuel"), groups.length, kv(groups.map((g) => [g.label, g.keys.length + trUi(' key(s)', " clé(s)")]))));
  }

  async function restore(mode) {
    if (mode === 'replace' && !st.confirm) { st.confirm = true; setTimeout(() => ((st.confirm = false), render()), 4000); return render(); }
    const next = mode === 'replace' ? st.file.data : mergeBackup(st.data, st.file.data);
    if (mode === 'replace') await chrome.storage.local.clear();
    await chrome.storage.local.set(next);
    st.confirm = false;
    st.file = null;
    if (ctx.reloadPanel && (mode === 'replace' || Object.keys(next).some((key) => key.startsWith('panel:')))) {
      return ctx.reloadPanel();
    }
    ctx.toast(trUi('Data restored', "Données restaurées"));
    load();
  }

  load();
  return {};
}

export { LABELS };
