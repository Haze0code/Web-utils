// File d'écriture : regroupe les mises à jour par id (la dernière gagne) et les écrit par lots.
import { putMany, trimSession } from './db.js';

export class TrafficStore {
  constructor({ flushMs = 400, onFlushed, getSession, getMaxRequests } = {}) {
    this.flushMs = flushMs;
    this.onFlushed = onFlushed || (() => {});
    this.getSession = getSession || (() => null);
    this.getMaxRequests = getMaxRequests || (() => 10000);
    this.pending = { requests: new Map(), bodies: new Map(), frames: new Map() };
    this.timer = null;
    this.flushing = null;
    this.sinceTrim = 0;
  }

  request(rec) {
    if (!this.pending.requests.has(rec.id)) this.sinceTrim++;
    this.pending.requests.set(rec.id, rec);
    this.schedule();
  }
  body(b) {
    this.pending.bodies.set(b.id, b);
    this.schedule();
  }
  frame(f) {
    this.pending.frames.set(f.id, f);
    this.schedule();
  }

  schedule() {
    if (this.timer) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      this.flush();
    }, this.flushMs);
  }

  /** Écrit tout ce qui est en attente. Les appels concurrents s'enchaînent. */
  flush() {
    clearTimeout(this.timer);
    this.timer = null;
    const run = async () => {
      const batch = this.pending;
      this.pending = { requests: new Map(), bodies: new Map(), frames: new Map() };
      for (const [name, map] of Object.entries(batch)) await putMany(name, [...map.values()]);
      if (this.sinceTrim >= 200) {
        this.sinceTrim = 0;
        const s = this.getSession();
        if (s) await trimSession(s, this.getMaxRequests());
      }
      this.onFlushed();
    };
    this.flushing = (this.flushing || Promise.resolve()).then(run, run).catch(() => {});
    return this.flushing;
  }

  /** Abandonne ce qui n'est pas encore écrit (utilisé par « Effacer »). */
  discard() {
    clearTimeout(this.timer);
    this.timer = null;
    this.pending = { requests: new Map(), bodies: new Map(), frames: new Map() };
    this.sinceTrim = 0;
  }
}
