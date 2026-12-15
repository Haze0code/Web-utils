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

// Ouvre le panneau latéral au clic sur l'icône de l'extension.
chrome.runtime.onInstalled.addListener(() => {
  chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {});
});
chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {});

// Les écouteurs doivent être enregistrés de façon synchrone au chargement (exigence de Manifest V3).
// Chaque service est démarré à part : une erreur dans l'un ne doit pas empêcher les autres de répondre.
const safe = (label, fn) => { try { return fn(); } catch (e) { console.error('Web-utils, ' + label + ' :', e); return null; } };
const hub = new DebugHub();
hub.listen();
const traffic = new TrafficCapture({ hub });
safe('trafic', () => traffic.listen());
const mock = new MockEngine(hub);
safe('mock', () => mock.listen());
const watch = new WatchService();
safe('surveillance', () => watch.listen());
const emulate = new EmulateService(hub);
const sites = new SiteStyles();
safe('styles par site', () => sites.listen());
const recorder = new Recorder();
safe('enregistreur', () => recorder.listen());
safe('menu contextuel', () => setupMenus(chrome, hub));
const ready = Promise.all([traffic, mock, watch, sites, recorder].map((s) => s.init().catch((e) => console.error('Web-utils, démarrage :', e))));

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
  // Seul message accepté venant d'une page web : une étape de l'enregistreur, pour l'onglet enregistré.
  if (msg.type === 'rec:step') {
    if (sender.tab) ready.then(() => recorder.step(sender.tab.id, msg.step));
    return false;
  }
  const handler = HANDLERS[msg.type.split(':')[0]];
  if (!handler || msg.type.startsWith('offscreen:')) return false;
  // Uniquement les pages de cette extension (pas de scripts de contenu, pas d'autres extensions).
  if (sender.tab) return false;
  ready
    .then(() => handler(msg))
    .then(sendResponse, (e) => sendResponse({ error: String((e && e.message) || e) }));
  return true;
});
