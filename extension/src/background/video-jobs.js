import { transferKey } from '../modules/videos/transfer-key.js';
import { recoveryStore, PENDING } from '../modules/videos/recovery.js';
import { panelLanguage } from '../core/language.js';
import { outcome } from '../modules/videos/status.js';
import { runJob, saveSubtitles } from '../modules/videos/jobs.js';

const HISTORY = 'videos:history';
const LIMIT = 50;
const SETTINGS = 'videos:settings';

function preferences(values = {}) {
  const within = (value, min, max) => Number.isInteger(value) && value >= min && value <= max;
  return {
    simultaneous: within(values.simultaneous, 1, 4) ? values.simultaneous : 2,
    retries: within(values.retries, 0, 3) ? values.retries : 2,
    notifications: values.notifications === true
  };
}

export function transient(error) {
  if (error.code === 'USER_CANCELED') return false;
  if (error.status) return [408, 429, 500, 502, 503, 504].includes(error.status);
  return error.name === 'TimeoutError' ||
    /failed to fetch|network (?:error|request|connection|is unreachable)|timed? out|connection (?:reset|refused|aborted)|temporary failure|http error (?:408|429|50[0234])|NETWORK_(?:FAILED|TIMEOUT|DISCONNECTED|SERVER_DOWN)/i.test(error.message);
}

async function notify(job) {
  if (job.private || !chrome.notifications) return;
  const fr = chrome.i18n && await panelLanguage(chrome).catch(() => 'en') === 'fr';
  const titles = {
    done: fr ? 'Téléchargement terminé' : 'Download complete',
    incomplete: fr ? 'Vidéo incomplète' : 'Incomplete video',
    subtitles: fr ? 'Sous-titres manquants' : 'Missing subtitles',
    warning: fr ? 'Téléchargement avec avertissement' : 'Download with warning',
    error: fr ? 'Échec du téléchargement' : 'Download failed'
  };
  chrome.notifications.create({
    type: 'basic', iconUrl: chrome.runtime.getURL('src/assets/icon-128.png'),
    title: titles[outcome(job)],
    message: (job.filename || job.title).slice(0, 150)
  }).catch(() => {});
}

// A document must own the blob URL until Chrome confirms the save.
// The panel can close at any point.
async function prepareMedia(watch, payload) {
  await watch.ensureOffscreen();
  const documents = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
  const doc = documents.find((c) => c.url === chrome.runtime.getURL('src/offscreen/offscreen.html'));
  if (!doc) throw new Error('Offscreen video document unavailable.');
  const { port1, port2 } = new MessageChannel();
  return new Promise((resolve, reject) => {
    const release = () => { port1.postMessage('release'); port1.close(); };
    const timer = setTimeout(() => {
      release();
      reject(new Error('File preparation timed out.'));
    }, 12000);
    port1.onmessage = ({ data }) => {
      clearTimeout(timer);
      if (!payload.blob) port1.close();
      resolve({ ...data, release });
    };
    doc.postMessage({ type: 'video:prepare', ...payload }, [port2]);
  });
}

