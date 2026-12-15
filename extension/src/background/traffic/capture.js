// Gestionnaire de capture : attache le débogueur Chrome aux onglets, route les événements CDP vers le
// processeur et garde l'état (session, onglets suivis, avertissements). Tourne dans le service worker.
import * as db from './db.js';
import { TrafficStore } from './store.js';
import { NetworkProcessor } from './processor.js';
import { DebugHub } from '../debug-hub.js';

const STATE_KEY = 'trafficState';
export const DEFAULT_CONFIG = { mode: 'tab', maxBodyBytes: 1_000_000, maxRequests: 10000, keepSessions: 3, captureBodies: true };
const ELIGIBLE = /^(https?|wss?|ftp|file):/i;
const NETWORK_PARAMS = { maxTotalBufferSize: 100_000_000, maxResourceBufferSize: 25_000_000, maxPostDataSize: 10_000_000 };
const AUTO_ATTACH = { autoAttach: true, waitForDebuggerOnStart: false, flatten: true };

export class TrafficCapture {
  constructor({ chrome: api = globalThis.chrome, hub = null } = {}) {
    this.c = api;
    this.hub = hub || new DebugHub(api);
    this.ownHub = !hub;
    this.status = 'idle'; // idle | active | paused
    this.session = null;
    this.config = { ...DEFAULT_CONFIG };
    this.targetTabId = null;
    this.attached = new Map(); // tabId -> { url, title }
    this.warnings = [];
    this.notifyTimer = null;
    this.lastNotify = 0;
    this.store = new TrafficStore({
      onFlushed: () => this.notify(),
      getSession: () => (this.session ? this.session.id : null),
      getMaxRequests: () => this.config.maxRequests,
    });
    this.processor = new NetworkProcessor({
      store: this.store,
      send: (debuggee, method, params) => this.c.debugger.sendCommand(debuggee, method, params),
      getSessionId: () => (this.status === 'active' && this.session ? this.session.id : null),
      getConfig: () => this.config,
    });
  }

