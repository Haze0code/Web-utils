// Mock / intercepteur : règles appliquées aux requêtes d'un onglet via le domaine Fetch du débogueur.
import { matchRule, toBase64 } from '../modules/mock/lib/rules.js';

const KEY = 'mock:state';

export class MockEngine {
  constructor(hub, api = globalThis.chrome) {
    this.hub = hub;
    this.c = api;
    this.rules = [];
    this.tabs = new Set();
    this.hits = {}; // id de règle -> nombre
    this.log = []; // 100 dernières interceptions
    this.timer = null;
  }

  listen() {
    this.c.debugger.onEvent.addListener((source, method, params) => {
      if (method === 'Fetch.requestPaused' && this.tabs.has(source.tabId)) this.onPaused(source, params);
    });
    this.hub.onDetach((tabId) => { if (this.tabs.delete(tabId)) this.save(); });
    // Règles restaurées depuis Réglages (écriture directe dans le stockage).
    this.c.storage.onChanged.addListener((ch, area) => { if (area === 'local' && ch[KEY] && ch[KEY].newValue) this.rules = ch[KEY].newValue.rules || []; });
  }

  async init() {
    const r = (await this.c.storage.local.get(KEY))[KEY] || {};
    this.rules = r.rules || [];
    // Après un redémarrage du service worker, les interceptions ne sont plus actives : on repart propre.
    this.tabs = new Set();
    await this.save();
  }

  async save() {
    await this.c.storage.local.set({ [KEY]: { rules: this.rules, tabs: [...this.tabs] } });
  }

  state() { return { rules: this.rules, tabs: [...this.tabs], hits: this.hits, log: this.log.slice(-100).reverse() }; }

  async handleMessage(msg) {
    switch (msg.type) {
      case 'mock:state': return this.state();
      case 'mock:setRules': this.rules = Array.isArray(msg.rules) ? msg.rules : []; await this.save(); return this.state();
      case 'mock:enable': await this.enable(msg.tabId); return this.state();
      case 'mock:disable': await this.disable(msg.tabId); return this.state();
      case 'mock:clearLog': this.log = []; this.hits = {}; return this.state();
      default: return { error: 'commande inconnue' };
    }
  }

  async enable(tabId) {
    if (this.tabs.has(tabId)) return;
    await this.hub.acquire(tabId, 'mock');
    try {
      await this.hub.send(tabId, 'Fetch.enable', { patterns: [{ urlPattern: '*', requestStage: 'Request' }] });
    } catch (e) {
      await this.hub.release(tabId, 'mock');
      throw e;
    }
    this.tabs.add(tabId);
    await this.save();
  }

  async disable(tabId) {
    if (!this.tabs.has(tabId)) return;
    this.tabs.delete(tabId);
    try { await this.hub.send(tabId, 'Fetch.disable', {}); } catch { /* onglet fermé */ }
    await this.hub.release(tabId, 'mock');
    await this.save();
  }

  async onPaused(source, p) {
    const target = source.sessionId ? { tabId: source.tabId, sessionId: source.sessionId } : { tabId: source.tabId };
    const send = (m, params) => this.c.debugger.sendCommand(target, m, params).catch(() => {});
    const req = p.request || {};
    const rule = this.rules.find((r) => r.enabled !== false && matchRule(r, req.url, req.method, p.resourceType));
    if (!rule) return send('Fetch.continueRequest', { requestId: p.requestId });
    this.hits[rule.id] = (this.hits[rule.id] || 0) + 1;
    this.log.push({ at: Date.now(), url: req.url, method: req.method, rule: rule.name || rule.pattern, action: rule.action });
    if (this.log.length > 300) this.log = this.log.slice(-150);
    this.notify();
    const delay = Math.max(0, Math.min(60000, +rule.delay || 0));
    if (delay) await new Promise((r) => setTimeout(r, delay));
    switch (rule.action) {
      case 'block': return send('Fetch.failRequest', { requestId: p.requestId, errorReason: 'BlockedByClient' });
      case 'error': return send('Fetch.failRequest', { requestId: p.requestId, errorReason: rule.errorReason || 'Failed' });
      case 'fulfill': {
        const headers = [{ name: 'Content-Type', value: rule.contentType || 'application/json' }, { name: 'Access-Control-Allow-Origin', value: '*' }, ...parseHeaderLines(rule.headers)];
        return send('Fetch.fulfillRequest', { requestId: p.requestId, responseCode: +rule.status || 200, responseHeaders: headers, body: toBase64(rule.body || '') });
      }
      case 'redirect': return send('Fetch.fulfillRequest', { requestId: p.requestId, responseCode: 302, responseHeaders: [{ name: 'Location', value: rule.redirectTo || 'about:blank' }], body: '' });
      case 'headers': {
        const h = { ...(req.headers || {}) };
        for (const { name, value } of parseHeaderLines(rule.headers)) { if (value === '') delete h[name]; else h[name] = value; }
        return send('Fetch.continueRequest', { requestId: p.requestId, headers: Object.entries(h).map(([name, value]) => ({ name, value: String(value) })) });
      }
      default: return send('Fetch.continueRequest', { requestId: p.requestId });
    }
  }

  notify() {
    if (this.timer) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      this.c.runtime.sendMessage({ type: 'mock:changed' }).catch(() => {});
    }, 500);
  }
}

/** « Nom: valeur » par ligne -> [{ name, value }]. Une valeur vide supprime l'en-tête (requête). */
export function parseHeaderLines(text) {
  return String(text || '').split(/\r?\n/).map((l) => { const i = l.indexOf(':'); return i > 0 ? { name: l.slice(0, i).trim(), value: l.slice(i + 1).trim() } : null; }).filter((x) => x && x.name);
}
