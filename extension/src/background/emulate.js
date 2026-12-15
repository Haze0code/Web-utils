// Émulation (appareil, réseau, position, langue, couleurs, vision, processeur) via le débogueur partagé.
// Les réglages restent actifs tant que le débogueur est attaché ; « Réinitialiser » les retire et le détache.
import { DEVICES, NETWORKS, emulationCommands, resetCommands } from '../modules/emulate/lib/presets.js';

export class EmulateService {
  constructor(hub) {
    this.hub = hub;
    this.active = new Map(); // tabId -> réglages appliqués
    hub.onDetach((tabId) => this.active.delete(tabId));
  }

  async handleMessage(msg) {
    switch (msg.type) {
      case 'emulate:state': return { settings: this.active.get(msg.tabId) || null, devices: DEVICES, networks: NETWORKS };
      case 'emulate:apply': return this.apply(msg.tabId, msg.settings || {});
      case 'emulate:clear': return this.clear(msg.tabId);
      default: return { error: 'commande inconnue' };
    }
  }

  async apply(tabId, settings) {
    await this.hub.acquire(tabId, 'emulate');
    const prev = this.active.get(tabId);
    // On repart d'un état propre, puis on applique les nouveaux réglages.
    if (prev) for (const [m, p] of resetCommands()) await this.hub.send(tabId, m, p).catch(() => {});
    const errors = [];
    for (const [m, p] of emulationCommands(settings)) {
      try { await this.hub.send(tabId, m, p); } catch (e) { errors.push(m + ' : ' + ((e && e.message) || e)); }
    }
    this.active.set(tabId, settings);
    return { settings, errors };
  }

  async clear(tabId) {
    if (this.active.has(tabId)) for (const [m, p] of resetCommands()) await this.hub.send(tabId, m, p).catch(() => {});
    this.active.delete(tabId);
    await this.hub.release(tabId, 'emulate');
    return { settings: null };
  }
}
