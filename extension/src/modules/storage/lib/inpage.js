// Fonctions injectées dans la page (autonomes : aucune référence extérieure).

/** Inventaire du stockage de l'origine : localStorage, sessionStorage, IndexedDB, Cache API, service workers. */
export async function collectStorage(maxValue) {
  const cut = (v) => (v == null ? '' : v.length > maxValue ? v.slice(0, maxValue) : v);
  const kv = (s) => {
    const out = [];
    try { for (let i = 0; i < s.length; i++) { const k = s.key(i); const v = s.getItem(k) || ''; out.push({ key: k, value: cut(v), size: k.length + v.length, truncated: v.length > maxValue }); } } catch { /* stockage bloqué */ }
    return out;
  };
  const res = { origin: location.origin, local: kv(window.localStorage), session: kv(window.sessionStorage), idb: [], caches: [], workers: [], quota: null, errors: [] };
  try {
    const dbs = indexedDB.databases ? await indexedDB.databases() : [];
    for (const d of dbs) {
      const info = { name: d.name, version: d.version, stores: [] };
      try {
        const db = await new Promise((ok, ko) => { const r = indexedDB.open(d.name); r.onsuccess = () => ok(r.result); r.onerror = () => ko(r.error); r.onupgradeneeded = () => { r.transaction.abort(); ko(new Error('base absente')); }; });
        for (const name of db.objectStoreNames) {
          const tx = db.transaction(name, 'readonly');
          const os = tx.objectStore(name);
          const count = await new Promise((ok) => { const r = os.count(); r.onsuccess = () => ok(r.result); r.onerror = () => ok(null); });
          const sample = await new Promise((ok) => { const out = []; const r = os.openCursor(); r.onsuccess = () => { const c = r.result; if (!c || out.length >= 20) return ok(out); let v; try { v = JSON.stringify(c.value); } catch { v = String(c.value); } out.push({ key: String(c.key), value: cut(v || '') }); c.continue(); }; r.onerror = () => ok(out); });
          info.stores.push({ name, count, keyPath: os.keyPath == null ? null : String(os.keyPath), indexes: [...os.indexNames], sample });
        }
        db.close();
      } catch (e) { info.error = String(e && e.message || e); }
      res.idb.push(info);
    }
  } catch (e) { res.errors.push('IndexedDB : ' + (e && e.message || e)); }
  try {
    if (self.caches) for (const name of await caches.keys()) {
      const c = await caches.open(name);
      const reqs = await c.keys();
      res.caches.push({ name, count: reqs.length, urls: reqs.slice(0, 50).map((r) => r.url) });
    }
  } catch (e) { res.errors.push('Cache : ' + (e && e.message || e)); }
  try {
    if (navigator.serviceWorker) for (const r of await navigator.serviceWorker.getRegistrations()) {
      const w = r.active || r.waiting || r.installing;
      res.workers.push({ scope: r.scope, script: w ? w.scriptURL : '', state: w ? w.state : '' });
    }
  } catch (e) { res.errors.push('Service workers : ' + (e && e.message || e)); }
  try { if (navigator.storage && navigator.storage.estimate) { const q = await navigator.storage.estimate(); res.quota = { usage: q.usage, quota: q.quota, persisted: navigator.storage.persisted ? await navigator.storage.persisted() : null }; } } catch { /* indisponible */ }
  return res;
}

/** Opérations d'écriture demandées par l'utilisateur. */
export async function storageOp(op) {
  const area = op.area === 'session' ? sessionStorage : localStorage;
  switch (op.type) {
    case 'set': area.setItem(op.key, op.value); return true;
    case 'remove': area.removeItem(op.key); return true;
    case 'clear': area.clear(); return true;
    case 'get': return area.getItem(op.key);
    case 'deleteDb': await new Promise((ok, ko) => { const r = indexedDB.deleteDatabase(op.name); r.onsuccess = ok; r.onerror = () => ko(r.error); r.onblocked = ok; }); return true;
    case 'deleteCache': return caches.delete(op.name);
    case 'unregister': { const regs = await navigator.serviceWorker.getRegistrations(); const r = regs.find((x) => x.scope === op.scope); return r ? r.unregister() : false; }
    case 'import': { const data = op.data || {}; for (const [k, v] of Object.entries(data.local || {})) localStorage.setItem(k, v); for (const [k, v] of Object.entries(data.session || {})) sessionStorage.setItem(k, v); return true; }
    default: return false;
  }
}
