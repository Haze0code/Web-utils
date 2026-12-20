import { dataLock } from '../core/data-lock.js';
import { SKIP, mergeBackup, parseBackup } from '../modules/settings/lib/backup.js';
import { SETTINGS, normalizeSettings } from '../modules/url-cleaner/rules.js';
import { automaticCleanupEnabled, setAutomaticCleanup } from '../modules/url-cleaner/automatic.js';

const JOURNAL = 'restore:rollback';

// Keep only affected keys. Never clear live transfer IDs, queue state or session permissions.
export async function applyChanges(storage, values, removed, reconcile) {
  await storage.set(values);
  if (removed.length) await storage.remove(removed);
  await reconcile();
}

export async function restoreData(storage, current, data, mode, reconcile) {
  if (current[JOURNAL]) throw Error('recovery');
  const values = mode === 'replace' ? data : mergeBackup(current, data);
  const removed = mode === 'replace' ? Object.keys(current).filter((k) => !SKIP.test(k) && !Object.hasOwn(values,k)) : [];
  const keys = [...Object.keys(values), ...removed];
  const before = Object.fromEntries(keys.filter(k => Object.hasOwn(current,k)).map(k => [k, current[k]]));
  const added = keys.filter(k => !Object.hasOwn(current,k));
  await storage.set({ [JOURNAL]: { before, added } });
  try {
    await applyChanges(storage, values, removed, () => reconcile(keys));
    await storage.remove(JOURNAL);
  } catch (error) {
    try {
      await applyChanges(storage, before, added, () => reconcile(keys));
      await storage.remove(JOURNAL);
    } catch { throw Error('recovery'); }
    throw error;
  }
}

export function setupRestore(syncVideos) {
  const storage = chrome.storage.local;
  const reconcile = async (keys) => {
    if (keys.includes(SETTINGS)) {
      const settings = normalizeSettings((await storage.get(SETTINGS))[SETTINGS]);
      await setAutomaticCleanup(settings.enabled, settings);
      if (await automaticCleanupEnabled() !== settings.enabled) throw Error('rules');
    }
    if (keys.some(k => ['videos:history','videos:settings','videos:queue-settings'].includes(k))) await syncVideos();
  };
  // A worker shutdown between the writes must not leave a half-applied backup.
  dataLock(async () => {
    const journal = (await storage.get(JOURNAL))[JOURNAL];
    if (!journal) return;
    const { before, added } = journal;
    await applyChanges(storage, before, added, () => reconcile([...Object.keys(before), ...added]));
    await storage.remove(JOURNAL);
  }).catch(() => console.error('Web-utils: recovery pending'));
  chrome.runtime.onMessage.addListener((msg, sender, reply) => {
    if (msg?.type !== 'settings:restore' || sender.id !== chrome.runtime.id ||
        !sender.url?.startsWith(chrome.runtime.getURL('src/panel/'))) return false;
    dataLock(async () => {
      const file = parseBackup(JSON.stringify(msg.file));
      const current = await storage.get(null);
      await restoreData(storage, current, file.data, msg.mode, reconcile);
    }).then(() => reply({ ok: true }), e => reply({ error: e.message === 'recovery' ? 'recovery' : 'restore' }));
    return true;
  });
}
