import { setupRestore } from './restore.js';
import { setupVideoCache } from './video-cache.js';
import { setupVideoJobs } from './video-jobs.js';
import { setupUrlCleanupHistory } from './url-cleaner-history.js';
import { TrafficCapture } from './traffic/capture.js';
import { DebugHub } from './debug-hub.js';
import { MockEngine } from './mock.js';
import { captureShot } from './shots.js';
import { WatchService } from './watch.js';
import { EmulateService } from './emulate.js';
import { SiteStyles } from './sitestyles.js';
import { Recorder } from './recorder.js';
import { setupMenus } from './menus.js';
import { mediaPip } from './media.js';

// Opens the side panel when the extension icon is clicked.
chrome.runtime.onInstalled.addListener(() => {
  chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {});
});
chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {});

// Listeners must be registered synchronously at load time (Manifest V3 requirement).
// Each service is started separately: an error in one must not prevent the others from answering.
const safe = (label, fn) => { try { return fn(); } catch (e) { console.error('Web-utils, ' + label + ':', e); return null; } };
safe('video cache', () => setupVideoCache(chrome));
const hub = new DebugHub();
hub.listen();
const traffic = new TrafficCapture({ hub });
safe('traffic', () => traffic.listen());
const mock = new MockEngine(hub);
safe('mock', () => mock.listen());
const watch = new WatchService();
safe('monitoring', () => watch.listen());
const syncVideos = safe('video downloads', () => setupVideoJobs(watch));
safe('restore', () => setupRestore(syncVideos));
safe('URL cleanup history', () => setupUrlCleanupHistory(chrome, watch));
const emulate = new EmulateService(hub);
const sites = new SiteStyles();
safe('per-site styles', () => sites.listen());
const recorder = new Recorder();
safe('recorder', () => recorder.listen());
safe('context menu', () => setupMenus(chrome, hub));
const ready = Promise.all([traffic, mock, watch, sites, recorder].map((s) => s.init().catch((e) => console.error('Web-utils, startup:', e))));

const HANDLERS = {
  traffic: (msg) => traffic.handleMessage(msg),
  mock: (msg) => mock.handleMessage(msg),
  watch: (msg) => watch.handleMessage(msg),
  capture: (msg) => captureShot(hub, msg),
  emulate: (msg) => emulate.handleMessage(msg),
  sites: (msg) => sites.handleMessage(msg),
  rec: (msg) => recorder.handleMessage(msg),
  media: (msg) => mediaPip(hub, msg),
};

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || typeof msg.type !== 'string' || /:changed$/.test(msg.type)) return false;
  if (sender.id !== chrome.runtime.id) return false;
  // Only message accepted from a web page: a recorder step, for the recorded tab.
  if (msg.type === 'rec:step') {
    if (sender.tab) ready.then(() => recorder.step(sender.tab.id, msg.step));
    return false;
  }
  const handler = HANDLERS[msg.type.split(':')[0]];
  if (!handler || msg.type.startsWith('offscreen:')) return false;
  // Only this extension's pages (no content scripts, no other extensions).
  if (sender.tab) return false;
  ready
    .then(() => handler(msg))
    .then(sendResponse, (e) => sendResponse({ error: String((e && e.message) || e) }));
  return true;
});
