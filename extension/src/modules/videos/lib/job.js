// Téléchargement d'un flux : lit les morceaux dans l'ordre (plusieurs d'avance), les découpe et écrit un seul fichier.
import { Unsupported, readerFor } from './demux.js';
import { Mp4Writer } from './mp4.js';

export const CHUNK = 4 * 1024 * 1024;
export const LOCKED = 'Vidéo protégée par un verrou numérique (DRM) ou chiffrée : elle ne peut pas être téléchargée.';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const aborted = () => Object.assign(new Error('Arrêté'), { name: 'AbortError' });

/** Morceaux d'une piste, dans l'ordre, avec quelques lectures d'avance. fetcher(url, [début, fin] | null) -> { bytes, total }. */
export class Feed {
  constructor(segments, fetcher, { ahead = 4, tries = 3, wait = 800, signal = null } = {}) {
    Object.assign(this, { list: [...segments], fetcher, ahead, tries, wait, signal, at: 0, ready: new Map(), missing: 0 });
    this.whole = segments.length === 1 && segments[0].whole ? segments[0] : null;
  }
  async open() {
    if (!this.whole) return;
    const s = this.whole, r = await this.read(s.url, [0, CHUNK - 1]);
    const got = r.bytes.length, total = r.total || got;
    // Le serveur a tout envoyé d'un coup, ou limite la taille des tranches : on suit son pas.
    const step = got >= total ? total : Math.min(got, CHUNK);
    this.list = [];
    for (let o = 0; step && o < total; o += step) this.list.push({ ...s, range: [o, Math.min(total, o + step) - 1], start: s.start + (s.dur * o) / total, dur: (s.dur * Math.min(step, total - o)) / total });
    if (this.list.length) this.ready.set(0, Promise.resolve(r.bytes));
  }
  async read(url, range) {
    for (let i = 1; ; i++) {
      if (this.signal && this.signal.aborted) throw aborted();
      try { return await this.fetcher(url, range); } catch (e) {
        if (e.name === 'AbortError' || i >= this.tries) throw e;
        await sleep(this.wait * i);
      }
    }
  }
  get done() { return this.at >= this.list.length; }
  get time() { return this.done ? Infinity : this.list[this.at].start; }
  fill() {
    for (let i = this.at; i < Math.min(this.list.length, this.at + this.ahead); i++) if (!this.ready.has(i)) {
      const p = this.read(this.list[i].url, this.list[i].range).then((r) => r.bytes);
      p.catch(() => {}); // l'erreur est traitée quand vient le tour de ce morceau
      this.ready.set(i, p);
    }
  }
  async next() {
    this.fill();
    const i = this.at, seg = this.list[i];
    let bytes = null;
    try { bytes = await this.ready.get(i); } catch (e) {
      // Un morceau absent laisse un petit trou ; s'il en manque trop, la vidéo n'aurait plus de sens.
      if (e.name === 'AbortError' || i === 0 || this.whole || ++this.missing > Math.max(2, this.list.length * 0.02)) throw e;
    }
    this.ready.delete(i);
    this.at++;
    return { bytes, seg, last: this.done };
  }
}

