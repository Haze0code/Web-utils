// Backup / restore of chrome.storage.local. Pure functions.
export const LABELS = { requests: 'Requests (saved, history, variables)', settings: 'Settings', panel: 'Favorites and recent tools', mock: 'Mock rules', watch: 'Monitors', api: 'API', scraper: 'Scraper', traffic: 'Traffic (settings)', network: 'Network', audit: 'Audit', toolbox: 'Toolbox', other: 'Others' };
const VERSION = 1;
// Technical keys not to restore (runtime state).
const SKIP = /^(trafficState|requests:pending|mock:pendingRule|panel:open|studio:pending|videos:pending-files)$/;

export function groupOf(key) {
  if (key === 'trafficState') return 'traffic';
  const p = key.split(':')[0];
  return LABELS[p] ? p : 'other';
}

export function groupKeys(data) {
  const m = new Map();
  for (const k of Object.keys(data || {})) { if (SKIP.test(k)) continue; const g = groupOf(k); if (!m.has(g)) m.set(g, []); m.get(g).push(k); }
  return [...m.entries()].map(([id, keys]) => ({ id, label: LABELS[id], keys }));
}

export function buildBackup(data, groups) {
  const out = {};
  for (const [k, v] of Object.entries(data)) if (!SKIP.test(k) && groups.includes(groupOf(k))) out[k] = v;
  return { app: 'web-utils', version: VERSION, createdAt: new Date().toISOString(), data: out };
}

export function parseBackup(text) {
  let o;
  try { o = JSON.parse(text); } catch { throw new Error('Unreadable file (invalid JSON).'); }
  if (!o || o.app !== 'web-utils' || typeof o.data !== 'object') throw new Error('This file is not a Web-utils backup.');
  const data = Object.fromEntries(Object.entries(o.data).filter(([k]) => !SKIP.test(k)));
  return { ...o, data };
}

/** Merge: lists (saved requests, rules, monitors) are joined by id, the rest is replaced. */
export function mergeBackup(current, incoming) {
  const out = {};
  for (const [k, v] of Object.entries(incoming)) {
    const cur = current[k];
    if (Array.isArray(cur) && Array.isArray(v) && v.every((x) => x && x.id)) {
      const ids = new Set(cur.map((x) => x && x.id));
      out[k] = [...cur, ...v.filter((x) => !ids.has(x.id))];
    } else if (k === 'mock:state' && cur && v) {
      const ids = new Set((cur.rules || []).map((r) => r.id));
      out[k] = { ...cur, rules: [...(cur.rules || []), ...(v.rules || []).filter((r) => !ids.has(r.id))] };
    } else out[k] = v;
  }
  return out;
}
