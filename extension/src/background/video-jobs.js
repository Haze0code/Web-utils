import { runJob } from '../modules/videos/jobs.js';

const HISTORY = 'videos:history';
const LIMIT = 50;
const running = (job) => job.state === 'run' || job.state === 'save';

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
  const controllers = new Map();
  const ready = chrome.storage.local.get(HISTORY).then((values) => {
    if (Array.isArray(values[HISTORY])) jobs.push(...values[HISTORY].filter((j) => j?.state === 'done').slice(0, LIMIT));
  });
  const emit = () => chrome.runtime.sendMessage({ type: 'videos:changed' }).catch(() => {});
  let writing = Promise.resolve();
  function save() {
    const history = jobs.filter((j) => j.state === 'done' && !j.private).sort((a, b) => b.finished - a.finished);
    for (const old of history.slice(LIMIT)) jobs.splice(jobs.indexOf(old), 1);
    writing = writing.catch(() => {}).then(() => chrome.storage.local.set({ [HISTORY]: history.slice(0, LIMIT) }));
    return writing;
  }

  async function start(options, isPrivate) {
    const { item, label } = options;
    const job = {
      id: crypto.randomUUID(), title: item.title || 'Video', label, native: item.engine === 'yt-dlp',
      state: 'run', done: 0, total: 0, bytes: 0, t0: Date.now(), private: isPrivate
    };
    jobs.unshift(job);
    const ctrl = new AbortController();
    controllers.set(job.id, ctrl);
    emit();
    // Stream assembly can go more than 30 seconds between Chrome API calls.
    const heartbeat = setInterval(() => chrome.runtime.getPlatformInfo(), 20000);
    try {
      await runJob(job, options, ctrl.signal, emit, (payload) => prepareMedia(watch, payload));
      job.state = 'done';
      job.finished = Date.now();
      for (const key of ['note', 'label', 'bytes', 'done', 'total', 'time']) delete job[key];
      jobs.splice(jobs.indexOf(job), 1);
      jobs.unshift(job);
      if (!isPrivate) await save().catch(() => {
        job.warn = 'File saved. Local history is unavailable.';
      });
    } catch (error) {
      job.state = ctrl.signal.aborted ? 'stopped' : 'error';
      job.error = error.name === 'QuotaExceededError' ? 'Not enough disk space.' : error.message;
    } finally {
      clearInterval(heartbeat);
      controllers.delete(job.id);
      emit();
    }
  }

  async function handle(message, sender) {
    await ready;
    const isPrivate = !!(sender.tab?.incognito || message.incognito);
    const visible = (j) => !!j.private === isPrivate;
    if (message.type === 'videos:list') return { jobs: jobs.filter(visible) };
    if (message.type === 'videos:start') {
      const options = message.options;
      if (!/^https?:\/\//i.test(options?.item?.url) || options.item.locked || options.item.live) {
        throw new Error('Video source unavailable.');
      }
      start(options, isPrivate);
      return { id: jobs[0].id };
    }
    const job = jobs.find((j) => j.id === message.id && visible(j));
    if (message.type === 'videos:stop' && job?.state === 'run') controllers.get(job.id)?.abort();
    if (message.type === 'videos:forget' || message.type === 'videos:clear') {
      for (const entry of [...jobs]) {
        const selected = message.type === 'videos:clear' ? entry.state === 'done' : entry === job;
        if (visible(entry) && !running(entry) && selected) {
          jobs.splice(jobs.indexOf(entry), 1);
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
}
