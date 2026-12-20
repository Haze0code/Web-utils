import { panelLanguage } from '../core/language.js';
import { setupPrivacy, withSite } from './privacy.js';
import { activeCleanupRules, automaticCleanupEnabled, cleanupSettings, SETTINGS, setAutomaticCleanup, trackedRedirect } from '../modules/url-cleaner/automatic.js';
import { createCleanupHistory } from '../modules/url-cleaner/history.js';

import { cleanLink, historyEntries, customNames, PROFILES } from '../modules/url-cleaner/rules.js';

// Local installations without clipboardWrite use the existing page gesture.
async function copyCleanLink(url, changed, french) {
  let copied = false;
  try {
    await navigator.clipboard.writeText(url);
    copied = true;
  } catch {
    const write = (event) => {
      event.stopImmediatePropagation();
      event.preventDefault();
      event.clipboardData.setData('text/plain', url);
      copied = true;
    };
    window.__wuCopyingLink = true;
    window.addEventListener('copy', write, true);
    try { document.execCommand('copy'); } finally {
      window.removeEventListener('copy', write, true);
      delete window.__wuCopyingLink;
    }
  }
  const tip = document.createElement('div');
  tip.setAttribute('role', 'status');
  tip.textContent = !french
    ? (copied ? (changed ? 'Cleaned link copied' : 'Link copied unchanged') : 'Chrome blocked copying')
    : copied ? (changed ? 'Lien nettoyé et copié' : 'Lien copié sans modification') : 'Copie refusée par Chrome';
  tip.style.cssText = 'position:fixed;z-index:2147483647;bottom:18px;left:50%;transform:translateX(-50%);background:#191919;color:white;font:14px system-ui;padding:9px 14px;border-radius:8px';
  document.documentElement.append(tip);
  setTimeout(() => tip.remove(), 2200);
  return copied;
}

export function setupUrlCleanupHistory(api, watch) {
  const history = createCleanupHistory(api.storage.local);
  const origin = api.runtime.getURL('');
  let pending = Promise.resolve();

  async function configure({ enabled, dynamic, exclude, pausePage, profile, copy, custom, generic, site, name, keep }) {
    const previous = await cleanupSettings();
    const settings = { ...previous };
    const active = await automaticCleanupEnabled();
    settings.enabled = enabled ?? active;
    if (typeof dynamic === 'boolean') settings.dynamic = dynamic;
    if (typeof exclude === 'boolean') settings.excluded = withSite(previous.excluded, site, exclude);
    if (typeof pausePage === 'boolean') settings.pausedPages = withSite(previous.pausedPages, site, pausePage);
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

  function update(change) {
    const action = pending.then(() => configure(change));
    pending = action.catch(() => {});
    return action;
  }
  const remember = setupPrivacy(api, history, update);
  api.runtime.onInstalled.addListener(() => {
    pending = pending.then(async () => {
      const saved = (await api.storage.local.get(SETTINGS))[SETTINGS];
      // Older versions represented the enabled state with dynamic rules only.
      const enabled = saved ? saved.enabled ?? await automaticCleanupEnabled() : true;
      const defaults = saved ? {} : { profile: 'strict', copy: true };
      await configure({ enabled, dynamic: saved?.dynamic !== false, ...defaults });
    }).catch(console.error);
  });

  api.contextMenus.onClicked.addListener(async (info, tab) => {
    if (info.menuItemId !== 'wu-clean-link' || !/^https?:\/\//i.test(info.linkUrl)) return;
    const settings = await cleanupSettings();
    const source = info.frameUrl || info.pageUrl || tab?.url;
    const host = /^https?:/.test(source || '') ? new URL(source).hostname : '';
    const link = settings.pausedPages.includes(host) || settings.excluded.includes(host)
      ? { url: info.linkUrl, removed: [] } : cleanLink(info.linkUrl, settings);
    let copied = false;
    if (api.runtime.getManifest().permissions.includes('clipboardWrite')) {
      await watch.ensureOffscreen();
      const result = await api.runtime.sendMessage({ type: 'offscreen:copy-link', url: link.url });
      copied = result?.copied;
    } else if (tab?.id != null) {
      const results = await api.scripting.executeScript({
        target: { tabId: tab.id, frameIds: [info.frameId || 0] }, func: copyCleanLink,
        args: [link.url, link.url !== info.linkUrl, await panelLanguage(api) === 'fr']
      }).catch(() => []);
      copied = results[0]?.result;
    }
    if (copied && tab && !tab.incognito) await history.add(historyEntries([link]), 'menu');
  });

  api.webRequest.onBeforeRedirect.addListener(
    (details) => {
      if (details.tabId < 0 || details.statusLine !== 'HTTP/1.1 307 Internal Redirect' ||
          !details.responseHeaders?.some((header) =>
            header.name.toLowerCase() === 'non-authoritative-reason' && header.value === 'WebRequest API'
          )) return;

      history.add(async () => {
        const [rules, tab] = await Promise.all([activeCleanupRules(), api.tabs.get(details.tabId)]);
        if (tab.incognito) return [];
        const entry = trackedRedirect(details.url, details.redirectUrl, rules);
        if (entry) await remember(tab.id, details.url, details.redirectUrl);
        return [entry];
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
      update(message).then(reply, () => reply({ error: 'Could not save this setting. Check the Chrome rule limits.' }));
      return true;
    }
    if (message?.type === 'url-cleaner:history:add') {
      action = sender.tab?.incognito ? Promise.resolve() : history.add(message.entries, 'manual');
    }
    else if (message?.type === 'url-cleaner:history:forget') action = history.forget(message.item);
    else if (message?.type === 'url-cleaner:history:clear') action = history.clear();
    else return false;

    action.then(() => reply({ ok: true }), () => reply({ error: 'History unavailable.' }));
    return true;
  });
}
