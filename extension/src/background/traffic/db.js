// Stockage IndexedDB du module Trafic. Partagé par le service worker (écriture) et le panneau (lecture).
export const DB_NAME = 'web-utils-traffic';
export const DB_VERSION = 1;

const SCHEMA = {
  sessions: { keyPath: 'id', indexes: [] },
  requests: { keyPath: 'id', indexes: [['bySession', 'sessionId']] },
  bodies: { keyPath: 'id', indexes: [['byRequest', 'requestId']] },
  frames: { keyPath: 'id', indexes: [['byRequest', 'requestId']] },
};
export const STORES = Object.keys(SCHEMA);

let dbPromise = null;

export function openDb() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      for (const [name, def] of Object.entries(SCHEMA)) {
        const store = db.objectStoreNames.contains(name) ? req.transaction.objectStore(name) : db.createObjectStore(name, { keyPath: def.keyPath });
        for (const [idx, path] of def.indexes) if (!store.indexNames.contains(idx)) store.createIndex(idx, path);
      }
    };
    req.onsuccess = () => {
      const db = req.result;
      db.onversionchange = () => {
        db.close();
        dbPromise = null;
      };
      resolve(db);
    };
    req.onerror = () => reject(req.error);
    req.onblocked = () => reject(new Error('Ouverture de la base bloquée par une autre connexion.'));
  });
  dbPromise.catch(() => {
    dbPromise = null;
  });
  return dbPromise;
}

/** Exécute `work(tx)` dans une transaction ; `work` peut renvoyer une valeur ou une IDBRequest. */
async function run(storeNames, mode, work) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeNames, mode);
    let result;
    tx.oncomplete = () => resolve(result && typeof result === 'object' && 'readyState' in result && 'result' in result ? result.result : result);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error('Transaction annulée.'));
    try {
      result = work(tx);
    } catch (e) {
      tx.abort();
      reject(e);
    }
  });
}

export const putMany = (store, values) =>
  values.length
    ? run([store], 'readwrite', (tx) => {
        const s = tx.objectStore(store);
        for (const v of values) s.put(v);
      })
    : Promise.resolve();

export const put = (store, value) => putMany(store, [value]);
export const get = (store, key) => run([store], 'readonly', (tx) => tx.objectStore(store).get(key));
export const getAll = (store) => run([store], 'readonly', (tx) => tx.objectStore(store).getAll());
export const getAllByIndex = (store, index, key) => run([store], 'readonly', (tx) => tx.objectStore(store).index(index).getAll(IDBKeyRange.only(key)));
export const getKeysByIndex = (store, index, key) => run([store], 'readonly', (tx) => tx.objectStore(store).index(index).getAllKeys(IDBKeyRange.only(key)));
export const count = (store) => run([store], 'readonly', (tx) => tx.objectStore(store).count());

export function deleteByIndex(store, index, key) {
  return run([store], 'readwrite', (tx) => {
    const cursor = tx.objectStore(store).index(index).openCursor(IDBKeyRange.only(key));
    cursor.onsuccess = () => {
      const c = cursor.result;
      if (c) {
        c.delete();
        c.continue();
      }
    };
  });
}

export const clearAll = () =>
  run(STORES, 'readwrite', (tx) => {
    for (const s of STORES) tx.objectStore(s).clear();
  });

/** Supprime des requêtes et tout ce qui s'y rattache (corps, frames WebSocket). */
export function deleteRequests(ids) {
  if (!ids.length) return Promise.resolve();
  return run(['requests', 'bodies', 'frames'], 'readwrite', (tx) => {
    const requests = tx.objectStore('requests');
    for (const id of ids) {
      requests.delete(id);
      for (const name of ['bodies', 'frames']) {
        const cursor = tx.objectStore(name).index('byRequest').openCursor(IDBKeyRange.only(id));
        cursor.onsuccess = () => {
          const c = cursor.result;
          if (c) {
            c.delete();
            c.continue();
          }
        };
      }
    }
  });
}

/** Supprime une session entière (requêtes, corps, frames, fiche de session). */
export async function deleteSession(sessionId) {
  const ids = await getKeysByIndex('requests', 'bySession', sessionId);
  for (let i = 0; i < ids.length; i += 500) await deleteRequests(ids.slice(i, i + 500));
  await run(['sessions'], 'readwrite', (tx) => tx.objectStore('sessions').delete(sessionId));
}

/** Garde au plus `max` requêtes dans la session : les plus anciennes sont supprimées (l'id commence par l'heure). */
export async function trimSession(sessionId, max) {
  const ids = (await getKeysByIndex('requests', 'bySession', sessionId)).sort();
  const extra = ids.length - max;
  if (extra <= 0) return 0;
  const doomed = ids.slice(0, extra);
  for (let i = 0; i < doomed.length; i += 500) await deleteRequests(doomed.slice(i, i + 500));
  return extra;
}