export function setupVideoJobs(watch) {
  const jobs = [];
  // Source URLs and download options stay in memory, separate from visible job metadata.
  const sources = new Map();
  const retryingTracks = new Set();
  const queue = [];
  const active = new Map();
  const retries = new Map();
  let settings, heartbeat;
  const recovery = recoveryStore(chrome);
  const ready = chrome.storage.local.get([HISTORY, SETTINGS, PENDING, 'videos:queue-settings']).then(async (values) => {
    const legacy = values['videos:queue-settings'];
    settings = preferences(values[SETTINGS] ?? (legacy ? {
      simultaneous: legacy.parallel, notifications: legacy.notify, retries: legacy.retries
    } : {}));
    if (legacy && !values[SETTINGS]) await chrome.storage.local.set({ [SETTINGS]: settings });
    if (Array.isArray(values[HISTORY])) jobs.push(...values[HISTORY].filter((j) => j?.state === 'done').slice(0, LIMIT));
    const restored = await recovery.restore(values[PENDING], jobs);
    for (const { job, options } of restored) {
      jobs.unshift(job);
      sources.set(job.id, options);
      if (job.state === 'queued') queue.push(job);
    }
    if (restored.length) schedule();
  });
  const emit = () => chrome.runtime.sendMessage({ type: 'videos:changed' }).catch(() => {});
  let writing = Promise.resolve();
  function save() {
    const history = jobs.filter((j) => j.state === 'done' && !j.private).sort((a, b) => b.finished - a.finished);
    for (const old of history.slice(LIMIT)) { jobs.splice(jobs.indexOf(old), 1); sources.delete(old.id); }
    writing = writing.catch(() => {}).then(() => chrome.storage.local.set({ [HISTORY]: history.slice(0, LIMIT) }));
    return writing;
  }

  function schedule() {
    let slots = settings.simultaneous - jobs.filter((j) => ['run', 'save'].includes(j.state)).length;
    while (queue.length && slots-- > 0) {
      const job = queue.shift();
      const control = active.get(job.id);
      if (control) {
        // A paused transfer keeps its resources until its turn to resume.
        job.state = 'run';
        control.setPaused(false).catch(() => {
          if (job.state !== 'run' || !active.has(job.id)) return;
          job.state = 'paused';
          job.warn = 'Resume failed. Try again or stop this download.';
          schedule();
        });
      } else execute(job);
    }
    // Keep the worker alive between segment requests, including during a pause or retry.
    if (active.size || retries.size) {
      heartbeat ??= setInterval(() => chrome.runtime.getPlatformInfo(), 20000);
    } else {
      clearInterval(heartbeat);
      heartbeat = null;
    }
    emit();
  }

  function enqueue(job) {
    job.state = 'queued';
    queue.push(job);
    schedule();
  }

  async function execute(job) {
    const options = sources.get(job.id);
    const controller = new AbortController();
    const { signal } = controller;
    let pause, nativePause = null, pausing = false;
    const control = {
      async track() {
        try { await recovery.track(job, options); }
        catch { job.warn = 'Recovery after closing Chrome is unavailable.'; }
      },
      nativeControl(handler) {
        if (nativePause === handler) return;
        nativePause = handler;
        job.pausable = !!handler || !!pause;
        emit();
      },
      async checkpoint() {
        while (pause) await pause.promise;
        signal.throwIfAborted();
      },
      async setPaused(value) {
        if (value === !!pause || signal.aborted || pausing || (value && !job.pausable)) return;
        pausing = true;
        try {
          if (job.native) {
            const send = value ? nativePause : pause.send;
            send(value);
          } else if (job.downloadId != null) {
            if (value) await chrome.downloads.pause(job.downloadId);
            else await chrome.downloads.resume(job.downloadId);
          }
        } finally { pausing = false; }
        if (signal.aborted || job.state !== 'run') return;
        if (value) {
          pause = { ...Promise.withResolvers(), send: nativePause };
          job.state = 'paused';
          job.pausedAt = Date.now();
          schedule();
        } else {
          job.t0 += Date.now() - job.pausedAt;
          delete job.pausedAt;
          if (job.native) job.pausable = !!nativePause;
          if (job.warn?.startsWith('Resume failed')) delete job.warn;
          job.state = 'run';
          pause.resolve();
          pause = null;
        }
        emit();
      },
      stop() {
        controller.abort();
        pause?.resolve();
        pause = null;
      }
    };
    active.set(job.id, control);
    for (const key of ['error', 'warn', 'note', 'downloadId', 'pausedAt', 'missingSegments', 'missingSubtitles', 'subtitleFiles', 'subtitleCount']) delete job[key];
    Object.assign(job, {
      state: 'run', done: 0, total: 0, bytes: 0, t0: Date.now(),
      label: options.label, pausable: !job.native && !options.item.direct
    });
    try {
      await runJob(job, options, signal, emit, (payload) => prepareMedia(watch, payload), control);
      job.state = 'done';
      job.finished = Date.now();
      if (job.private || options.recovered != null || (!job.missingSegments && !control.failedTracks?.length)) sources.delete(job.id);
      else if (control.failedTracks?.length) options.failedTracks = control.failedTracks;
      for (const key of ['note', 'label', 'bytes', 'done', 'total', 'time', 'speed', 'expectedSize', 'pausable', 'attempt', 'pausedAt']) delete job[key];
      jobs.splice(jobs.indexOf(job), 1);
      if (!job.private) {
        jobs.unshift(job);
        await save().catch(() => { job.warn = 'File saved. Local history is unavailable.'; });
      }
    } catch (error) {
      job.pausable = false;
      if (signal.aborted || error.code === 'USER_CANCELED') {
        job.state = 'stopped';
      } else if (job.attempt < settings.retries && transient(error)) {
        job.state = 'retrying';
        job.attempt++;
        const delay = Math.max(2 ** (job.attempt - 1), Math.min(300, error.retryAfter || 0));
        retries.set(job.id, setTimeout(() => {
          retries.delete(job.id);
          enqueue(job);
        }, delay * 1000));
      } else {
        job.state = 'error';
        job.error = error.name === 'QuotaExceededError' ? 'Not enough disk space.' : error.message;
      }
    } finally {
      recovery.forget(job);
      const index = queue.indexOf(job);
      if (index >= 0) queue.splice(index, 1);
      // Cancel any speculative reads left by a failed stream.
      control.stop();
      active.delete(job.id);
      if (settings.notifications && ['done', 'error'].includes(job.state)) notify(job);
      schedule();
    }
  }

  let configuring = Promise.resolve();
  async function handle(message, sender) {
    await ready;
    const isPrivate = !!(sender.tab?.incognito || message.incognito);
    const visible = (j) => !!j.private === isPrivate;
    if (message.type === 'videos:list') {
      const waiting = queue.filter(visible);
      return {
        settings,
        jobs: jobs.filter(visible).map((j) => j.state === 'queued'
          ? { ...j, position: waiting.indexOf(j) + 1 } : {
            ...j, canRedownload: !!j.missingSegments && sources.has(j.id),
            canRetryTracks: !!sources.get(j.id)?.failedTracks?.length && !retryingTracks.has(j.id)
          })
      };
    }
    if (message.type === 'videos:configure') {
      const update = configuring.then(async () => {
        const next = preferences({ ...settings, ...message.settings });
        await chrome.storage.local.set({ [SETTINGS]: next });
        settings = next;
        schedule();
        return { settings };
      });
      configuring = update.catch(() => {});
      return update;
    }
    if (message.type === 'videos:start') {
      const options = message.options;
      const item = options?.item;
      if (!/^https?:\/\//i.test(item?.url) || item.locked || item.live) {
        throw new Error('Video source unavailable.');
      }
      const key = message.checkDuplicate ? await transferKey(options) : null;
      if (key) {
        const same = jobs.filter((job) => visible(job) && job.transferKey === key);
        if (same.some((job) => !['done', 'error', 'stopped'].includes(job.state))) return { duplicate: 'active' };
        if (!message.force && same.some((job) => job.state === 'done' && outcome(job) !== 'incomplete')) return { duplicate: 'done' };
      }
      const job = {
        ...(key && { transferKey: key }),
        site: new URL(item.url).hostname, created: Date.now(),
        id: crypto.randomUUID(), title: item.title || 'Video', label: options.label,
        native: item.engine === 'yt-dlp', private: isPrivate, attempt: 0
      };
      jobs.unshift(job);
      sources.set(job.id, options);
      enqueue(job);
      return { id: job.id };
    }
    const job = jobs.find((j) => j.id === message.id && visible(j));
    if (job?.state === 'done' && message.type === 'videos:redownload') {
      const options = sources.get(job.id);
      if (!options || !job.missingSegments) throw new Error('Reopen the source page.');
      return handle({ type: 'videos:start', incognito: isPrivate, options: { ...options, failedTracks: undefined }, checkDuplicate: true, force: true }, sender);
    }
    if (job?.state === 'done' && message.type === 'videos:tracks') {
      const source = sources.get(job.id);
      if (!source?.failedTracks?.length || retryingTracks.has(job.id)) throw new Error('Reopen the source page.');
      retryingTracks.add(job.id);
      try {
        const result = { filename: job.filename, title: job.title };
        source.failedTracks = await saveSubtitles(result, source.failedTracks);
        job.subtitleFiles = [...(job.subtitleFiles || []), ...result.subtitleFiles];
        job.subtitleCount = job.subtitleFiles.length;
        job.missingSubtitles = source.failedTracks.length;
        if (!job.missingSubtitles && !job.missingSegments) sources.delete(job.id);
        await save();
      } finally { retryingTracks.delete(job.id); emit(); }
      return { missing: job.missingSubtitles };
    }
    if (job?.state === 'queued' && message.type === 'videos:first') {
      const index = queue.indexOf(job);
      const first = queue.findIndex((entry) => visible(entry));
      if (first >= 0 && index > first) {
        const [chosen] = queue.splice(index, 1);
        queue.splice(first, 0, chosen);
        emit();
      }
      return { ok: true };
    }
    if (job && message.type === 'videos:stop') {
      if (['paused', 'queued'].includes(job.state) && !active.has(job.id) && sources.get(job.id)?.recovered != null) {
        chrome.downloads.cancel(job.downloadId).catch(() => {});
        recovery.forget(job);
        const index = queue.indexOf(job);
        if (index >= 0) queue.splice(index, 1);
        job.state = 'stopped';
        schedule();
        return { ok: true };
      }
      if (job.state === 'queued') {
        const index = queue.indexOf(job);
        if (index >= 0) queue.splice(index, 1);
        if (active.has(job.id)) {
          active.get(job.id).stop();
          return { ok: true };
        }
      } else if (job.state === 'retrying') {
        clearTimeout(retries.get(job.id));
        retries.delete(job.id);
      } else {
        if (job.state !== 'save') active.get(job.id)?.stop();
        return { ok: true };
      }
      job.state = 'stopped';
      schedule();
    }
    if (job?.state === 'run' && message.type === 'videos:pause') await active.get(job.id)?.setPaused(true);
    if (job?.state === 'paused' && message.type === 'videos:resume') enqueue(job);
    if (message.type === 'videos:retry' && ['error', 'stopped'].includes(job?.state)) {
      if (job.state === 'stopped') delete sources.get(job.id).recovered;
      delete job.restart;
      job.attempt = 0;
      enqueue(job);
    }
    if (message.type === 'videos:forget' || message.type === 'videos:clear') {
      for (const entry of [...jobs]) {
        const selected = message.type === 'videos:clear' ? entry.state === 'done' : entry === job;
        if (visible(entry) && selected && ['done', 'error', 'stopped'].includes(entry.state)) {
          recovery.forget(entry);
          jobs.splice(jobs.indexOf(entry), 1);
          sources.delete(entry.id);
        }
      }
      if (!isPrivate) await save();
      emit();
    }
    return { ok: true };
  }

  chrome.runtime.onMessage.addListener((message, sender, reply) => {
    if (!message?.type?.startsWith('videos:') || message.type === 'videos:changed' ||
        sender.id !== chrome.runtime.id || !sender.url?.startsWith(chrome.runtime.getURL(''))) return false;
    handle(message, sender).then(reply, (error) => reply({ error: error.message }));
    return true;
  });
  return async function reloadSavedState() {
    await ready;
    await configuring;
    await writing;
    const data = await chrome.storage.local.get([SETTINGS, HISTORY, 'videos:queue-settings']);
    const legacy = data['videos:queue-settings'];
    settings = preferences(data[SETTINGS] ?? (legacy ? {
      simultaneous: legacy.parallel, notifications: legacy.notify, retries: legacy.retries
    } : {}));
    for (let i = jobs.length - 1; i >= 0; i--) {
      if (jobs[i].state === 'done' && !jobs[i].private) jobs.splice(i, 1);
    }
    const existing = new Set(jobs.map(j => j.id));
    const history = (data[HISTORY] || []).filter(j => j?.state === 'done' && !j.private && !existing.has(j.id));
    jobs.push(...history.slice(0, LIMIT));
    const retained = new Set(jobs.map(job => job.id));
    for (const id of sources.keys()) if (!retained.has(id)) sources.delete(id);
    schedule();
    emit();
  };
}
