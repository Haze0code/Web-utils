import { combineNote } from '../../notes/lib/merge.js';
import { customNames, PROFILES, normalizeSettings } from '../../url-cleaner/rules.js';
import { trUi } from '../../../core/locale.js';
// Backup / restore of chrome.storage.local. Pure functions.
export const LABELS = { notes: 'Notes', videos: trUi('Videos', 'Vidéos'), 'url-cleaner': trUi('URL cleaner', 'Nettoyeur URL'), consent: trUi('Consent','Consentement'), downloads: trUi('Downloads','Téléchargements'), requests: trUi('Requests (saved, history, variables)', "Requêtes (enregistrées, historique, variables)"), settings: trUi('Settings', "Réglages"), panel: trUi('Home, favorites and language', "Accueil, favoris et langue"), mock: trUi('Mock rules', "Règles Mock"), watch: trUi('Monitors', "Surveillances"), api: 'API', scraper: 'Scraper', traffic: trUi('Traffic (settings)', "Trafic (réglages)"), network: trUi('Network', "Réseau"), audit: 'Audit', toolbox: trUi('Toolbox', "Boîte à outils"), other: trUi('Others', "Autres") };
const VERSION = 1;
// Technical keys not to restore (runtime state).
export const SKIP = /^(?:__proto__|constructor|prototype|restore:rollback|videos:session|trafficState|requests:pending|mock:pendingRule|panel:open|studio:pending|videos:pending-files)$/;

