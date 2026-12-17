// Offscreen document: parses the HTML of a monitored page (DOMParser), at the service worker's request.
import { parseHtml } from '../core/parse.js';
import { selectText } from '../modules/watch/lib/watch.js';

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || sender.id !== chrome.runtime.id || !sender.url?.startsWith(chrome.runtime.getURL(''))) return false;
  if (msg.type === 'offscreen:copy-link') {
    // An offscreen document cannot take focus for the asynchronous Clipboard API.
    const input = document.createElement('textarea');
    input.value = msg.url;
    document.body.append(input);
    try {
      input.select();
      sendResponse({ copied: document.execCommand('copy') });
    } finally {
      input.remove();
    }
    return false;
  }
  if (msg.type !== 'offscreen:select') return false;
  try {
    sendResponse({ text: selectText(parseHtml(msg.html), msg.selector) });
  } catch (e) {
    sendResponse({ error: String((e && e.message) || e) });
  }
  return false;
});

// Transfer the blob by structured clone without base64 or another disk copy.
function readHeight(url) {
  return new Promise((resolve) => {
    const video = document.createElement('video');
    const finish = () => {
      clearTimeout(timer);
      resolve(video.videoHeight);
      video.onloadedmetadata = video.onerror = null;
      video.removeAttribute('src');
      video.load();
    };
    const timer = setTimeout(finish, 4500);
    video.onloadedmetadata = video.onerror = finish;
    video.preload = 'metadata';
    video.src = url;
  });
}

navigator.serviceWorker.addEventListener('message', async ({ data, ports }) => {
  if (data?.type !== 'video:prepare' || !ports[0]) return;
  const port = ports[0];
  const url = data.blob ? URL.createObjectURL(data.blob) : data.url;
  if (data.blob) port.onmessage = () => { URL.revokeObjectURL(url); port.close(); };
  const height = data.measure ? await readHeight(url) : 0;
  port.postMessage({ url, height });
  if (!data.blob) port.close();
});
