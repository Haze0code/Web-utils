import { bgCommand } from '../../core/bg.js';
import { h, clear } from '../../core/dom.js';
import { take } from '../../core/handoff.js';
import { getActiveTab } from '../../core/page.js';
import { btn, small } from '../../core/ui.js';
import { cleanText, shareList, customNames, historyEntries, PROFILES } from './rules.js';
import { automaticCleanupEnabled, cleanupSettings } from './automatic.js';
import { CLEANUP_HISTORY_KEY, readCleanupHistory } from './history.js';

function historyView(ctx) {
  const title = h('summary', null, 'History');
  const list = h('ul', { class: 'plain stack tight' });
  const status = h('p', { class: 'stats', role: 'status' });
  const remove = btn('Clear history', async () => {
    remove.disabled = true;
    try {
      await bgCommand('url-cleaner:history:clear');
    } catch (error) {
      remove.disabled = false;
      ctx.toast(error.message, 'error');
    }
  }, { ic: 'trash', disabled: true });

  function render(entries) {
    title.textContent = entries.length ? 'History (' + entries.length + ')' : 'History';
    remove.disabled = !entries.length;
    status.textContent = entries.length ? '' : 'Future cleanups will appear here.';
    clear(list);
    for (const entry of entries) {
      const date = new Date(entry.at);
      const detail = [
        ({ dynamic: 'Address change', link: 'Followed link', automatic: 'Navigation', copy: 'Copy selection', menu: 'Context menu', manual: 'Manual copy' })[entry.mode],
        entry.removed.join(', '),
        entry.unwrapped ? 'Redirect removed' : ''
      ].filter(Boolean).join(' · ');
      list.append(h('li', { class: 'stack tight' },
        h('div', { class: 'row wrap' },
          h('b', { class: 'grow' }, entry.site),
          h('time', { class: 'stats', dateTime: date.toISOString() }, date.toLocaleString('en-US'))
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
    if (active && !updateSeen) status.textContent = 'Could not load history.';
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
    placeholder: 'Paste a URL or text containing links…',
    oninput: () => { choices.clear(); render(); }
  });
  input.value = initialText;
  const output = h('textarea', { class: 'mono', rows: 6, readonly: true, spellcheck: 'false' });
  const profile = h('select', { onchange: () => configure({ profile: profile.value }) },
    PROFILES.map((name) => h('option', { value: name }, name[0].toUpperCase() + name.slice(1))));
  const description = small('');
  const descriptions = {
    light: 'Remove common tracking parameters.',
    standard: 'Remove trackers and affiliate parameters, including site-specific tags.',
    strict: 'Also remove generic fields like source, ref and campaign. Some links may need these fields.',
    custom: 'Start with Standard and add up to 40 parameter names, separated by commas or spaces. Names are case-sensitive.'
  };
  const names = h('textarea', { rows: 2, placeholder: 'partner_id, promo', spellcheck: 'false' });
  const generic = h('input', { type: 'checkbox', onchange: () => configure({ generic: generic.checked }) });
  const custom = h('div', { class: 'stack tight' },
    h('label', { class: 'field' }, 'Custom parameters', names),
    btn('Save parameters', () => {
      try {
        customNames(names.value);
        configure({ custom: names.value });
      } catch (error) {
        ctx.toast(error.message, 'error');
      }
    }),
    h('label', { class: 'check' }, generic, 'Also remove generic parameters (source, ref, campaign…)'));
  const copy = h('input', { type: 'checkbox', onchange: () => configure({ copy: copy.checked }) });
  const share = h('input', { type: 'checkbox', onchange: render });
  const auto = h('input', { type: 'checkbox', disabled: true, onchange: () => configure({ enabled: auto.checked }) });
  const result = h('div', { class: 'stack tight' });
  const exceptions = h('details', { class: 'cleaner-exceptions' });
  const dynamic = h('input', { type: 'checkbox', onchange: () => configure({ dynamic: dynamic.checked }) });
  async function current(undo) {
    const tab = await getActiveTab().catch(() => null);
    if (!/^https?:\/\//i.test(tab?.url || '')) return ctx.toast('Open a web page.', 'error');
    if (undo) await configure({ undo: true, id: tab.id });
    else await configure({ site: new URL(tab.url).hostname, exclude: true });
  }
  const config = h('fieldset', { class: 'cleaner-options stack tight', disabled: true },
    h('label', { class: 'field' }, 'Cleaning profile', profile), description, custom,
    h('label', { class: 'check' }, auto, 'Automatically clean URLs when visiting pages'),
    h('label', { class: 'check' }, copy, 'Clean links in selected text when copying (Ctrl+C)'),
    small('Right-click a web link and choose Web-utils → Copy cleaned link to clean just that link.'),
    h('label', { class: 'check' }, dynamic, 'Replace page links and addresses changed by JavaScript'),
    h('div', { class: 'row wrap' },
      btn('Exclude this site', () => current(false)),
      btn('Restore and exclude this site', () => current(true))),
    small('Restore reloads the last original address in this tab. Re-enable the site under exceptions.'),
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
    clear(exceptions).append(h('summary', null, 'Site exceptions (' + (settings.exceptions.length + (settings.excluded || []).length) + ')'),
      small('Exceptions apply to both copied links and automatic cleanup on the exact hostname.'));
    for (const site of settings.excluded || []) {
      exceptions.append(h('div', { class: 'row wrap' }, h('b', { class: 'grow' }, site),
        btn('Re-enable', () => configure({ site, exclude: false }))));
    }
    for (const { site, name } of settings.exceptions) {
      exceptions.append(h('div', { class: 'row wrap' }, h('span', { class: 'grow' }, site + ' · ' + name),
        btn('Forget', () => configure({ site, name, keep: false }))));
    }
    render();
  }

  Promise.all([cleanupSettings(), automaticCleanupEnabled()]).then(([saved, active]) => {
    settings = saved;
    names.value = saved.custom.join(', ');
    enabled = active;
  }).catch(() => ctx.toast('Could not load settings.', 'error')).finally(() => {
    busy = false;
    updateOptions();
  });

  async function configure(change) {
    if (busy) return;
    busy = true;
    updateOptions();
    try {
      const updated = await bgCommand(change.undo ? 'url-cleaner:undo' : 'url-cleaner:configure', change);
      if (updated.unavailable) return ctx.toast('No original URL available for this tab.', 'error');
      if (change.exclude || change.undo) ctx.toast('Automatic cleanup disabled on this site.');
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
      ctx.toast('The browser blocked clipboard access.', 'error');
      return;
    }

    ctx.toast('Copied');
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
      result.append(small('Paste a URL starting with http:// or https://.'));
      return;
    }
    const text = share.checked ? shareList(cleaned.links) : cleaned.text;
    output.value = text;
    const changed = cleaned.links.filter((link) => link.from !== link.url);
    const count = text.split('\n').length;
    const status = [
      share.checked ? count + (count === 1 ? ' unique link' : ' unique links') : '',
      changed.length ? changed.length + (changed.length === 1 ? ' link cleaned' : ' links cleaned') : 'No changes',
      cleaned.links.some((link) => link.signed) ? 'Protected URLs preserved' : ''
    ].filter(Boolean).join(' · ');
    result.append(
      h('div', { class: 'row wrap' },
        btn(share.checked ? 'Copy list' : 'Copy result', () => copyResult(text, changed), { ic: 'copy', kind: 'primary', disabled: busy }),
        h('span', { class: 'stats', role: 'status' }, status))
    );
    if (changed.some((link) => link.unwrapped)) result.append(small('Recovered the destination from a redirect link.'));
    if (!fields.size) return;
    result.append(small('Uncheck a parameter to restore it in this link.'));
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
        h('label', { class: 'check grow' }, box, 'Remove ', h('code', null, field)),
        btn(saved ? 'Forget exception' : 'Always keep here',
          () => configure({ site, name, keep: !saved }), { disabled: busy, title: field + ' · ' + site })
      ));
    }
  }

  async function useTab() {
    const tab = await getActiveTab().catch(() => null);
    if (!/^https?:\/\//i.test(tab?.url || '')) {
      ctx.toast('This tab has no web address.', 'error');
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
      h('label', { class: 'field' }, 'Result', output)),
    h('div', { class: 'row' }, btn('Use current tab URL', useTab)),
    h('label', { class: 'check' }, share, 'Share list · one link per line, no duplicates'),
    config, result
  );
}

export function mount(root, ctx) {
  const data = take('url-cleaner');
  const history = historyView(ctx);
  root.append(h('div', { class: 'stack' }, createUrlCleaner(ctx, data?.text), history.node));
  return { unmount: history.unmount };
}
