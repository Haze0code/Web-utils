import { saveFile } from '../../core/downloads.js';
import { reconnect } from './recovery.js';
// Download execution in the background service worker.
import { clean } from '../../core/images.js';
import { Unsupported } from './lib/demux.js';
import { memorySink } from './lib/mp4.js';
import { cleanDisk, diskSink, streamToMp4, streamToRaw } from './lib/job.js';
import { pickTracks } from './lib/find.js';
import { makeNet } from './net.js';
import { downloadWithYtDlp } from './native.js';

let swept;

async function openSink(name) {
  // Clean up interrupted downloads before the first transfer.
  // Keep recent files in case another window still needs them.
  swept ||= cleanDisk((n) => Date.now() - +n.slice(1).split('-')[0] < 6 * 3600e3);
  await swept;
  try { return await diskSink(name); } catch { return memorySink(); }
}
/** Wait for completion, including files that finished before listener registration. */
function settled(id, signal, progress) {
  return new Promise((resolve, reject) => {
    let timer, finished = false;
    const finish = (error, file) => {
      if (finished) return;
      finished = true;
      clearInterval(timer);
      chrome.downloads.onChanged.removeListener(changed);
      chrome.downloads.onErased.removeListener(erased);
      signal?.removeEventListener('abort', abort);
      if (error) reject(error); else resolve(file);
    };
    const check = () => chrome.downloads.search({ id }).then(([file]) => {
      if (finished) return;
      if (file?.state === 'complete') finish(null, file);
      else if (file?.state === 'in_progress') progress?.(file);
      else finish(Object.assign(new Error(file?.error || 'Chrome could not save the file.'), { code: file?.error }));
    }, finish);
    const changed = (event) => { if (event.id === id && event.state) check(); };
    const erased = (key) => { if (key === id) finish(new Error('Download removed.')); };
    const abort = () => {
      chrome.downloads.cancel(id).catch(() => {});
      finish(signal.reason);
    };
    if (signal?.aborted) return abort();
    signal?.addEventListener('abort', abort, { once: true });
    chrome.downloads.onChanged.addListener(changed);
    chrome.downloads.onErased.addListener(erased);
    if (progress) timer = setInterval(check, 750);
    check();
  });
}

const basename = (file) => file.filename?.split(/[\\/]/).pop();

const fileName = (title, ext) => (clean(title, 120) || 'video') + '.' + ext;
const subtitleExt = (url) => /\.(vtt|srt|ass|ssa|ttml|dfxp|smi|sbv)$/i.exec(new URL(url).pathname)?.[1].toLowerCase() || 'vtt';

export function downloadSubtitle(track, title, group) {
  const language = (track.lang || '').replace(/[^\w-]/g, '').slice(0, 30);
  const base = clean(title || 'Subtitles', 120) || 'Subtitles';
  return saveFile({
    url: track.url,
    filename: [base, language, subtitleExt(track.url)].filter(Boolean).join('.'),
    conflictAction: 'uniquify'
  }, group);
}

