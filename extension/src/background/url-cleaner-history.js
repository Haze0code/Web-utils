import { activeCleanupRules, automaticCleanupEnabled, cleanupSettings, SETTINGS, setAutomaticCleanup, trackedRedirect } from '../modules/url-cleaner/automatic.js';
import { createCleanupHistory } from '../modules/url-cleaner/history.js';

export function setupUrlCleanupHistory(api) {
  const history = createCleanupHistory(api.storage.local);
  const origin = api.runtime.getURL('');
  let pending = Promise.resolve();

  async function configure({ enabled, generic, site, name, keep }) {
    const previous = await cleanupSettings();
    const settings = { ...previous };
    const active = await automaticCleanupEnabled();
    if (typeof generic === 'boolean') settings.generic = generic;
    if (site && name) {
      if (new URL('https://' + site).hostname !== site || !/^[\w-]+$/.test(name)) throw new Error();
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
    if (sender.id !== api.runtime.id || !sender.url?.startsWith(origin)) return false;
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
