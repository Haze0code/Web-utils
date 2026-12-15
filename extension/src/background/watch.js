// Surveillance de pages : relecture périodique (chrome.alarms), extraction par sélecteur CSS dans un
// document hors écran (DOMParser indisponible dans le service worker), notification en cas de changement.
import { digestText, extractChange, webhookBody } from '../modules/watch/lib/watch.js';

const KEY = 'watch:items';
const PREFIX = 'watch:';
const MAX_HISTORY = 20;

export class WatchService {
  constructor(api = globalThis.chrome) {
    this.c = api;
    this.items = [];
    this.creating = null;
  }

  listen() {
    this.c.alarms.onAlarm.addListener((a) => { if (a.name.startsWith(PREFIX)) this.ready.then(() => this.check(a.name.slice(PREFIX.length))); });
    this.c.notifications.onClicked.addListener((id) => {
      if (!id.startsWith(PREFIX)) return;
      const it = this.items.find((x) => x.id === id.slice(PREFIX.length).split('|')[0]);
      if (it) this.c.tabs.create({ url: it.url });
      this.c.notifications.clear(id);
    });
    // Surveillances restaurées depuis Réglages : on reprend la liste et on replanifie.
    this.c.storage.onChanged.addListener((ch, area) => {
      if (area !== 'local' || !ch[KEY] || JSON.stringify(ch[KEY].newValue || []) === this.saved) return;
      this.items = ch[KEY].newValue || [];
      this.saved = JSON.stringify(this.items);
      this.items.forEach((it) => this.schedule(it));
    });
  }

  async init() {
    this.ready = (async () => { this.items = (await this.c.storage.local.get(KEY))[KEY] || []; })();
    await this.ready;
    for (const it of this.items) await this.schedule(it);
  }

  save() { this.saved = JSON.stringify(this.items); return this.c.storage.local.set({ [KEY]: this.items }); }

  async schedule(it) {
    const name = PREFIX + it.id;
    await this.c.alarms.clear(name);
    if (it.paused) return;
    await this.c.alarms.create(name, { periodInMinutes: Math.max(1, +it.every || 60), delayInMinutes: Math.max(1, +it.every || 60) });
  }

  async handleMessage(msg) {
    switch (msg.type) {
      case 'watch:list': return { items: this.items };
      case 'watch:add': {
        const it = { id: Date.now().toString(36), url: msg.url, selector: msg.selector || '', every: +msg.every || 60, label: msg.label || '', webhook: msg.webhook || '', paused: false, last: null, history: [], createdAt: Date.now() };
        this.items.push(it);
        await this.check(it.id, { silent: true });
        await this.schedule(it);
        return { items: this.items };
      }
      case 'watch:update': {
        const it = this.items.find((x) => x.id === msg.id);
        if (it) { Object.assign(it, msg.patch || {}); await this.save(); await this.schedule(it); }
        return { items: this.items };
      }
      case 'watch:remove':
        this.items = this.items.filter((x) => x.id !== msg.id);
        await this.c.alarms.clear(PREFIX + msg.id);
        await this.save();
        return { items: this.items };
      case 'watch:check': await this.check(msg.id); return { items: this.items };
      case 'watch:testWebhook': await this.sendWebhook({ url: msg.url || 'https://exemple.fr', label: 'Test Web-utils', webhook: msg.webhook, selector: '' }, { at: Date.now(), added: ['Ceci est un test de Web-utils.'], removed: [] }); return { ok: true, items: this.items };
      default: return { error: 'commande inconnue' };
    }
  }

  async check(id, { silent = false } = {}) {
    const it = this.items.find((x) => x.id === id);
    if (!it) return;
    let value = '', error = '';
    try {
      const r = await fetch(it.url, { credentials: 'omit', cache: 'no-store' });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const html = await r.text();
      value = await this.select(html, it.selector, it.url);
    } catch (e) {
      error = String((e && e.message) || e);
    }
    const now = Date.now();
    if (error) { it.lastError = error; it.checkedAt = now; await this.save(); return; }
    const hash = await digestText(value);
    const prev = it.last;
    it.lastError = '';
    it.checkedAt = now;
    if (!prev || prev.hash !== hash) {
      if (prev) {
        it.history.unshift({ at: now, ...extractChange(prev.value, value) });
        it.history = it.history.slice(0, MAX_HISTORY);
        it.unseen = (it.unseen || 0) + 1;
        if (!silent) this.c.notifications.create(PREFIX + it.id + '|' + now, { type: 'basic', iconUrl: this.c.runtime.getURL('src/assets/icon-128.png'), title: 'Changement détecté', message: (it.label || it.url).slice(0, 120), priority: 1 }, () => void this.c.runtime.lastError);
        if (!silent && it.webhook) this.sendWebhook(it, it.history[0]).catch((e) => (it.webhookError = String((e && e.message) || e)));
      }
      it.last = { hash, value: value.slice(0, 20000), at: now };
    }
    await this.save();
    this.c.runtime.sendMessage({ type: 'watch:changed' }).catch(() => {});
  }

  /** Prévient un service externe choisi par l'utilisateur (Discord, Slack ou adresse quelconque). */
  async sendWebhook(it, change) {
    const r = await fetch(it.webhook, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(webhookBody(it, change)), credentials: 'omit' });
    if (!r.ok) throw new Error('webhook : HTTP ' + r.status);
    it.webhookError = '';
  }

  async select(html, selector, url) {
    await this.ensureOffscreen();
    const r = await this.c.runtime.sendMessage({ type: 'offscreen:select', html, selector, url });
    if (!r || r.error) throw new Error((r && r.error) || 'extraction impossible');
    return r.text;
  }

  async ensureOffscreen() {
    const path = 'src/offscreen/offscreen.html';
    if (this.c.runtime.getContexts) {
      const ctxs = await this.c.runtime.getContexts({ contextTypes: ['OFFSCREEN_DOCUMENT'], documentUrls: [this.c.runtime.getURL(path)] });
      if (ctxs.length) return;
    }
    if (!this.creating) this.creating = this.c.offscreen.createDocument({ url: path, reasons: ['DOM_PARSER'], justification: 'Lire une page surveillée avec un sélecteur CSS.' }).catch((e) => { if (!/single offscreen/i.test(String(e && e.message))) throw e; }).finally(() => (this.creating = null));
    await this.creating;
  }
}
