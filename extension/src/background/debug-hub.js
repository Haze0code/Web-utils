// Shares the Chrome debugger between the service worker features (Traffic, Mock, Capture).
// Chrome accepts a single attach per tab and per extension: each feature "takes" the tab,
// the real attach only happens for the first taker and the detach for the last one.
export class DebugHub {
  constructor(api = globalThis.chrome) {
    this.c = api;
    this.owners = new Map(); // tabId -> Set(name)
    this.pending = new Map(); // tabId -> Promise of the attach in progress
    this.detachListeners = new Set();
  }

  listen() {
    this.c.debugger.onDetach.addListener((source, reason) => {
      if (source.tabId == null) return;
      const owners = this.owners.get(source.tabId);
      this.owners.delete(source.tabId);
      if (owners) this.detachListeners.forEach((f) => f(source.tabId, reason, owners));
    });
  }

  onDetach(f) { this.detachListeners.add(f); return () => this.detachListeners.delete(f); }
  has(tabId, owner) { const s = this.owners.get(tabId); return !!s && (owner ? s.has(owner) : s.size > 0); }

  async acquire(tabId, owner) {
    const s = this.owners.get(tabId);
    if (s && s.size) { s.add(owner); return; }
    if (this.pending.has(tabId)) { await this.pending.get(tabId); this.owners.get(tabId).add(owner); return; }
    const p = this.c.debugger.attach({ tabId }, '1.3').then(() => { this.owners.set(tabId, new Set()); });
    this.pending.set(tabId, p);
    try { await p; } finally { this.pending.delete(tabId); }
    this.owners.get(tabId).add(owner);
  }

  async release(tabId, owner) {
    const s = this.owners.get(tabId);
    if (!s) return;
    s.delete(owner);
    if (s.size) return;
    this.owners.delete(tabId);
    try { await this.c.debugger.detach({ tabId }); } catch { /* already detached */ }
  }

  send(tabId, method, params) { return this.c.debugger.sendCommand({ tabId }, method, params); }
}
