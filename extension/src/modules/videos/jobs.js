// Downloads in progress: they live with the panel, not with the screen. You can change tools in the meantime.
import { clean } from '../../core/images.js';
import { Unsupported } from './lib/demux.js';
import { memorySink } from './lib/mp4.js';
import { cleanDisk, diskSink, streamToMp4, streamToRaw } from './lib/job.js';
import { pickTracks } from './lib/find.js';
import { makeNet } from './net.js';
import { downloadWithYtDlp } from './native.js';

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

const fileName = (title, ext) => (clean(title, 120) || 'video') + '.' + ext;
const subtitleExt = (url) => /\.(vtt|srt|ass|ssa|ttml|dfxp|smi|sbv)$/i.exec(new URL(url).pathname)?.[1].toLowerCase() || 'vtt';

export function downloadSubtitle(track, title) {
  const language = (track.lang || '').replace(/[^\w-]/g, '').slice(0, 30);
  const base = clean(title || 'Subtitles', 120) || 'Subtitles';
  return chrome.downloads.download({
    url: track.url,
    filename: [base, language, subtitleExt(track.url)].filter(Boolean).join('.'),
    conflictAction: 'uniquify'
  });
}

async function saveSubtitles(job, subtitles) {
  if (!subtitles.length) return;
  const [file] = await chrome.downloads.search({ id: job.downloadId }).catch(() => []);
  const title = file?.filename?.split(/[\\/]/).pop().replace(/\.[^.]+$/, '') || job.title;
  const results = await Promise.allSettled(subtitles.map(async (track) => {
    const id = await downloadSubtitle(track, title);
    return settled(id);
  }));
  job.subtitleCount = results.filter((result) => result.status === 'fulfilled' && result.value === 'complete').length;
  if (job.subtitleCount < subtitles.length) {
    job.warn = [job.warn, 'Some subtitles could not be saved.'].filter(Boolean).join(' ');
  }
}
const EXT = {
  'video/mp4': 'mp4', 'video/webm': 'webm', 'video/quicktime': 'mov',
  'video/ogg': 'ogv', 'video/x-matroska': 'mkv', 'video/x-msvideo': 'avi',
  'video/x-flv': 'flv', 'video/x-ms-wmv': 'wmv', 'video/mpeg': 'mpg',
  'video/mp2t': 'ts', 'video/3gpp': '3gp', 'audio/mpeg': 'mp3', 'audio/mp4': 'm4a'
};
export const extOf = (item) =>
  EXT[(item.mime || '').split(';', 1)[0].trim().toLowerCase()] ||
  /\.(mp4|m4v|webm|mov|ogv|mkv|avi|flv|wmv|mpg|mpeg|3gp|ts)$/i.exec(new URL(item.url).pathname)?.[1].toLowerCase() ||
  'mp4';

/** Mode is 'video' or 'audio'. Quality and language apply to streams. */
export function startJob({ item, quality = null, lang = '', mode = 'video', label = '', tabId, subtitles = [] }) {
  const ctrl = new AbortController();
  const j = { id: ++seq, title: item.title || 'Video', label, item, tabId, state: 'run', done: 0, total: 0, bytes: 0, t0: Date.now(), note: '', error: '', stop: () => ctrl.abort() };
  jobs.unshift(j);
  emit();
  let shown = 0;
  const onProgress = (p) => { Object.assign(j, p); if (!Object.hasOwn(p, 'note')) j.note = ''; if (Date.now() - shown > 300) { shown = Date.now(); emit(); } };
  (async () => {
    let sink = null;
    try {
      if (item.engine === 'yt-dlp') {
        const result = await downloadWithYtDlp({
          url: item.url,
          tabId,
          maxHeight: item.maxHeight,
          subtitleLanguages: item.subtitleLanguages,
          useYouTubeSession: item.useYouTubeSession,
          signal: ctrl.signal,
          onProgress: (p) => {
            Object.assign(j, p);
            if (Date.now() - shown > 250) { shown = Date.now(); emit(); }
          }
        });
        j.state = 'done';
        j.native = true;
        j.filename = result.filename || 'downloaded file';
        j.size = Number(result.size) || 0;
        j.videoCount = result.videoCount;
        j.subtitleCount = result.subtitleCount;
        if (item.subtitleLanguages?.length && !j.subtitleCount) j.warn = 'None of the selected subtitles could be saved.';
        emit();
        return;
      }
      const net = makeNet({ tabId, frameId: item.frameId, signal: ctrl.signal, onWait: (ms) => { j.note = `Le site demande de ralentir : pause de ${Math.round(ms / 1000)} s`; emit(); } });
      const fetcher = (u, r) => net.get(u, r);
      let blob, ext, missing = 0;
      const tmp = () => 'w' + Date.now() + '-' + j.id;
      if (item.kind === 'file') {
        ext = extOf(item);
        if (item.direct) {
          // Chrome handles direct files, including progress and resuming.
          j.downloadId = await chrome.downloads.download({
            url: item.url, filename: fileName(j.title, ext), conflictAction: 'uniquify'
          });
          if (subtitles.length) {
            j.state = 'save';
            emit();
            if (await settled(j.downloadId) !== 'complete') throw new Error('Chrome could not save the video.');
            await saveSubtitles(j, subtitles);
            j.size = item.size;
          } else {
            j.handed = true;
          }
          j.state = 'done';
          emit();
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
      let end;
      try {
        j.downloadId = await chrome.downloads.download({
          url, filename: fileName(j.title, ext), conflictAction: 'uniquify'
        });
        end = await settled(j.downloadId);
      } finally {
        URL.revokeObjectURL(url);
      }
      if (end === 'interrupted') throw new Error('Chrome could not save the file (canceled or disk full).');
      j.size = blob.size;
      await saveSubtitles(j, subtitles);
      j.state = 'done';
    } catch (e) {
      j.state = e.name === 'AbortError' || ctrl.signal.aborted ? 'stopped' : 'error';
      j.error = e.name === 'QuotaExceededError' ? 'Not enough disk space left.' : e.message;
    } finally { if (sink) await sink.discard().catch(() => {}); emit(); }
  })();
  return j;
}
export function forget(j) { const i = jobs.indexOf(j); if (i >= 0) jobs.splice(i, 1); emit(); }
