// Personal styles and scripts per site.
// CSS: injected by chrome.scripting.insertCSS on every load of a matching page.
// JS: registered through chrome.userScripts (Chrome 120+), which requires the user to turn on
//      "Allow user scripts" in the extension's details.
import { KEY, matchesHost, toMatchPatterns } from '../modules/userscripts/lib/sites.js';

export class SiteStyles {
  constructor(api = globalThis.chrome) {
    this.c = api;
    this.list = [];
  }

  listen() {
    this.c.tabs.onUpdated.addListener((tabId, info, tab) => {
      if (info.status === 'loading' || info.status === 'complete') this.ready.then(() => this.applyCss(tabId, tab && tab.url));
    });
    this.c.storage.onChanged.addListener((ch, area) => {
      if (area !== 'local' || !ch[KEY]) return;
      this.list = ch[KEY].newValue || [];
      this.syncScripts();
    });
  }

  async init() {
    this.ready = (async () => { this.list = (await this.c.storage.local.get(KEY))[KEY] || []; })();
    await this.ready;
    await this.syncScripts();
  }

  async applyCss(tabId, url) {
    let host = '';
    try { host = new URL(url).hostname; } catch { return; }
    for (const s of this.list) {
      if (s.enabled === false || !s.css || !s.css.trim() || !matchesHost(s.pattern, host)) continue;
      try { await this.c.scripting.insertCSS({ target: { tabId }, css: s.css, origin: 'USER' }); } catch { /* forbidden page or not ready yet */ }
    }
  }

  userScriptsAvailable() {
    try { return !!(this.c.userScripts && this.c.userScripts.register); } catch { return false; }
  }

  async syncScripts() {
    if (!this.userScriptsAvailable()) return { available: false };
    try {
      const existing = await this.c.userScripts.getScripts();
      if (existing.length) await this.c.userScripts.unregister({ ids: existing.map((s) => s.id) });
      const scripts = this.list.filter((s) => s.enabled !== false && s.js && s.js.trim()).map((s) => ({ id: 'wu-' + s.id, matches: toMatchPatterns(s.pattern), js: [{ code: s.js }], runAt: s.runAt || 'document_idle', world: 'MAIN' }));
      if (scripts.length) await this.c.userScripts.register(scripts);
      return { available: true, count: scripts.length };
    } catch (e) {
      return { available: false, error: String((e && e.message) || e) };
    }
  }

  async handleMessage(msg) {
    if (msg.type === 'sites:status') return { userScripts: this.userScriptsAvailable(), sync: await this.syncScripts() };
    if (msg.type === 'sites:applyNow') { await this.applyCss(msg.tabId, msg.url); return { ok: true }; }
    return { error: 'unknown command' };
  }
}