export async function saveSubtitles(job, subtitles) {
  if (!subtitles.length) return;
  const title = job.filename?.replace(/\.[^.]+$/, '') || job.title;
  const results = await Promise.allSettled(subtitles.map(async (track) => {
    const id = await downloadSubtitle(track, title, 'video');
    return basename(await settled(id));
  }));
  job.subtitleFiles = results.filter((r) => r.status === 'fulfilled' && r.value).map((r) => r.value);
  job.subtitleCount = job.subtitleFiles.length;
  if (job.subtitleCount < subtitles.length) {
    job.missingSubtitles = subtitles.length - job.subtitleCount;
    return results.flatMap((r, i) => r.status === 'fulfilled' && r.value ? [] : [subtitles[i]]);
  }
  return [];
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

export async function runJob(j, { item, quality, lang, mode, tabId, subtitles = [], recovered, missingSubs }, signal, emit, media, control) {
  let shown = 0;
  const onProgress = (p) => {
    Object.assign(j, p);
    if (!Object.hasOwn(p, 'note')) j.note = '';
    if (Date.now() - shown > 300) { shown = Date.now(); emit(); }
  };
  if (item.engine === 'yt-dlp') {
    const result = await downloadWithYtDlp({
      url: item.url, tabId, incognito: j.private, maxHeight: item.maxHeight, container: item.container,
      subtitleLanguages: item.subtitleLanguages, useYouTubeSession: item.useYouTubeSession,
      signal, onProgress, onControl: control.nativeControl
    });
    j.filename = result.filename;
    j.size = Number(result.size) || 0;
    j.videoCount = result.videoCount;
    j.heights = result.heights || [];
    j.subtitleFiles = result.subtitleFiles || [];
    j.subtitleCount = result.subtitleCount;
    if (item.subtitleLanguages?.length > (j.subtitleCount || 0)) j.missingSubtitles = item.subtitleLanguages.length - (j.subtitleCount || 0);
    return;
  }

  const net = makeNet({ tabId, frameId: item.frameId, signal, tries: 0 });
  // Pause at chunk boundaries, keeping the open sink.
  const feedOptions = { tries: 1, checkpoint: control.checkpoint };
  const fetcher = async (url, range) => {
    await control.checkpoint();
    return net.get(url, range);
  };
  let sink, blob, handle, ext, missing = 0;
  const tmp = () => 'w' + Date.now() + '-' + j.id;
  j.audio = mode === 'audio' || !!item.soundOnly || /^audio\//.test(item.mime);
  let height = 0;
  try {
    if (item.kind === 'file') {
      ext = extOf(item);
      if (!item.direct) {
        sink = await openSink(tmp());
        await streamToRaw({ segments: [{ url: item.url, whole: true, start: 0, dur: item.duration || 1 }], fetcher, sink, signal, feedOptions, onProgress });
      }
    } else {
      const tracks = await pickTracks(item, quality, lang, net);
      const wanted = j.audio && tracks[1] ? [tracks[1]] : tracks;
      ext = j.audio ? 'm4a' : 'mp4';
      sink = await openSink(tmp());
      try {
        const assembled = await streamToMp4({ tracks: wanted, audioOnly: j.audio, fetcher, sink, signal, feedOptions, onProgress, title: j.title });
        height = assembled.tracks.find((track) => track.kind === 'video')?.height;
        missing = assembled.missing;
      } catch (e) {
        if (!(e instanceof Unsupported)) throw e;
        if (j.audio || tracks.length > 1) throw new Error('This tool cannot combine the tracks in this stream.');
        await sink.discard();
        sink = await openSink(tmp());
        ext = /webm/.test(quality.mime || '') ? 'webm' : 'ts';
        j.warn = 'Uncommon format saved as received. Open it with VLC.';
        ({ missing } = await streamToRaw({ segments: tracks[0].segments, fetcher, sink, signal, feedOptions, onProgress }));
      }
    }
    await control.checkpoint();
    j.pausable = false;
    if (sink) {
      await sink.close();
      blob = await sink.blob(ext === 'm4a' ? 'audio/mp4' : ext === 'mp4' ? 'video/mp4' : 'application/octet-stream');
      handle = await media({ blob, measure: !height && !j.audio });
      height ||= handle.height;
    }
    if (missing) j.missingSegments = missing;
    if (missing) j.warn = missing + ' missing segment(s) in the file.';
    signal.throwIfAborted();
    j.downloadId = recovered != null ? await reconnect(recovered, signal) : await saveFile({
      url: handle?.url || item.url, filename: fileName(j.title, ext), conflictAction: 'uniquify'
    });
    j.pausable = !handle;
    j.note = handle ? 'Saving with Chrome…' : 'Downloading with Chrome…';
    if (!blob) await control.track();
    emit();
    const file = await settled(j.downloadId, signal, handle ? null : (file) => {
      onProgress({
        bytes: file.bytesReceived, done: file.bytesReceived, total: Math.max(0, file.totalBytes),
        note: file.totalBytes > 0 ? '' : 'Downloading with Chrome…'
      });
    });
    j.pausable = false;
    j.filename = basename(file);
    j.size = file.fileSize > 0 ? file.fileSize : blob?.size || file.bytesReceived || 0;
    j.state = 'save';
    emit();
    if (!blob && !j.audio) {
      height = item.measuredHeight || (recovered == null && (await media({ url: item.url, measure: true }).catch(() => null))?.height);
    }
    j.heights = height ? [height] : [];
    if (missingSubs) j.missingSubtitles = true;
    control.failedTracks = await saveSubtitles(j, subtitles);
  } finally {
    handle?.release();
    if (sink) await sink.discard().catch(() => {});
  }
}
