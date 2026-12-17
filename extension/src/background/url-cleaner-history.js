import { activeCleanupRules, automaticCleanupEnabled, cleanupSettings, SETTINGS, setAutomaticCleanup, trackedRedirect } from '../modules/url-cleaner/automatic.js';
import { createCleanupHistory } from '../modules/url-cleaner/history.js';

import { cleanLink, historyEntries, customNames, PROFILES } from '../modules/url-cleaner/rules.js';

export function setupUrlCleanupHistory(api, watch) {
  const history = createCleanupHistory(api.storage.local);
  const origin = api.runtime.getURL('');
  let pending = Promise.resolve();

  async function configure({ enabled, profile, copy, custom, generic, site, name, keep }) {
    const previous = await cleanupSettings();
    const settings = { ...previous };
    const active = await automaticCleanupEnabled();
    if (PROFILES.includes(profile)) settings.profile = profile;
    if (typeof copy === 'boolean') settings.copy = copy;
    if (typeof custom === 'string') settings.custom = customNames(custom);
    if (typeof generic === 'boolean') settings.generic = generic;
    if (site && name) {
      if (new URL('https://' + site).hostname !== site || !/^[\w.-]+$/.test(name)) throw new Error();
      settings.exceptions = previous.exceptions.filter((item) => item.site !== site || item.name !== name);
      if (keep) settings.exceptions.push({ site, name });
    }
    if (active || enabled) await setAutomaticCleanup(enabled ?? active, settings);
    try {
      await api.storage.local.set({ [SETTINGS]: settings });
    } catch (error) {
      await setAutomaticCleanup(active, previous);
      throw error;
    }
    return { settings, enabled: enabled ?? active };
  }

  api.runtime.onInstalled.addListener(async () => {
    if (await automaticCleanupEnabled()) await setAutomaticCleanup(true);
  });

  api.contextMenus.onClicked.addListener(async (info, tab) => {
    if (info.menuItemId !== 'wu-clean-link' || !/^https?:\/\//i.test(info.linkUrl)) return;
    const link = cleanLink(info.linkUrl, await cleanupSettings());
    await watch.ensureOffscreen();
    const result = await api.runtime.sendMessage({ type: 'offscreen:copy-link', url: link.url });
    if (result?.copied && tab && !tab.incognito) await history.add(historyEntries([link]), 'menu');
  });

  api.webRequest.onBeforeRedirect.addListener(
    (details) => {
      if (details.tabId < 0 || details.statusLine !== 'HTTP/1.1 307 Internal Redirect' ||
          !details.responseHeaders?.some((header) =>
            header.name.toLowerCase() === 'non-authoritative-reason' && header.value === 'WebRequest API'
          )) return;

      history.add(async () => {
        const [rules, tab] = await Promise.all([activeCleanupRules(), api.tabs.get(details.tabId)]);
        return tab.incognito ? [] : [trackedRedirect(details.url, details.redirectUrl, rules)];
      }, 'automatic').catch(() => { /* The tab may have closed. */ });
    },
    { urls: ['http://*/*', 'https://*/*'], types: ['main_frame'] },
    ['responseHeaders']
  );

  api.runtime.onMessage.addListener((message, sender, reply) => {
    if (sender.id !== api.runtime.id) return false;
    if (message?.type === 'url-cleaner:copy' && sender.tab && !sender.tab.incognito) {
      history.add(message.entries, 'copy').then(reply, () => reply({ error: 'History unavailable.' }));
      return true;
    }
    if (!sender.url?.startsWith(origin)) return false;
    let action;
    if (message?.type === 'url-cleaner:configure') {
      const update = pending.then(() => configure(message));
      pending = update.catch(() => {});
      update.then(reply, () => reply({ error: 'Could not save this setting. Check the Chrome rule limits.' }));
      return true;
    }
    if (message?.type === 'url-cleaner:history:add') {
      action = sender.tab?.incognito ? Promise.resolve() : history.add(message.entries, 'manual');
    }
    else if (message?.type === 'url-cleaner:history:clear') action = history.clear();
    else return false;

    action.then(() => reply({ ok: true }), () => reply({ error: 'History unavailable.' }));
    return true;
  });
}
