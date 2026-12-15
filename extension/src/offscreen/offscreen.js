// Document hors écran : analyse du HTML d'une page surveillée (DOMParser), à la demande du service worker.
import { parseHtml } from '../core/parse.js';
import { selectText } from '../modules/watch/lib/watch.js';

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || msg.type !== 'offscreen:select' || sender.id !== chrome.runtime.id) return false;
  try {
    sendResponse({ text: selectText(parseHtml(msg.html), msg.selector) });
  } catch (e) {
    sendResponse({ error: String((e && e.message) || e) });
  }
  return false;
});
