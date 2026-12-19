import { kindOf } from './lib/find.js';

export function videoResponse({ documentId, url, method, statusCode, responseHeaders, type }) {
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

  const header = (name) => responseHeaders?.find((h) => h.name.toLowerCase() === name)?.value;
  const length = statusCode === 206 ? header('content-range')?.split('/').pop() : header('content-length');
  const bytes = Number(length);
  return { documentId, item: { url, how: 'network', type: mime,
    observedSize: Number.isSafeInteger(bytes) && bytes > 0 ? bytes : 0 } };
}

export function observeVideoResponses(onSource = () => {}) {
  const sources = new Map();
  const headers = chrome.webRequest.onHeadersReceived;
  let observedTab = null;

  function record(response) {
    const source = videoResponse(response);
    if (!source) return;
    const { documentId, item: { url, type: mime } } = source;
    const key = documentId + ' ' + url;
    const previous = sources.get(key);
    sources.delete(key);
    sources.set(key, source);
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
    async include(frames) {
      const cached = await chrome.runtime.sendMessage({ type: 'video-cache:list', tabId: observedTab })
        .catch(() => null);
      const byDocument = new Map(frames.filter((f) =>
        f.documentId && !f.data.players.some((p) => p.locked)
      ).map((f) => [f.documentId, f.data.items]));
      for (const { documentId, item } of [...sources.values(), ...(cached || [])]) {
        byDocument.get(documentId)?.push(item);
      }
    },
    stop
  };
}
