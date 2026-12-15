// Écriture d'un fichier MP4 classique (lisible partout) à partir d'images et de sons déjà encodés.
// Les données sont écrites au fur et à mesure ; seuls les index restent en mémoire, puis sont ajoutés à la fin.
const enc = new TextEncoder();
const join = (parts) => { const n = parts.reduce((s, p) => s + p.length, 0), o = new Uint8Array(n); let i = 0; for (const p of parts) { o.set(p, i); i += p.length; } return o; };
const u8 = (...a) => Uint8Array.from(a);
const u16 = (n) => u8((n >> 8) & 255, n & 255);
const u32 = (n) => u8((n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255);
const u64 = (n) => join([u32(Math.floor(n / 2 ** 32)), u32(n >>> 0 === n ? n : n % 2 ** 32)]);
export const box = (type, ...parts) => { const b = join(parts); return join([u32(b.length + 8), enc.encode(type), b]); };
const full = (type, ver, flags, ...parts) => box(type, u32(((ver << 24) | flags) >>> 0), ...parts);
const zeros = (n) => new Uint8Array(n);
/** Tableau d'entiers 32 bits. */
const ints = (a) => { const o = new Uint8Array(a.length * 4), v = new DataView(o.buffer); a.forEach((x, i) => v.setUint32(i * 4, x >>> 0)); return o; };

// ---------- Descriptions de pistes ----------
/** sps, pps : listes d'unités NAL. */
export function avcEntry(spsList, ppsList, { width, height, sar = [1, 1] }) {
  const sps = spsList[0], set = (l) => l.flatMap((n) => [u16(n.length), n]);
  const ext = [100, 110, 122, 144].includes(sps[1]) ? u8(0xfd, 0xf8, 0xf8, 0) : zeros(0);
  const c = box('avcC', u8(1, sps[1], sps[2], sps[3], 0xff, 0xe0 | spsList.length), ...set(spsList), u8(ppsList.length), ...set(ppsList), ext);
  return box('avc1', zeros(6), u16(1), zeros(16), u16(width), u16(height), u32(0x480000), u32(0x480000), zeros(4), u16(1), zeros(32), u16(24), u16(0xffff), c, sar[0] !== sar[1] ? box('pasp', u32(sar[0]), u32(sar[1])) : zeros(0));
}
export function aacEntry({ rate, channels, config }) {
  const desc = (tag, ...p) => { const b = join(p); return join([u8(tag, 0x80, 0x80, 0x80, b.length), b]); };
  const es = desc(3, u16(1), u8(0), desc(4, u8(0x40, 0x15), zeros(3), u32(0), u32(0), desc(5, config)), desc(6, u8(2)));
  return box('mp4a', zeros(6), u16(1), zeros(8), u16(channels), u16(16), zeros(4), u32(rate << 16), full('esds', 0, 0, es));
}

// ---------- Écriture ----------
const MOVIE = 1000;
const BRANDS = ['isom', 'iso2', 'avc1', 'mp41'];

/** sink : { write(octets), patch(position, octets) } ; peut être asynchrone. */
export class Mp4Writer {
  constructor(sink) { Object.assign(this, { sink, pos: 0, tracks: new Map(), last: null }); }

  async start() {
    await this.put(box('ftyp', enc.encode('isom'), u32(512), ...BRANDS.map((b) => enc.encode(b))));
    this.mdat = this.pos;
    // Taille sur 64 bits, complétée à la fin : le fichier peut dépasser 4 Go.
    await this.put(join([u32(1), enc.encode('mdat'), zeros(8)]));
  }
  async put(b) { await this.sink.write(b); this.pos += b.length; }

  config(id, c) {
    let t = this.tracks.get(id);
    if (!t) this.tracks.set(id, (t = { ...c, id: this.tracks.size + 1, entries: [], entry: 0, sizes: [], dts: [], cts: [], keys: [], chunks: [], lastDur: 0 }));
    const sig = String(c.entry);
    let i = t.entries.findIndex((e) => e.sig === sig);
    if (i < 0) i = t.entries.push({ sig, bytes: c.entry }) - 1;
    t.entry = i + 1;
    // Autre échelle de temps en cours de route : les nouveaux temps sont ramenés à celle du début.
    t.ratio = t.scale / c.scale;
  }

  /** Temps en secondes calculables par l'appelant : offset (s) est ajouté à dts et pts. */
  async sample(id, s, offset = 0) {
    const t = this.tracks.get(id);
    if (!t || !s.data.length) return;
    let dts = Math.round(s.dts * t.ratio + offset * t.scale);
    const pts = Math.round(s.pts * t.ratio + offset * t.scale), n = t.dts.length;
    if (n && dts <= t.dts[n - 1]) dts = t.dts[n - 1] + 1;
    t.sizes.push(s.data.length); t.dts.push(dts); t.cts.push(pts - dts);
    if (s.key) t.keys.push(n + 1);
    if (s.dur) t.lastDur = Math.round(s.dur * t.ratio);
    const c = t.chunks[t.chunks.length - 1];
    if (this.last === t && c.entry === t.entry && c.n < 200) c.n++; else t.chunks.push({ at: this.pos, n: 1, entry: t.entry });
    this.last = t;
    await this.put(s.data);
  }

  async finish({ title = '' } = {}) {
    const list = [...this.tracks.values()].filter((t) => t.sizes.length);
    if (!list.length) throw new Error('Aucune image ni aucun son n\'a pu être lu dans ce flux.');
    await this.sink.patch(this.mdat + 8, u64(this.pos - this.mdat));
    for (const t of list) {
      const n = t.dts.length;
      const prev = n > 1 ? t.dts[n - 1] - t.dts[n - 2] : t.scale / 25;
      t.end = t.dts[n - 1] + (t.lastDur || prev);
      t.first = t.dts.reduce((m, d, i) => (i < 200 ? Math.min(m, d + t.cts[i]) : m), Infinity);
    }
    const zero = Math.min(...list.map((t) => t.first / t.scale));
    let movie = 0;
    const traks = list.map((t) => {
      const delay = Math.max(0, t.first / t.scale - zero), shown = (t.end - t.first) / t.scale;
      const total = Math.round((delay + shown) * MOVIE);
      movie = Math.max(movie, total);
      return this.trak(t, Math.round(delay * MOVIE), Math.round(shown * MOVIE), total);
    });
    const mvhd = full('mvhd', 0, 0, zeros(8), u32(MOVIE), u32(movie), u32(0x10000), u16(0x100), zeros(10), matrix(), zeros(24), u32(list.length + 1));
    await this.put(box('moov', mvhd, ...traks, ...(title ? [titleBox(title)] : [])));
    return { duration: movie / MOVIE, size: this.pos, tracks: list.map((t) => ({ kind: t.kind, samples: t.sizes.length, width: t.width, height: t.height })) };
  }

  trak(t, delay, shown, total) {
    const n = t.sizes.length, video = t.kind === 'video';
    const runs = (f) => { const o = []; let c = 0, v = null; for (let i = 0; i < n; i++) { const x = f(i); if (x === v) c++; else { if (c) o.push(c, v); v = x; c = 1; } } o.push(c, v); return o; };
    const stts = runs((i) => (i + 1 < n ? t.dts[i + 1] : t.end) - t.dts[i]), dur = t.end - t.dts[0];
    const parts = [full('stsd', 0, 0, u32(t.entries.length), ...t.entries.map((e) => e.bytes)), full('stts', 0, 0, u32(stts.length / 2), ints(stts))];
    if (t.cts.some((c) => c)) { const c = runs((i) => t.cts[i]); parts.push(full('ctts', 1, 0, u32(c.length / 2), ints(c))); }
    if (video && t.keys.length && t.keys.length < n) parts.push(full('stss', 0, 0, u32(t.keys.length), ints(t.keys)));
    const stsc = [];
    t.chunks.forEach((c, i) => { const p = stsc.length; if (!p || stsc[p - 2] !== c.n || stsc[p - 1] !== c.entry) stsc.push(i + 1, c.n, c.entry); });
    const big = this.pos > 0xffffffff;
    parts.push(full('stsc', 0, 0, u32(stsc.length / 3), ints(stsc)), full('stsz', 0, 0, u32(0), u32(n), ints(t.sizes)),
      big ? full('co64', 0, 0, u32(t.chunks.length), ...t.chunks.map((c) => u64(c.at))) : full('stco', 0, 0, u32(t.chunks.length), ints(t.chunks.map((c) => c.at))));
    const w = Math.round((t.width * (t.sar ? t.sar[0] / t.sar[1] : 1) || 0) * 65536), h = (t.height || 0) * 65536;
    const edits = [];
    if (delay) edits.push(u32(delay), u32(0xffffffff), u32(0x10000));
    edits.push(u32(shown), u32(t.first - t.dts[0]), u32(0x10000));
    return box('trak',
      full('tkhd', 0, 3, zeros(8), u32(t.id), zeros(4), u32(total), zeros(8), u16(0), u16(video ? 0 : 1), u16(video ? 0 : 0x100), zeros(2), matrix(), u32(w), u32(h)),
      box('edts', full('elst', 0, 0, u32(edits.length / 3), ...edits)),
      box('mdia', dur > 0xffffffff ? full('mdhd', 1, 0, zeros(16), u32(t.scale), u64(dur), u16(0x55c4), zeros(2)) : full('mdhd', 0, 0, zeros(8), u32(t.scale), u32(dur), u16(0x55c4), zeros(2)),
        full('hdlr', 0, 0, zeros(4), enc.encode(video ? 'vide' : 'soun'), zeros(12), enc.encode(video ? 'Video\0' : 'Son\0')),
        box('minf', video ? full('vmhd', 0, 1, zeros(8)) : full('smhd', 0, 0, zeros(4)), box('dinf', full('dref', 0, 0, u32(1), full('url ', 0, 1))), box('stbl', ...parts))));
  }
}
const matrix = () => ints([0x10000, 0, 0, 0, 0x10000, 0, 0, 0, 0x40000000]);
/** Titre affiché par les lecteurs (étiquette ©nam). */
function titleBox(title) {
  const nam = box('data', u32(1), u32(0), enc.encode(title.slice(0, 250)));
  const item = join([u32(nam.length + 8), u8(0xa9, 0x6e, 0x61, 0x6d), nam]);
  return box('udta', full('meta', 0, 0, full('hdlr', 0, 0, zeros(4), enc.encode('mdir'), enc.encode('appl'), zeros(9)), box('ilst', item)));
}

/** Destination en mémoire (tests, petits fichiers). */
export function memorySink() {
  const parts = [];
  let size = 0;
  return {
    write(b) { parts.push(b); size += b.length; },
    patch(at, b) { let p = 0; for (const x of parts) { if (at < p + x.length) { x.set(b, at - p); return; } p += x.length; } },
    bytes() { const o = new Uint8Array(size); let i = 0; for (const p of parts) { o.set(p, i); i += p.length; } return o; },
    async blob(type) { return new Blob(parts, { type }); },
    async close() { /* rien à fermer */ }, async discard() { parts.length = 0; },
  };
}
