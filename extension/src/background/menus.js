// Menu contextuel (clic droit) : copier le sélecteur, capturer l'élément, scraper le tableau, analyser un lien.
import { captureShot } from './shots.js';
import { ctxInfo } from '../modules/scraper/lib/ctx.js';

const ITEMS = [
  ['wu-selector', 'Copier le sélecteur CSS', ['all']],
  ['wu-capture', 'Capturer cet élément', ['all']],
  ['wu-table', 'Scraper ce tableau ou cette liste', ['all']],
  ['wu-link', 'Ouvrir ce lien dans Requêtes', ['link']],
  ['wu-image', 'Retoucher cette image', ['image']],
  ['wu-panel', 'Ouvrir Web-utils', ['page', 'selection', 'image', 'link']],
];

export function setupMenus(api = globalThis.chrome, hub) {
  const c = api;
  if (!c.contextMenus) return;
  c.runtime.onInstalled.addListener(() => {
    c.contextMenus.removeAll(() => {
      c.contextMenus.create({ id: 'wu-root', title: 'Web-utils', contexts: ['all'] });
      for (const [id, title, contexts] of ITEMS) c.contextMenus.create({ id, parentId: 'wu-root', title, contexts });
    });
  });

  const openPanel = async (tab, moduleId) => {
    await c.storage.local.set({ 'panel:open': { id: moduleId, at: Date.now() } });
    try { await c.sidePanel.open({ tabId: tab.id }); } catch { /* déjà ouvert ou refusé */ }
  };

  c.contextMenus.onClicked.addListener(async (info, tab) => {
    if (!tab || tab.id == null) return;
    // sidePanel.open doit être appelé tout de suite (geste utilisateur) : on ouvre d'abord, on calcule ensuite.
    const needsPanel = info.menuItemId !== 'wu-selector';
    const opening = needsPanel ? c.sidePanel.open({ tabId: tab.id }).catch(() => {}) : null;
    const target = { tabId: tab.id, frameIds: [info.frameId || 0] };
    const run = async (func, args = []) => { try { const r = await c.scripting.executeScript({ target, func, args }); return r && r[0] && r[0].result; } catch { return null; } };
    switch (info.menuItemId) {
      case 'wu-selector': {
        await run(ctxInfo, ['copy']);
        return;
      }
      case 'wu-capture': {
        const r = await run(ctxInfo, ['rect']);
        if (!r || !r.rect) return;
        try {
          const shot = await captureShot(hub, { tabId: tab.id, clip: r.rect });
          await c.storage.local.set({ 'capture:pending': { dataUrl: shot.dataUrl, at: Date.now(), title: tab.title || '', url: tab.url || '' } });
        } catch { /* débogueur indisponible */ }
        await opening;
        return openPanel(tab, 'capture');
      }
      case 'wu-table': {
        const r = await run(ctxInfo, ['table']);
        if (r && r.spec) await c.storage.local.set({ 'scraper:pendingCustom': { ...r.spec, at: Date.now() } });
        await opening;
        return openPanel(tab, 'scraper');
      }
      case 'wu-link': {
        if (info.linkUrl) await c.storage.local.set({ 'requests:pending': { id: '', name: 'GET ' + info.linkUrl, method: 'GET', url: info.linkUrl, params: [], headers: [], bodyType: 'none', body: '', form: [], auth: { type: 'none', token: '', user: '', pass: '', name: '', value: '' }, credentials: false } });
        await opening;
        return openPanel(tab, 'requests');
      }
      case 'wu-image': {
        if (info.srcUrl) await c.storage.local.set({ 'studio:pending': { url: info.srcUrl, at: Date.now() } });
        await opening;
        return openPanel(tab, 'studio');
      }
      default:
        await opening;
        return openPanel(tab, '');
    }
  });
}
