// Enregistreur d'actions : garde le scénario dans le stockage et réinjecte l'écouteur après chaque navigation.
import { pushStep, startRecorder, stopRecorder } from '../modules/recorder/lib/record.js';

const KEY = 'rec:state';

export class Recorder {
  constructor(api = globalThis.chrome) {
    this.c = api;
    this.s = { recording: false, tabId: null, steps: [], startedAt: null };
  }

  listen() {
    this.c.tabs.onUpdated.addListener((tabId, info, tab) => {
      if (!this.s.recording || tabId !== this.s.tabId) return;
      if (info.status === 'complete') {
        this.inject(tabId);
        if (tab && tab.url) { pushStep(this.s.steps, { type: 'navigate', url: tab.url, at: Date.now() }); this.save(); }
      }
    });
    this.c.tabs.onRemoved.addListener((tabId) => { if (tabId === this.s.tabId && this.s.recording) { this.s.recording = false; this.save(); } });
  }

  async init() {
    const saved = (await this.c.storage.local.get(KEY))[KEY];
    if (saved) this.s = { ...this.s, ...saved };
  }

  save() {
    this.c.storage.local.set({ [KEY]: this.s });
    this.c.runtime.sendMessage({ type: 'rec:changed' }).catch(() => {});
  }

  async inject(tabId) {
    try { await this.c.scripting.executeScript({ target: { tabId }, func: startRecorder }); } catch { /* page interdite */ }
  }

  /** Étape envoyée par la page enregistrée (script de contenu). */
  step(tabId, step) {
    if (!this.s.recording || tabId !== this.s.tabId || !step || typeof step.type !== 'string') return;
    const clean = { type: step.type, selector: String(step.selector || '').slice(0, 500), at: Date.now() };
    for (const k of ['value', 'text', 'key', 'url', 'tag']) if (step[k] != null) clean[k] = String(step[k]).slice(0, 2000);
    if (step.secret) (clean.secret = true), (clean.value = '');
    pushStep(this.s.steps, clean);
    this.save();
  }

  async handleMessage(msg) {
    switch (msg.type) {
      case 'rec:state': return this.s;
      case 'rec:start': {
        this.s = { recording: true, tabId: msg.tabId, steps: msg.keep ? this.s.steps : [], startedAt: Date.now() };
        if (!msg.keep && msg.url) this.s.steps.push({ type: 'navigate', url: msg.url, at: Date.now() });
        await this.inject(msg.tabId);
        this.save();
        return this.s;
      }
      case 'rec:stop':
        this.s.recording = false;
        try { await this.c.scripting.executeScript({ target: { tabId: this.s.tabId }, func: stopRecorder }); } catch { /* onglet fermé */ }
        this.save();
        return this.s;
      case 'rec:setSteps': this.s.steps = Array.isArray(msg.steps) ? msg.steps : []; this.save(); return this.s;
      default: return { error: 'commande inconnue' };
    }
  }
}
