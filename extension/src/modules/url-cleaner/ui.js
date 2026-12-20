import { trUi } from '../../core/locale.js';
import { bgCommand } from '../../core/bg.js';
import { h, clear } from '../../core/dom.js';
import { take } from '../../core/handoff.js';
import { getActiveTab } from '../../core/page.js';
import { btn, small } from '../../core/ui.js';
import { cleanText, shareList, customNames, historyEntries, PROFILES } from './rules.js';
import { automaticCleanupEnabled, cleanupSettings } from './automatic.js';
import { CLEANUP_HISTORY_KEY, readCleanupHistory } from './history.js';

function historyView(ctx) {
  const title = h('summary', null, trUi('History', "Historique"));
  const list = h('ul', { class: 'plain stack tight' });
  const status = h('p', { class: 'stats', role: 'status' });
  const remove = btn(trUi('Clear history', "Effacer l’historique"), async () => {
    remove.disabled = true;
    try {
      await bgCommand('url-cleaner:history:clear');
    } catch (error) {
      remove.disabled = false;
      ctx.toast(error.message, 'error');
    }
  }, { ic: 'trash', disabled: true });

  function render(entries) {
    title.textContent = entries.length ? trUi('History (', "Historique (") + entries.length + ')' : trUi('History', "Historique");
    remove.disabled = !entries.length;
    status.textContent = entries.length ? '' : trUi('Future cleanups will appear here.', "Les prochains nettoyages apparaîtront ici.");
    clear(list);
    for (const entry of entries) {
      const date = new Date(entry.at);
      const detail = [
        ({ dynamic: trUi('Address change', "Changement d’adresse"), link: trUi('Followed link', "Lien suivi"), automatic: 'Navigation', copy: trUi('Copy selection', "Copie de la sélection"), menu: trUi('Context menu', "Menu contextuel"), manual: trUi('Manual copy', "Copie manuelle") })[entry.mode],
        entry.removed.join(', '),
        entry.unwrapped ? trUi('Redirect removed', "Redirection retirée") : ''
      ].filter(Boolean).join(' · ');
      list.append(h('li', { class: 'stack tight' },
        h('div', { class: 'row wrap' },
          h('b', { class: 'grow' }, entry.site),
          h('time', { class: 'stats', dateTime: date.toISOString() }, date.toLocaleString(trUi('en-US', "fr-FR")))
        ),
        small(detail)
      ));
    }
  }

  let updateSeen = false;
  let active = true;
  function onChange(changes, area) {
    if (area !== 'local' || !changes[CLEANUP_HISTORY_KEY]) return;
    updateSeen = true;
    render(changes[CLEANUP_HISTORY_KEY].newValue || []);
  }

  chrome.storage.onChanged.addListener(onChange);
  readCleanupHistory().then((entries) => {
    if (active && !updateSeen) render(entries);
  }).catch(() => {
    if (active && !updateSeen) status.textContent = trUi('Could not load history.', "Impossible de lire l’historique.");
  });

  return {
    node: h('details', { class: 'foot' }, title,
      h('div', { class: 'stack' }, status, list, h('div', { class: 'row' }, remove))
    ),
    unmount() {
      active = false;
      chrome.storage.onChanged.removeListener(onChange);
    }
  };
}

