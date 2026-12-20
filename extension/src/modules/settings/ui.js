import { bgCommand } from '../../core/bg.js';
import { trUi } from '../../core/locale.js';
// Settings module: backup and restore of the extension's data (chrome.storage.local).
import { h, clear } from '../../core/dom.js';
import { download } from '../../core/export.js';
import { add, card, notice, small, btn, kv, fmtBytes } from '../../core/ui.js';
import { AUTO_KEY } from '../../core/idle.js';
import { LABELS, groupKeys, preview, parseBackup, buildBackup } from './lib/backup.js';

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
      h('div', { class: 'row' }, btn(trUi('Download backup', "Télécharger la sauvegarde"), async () => { if (!st.pick.size) return ctx.toast(trUi('Select a group.', 'Choisis un groupe.'), 'error'); const b = buildBackup(await chrome.storage.local.get(null), [...st.pick]); download(trUi('web-utils_backup_', "web-utils_sauvegarde_") + new Date().toISOString().slice(0, 10) + '.json', JSON.stringify(b, null, 2), 'application/json'); ctx.toast(trUi('Backup ready', "Sauvegarde prête")); }, { kind: 'primary', ic: 'download' })),
      small(trUi('Saved requests, history and variables may contain tokens: keep this file to yourself. Traffic captures (IndexedDB) are not included.', "Les requêtes enregistrées, l'historique et les variables peuvent contenir des jetons : garde ce fichier pour toi. Les captures de Trafic (IndexedDB) ne sont pas incluses."))));
    const file = h('input', { type: 'file', accept: '.json', onchange: async (e) => { st.confirm = false; try { st.data = await chrome.storage.local.get(null); st.file = parseBackup(await e.target.files[0].text()); } catch (err) { st.file = null; ctx.toast(err.message, 'error'); } render(); } });
    add(el, card(trUi('Restore', "Restaurer"), null, h('label', { class: 'field' }, trUi('Backup file', 'Fichier de sauvegarde'), file), st.file ? h('div', { class: 'stack' }, kv([[trUi('Created on', "Créée le"), new Date(st.file.createdAt).toLocaleString(trUi('en-GB', "fr-FR"))], ['Version', st.file.version], [trUi('Content', "Contenu"), groupKeys(st.file.data).map((g) => g.label).join(', ')]]),
      small(trUi('Keys by group · added / changed / removed only on Replace', 'Clés par groupe · ajouts / changements / suppressions si remplacement')),
      kv(preview(st.data, st.file.data).map(g => [g.label, [g.add,g.change,g.remove].join(' / ')])),
      small(trUi('Merge keeps favorites and conflicting note versions. Imported settings override current values.', 'La fusion garde les favoris et les versions des notes en conflit. Les réglages importés ont priorité.')),
      h('div', { class: 'row wrap' }, btn(trUi('Merge with existing data', "Fusionner avec l'existant"), () => restore('merge'), { kind: 'primary' }), btn(st.confirm ? trUi('Confirm: replace everything', "Confirmer : tout remplacer") : trUi('Replace', "Remplacer"), () => restore('replace'), { kind: 'danger' + (st.confirm ? ' solid' : '') }))) : small(trUi('Pick a Web-utils backup file.', "Choisis un fichier de sauvegarde Web-utils."))));
    const usage = groups.map(g => ({ ...g, bytes: new Blob(g.keys.map(k => JSON.stringify(st.data[k]))).size })).sort((a,b) => b.bytes-a.bytes);
    add(el, card(trUi('Local storage', 'Stockage local'), fmtBytes(bytes),
      small(trUi('Estimated size in extension storage, excluding IndexedDB and downloaded files.', 'Taille estimée des données de l’extension, hors IndexedDB et fichiers téléchargés.')),
      kv(usage.map(g => [g.label, fmtBytes(g.bytes)]))));
    add(el, card(trUi('Current contents', "Contenu actuel"), groups.length, kv(groups.map((g) => [g.label, g.keys.length + trUi(' key(s)', " clé(s)")]))));
  }

  async function restore(mode) {
    if (mode === 'replace' && !st.confirm) { st.confirm = true; setTimeout(() => ((st.confirm = false), render()), 4000); return render(); }
    if (st.busy || !st.file) return;
    st.busy = true;
    el.inert = true;
    try {
      await bgCommand('settings:restore', { file: st.file, mode });
      st.file = null;
      if (ctx.reloadPanel) return ctx.reloadPanel();
      await load();
    } catch (err) {
      ctx.toast(err.message === 'recovery'
        ? trUi('Recovery pending. Reload the extension before editing.', 'Récupération en attente. Recharge l’extension avant toute modification.')
        : trUi('Restore failed. Check the file and available space.', 'Échec de la restauration. Vérifie le fichier et l’espace disponible.'), 'error');
    } finally {
      st.busy = st.confirm = el.inert = false;
    }
  }

  load();
  return {};
}

export { LABELS };