export function groupOf(key) {
  if (key === 'trafficState') return 'traffic';
  const p = key.split(':')[0];
  return Object.hasOwn(LABELS, p) ? p : 'other';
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

const record = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const strings = (v) => Array.isArray(v) && v.every((s) => typeof s === 'string');
const site = (v) => typeof v === 'string' && /^[a-z0-9.-]+$|^\[[0-9a-f:]+\]$/i.test(v);

function validEntry(k, v) {
  if (!/^[a-z][a-z0-9-]*:[a-z0-9_.:-]+$/i.test(k)) return false;
  if (['panel:favs', 'panel:recents'].includes(k)) return strings(v);
  if (k === 'panel:profile') return ['personal','dev','office','media','privacy'].includes(v);
  if (k === 'panel:profiles') return record(v) && Object.entries(v).every(([id, item]) =>
    validEntry('panel:profile', id) && record(item) && strings(item.favs) && validEntry('panel:layout', item.layout));
  if (k === 'panel:language') return ['fr','en','auto'].includes(v);
  if (k === 'settings:auto') return typeof v === 'boolean';
  if (k === 'panel:layout') return record(v) && ['hidden', 'collapsed', 'order'].every((x) => !(x in v) || strings(v[x]));
  if (k === 'notes:all') return record(v) && Object.entries(v).every(([host, n]) =>
    site(host) && record(n) && typeof n.text === 'string' && (!n.versions || strings(n.versions)) &&
    Array.isArray(n.links) && n.links.every((l) => record(l) && (l.title == null || typeof l.title === 'string') && typeof l.url === 'string' && /^https?:\/\//i.test(l.url)));
  if (k === 'videos:defaults') return record(v) && (!('scan' in v) || ['global','always','manual'].includes(v.scan)) &&
    (!('autoSize' in v) || typeof v.autoSize === 'boolean');
  if (k === 'consent:settings') return record(v) && (!v.excluded || (strings(v.excluded) && v.excluded.every(site))) &&
    ['enabled','history'].every(x => !(x in v) || typeof v[x] === 'boolean');
  if (k === 'videos:queue-settings') return record(v) && [1,2,3,4].includes(v.parallel) &&
    [0,1,2,3].includes(v.retries) && typeof v.notify === 'boolean';
  if (k === 'videos:settings') return record(v) && [1,2,3,4].includes(v.simultaneous) &&
    [0,1,2,3].includes(v.retries) && typeof v.notifications === 'boolean';
  if (k === 'url-cleaner:settings') {
    if (!record(v) || (v.profile && !PROFILES.includes(v.profile)) ||
        ['enabled','copy','onCopy','dynamic','generic'].some((x) => x in v && typeof v[x] !== 'boolean')) return false;
    if ('custom' in v && (!strings(v.custom) || customNames(v.custom.join(' ')).length !== v.custom.length)) return false;
    if ('exceptions' in v && (!Array.isArray(v.exceptions) || !v.exceptions.every((e) =>
      record(e) && site(e.site) && typeof e.name === 'string' && /^[\w.-]+$/.test(e.name)))) return false;
    if ('pausedPages' in v && !(strings(v.pausedPages) && v.pausedPages.every(site))) return false;
    return !('excluded' in v) || (strings(v.excluded) && v.excluded.every(site));
  }
  if (k === 'videos:history') return Array.isArray(v) && v.every(j => record(j) && typeof j.id === 'string' &&
    j.state === 'done' && !j.private && (!j.heights || Array.isArray(j.heights)) && (!j.subtitleFiles || strings(j.subtitleFiles)));
  if (k === 'url-cleaner:history') return Array.isArray(v) && v.every(j => record(j) && site(j.site) && strings(j.removed));
  if (k === 'consent:history') return Array.isArray(v) && v.every(j => record(j) && site(j.site) && ['save','necessary','reject'].includes(j.action));
  if (k === 'downloads:organize') return typeof v === 'boolean';
  if (/^(?:videos|notes|panel|settings|url-cleaner|consent|downloads):/.test(k)) return false;
  if (k === 'mock:state') return record(v) && Array.isArray(v.rules);
  // Older exports group a few modules under Other. Reject unrecognized namespaces
  // so arbitrary JSON cannot become the sole contents of a replacement.
  return v !== undefined && (groupOf(k) !== 'other' || /^(?:capture|emulate|graphql|history|rec|sites):/.test(k));
}

export function parseBackup(text) {
  try {
    const o = JSON.parse(text);
    if (o?.app !== 'web-utils' || o.version !== VERSION || !record(o.data)) throw Error();
    const entries = Object.entries(o.data).filter(([k]) => !SKIP.test(k));
    if (!entries.length || !entries.every(([k, v]) => validEntry(k, v))) throw Error();
    const data = Object.fromEntries(entries);
    const legacy = data['videos:queue-settings'];
    if (legacy) {
      data['videos:settings'] ??= { simultaneous: legacy.parallel, retries: legacy.retries, notifications: legacy.notify };
      delete data['videos:queue-settings'];
    }
    const cleanup = data['url-cleaner:settings'];
    if (cleanup && 'onCopy' in cleanup) data['url-cleaner:settings'] = normalizeSettings(cleanup);
    return { ...o, data };
  } catch {
    throw new Error(trUi('This is not a valid, supported Web-utils backup.', 'Sauvegarde invalide, vide ou de version incompatible.'));
  }
}

const union = (a, b) => [...new Set([...(a || []), ...(b || [])])];
const byId = (a, b) => [...new Map([...b, ...a].map((item) => [item.id, item])).values()];

export function mergeBackup(current, incoming) {
  const out = {};
  for (const [k, v] of Object.entries(incoming)) {
    const cur = current[k];
    if (k === 'panel:favs' || k === 'panel:recents') {
      const ids = union(cur, v);
      out[k] = k === 'panel:recents' ? ids.slice(0, 8) : ids;
    } else if (k === 'panel:profiles') {
      out[k] = { ...cur, ...v };
      for (const [id, saved] of Object.entries(v)) {
        if (cur?.[id]) out[k][id] = { layout: cur[id].layout, favs: union(cur[id].favs, saved.favs) };
      }
    } else if (k === 'notes:all') {
      out[k] = { ...cur };
      for (const [host, note] of Object.entries(v)) {
        const old = Object.hasOwn(out[k], host) && out[k][host];
        out[k][host] = old ? combineNote(old, note, null, Math.max(old.updated || 0, note.updated || 0)) : note;
      }
    } else if (k === 'url-cleaner:settings' && cur) {
      const combined = { ...cur, ...v, custom: union(cur.custom, v.custom),
        excluded: union(cur.excluded, v.excluded), pausedPages: union(cur.pausedPages, v.pausedPages),
        exceptions: [...new Map([...(cur.exceptions || []), ...(v.exceptions || [])]
          .map((e) => [e.site + '/' + e.name, e])).values()] };
      if (combined.custom.length > 40) throw new Error(trUi('More than 40 custom keys after merge.', 'La fusion dépasserait 40 paramètres personnalisés.'));
      out[k] = combined;
    } else if (k === 'consent:settings' && cur) {
      out[k] = { ...cur, ...v, excluded: union(cur.excluded, v.excluded) };
    } else if (['url-cleaner:history','consent:history','videos:history'].includes(k)) {
      const key = (x) => x.id || JSON.stringify(x);
      const all = [...new Map([...v, ...(cur || [])].map(x => [key(x), x])).values()];
      out[k] = all.sort((a,b) => (b.at || b.finished) - (a.at || a.finished)).slice(0, k === 'videos:history' ? 50 : 100);
    } else if (Array.isArray(cur) && Array.isArray(v) && v.every((x) => x?.id) && cur.every((x) => x?.id)) {
      const ids = new Set(cur.map((x) => x.id));
      out[k] = [...cur, ...v.filter((x) => !ids.has(x.id))];
    } else if (k === 'mock:state' && cur && v) {
      out[k] = { ...cur, rules: byId(cur.rules || [], v.rules || []) };
    } else out[k] = v;
  }
  return out;
}

export function preview(current, incoming) {
  const groups = new Map();
  for (const key of union(Object.keys(current), Object.keys(incoming))) {
    if (SKIP.test(key)) continue;
    const g = groupOf(key);
    if (!groups.has(g)) groups.set(g, { label: LABELS[g], add: 0, change: 0, remove: 0 });
    const row = groups.get(g);
    if (!Object.hasOwn(incoming, key)) row.remove++;
    else if (!Object.hasOwn(current, key)) row.add++;
    else if (JSON.stringify(current[key]) !== JSON.stringify(incoming[key])) row.change++;
  }
  return [...groups.values()].filter((g) => g.add || g.change || g.remove);
}