/** Image et son d'un flux vers un MP4. tracks : [{ kind, segments }] (une piste peut contenir les deux). */
export async function streamToMp4({ tracks, audioOnly = false, fetcher, sink, signal = null, onProgress = () => {}, title = '', feedOptions = {} }) {
  const writer = new Mp4Writer(sink), inits = new Map(), offsets = new Map();
  let base = null, bytes = 0;
  const feeds = tracks.map((t) => ({ t, feed: new Feed(t.segments, fetcher, { signal, ...feedOptions }), reader: null, init: '', group: null, queue: [], jump: 0 }));
  await Promise.all(feeds.map((f) => f.feed.open()));
  const total = feeds.reduce((n, f) => n + f.feed.list.length, 0);
  if (!total) throw new Error('Ce flux est vide.');
  await writer.start();
  let done = 0;
  const drain = async (f, group, seg = null) => {
    const off = offsets.get(group) ?? -(f.pto || 0);
    for (const q of f.queue) {
      if (audioOnly && q.id !== 'audio') continue;
      if (q.c) { writer.config(q.id, q.c); continue; }
      // Saut d'horloge que le flux n'a pas annoncé : on recolle à la place prévue du morceau.
      if (seg && !seg.whole && base != null) { const gap = base + seg.start - (q.s.pts / f.scales[q.id] + off + f.jump); if (Math.abs(gap) > 30 + seg.dur) f.jump += gap; }
      await writer.sample(q.id, q.s, off + f.jump);
    }
    f.queue.length = 0;
  };

  while (feeds.some((f) => !f.feed.done)) {
    if (signal && signal.aborted) throw aborted();
    // La piste la plus en retard d'abord : image et son restent côte à côte dans le fichier.
    const f = feeds.reduce((a, b) => (b.feed.time < a.feed.time ? b : a));
    for (const x of feeds) x.feed.fill();
    const { bytes: chunk, seg, last } = await f.feed.next();
    done++;
    if (!chunk) { onProgress({ done, total, bytes, time: seg.start + seg.dur }); continue; }
    bytes += chunk.length;
    const opts = {
      // Deux pistes séparées : on ne garde de chacune que ce qu'elle doit fournir.
      only: audioOnly ? 'audio' : tracks.length > 1 ? f.t.kind : null, audioOnly: audioOnly || (tracks.length > 1 && f.t.kind === 'audio'),
      onConfig: (id, c) => { f.queue.push({ id, c }); }, onSample: (id, s) => { f.queue.push({ id, s }); },
    };
    try {
      const key = seg.init ? seg.init.url + '|' + (seg.init.range || '') : '';
      if (key && !inits.has(key)) inits.set(key, (await f.feed.read(seg.init.url, seg.init.range)).bytes);
      if (!f.reader) f.reader = readerFor(key ? inits.get(key) : chunk, opts);
      if (f.group !== null && f.group !== seg.group) { f.reader.flush(); await drain(f, f.group); f.reader.reset(); f.jump = 0; }
      if (key !== f.init) { f.reader.push(inits.get(key)); f.init = key; }
      f.reader.push(chunk);
      if (last) f.reader.flush(); else if (!seg.whole) f.reader.end();
    } catch (e) {
      if (e instanceof Unsupported) throw e.message === 'chiffré' ? new Error(LOCKED) : e;
      throw e;
    }
    f.group = seg.group;

    // Temps : au premier morceau de chaque séquence, on relie l'horloge du flux à celle du fichier.
    const scale = {};
    let first = Infinity;
    for (const q of f.queue) { if (q.c) (f.scales ||= {})[q.id] = q.c.scale; Object.assign(scale, f.scales); if (q.s && scale[q.id]) first = Math.min(first, q.s.pts / scale[q.id]); }
    if (first !== Infinity && !seg.whole) {
      if (base == null) base = first - seg.pto - seg.start;
      if (!offsets.has(seg.group)) offsets.set(seg.group, seg.group === 0 ? -seg.pto : base + seg.start - first);
    }
    f.pto = seg.pto;
    await drain(f, seg.group, seg);
    onProgress({ done, total, bytes, time: seg.start + seg.dur });
  }
  const r = await writer.finish({ title });
  return { ...r, missing: feeds.reduce((n, f) => n + f.feed.missing, 0) };
}

/** Morceaux collés tels quels : fichier direct, ou format que l'on ne sait pas ranger dans un MP4. */
export async function streamToRaw({ segments, fetcher, sink, signal = null, onProgress = () => {}, feedOptions = {} }) {
  const feed = new Feed(segments, fetcher, { signal, ...feedOptions });
  await feed.open();
  let bytes = 0, done = 0, init = '';
  while (!feed.done) {
    const { bytes: b, seg } = await feed.next();
    const key = seg.init ? seg.init.url + '|' + (seg.init.range || '') : '';
    if (key && key !== init) { const x = (await feed.read(seg.init.url, seg.init.range)).bytes; await sink.write(x); init = key; }
    if (b) { await sink.write(b); bytes += b.length; }
    onProgress({ done: ++done, total: feed.list.length, bytes });
  }
  return { size: bytes, missing: feed.missing };
}

/** Fichier temporaire sur le disque (espace privé de l'extension) : une vidéo de plusieurs Go ne tient pas en mémoire. */
export async function diskSink(name) {
  const dir = await (await navigator.storage.getDirectory()).getDirectoryHandle('videos', { create: true });
  const handle = await dir.getFileHandle(name, { create: true }), w = await handle.createWritable();
  let pos = 0, held = [], size = 0;
  const flush = async () => { if (!size) return; const b = new Blob(held); held = []; size = 0; await w.write({ type: 'write', position: pos, data: b }); pos += b.size; };
  return {
    async write(b) { held.push(b); size += b.length; if (size > 8e6) await flush(); },
    async patch(at, b) { await flush(); await w.write({ type: 'write', position: at, data: b }); },
    async close() { await flush(); await w.close(); },
    async blob(type) { const f = await handle.getFile(); return f.slice(0, f.size, type); },
    async discard() { await w.abort().catch(() => {}); await dir.removeEntry(name).catch(() => {}); },
  };
}
/** Efface les fichiers temporaires laissés par une session précédente. */
export async function cleanDisk(keep = () => false) {
  try { const dir = await (await navigator.storage.getDirectory()).getDirectoryHandle('videos'); for await (const n of dir.keys()) if (!keep(n)) await dir.removeEntry(n).catch(() => {}); } catch { /* rien à effacer */ }
}
