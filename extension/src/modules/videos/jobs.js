// Downloads in progress: they live with the panel, not with the screen. You can change tools in the meantime.
import { clean } from '../../core/images.js';
import { Unsupported } from './lib/demux.js';
import { memorySink } from './lib/mp4.js';
import { cleanDisk, diskSink, streamToMp4, streamToRaw } from './lib/job.js';
import { pickTracks } from './lib/find.js';
import { makeNet } from './net.js';

export const jobs = [];
const listeners = new Set();
export const onJobs = (f) => { listeners.add(f); return () => listeners.delete(f); };
const emit = () => listeners.forEach((f) => f());
export const activeJobs = () => jobs.filter((j) => j.state === 'run' || j.state === 'save').length;
let seq = 0, swept = null;

async function openSink(name) {
  // Leftovers of an interrupted session: deleted once, before the first download.
  // The most recent ones are kept: they may be in use by a panel open in another window.
  swept ||= cleanDisk((n) => Date.now() - +n.slice(1).split('-')[0] < 6 * 3600e3);
  await swept;
  try { return await diskSink(name); } catch { return memorySink(); }
}
/** Waits for Chrome to finish saving: the temporary file must exist until then. */
const settled = (id) => new Promise((ok) => {
  if (id == null || !chrome.downloads.onChanged) return setTimeout(() => ok('complete'), 60000);
  const f = (d) => { if (d.id !== id || !d.state || d.state.current === 'in_progress') return; chrome.downloads.onChanged.removeListener(f); ok(d.state.current); };
  chrome.downloads.onChanged.addListener(f);
  chrome.downloads.search({ id }).then(([d]) => { if (d && d.state !== 'in_progress') f({ id, state: { current: d.state } }); }).catch(() => {});
});

const fileName = (title, ext) => 'web-utils/videos/' + (clean(title, 120) || 'video') + '.' + ext;
const EXT = { 'video/webm': 'webm', 'video/quicktime': 'mov', 'video/ogg': 'ogv', 'audio/mpeg': 'mp3', 'audio/mp4': 'm4a', 'video/mp2t': 'ts' };
export const extOf = (item) => EXT[(item.mime || '').split(';')[0]] || (/\.(mp4|m4v|webm|mov|ogv)$/i.exec(new URL(item.url).pathname) || [])[1]?.toLowerCase() || 'mp4';

/** mode: 'video' or 'audio'. quality, lang: choices made on screen (streams only). */
export function startJob({ item, quality = null, lang = '', mode = 'video', label = '', tabId }) {
  const ctrl = new AbortController();
  const j = { id: ++seq, title: item.title || 'Video', label, item, tabId, state: 'run', done: 0, total: 0, bytes: 0, t0: Date.now(), note: '', error: '', stop: () => ctrl.abort() };
  jobs.unshift(j);
  emit();
  let shown = 0;
  const onProgress = (p) => { Object.assign(j, p); j.note = ''; if (Date.now() - shown > 300) { shown = Date.now(); emit(); } };
  (async () => {
    let sink = null;
    try {
      const net = makeNet({ tabId, frameId: item.frameId, signal: ctrl.signal, onWait: (ms) => { j.note = `The site asks to slow down: pausing ${Math.round(ms / 1000)} s`; emit(); } });
      const fetcher = (u, r) => net.get(u, r);
      let blob, ext, missing = 0;
      const tmp = () => 'w' + Date.now() + '-' + j.id;
      if (item.kind === 'file') {
        ext = extOf(item);
        if (item.direct) {
          // Ordinary file: Chrome takes care of it, with its own bar and resume.
          await chrome.downloads.download({ url: item.url, filename: fileName(j.title, ext), conflictAction: 'uniquify' });
          j.state = 'done'; j.handed = true; emit();
          return;
        }
        sink = await openSink(tmp());
        await streamToRaw({ segments: [{ url: item.url, whole: true, start: 0, dur: item.duration || 1 }], fetcher, sink, signal: ctrl.signal, onProgress });
      } else {
        const tracks = await pickTracks(item, quality, lang, net);
        const sound = mode === 'audio' || item.soundOnly;
        const wanted = sound && tracks[1] ? [tracks[1]] : tracks;
        ext = sound ? 'm4a' : 'mp4';
        sink = await openSink(tmp());
        try { ({ missing } = await streamToMp4({ tracks: wanted, audioOnly: sound, fetcher, sink, signal: ctrl.signal, onProgress, title: j.title })); } catch (e) {
          if (!(e instanceof Unsupported)) throw e;
          if (sound || tracks.length > 1) throw new Error('This stream uses a format the tool cannot assemble.');
          // Rare format: the segments are joined as is. VLC can read the result.
          await sink.discard();
          sink = await openSink(tmp());
          ext = /webm/.test(quality.mime || '') ? 'webm' : 'ts';
          j.warn = 'Rare format, kept as is: open it with VLC.';
          ({ missing } = await streamToRaw({ segments: tracks[0].segments, fetcher, sink, signal: ctrl.signal, onProgress }));
        }
      }
      await sink.close();
      j.state = 'save';
      emit();
      blob = await sink.blob(ext === 'm4a' ? 'audio/mp4' : ext === 'mp4' ? 'video/mp4' : 'application/octet-stream');
      if (missing) j.warn = `${missing} missing segment(s): there is a small gap.`;
      const url = URL.createObjectURL(blob);
      const end = await settled(await chrome.downloads.download({ url, filename: fileName(j.title, ext), conflictAction: 'uniquify' }));
      URL.revokeObjectURL(url);
      if (end === 'interrupted') throw new Error('Chrome could not save the file (cancelled, or disk full).');
      j.size = blob.size;
      j.state = 'done';
    } catch (e) {
      j.state = e.name === 'AbortError' || ctrl.signal.aborted ? 'stopped' : 'error';
      j.error = e.name === 'QuotaExceededError' ? 'Not enough disk space left.' : e.message;
    } finally { if (sink) await sink.discard().catch(() => {}); emit(); }
  })();
  return j;
}
export function forget(j) { const i = jobs.indexOf(j); if (i >= 0) jobs.splice(i, 1); emit(); }