  /** À appeler de façon synchrone au chargement du service worker (exigence de Manifest V3). */
  listen() {
    const c = this.c;
    if (this.ownHub) this.hub.listen();
    c.debugger.onEvent.addListener((source, method, params) => this.onEvent(source, method, params));
    c.debugger.onDetach.addListener((source, reason) => this.onDetach(source, reason));
    c.tabs.onCreated.addListener((tab) => {
      if (this.status === 'active' && this.config.mode === 'all') this.attachTab(tab);
    });
    c.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
      const info = this.attached.get(tabId);
      if (info && (changeInfo.url || tab.url)) {
        info.url = tab.url || info.url;
        info.title = tab.title || info.title;
      }
      if (this.status !== 'active' || changeInfo.status !== 'loading') return;
      if (this.config.mode === 'all' || tabId === this.targetTabId) this.attachTab(tab);
    });
    c.tabs.onRemoved.addListener((tabId) => {
      this.attached.delete(tabId);
      if (this.status !== 'idle' && this.config.mode === 'tab' && tabId === this.targetTabId) this.stop();
    });
  }

  async init() {
    const stored = (await this.c.storage.local.get(STATE_KEY))[STATE_KEY];
    if (!stored) return;
    this.config = { ...DEFAULT_CONFIG, ...stored.config };
    this.session = stored.session || null;
    this.targetTabId = stored.targetTabId ?? null;
    this.status = stored.status || 'idle';
    if (this.status === 'active') {
      // Le service worker a redémarré : on repart d'un état propre côté débogueur.
      await this.detachAll();
      await this.attachScope();
    }
    await this.updateBadge();
  }

  // ---------- Commandes ----------
  async handleMessage(msg) {
    switch (msg.type) {
      case 'traffic:state':
        return this.getState();
      case 'traffic:start':
        return this.start(msg);
      case 'traffic:pause':
        return this.pause();
      case 'traffic:resume':
        return this.resume();
      case 'traffic:stop':
        return this.stop();
      case 'traffic:clear':
        return this.clear();
      case 'traffic:config':
        this.config = { ...this.config, ...pick(msg.config, ['maxBodyBytes', 'maxRequests', 'captureBodies']) };
        await this.persist();
        return this.getState();
      default:
        return { error: 'message-inconnu' };
    }
  }

  async start({ mode = 'tab', tabId = null, config = {} } = {}) {
    if (this.status !== 'idle') await this.stop();
    if (mode === 'tab' && tabId == null) throw new Error('Aucun onglet à capturer.');
    this.config = { ...this.config, ...pick(config, ['maxBodyBytes', 'maxRequests', 'captureBodies']), mode };
    this.targetTabId = mode === 'tab' ? tabId : null;
    const startedAt = Date.now();
    this.session = { id: 's' + startedAt.toString(36), startedAt, mode, tabId: this.targetTabId, status: 'active' };
    this.warnings = [];
    this.status = 'active';
    await db.put('sessions', this.session);
    await this.pruneSessions();
    await this.persist();
    await this.attachScope();
    await this.updateBadge();
    this.notify(true);
    return this.getState();
  }

  async pause() {
    if (this.status !== 'active') return this.getState();
    this.status = 'paused';
    await this.processor.drain();
    await this.detachAll();
    this.processor.finalize();
    await this.store.flush();
    await this.persist();
    await this.updateBadge();
    this.notify(true);
    return this.getState();
  }

  async resume() {
    if (this.status !== 'paused') return this.getState();
    this.status = 'active';
    await this.persist();
    await this.attachScope();
    await this.updateBadge();
    this.notify(true);
    return this.getState();
  }

  async stop() {
    if (this.status === 'idle') return this.getState();
    this.status = 'paused'; // plus de nouveaux événements pendant l'arrêt
    await this.processor.drain();
    await this.detachAll();
    this.processor.finalize();
    await this.store.flush();
    if (this.session) {
      this.session = { ...this.session, status: 'stopped', endedAt: Date.now() };
      await db.put('sessions', this.session);
    }
    this.status = 'idle';
    this.targetTabId = null;
    await this.persist();
    await this.updateBadge();
    this.notify(true);
    return this.getState();
  }

  async clear() {
    const wasActive = this.status === 'active';
    this.processor.clear();
    this.store.discard();
    await db.clearAll();
    if (wasActive) {
      const startedAt = Date.now();
      this.session = { id: 's' + startedAt.toString(36), startedAt, mode: this.config.mode, tabId: this.targetTabId, status: 'active' };
      await db.put('sessions', this.session);
    } else this.session = null;
    await this.persist();
    this.notify(true);
    return this.getState();
  }

  getState() {
    return { status: this.status, session: this.session, config: this.config, tabId: this.targetTabId, attached: [...this.attached.keys()], warnings: this.warnings.slice() };
  }

  // ---------- Débogueur ----------
  async attachScope() {
    try {
      if (this.config.mode === 'tab') {
        const tab = await this.c.tabs.get(this.targetTabId);
        await this.attachTab(tab);
      } else {
        const tabs = await this.c.tabs.query({});
        await Promise.allSettled(tabs.map((t) => this.attachTab(t)));
      }
    } catch (e) {
      this.warn('Onglet introuvable : ' + errText(e));
    }
  }

  eligible(tab) {
    return tab && tab.id != null && !tab.incognito && ELIGIBLE.test(tab.url || tab.pendingUrl || '');
  }

  async attachTab(tab) {
    if (!this.eligible(tab) || this.attached.has(tab.id)) return;
    const target = { tabId: tab.id };
    try {
      await this.hub.acquire(tab.id, 'traffic');
      this.attached.set(tab.id, { url: tab.url || tab.pendingUrl || '', title: tab.title || '' });
      await this.c.debugger.sendCommand(target, 'Network.enable', NETWORK_PARAMS);
      await this.c.debugger.sendCommand(target, 'Target.setAutoAttach', AUTO_ATTACH);
    } catch (e) {
      this.attached.delete(tab.id);
      this.warn(/another debugger|already attached/i.test(errText(e)) ? `Onglet ${tab.id} : un autre débogueur est déjà attaché (DevTools ouvert ou autre extension).` : `Onglet ${tab.id} : impossible d'attacher le débogueur (${errText(e)}).`);
    }
  }

  async detachAll() {
    const tabs = [...this.attached.keys()];
    this.attached.clear();
    await Promise.allSettled(tabs.map((tabId) => this.hub.release(tabId, 'traffic')));
  }

  onEvent(source, method, params) {
    if (this.status !== 'active' || source.tabId == null) return;
    const info = this.attached.get(source.tabId);
    if (!info) return;
    if (method === 'Target.attachedToTarget') {
      this.onChildAttached(source, params);
      return;
    }
    if (!method.startsWith('Network.')) return;
    const tabId = source.tabId;
    const ctx = { key: tabId + ':' + (source.sessionId || 'main'), debuggee: source.sessionId ? { tabId, sessionId: source.sessionId } : { tabId }, tabId, topUrl: info.url };
    this.processor.handle(ctx, method, params || {});
  }

  /** Iframes d'un autre processus et workers : on active aussi le réseau sur leur session. */
  async onChildAttached(source, params) {
    if (!params || !params.sessionId) return;
    const d = { tabId: source.tabId, sessionId: params.sessionId };
    try {
      await this.c.debugger.sendCommand(d, 'Network.enable', NETWORK_PARAMS);
      await this.c.debugger.sendCommand(d, 'Target.setAutoAttach', AUTO_ATTACH);
    } catch {
      /* la cible a pu disparaître entre-temps */
    }
  }

  onDetach(source, reason) {
    if (source.tabId == null || !this.attached.has(source.tabId)) return;
    this.attached.delete(source.tabId);
    if (reason === 'canceled_by_user') {
      this.warn('Capture interrompue : la bannière « débogage » a été fermée dans Chrome.');
      if (this.status === 'active' && this.attached.size === 0) this.pause();
    } else if (reason !== 'target_closed') this.warn(`Débogueur détaché de l'onglet ${source.tabId} (${reason}).`);
  }

  // ---------- Divers ----------
  warn(message) {
    if (!this.warnings.includes(message)) this.warnings = [...this.warnings, message].slice(-5);
    this.notify(true);
  }

  async persist() {
    await this.c.storage.local.set({ [STATE_KEY]: { status: this.status, session: this.session, config: this.config, targetTabId: this.targetTabId } });
  }

  async pruneSessions() {
    const sessions = (await db.getAll('sessions')).sort((a, b) => a.startedAt - b.startedAt);
    for (const s of sessions.slice(0, Math.max(0, sessions.length - this.config.keepSessions))) await db.deleteSession(s.id);
  }

  async updateBadge() {
    try {
      await this.c.action.setBadgeText({ text: this.status === 'active' ? 'REC' : this.status === 'paused' ? 'II' : '' });
      await this.c.action.setBadgeBackgroundColor({ color: '#000000' });
    } catch {
      /* sans gravité */
    }
  }

  /** Prévient les pages de l'extension (panneau) que les données ont changé, au plus ~2 fois par seconde. */
  notify(force = false) {
    const send = () => {
      this.lastNotify = Date.now();
      this.notifyTimer = null;
      try {
        const r = this.c.runtime.sendMessage({ type: 'traffic:changed' });
        if (r && r.catch) r.catch(() => {});
      } catch {
        /* personne n'écoute */
      }
    };
    if (force || Date.now() - this.lastNotify > 500) return send();
    if (!this.notifyTimer) this.notifyTimer = setTimeout(send, 500);
  }
}

const errText = (e) => String((e && e.message) || e);
function pick(obj, keys) {
  const out = {};
  for (const k of keys) if (obj && obj[k] !== undefined) out[k] = obj[k];
  return out;
}