export function createUrlCleaner(ctx, initialText = '') {
  const choices = new Map();
  const input = h('textarea', {
    class: 'mono', rows: 6, spellcheck: 'false',
    placeholder: trUi('Paste a URL or text containing links…', "Colle une URL ou un texte avec des liens…"),
    oninput: () => { choices.clear(); render(); }
  });
  input.value = initialText;
  const output = h('textarea', { class: 'mono', rows: 6, readonly: true, spellcheck: 'false' });
  const profile = h('select', { onchange: () => configure({ profile: profile.value }) },
    PROFILES.map((name) => h('option', { value: name }, trUi(name[0].toUpperCase() + name.slice(1), { light: 'Léger', standard: 'Standard', strict: 'Strict', custom: 'Personnalisé' }[name]))));
  const description = small('');
  const descriptions = {
    light: trUi('Remove common tracking parameters.', "Retire les paramètres de suivi courants."),
    standard: trUi('Remove trackers and affiliate parameters, including site-specific tags.', "Retire les traceurs et les paramètres d’affiliation, y compris ceux propres à certains sites."),
    strict: trUi('Also remove generic fields like source, ref and campaign. Some links may need these fields.', "Retire aussi source, ref et campaign. Certains liens en ont besoin pour fonctionner."),
    custom: trUi('Start with Standard and add up to 40 parameter names, separated by commas or spaces. Names are case-sensitive.', "Ajoute au profil standard jusqu’à 40 paramètres séparés par des virgules ou des espaces. Respecte les majuscules.")
  };
  const names = h('textarea', { rows: 2, placeholder: 'partner_id, promo', spellcheck: 'false' });
  const generic = h('input', { type: 'checkbox', onchange: () => configure({ generic: generic.checked }) });
  const custom = h('div', { class: 'stack tight' },
    h('label', { class: 'field' }, trUi('Custom parameters', "Paramètres personnalisés"), names),
    btn(trUi('Save parameters', "Enregistrer les paramètres"), () => {
      try {
        customNames(names.value);
        configure({ custom: names.value });
      } catch (error) {
        ctx.toast(error.message, 'error');
      }
    }),
    h('label', { class: 'check' }, generic, trUi('Also remove generic parameters (source, ref, campaign…)', "Retirer aussi les paramètres génériques (source, ref, campaign…)")));
  const copy = h('input', { type: 'checkbox', onchange: () => configure({ copy: copy.checked }) });
  const share = h('input', { type: 'checkbox', onchange: render });
  const auto = h('input', { type: 'checkbox', disabled: true, onchange: () => configure({ enabled: auto.checked }) });
  const result = h('div', { class: 'stack tight' });
  const exceptions = h('details', { class: 'cleaner-exceptions' });
  const dynamic = h('input', { type: 'checkbox', onchange: () => configure({ dynamic: dynamic.checked }) });
  async function current(undo, pausePage = false) {
    const tab = await getActiveTab().catch(() => null);
    if (!/^https?:\/\//i.test(tab?.url || '')) return ctx.toast(trUi('Open a web page.', "Ouvre une page web."), 'error');
    if (undo) await configure({ undo: true, id: tab.id });
    else await configure({ site: new URL(tab.url).hostname, ...(pausePage ? { pausePage: true } : { exclude: true }) });
  }
  const config = h('fieldset', { class: 'cleaner-options stack tight', disabled: true },
    h('label', { class: 'field' }, trUi('Cleaning profile', "Profil de nettoyage"), profile), description, custom,
    h('label', { class: 'check' }, auto, trUi('Automatically clean URLs when visiting pages', "Nettoyer automatiquement les URL à la navigation")),
    h('label', { class: 'check' }, copy, trUi('Clean links in selected text when copying (Ctrl+C)', "Nettoyer les liens du texte sélectionné à la copie (Ctrl+C)")),
    small(trUi('Right-click a web link and choose Web-utils → Copy cleaned link to clean just that link.', "Pour un lien cliquable, utilise le clic droit puis Web-utils → Copier le lien nettoyé.")),
    h('label', { class: 'check' }, dynamic, trUi('Replace page links and addresses changed by JavaScript', "Remplacer les liens et les adresses modifiées par JavaScript")),
    h('div', { class: 'row wrap' },
      btn(trUi('Pause on this page’s domain', 'Suspendre sur les pages de ce domaine'), () => current(false, true)),
      btn(trUi('Also preserve links to this domain', 'Exclure ce domaine et les liens vers lui'), () => current(false)),
      btn(trUi('Restore and exclude this site', "Restaurer et exclure ce site"), () => current(true))),
    small(trUi('Restore reloads the last original address in this tab. Re-enable the site under exceptions.', "La restauration recharge la dernière adresse nettoyée dans cet onglet. Réactive le site dans les exceptions.")),
    exceptions
  );
  let settings = { exceptions: [], profile: 'standard', custom: [] }, enabled = false, busy = true;

  function updateOptions() {
    config.disabled = busy;
    dynamic.disabled = busy || !enabled;
    dynamic.checked = settings.dynamic !== false;
    auto.checked = enabled;
    auto.disabled = busy;
    profile.value = settings.profile;
    description.textContent = descriptions[settings.profile];
    custom.hidden = settings.profile !== 'custom';
    generic.checked = settings.generic;
    copy.checked = settings.copy;
    clear(exceptions).append(h('summary', null, trUi('Site exceptions (', "Exceptions par site (") + (settings.exceptions.length + (settings.pausedPages || []).length + (settings.excluded || []).length) + ')'),
      small(trUi('Exceptions apply to both copied links and automatic cleanup on the exact hostname.', "Les paramètres conservés sur un site restent en place lors des copies et des navigations automatiques.")));
    for (const site of settings.pausedPages || []) {
      exceptions.append(h('div', { class: 'row wrap' },
        h('b', { class: 'grow' }, site + trUi(' · page only', ' · page seule')),
        btn(trUi('Re-enable', 'Réactiver'), () => configure({ site, pausePage: false }))));
    }
    for (const site of settings.excluded || []) {
      exceptions.append(h('div', { class: 'row wrap' }, h('b', { class: 'grow' }, site),
        btn(trUi('Re-enable', "Réactiver"), () => configure({ site, exclude: false }))));
    }
    for (const { site, name } of settings.exceptions) {
      exceptions.append(h('div', { class: 'row wrap' }, h('span', { class: 'grow' }, site + ' · ' + name),
        btn(trUi('Forget', "Oublier"), () => configure({ site, name, keep: false }))));
    }
    render();
  }

  Promise.all([cleanupSettings(), automaticCleanupEnabled()]).then(([saved, active]) => {
    settings = saved;
    names.value = saved.custom.join(', ');
    enabled = active;
  }).catch(() => ctx.toast(trUi('Could not load settings.', "Lecture des réglages impossible."), 'error')).finally(() => {
    busy = false;
    updateOptions();
  });

  async function configure(change) {
    if (busy) return;
    busy = true;
    updateOptions();
    try {
      const updated = await bgCommand(change.undo ? 'url-cleaner:undo' : 'url-cleaner:configure', change);
      if (updated.unavailable) return ctx.toast(trUi('No original URL available for this tab.', "Aucune adresse à restaurer dans cet onglet."), 'error');
      if (change.exclude || change.undo) ctx.toast(trUi('Automatic cleanup disabled on this site.', "Nettoyage automatique désactivé sur ce site."));
      settings = updated.settings;
      if (change.profile || change.custom != null || change.generic != null) choices.clear();
      if (change.custom != null) names.value = settings.custom.join(', ');
      enabled = updated.enabled;
      if (change.site) {
        for (const [key, choice] of choices) {
          if (choice.site === change.site && choice.name === change.name) choices.delete(key);
        }
      }
    } catch (error) {
      ctx.toast(error.message, 'error');
    } finally {
      busy = false;
      updateOptions();
    }
  }

  async function copyResult(text, changed) {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      ctx.toast(trUi('The browser blocked clipboard access.', "Copie refusée par le navigateur"), 'error');
      return;
    }

    ctx.toast(trUi('Copied', "Copié"));
    const entries = historyEntries(changed);
    if (!entries.length || chrome.extension?.inIncognitoContext) return;

    const tab = await getActiveTab().catch(() => null);
    if (!tab || tab.incognito) return;
    await bgCommand('url-cleaner:history:add', { entries }).catch((error) => ctx.toast(error.message, 'error'));
  }

  function render() {
    clear(result);
    output.value = '';
    if (!input.value.trim()) return;
    const fields = new Map();
    const cleaned = cleanText(input.value, {
      ...settings,
      preserve(site, field, index) {
        const name = field.toLowerCase();
        const key = index + ':' + name;
        const saved = settings.exceptions.some((e) => e.site === site && e.name === name);
        const keep = choices.get(key)?.keep ?? saved;
        fields.set(key, { site, name, field, index, keep, saved });
        return keep;
      }
    });
    if (!cleaned.links.length) {
      result.append(small(trUi('Paste a URL starting with http:// or https://.', "Colle une URL commençant par http:// ou https://.")));
      return;
    }
    const text = share.checked ? shareList(cleaned.links) : cleaned.text;
    output.value = text;
    const changed = cleaned.links.filter((link) => link.from !== link.url);
    const count = text.split('\n').length;
    const status = [
      share.checked ? count + (count === 1 ? trUi(' unique link', " lien unique") : trUi(' unique links', " liens uniques")) : '',
      changed.length ? changed.length + (changed.length === 1 ? trUi(' link cleaned', " lien nettoyé") : trUi(' links cleaned', " liens nettoyés")) : trUi('No changes', "Aucune modification"),
      cleaned.links.some((link) => link.signed) ? trUi('Protected URLs preserved', "Liens signés conservés") : ''
    ].filter(Boolean).join(' · ');
    result.append(
      h('div', { class: 'row wrap' },
        btn(share.checked ? trUi('Copy list', "Copier la liste") : trUi('Copy result', "Copier le résultat"), () => copyResult(text, changed), { ic: 'copy', kind: 'primary', disabled: busy }),
        h('span', { class: 'stats', role: 'status' }, status))
    );
    if (changed.some((link) => link.unwrapped)) result.append(small(trUi('Recovered the destination from a redirect link.', "Destination directe récupérée depuis le lien de redirection.")));
    if (!fields.size) return;
    result.append(small(trUi('Uncheck a parameter to restore it in this link.', "Décoche un paramètre pour le rétablir dans ce lien.")));
    let previous = -1;
    for (const [key, { site, name, field, index, keep, saved }] of fields) {
      if (index !== previous) {
        result.append(h('b', null, (cleaned.links.length > 1 ? (index + 1) + ' · ' : '') + site));
        previous = index;
      }
      const box = h('input', { type: 'checkbox', checked: !keep, onchange: () => {
        choices.set(key, { site, name, keep: !box.checked });
        render();
        result.querySelectorAll('input')[Array.from(fields.keys()).indexOf(key)]?.focus({ preventScroll: true });
      } });
      result.append(h('div', { class: 'row wrap' },
        h('label', { class: 'check grow' }, box, trUi('Remove ', "Retirer "), h('code', null, field)),
        btn(saved ? trUi('Forget exception', "Oublier l’exception") : trUi('Always keep here', "Toujours conserver ici"),
          () => configure({ site, name, keep: !saved }), { disabled: busy, title: field + ' · ' + site })
      ));
    }
  }

  async function useTab() {
    const tab = await getActiveTab().catch(() => null);
    if (!/^https?:\/\//i.test(tab?.url || '')) {
      ctx.toast(trUi('This tab has no web address.', "Cet onglet ne contient pas d’adresse web."), 'error');
      return;
    }
    choices.clear();
    input.value = tab.url;
    render();
  }

  render();
  return h('div', { class: 'toolbox stack' },
    h('div', { class: 'cleaner-compare' },
      h('label', { class: 'field' }, 'Original', input),
      h('label', { class: 'field' }, trUi('Result', "Résultat"), output)),
    h('div', { class: 'row' }, btn(trUi('Use current tab URL', "Utiliser l’adresse de cet onglet"), useTab)),
    h('label', { class: 'check' }, share, trUi('Share list · one link per line, no duplicates', "Liste à partager · un lien par ligne, sans doublons")),
    config, result
  );
}

export function mount(root, ctx) {
  const data = take('url-cleaner');
  const history = historyView(ctx);
  root.append(h('div', { class: 'stack' }, createUrlCleaner(ctx, data?.text), history.node));
  return { unmount: history.unmount };
}
