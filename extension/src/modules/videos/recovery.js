// Chrome owns the file and any credentials needed to resume it. Persist only
// the download ID and display metadata, never the source or subtitle URLs.
export const PENDING = 'videos:pending-files';

export function recoveryStore(api) {
  const transfers = new Map();
  let writes = Promise.resolve();
  function persist() {
    const snapshot = [...transfers.values()];
    writes = writes.catch(() => {}).then(() => api.storage.local.set({ [PENDING]: snapshot }));
    return writes;
  }

  return {
    async restore(saved, history) {
      if (!Array.isArray(saved) || !saved.length) return [];
      const result = [];
      const seen = new Set(history.map((j) => j.downloadId));
      for (const entry of saved) {
        const id = entry?.downloadId;
        if (!Number.isInteger(id) || id < 0 || seen.has(id)) continue;
        const [file] = await api.downloads.search({ id }).catch(() => []);
        if (!file || file.byExtensionId !== api.runtime.id || file.incognito ||
            !/^https?:\/\//i.test(file.url)) continue;
        seen.add(id);
        // Chrome may mark an interrupted transfer USER_CANCELED at shutdown.
        // Never restart a cancellation without another explicit click.
        const restart = file.state === 'interrupted' && (!file.canResume || file.error === 'USER_CANCELED');
        const job = {
          id: crypto.randomUUID(), downloadId: id, title: file.filename?.split(/[\\/]/).pop() || 'Video',
          native: false, private: false, attempt: 0, state: restart ? 'stopped' : file.paused ? 'paused' : 'queued'
        };
        if (/^[a-f0-9]{64}$/.test(entry.key)) job.transferKey = entry.key;
        const options = { item: { url: file.url, kind: 'file', direct: true, measuredHeight: entry.height },
          recovered: id, missingSubs: !!entry.subs };
        if (restart) {
          delete options.recovered;
          job.restart = true;
        }
        transfers.set(job.id, { downloadId: id, height: entry.height, subs: !!entry.subs, key: job.transferKey || '' });
        result.push({ job, options });
      }
      await persist().catch(() => {});
      return result;
    },
    track(job, options) {
      if (job.private || options.item.kind !== 'file' || !options.item.direct || !Number.isInteger(job.downloadId)) return;
      transfers.set(job.id, { downloadId: job.downloadId, height: options.item.measuredHeight || 0,
        key: job.transferKey || '', subs: !!(options.subtitles?.length || options.missingSubs) });
      return persist();
    },
    forget(job) {
      if (transfers.delete(job.id)) return persist().catch(() => {});
    }
  };
}

export async function reconnect(id, signal) {
  const [file] = await chrome.downloads.search({ id });
  signal.throwIfAborted();
  if (!file || file.byExtensionId !== chrome.runtime.id || file.incognito ||
      (file.state === 'interrupted' && (!file.canResume || file.error === 'USER_CANCELED'))) {
    throw new Error('Cannot resume. Reopen the source page to start a new download.');
  }
  if (file.paused || file.state === 'interrupted') await chrome.downloads.resume(id);
  return file.id;
}
