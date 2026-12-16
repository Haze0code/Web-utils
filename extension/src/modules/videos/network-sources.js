import { kindOf } from './lib/find.js';

// Keep signed URLs in memory in the panel that observed them.
export function observeVideoResponses(onSource = () => {}) {
  const sources = new Map();
  const headers = chrome.webRequest.onHeadersReceived;
  let observedTab = null;

  function record({ documentId, url, method, statusCode, responseHeaders, type }) {
    if (!documentId || method !== 'GET' || ![200, 206].includes(statusCode)) return;

    const mime = responseHeaders?.find((h) => h.name.toLowerCase() === 'content-type')?.value
      ?.split(';', 1)[0].trim().toLowerCase() || '';
    const kind = kindOf(url, mime);
    if (kind === 'file' && (
      !mime.startsWith('video/') ||
      mime === 'video/mp2t' ||
      mime === 'video/iso.segment' ||
      (statusCode === 206 && type !== 'media')
    )) return;

    const key = documentId + ' ' + url;
    const previous = sources.get(key);
    sources.delete(key);
    sources.set(key, { documentId, item: { url, how: 'network', type: mime } });
    if (sources.size > 200) sources.delete(sources.keys().next().value);
    if (!previous || previous.item.type !== mime) onSource();
  }

  function stop() {
    headers.removeListener(record);
    sources.clear();
    observedTab = null;
  }

  return {
    watch(tabId) {
      if (tabId === observedTab) return;
      stop();
      headers.addListener(record, { urls: ['http://*/*', 'https://*/*'], tabId }, ['responseHeaders']);
      observedTab = tabId;
    },
    include(frames) {
      const byDocument = new Map(frames.filter((f) =>
        f.documentId && !f.data.players.some((p) => p.locked)
      ).map((f) => [f.documentId, f.data.items]));
      for (const { documentId, item } of sources.values()) {
        byDocument.get(documentId)?.push(item);
      }
    },
    stop
  };
}
