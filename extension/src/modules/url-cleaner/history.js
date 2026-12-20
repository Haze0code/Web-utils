export const CLEANUP_HISTORY_KEY = 'url-cleaner:history';
export const CLEANUP_HISTORY_LIMIT = 100;

export async function readCleanupHistory(storage = chrome.storage.local) {
  const values = await storage.get(CLEANUP_HISTORY_KEY);
  const items = values[CLEANUP_HISTORY_KEY];
  return Array.isArray(items) ? items : [];
}

export function createCleanupHistory(storage) {
  let pending = Promise.resolve();
  function enqueue(action) {
    const next = pending.then(action);
    pending = next.catch(() => {});
    return next;
  }

  return {
    add(entries, mode, at = Date.now(), shouldSave = () => true) {
      return enqueue(async () => {
        if (typeof entries === 'function') entries = await entries();
        if (!Array.isArray(entries)) return;
        const items = entries.slice(-CLEANUP_HISTORY_LIMIT).flatMap((entry) => {
          if (!entry || typeof entry.site !== 'string' || !entry.site) return [];
          const removed = Array.isArray(entry.removed)
            ? [...new Set(entry.removed.filter((name) => typeof name === 'string' && name))]
            : [];
          const unwrapped = entry.unwrapped === true;
          if (!removed.length && !unwrapped) return [];
          return [{ site: entry.site, removed, unwrapped, mode, at }];
        });
        if (!items.length || !await shouldSave()) return;
        const existing = await readCleanupHistory(storage);
        const history = [...items, ...existing].sort((a, b) => b.at - a.at).slice(0, CLEANUP_HISTORY_LIMIT);
        await storage.set({ [CLEANUP_HISTORY_KEY]: history });
      });
    },
    forget(item) {
      return enqueue(async () => {
        const items = await readCleanupHistory(storage);
        const index = items.findIndex(x => JSON.stringify(x) === JSON.stringify(item));
        if (index !== -1) {
          items.splice(index, 1);
          await storage.set({ [CLEANUP_HISTORY_KEY]: items });
        }
      });
    },
    clear() {
      return enqueue(() => storage.remove(CLEANUP_HISTORY_KEY));
    }
  };
}
