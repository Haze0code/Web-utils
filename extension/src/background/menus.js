import { panelLanguage } from '../core/language.js';
// Context menu (right click): copy the selector, capture the element, scrape the table, analyze a link.
import { captureShot } from './shots.js';
import { ctxInfo } from '../modules/scraper/lib/ctx.js';

const ITEMS = [
  ['wu-selector', 'Copy CSS selector', 'Copier le sélecteur CSS', ['all']],
  ['wu-capture', 'Capture this element', 'Capturer cet élément', ['all']],
  ['wu-table', 'Scrape this table or list', 'Scraper ce tableau ou cette liste', ['all']],
  ['wu-clean-link', 'Copy cleaned link', 'Copier le lien nettoyé', ['link']],
  ['wu-link', 'Open this link in Requests', 'Ouvrir ce lien dans Requêtes', ['link']],
  ['wu-image', 'Edit this image', 'Retoucher cette image', ['image']],
  ['wu-panel', 'Open Web-utils', 'Ouvrir Web-utils', ['page', 'selection', 'image', 'link']],
];

export function setupMenus(api = globalThis.chrome, hub) {
  const c = api;
  if (!c.contextMenus) return;
  c.storage.onChanged.addListener(async (changes, area) => {
    if (area !== 'local' || !changes['panel:language']) return;
    const lang = await panelLanguage(c);
    for (const [id, en, fr] of ITEMS) {
      c.contextMenus.update(id, { title: lang === 'fr' ? fr : en }).catch(() => {});
    }
  });
  c.runtime.onInstalled.addListener(async () => {
    const lang = await panelLanguage(c);
    c.contextMenus.removeAll(() => {
      c.contextMenus.create({ id: 'wu-root', title: 'Web-utils', contexts: ['all'] });
      for (const [id, en, fr, contexts] of ITEMS) c.contextMenus.create({ id, parentId: 'wu-root', title: lang === 'fr' ? fr : en, contexts,
        ...(id === 'wu-clean-link' ? { targetUrlPatterns: ['http://*/*', 'https://*/*'] } : {}) });
    });
  });

  const openPanel = async (tab, moduleId) => {
    await c.storage.local.set({ 'panel:open': { id: moduleId, at: Date.now() } });
    try { await c.sidePanel.open({ tabId: tab.id }); } catch { /* already open or refused */ }
  };

  c.contextMenus.onClicked.addListener(async (info, tab) => {
    if (!tab || tab.id == null || info.menuItemId === 'wu-clean-link') return;
    // sidePanel.open must be called right away (user gesture): open first, compute afterwards.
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
        } catch { /* debugger unavailable */ }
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
