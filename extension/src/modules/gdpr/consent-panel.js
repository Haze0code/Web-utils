import { trUi } from '../../core/locale.js';
import { h, clear } from '../../core/dom.js';
import { btn, small, card } from '../../core/ui.js';
import { getActiveTab } from '../../core/page.js';
import { bgCommand } from '../../core/bg.js';

export function consentPanel(root, ctx) {
  const box = h('div', { class: 'stack tight' });
  root.append(card(trUi('Minimum cookies', "Minimum de cookies"), null, box));
  const options = 'consent:settings', history = 'consent:history';
  let generation = 0, timer;
  async function send(action, changes = {}) {
    try {
      await bgCommand('consent:' + action, changes);
      await refresh();
    } catch { ctx.toast(trUi('Could not save settings.', "Enregistrement impossible."), 'error'); }
  }
  const set = (values) => send('configure', values);
  async function refresh() {
    const current = ++generation;
    const [values, tab] = await Promise.all([chrome.storage.local.get([options, history]), getActiveTab().catch(() => null)]);
    if (current !== generation) return;
    const { enabled = true, until = 0, excluded = [] } = values[options] || {};
    const entries = values[history] || [];
    const site = /^https?:\/\//i.test(tab?.url || '') && new URL(tab.url).hostname;
    const paused = until > Date.now();
    clearTimeout(timer);
    if (paused) timer = setTimeout(refresh, Math.min(3600000, until - Date.now() + 50));
    const logging = h('input', { type: 'checkbox', checked: values[options]?.history !== false,
      onchange: () => set({ history: logging.checked }) });
    const active = h('input', { type: 'checkbox', checked: enabled, onchange: () => set({ enabled: active.checked, pause: false }) });
    const details = h('details', { open: !!box.querySelector('details[open]') },
      h('summary', null, trUi('Recent actions (', "Historique des actions (") + entries.length + '/100)'));
    const names = { reject: trUi('Rejection requested', 'Refus demandé'), necessary: trUi('Necessary only requested', 'Nécessaires demandés'), save: trUi('Minimum requested', 'Minimum demandé') };
    if (entries.length) details.append(small(Object.entries(names)
      .map(([key, name]) => name + ' · ' + entries.filter((entry) => entry.action === key).length).join('   /   ')));
    for (const entry of entries) {
      details.append(h('div', { class: 'stack tight' }, h('b', null, entry.site),
        small(names[entry.action] + (entry.pending ? trUi(' · Check banner', ' · À vérifier') : '') + ' · ' + new Date(entry.at).toLocaleString())));
    }
    if (entries.length) details.append(btn(trUi('Clear history', "Effacer l’historique"), () => send('clear')));
    const exceptions = h('details', null, h('summary', null, trUi('Excluded sites (', "Sites exclus (") + excluded.length + ')'));
    for (const host of excluded) {
      exceptions.append(h('div', { class: 'row wrap' }, h('b', { class: 'grow' }, host),
        btn(trUi('Re-enable', "Réactiver"), () => set({ site: host, exclude: false }))));
    }
    clear(box).append(h('label', { class: 'check' }, active, trUi('Automatically reject optional cookies', "Refuser automatiquement les cookies facultatifs")),
      small(trUi('Reject, use necessary cookies only or minimize preferences. Ambiguous choices and contractual terms stay manual.', "Refus, cookies indispensables ou réglages minimaux. Les choix ambigus et les CGU restent manuels.")),
      h('div', { class: 'row wrap' },
        enabled && btn(paused ? trUi('Resume', "Reprendre") : trUi('Pause for 1 hour', "Pause 1 h"), () => set({ pause: !paused })),
        site && btn((excluded.includes(site) ? trUi('Re-enable ', "Réactiver ") : trUi('Exclude ', "Exclure ")) + site, () => set({ site, exclude: !excluded.includes(site) }))),
      exceptions, h('label', { class: 'check' }, logging, trUi('Keep the last 100 actions locally', "Conserver les 100 dernières actions en local")), details);
    if (paused) box.prepend(small(trUi('Paused until ', "En pause jusqu’à ") + new Date(until).toLocaleTimeString()));
  }
  const changed = (changes, area) => { if (area === 'local' && (changes[options] || changes[history])) refresh(); };
  chrome.storage.onChanged.addListener(changed);
  refresh();
  return () => {
    generation++;
    clearTimeout(timer);
    chrome.storage.onChanged.removeListener(changed);
  };
}
