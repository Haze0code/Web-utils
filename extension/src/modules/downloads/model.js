import { category, extensionOf } from '../../core/downloads.js';

export const active = (row) => ['queued', 'run', 'save', 'paused', 'retry'].includes(row.state);
export const baseName = (path) => path?.split(/[\\/]/).pop() || '';
const safeHost = (url) => {
  try { return /^https?:\/\//i.test(url) ? new URL(url).hostname : ''; }
  catch { return ''; }
};

export function fileRow(file, owner, incognito) {
  if (!owner || file.byExtensionId !== owner || !!file.incognito !== incognito) return null;
  const name = baseName(file.filename);
  const state = file.state === 'complete' ? 'done' : file.state === 'interrupted'
    ? file.error === 'USER_CANCELED' ? 'stopped' : 'error' : file.paused ? 'paused' : 'run';
  return {
    key: 'file-' + file.id, downloadId: file.id, name, state, site: safeHost(file.url),
    date: Date.parse(file.endTime || file.startTime) || 0,
    received: Math.max(0, file.bytesReceived || 0),
    size: Math.max(0, file.fileSize > 0 ? file.fileSize : file.totalBytes > 0
      ? file.totalBytes : state === 'done' ? file.bytesReceived || 0 : 0),
    canResume: !!file.canResume, pausable: state === 'run', exists: file.exists !== false,
    error: file.error || '', kind: category(name), ext: extensionOf(name)
  };
}

function jobRow(job, file) {
  const name = job.filename || file?.name || job.title || '';
  const state = job.state === 'retrying' ? 'retry' : job.state;
  const received = file?.received || job.bytes || 0;
  const size = job.size || file?.size || job.expectedSize || 0;
  const fraction = size > 0 ? received / size : job.total > 0 ? job.done / job.total : null;
  return {
    key: 'job-' + job.id, jobId: job.id, downloadId: job.downloadId, state, name, size, received,
    title: job.title, site: job.site || file?.site || '', kind: job.audio ? 'audio' : 'video',
    date: job.finished || job.created || job.t0 || file?.date || 0, ext: extensionOf(name),
    subtitleFiles: job.subtitleFiles, heights: job.heights, native: job.native, restart: job.restart,
    error: job.error, warn: job.warn, exists: file?.exists !== false, position: job.position,
    pausable: job.canPause || job.pausable, fraction, rate: job.speed || 0
  };
}

export function mergeRows(files, jobs) {
  const remaining = new Map(files.map((file) => [file.downloadId, file]));
  const rows = jobs.map((job) => {
    const row = jobRow(job, remaining.get(job.downloadId));
    remaining.delete(job.downloadId);
    return row;
  });
  rows.push(...remaining.values());
  const seen = new Map();
  for (const row of rows) {
    if (row.state !== 'done' || !row.name || !row.size || !row.exists) continue;
    const group = row.name.toLowerCase().replace(/ \(\d+\)(?=\.[^.]+$)/, '') + '|' + row.size;
    const other = seen.get(group);
    if (other) other.duplicate = row.duplicate = true;
    seen.set(group, row);
  }
  return rows.sort((a, b) => Number(active(b)) - Number(active(a)) ||
    (a.position || 0) - (b.position || 0) || b.date - a.date);
}

export function filterRows(rows, { query = '', kind, state, since, min, format, site }) {
  const tokens = query.trim().toLowerCase().split(/\s+/);
  return rows.filter((row) => {
    if (kind && row.kind !== kind || since && row.date < since || min && row.size < min ||
        format && row.ext !== format || site && row.site !== site) return false;
    if (state === 'active' ? !active(row) : state === 'duplicate' ? !row.duplicate :
        state === 'failed' ? !['error', 'stopped'].includes(row.state) : state && row.state !== state) return false;
    const text = [row.name, row.title, row.site, row.ext, ...(row.subtitleFiles || [])].join(' ').toLowerCase();
    return tokens.every((word) => text.includes(word));
  });
}

export function snapshot(rows, previous = new Map(), now = Date.now()) {
  const samples = new Map();
  let count = 0, bytes = 0, rate = 0, received = 0, total = 0, unknown = 0, running = 0;
  for (const row of rows) {
    if (row.state === 'done') {
      count++;
      bytes += row.size;
    }
    if (!active(row)) continue;
    running++;
    if (row.size) {
      total += row.size;
      received += Math.min(row.size, row.received);
    } else unknown++;
    if (row.state !== 'run') continue;
    const prev = previous.get(row.key);
    const dt = prev ? (now - prev.at) / 1000 : 0;
    const measured = dt > 0 && row.received >= prev.bytes ? (row.received - prev.bytes) / dt : 0;
    const speed = row.rate || (prev && dt < 0.5 ? prev.speed : measured);
    samples.set(row.key, prev && dt < 0.5 ? prev : { at: now, bytes: row.received, speed });
    rate += speed;
  }
  return { samples, count, bytes, running, unknown, total, received, rate,
    seconds: rate && !unknown && total > received && rows.every((r) => !active(r) || r.state === 'run')
      ? Math.ceil((total - received) / rate) : null };
}

export const MAX_HASH = 128 * 1024 ** 2;
export async function checksum(file) {
  if (file.size > MAX_HASH) throw new RangeError('128 MiB');
  const hash = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
  return [...new Uint8Array(hash)].map((n) => n.toString(16).padStart(2, '0')).join('');
}
