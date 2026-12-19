import { videoResponse } from '../modules/videos/network-sources.js';

// Keep media responses in session memory only. Match document IDs in the panel
// so an old page cannot supply a video to the next page in the same tab.
export function setupVideoCache(api) {
  const { session } = api.storage;
  const pending = new Map();
  const key = (tab) => 'video-cache:' + tab;
  const recent = (entry) => entry.at > Date.now() - 30 * 60 * 1000;
  function change(tabId, fn) {
    const next = (pending.get(tabId) || Promise.resolve()).then(fn).catch(() => {});
    pending.set(tabId, next);
    next.finally(() => { if (pending.get(tabId) === next) pending.delete(tabId); });
  }
  const clear = (id) => change(id, () => session.remove(key(id)));
  api.tabs.onRemoved.addListener(clear);
  api.webRequest.onHeadersReceived.addListener((details) => {
    const { tabId, url } = details;
    if (tabId < 0 || url.length > 8192) return;
    if (details.type === 'main_frame') clear(tabId);
    const source = videoResponse(details);
    if (!source || new URL(url).username || new URL(url).password) return;
    change(tabId, async () => {
      const tab = await api.tabs.get(tabId);
      if (tab.incognito) return;
      const name = key(tabId);
      const old = (await session.get(name))[name] || [];
      const list = old.filter((entry) => recent(entry) &&
        (entry.documentId !== source.documentId || entry.item.url !== url));
      list.push({ ...source, at: Date.now() });
      await session.set({ [name]: list.slice(-30) });
    });
  }, { urls: ['http://*/*', 'https://*/*'], types: ['main_frame', 'media', 'xmlhttprequest', 'other'] }, ['responseHeaders']);

  api.runtime.onMessage.addListener((message, sender, reply) => {
    if (message?.type !== 'video-cache:list' || sender.id !== api.runtime.id ||
        !sender.url?.startsWith(api.runtime.getURL('')) || !Number.isInteger(message.tabId)) return false;
    const name = key(message.tabId);
    Promise.resolve(pending.get(message.tabId)).then(() => session.get(name))
      .then((data) => reply((data[name] || []).filter(recent)), () => reply([]));
    return true;
  });
}
