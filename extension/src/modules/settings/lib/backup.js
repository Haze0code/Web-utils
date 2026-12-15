// Sauvegarde / restauration de chrome.storage.local. Fonctions pures.
export const LABELS = { requests: 'Requêtes (enregistrées, historique, variables)', settings: 'Réglages', panel: 'Favoris et outils récents', mock: 'Règles Mock', watch: 'Surveillances', api: 'API', scraper: 'Scraper', traffic: 'Trafic (réglages)', network: 'Réseau', audit: 'Audit', toolbox: 'Boîte à outils', other: 'Autres' };
const VERSION = 1;
// Clés techniques à ne pas restaurer (état d'exécution).
const SKIP = /^(trafficState|requests:pending|mock:pendingRule|panel:open|studio:pending)$/;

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
  try { o = JSON.parse(text); } catch { throw new Error('Fichier illisible (JSON invalide).'); }
  if (!o || o.app !== 'web-utils' || typeof o.data !== 'object') throw new Error('Ce fichier n\'est pas une sauvegarde Web-utils.');
  const data = Object.fromEntries(Object.entries(o.data).filter(([k]) => !SKIP.test(k)));
  return { ...o, data };
}

/** Fusion : les listes (requêtes enregistrées, règles, surveillances) sont unies par id, le reste est remplacé. */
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
