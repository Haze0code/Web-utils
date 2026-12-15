// Découpe les morceaux d'un flux en images et en sons élémentaires, sans réencodage.
// Deux formats : MPEG-TS (H.264 + AAC) et MP4 fragmenté (tout codec, la description d'origine est recopiée).
// Chaque lecteur appelle onConfig(piste, { kind, scale, entry, width, height }) puis onSample(piste, { dts, pts, dur, key, data }).
// Les temps sont dans l'échelle « scale » de la piste.
import { avcEntry, aacEntry } from './mp4.js';

export class Unsupported extends Error {}

const concat = (a, b) => { if (!a.length) return b; if (!b.length) return a; const o = new Uint8Array(a.length + b.length); o.set(a); o.set(b, a.length); return o; };
const EMPTY = new Uint8Array(0);

// ---------- H.264 ----------
/** Débuts des unités NAL d'un flux « Annex B » : [{ code, start }], code = position du séparateur 00 00 01. */
export function nalStarts(b) {
  const out = [], n = b.length;
  for (let i = 2; i < n; ) {
    // Recherche rapide : un octet > 1 ne peut pas terminer un séparateur.
    if (b[i] > 1) i += 3;
    else if (b[i] === 1) { if (!b[i - 1] && !b[i - 2]) { out.push({ code: i - 2, start: i + 1 }); i += 3; } else i++; } else i++;
  }
  return out;
}

/** Nombre « Exp-Golomb » lu au début de l'octet p. */
function ueAt(b, p) {
  let i = p * 8, z = 0;
  const bit = () => { const v = (b[i >> 3] >> (7 - (i & 7))) & 1; i++; return v || 0; };
  while (!bit() && z < 16) z++;
  let v = 0;
  for (let k = 0; k < z; k++) v = v * 2 + bit();
  return 2 ** z - 1 + v;
}

/** Dimensions affichées d'après le SPS : { width, height, sar: [l, h] }. */
export function parseSps(nal) {
  const b = [];
  for (let i = 1; i < nal.length; i++) { if (i > 2 && nal[i] === 3 && !nal[i - 1] && !nal[i - 2]) continue; b.push(nal[i]); }
  let p = 0;
  const bit = () => { const v = (b[p >> 3] >> (7 - (p & 7))) & 1; p++; return v || 0; };
  const bits = (n) => { let v = 0; while (n--) v = v * 2 + bit(); return v; };
  const ue = () => { let z = 0; while (!bit() && z < 32) z++; return 2 ** z - 1 + bits(z); };
  const se = () => { const v = ue(); return v & 1 ? (v + 1) / 2 : -v / 2; };
  const profile = bits(8);
  bits(16); ue();
  let chroma = 1;
  if ([100, 110, 122, 244, 44, 83, 86, 118, 128, 138, 139, 134].includes(profile)) {
    chroma = ue();
    if (chroma === 3) bit();
    ue(); ue(); bit();
    if (bit()) for (let i = 0; i < (chroma === 3 ? 12 : 8); i++) if (bit()) { let last = 8, next = 8; for (let j = 0; j < (i < 6 ? 16 : 64); j++) { if (next) next = (last + se() + 256) % 256; last = next || last; } }
  }
  ue();
  const poc = ue();
  if (poc === 0) ue(); else if (poc === 1) { bit(); se(); se(); const n = ue(); for (let i = 0; i < n; i++) se(); }
  ue(); bit();
  const w = ue() + 1, h = ue() + 1, frame = bit();
  if (!frame) bit();
  bit();
  let c = [0, 0, 0, 0];
  if (bit()) c = [ue(), ue(), ue(), ue()];
  const cx = chroma === 1 || chroma === 2 ? 2 : 1, cy = (chroma === 1 ? 2 : 1) * (2 - frame);
  let sar = [1, 1];
  if (bit() && bit()) { const i = bits(8); sar = i === 255 ? [bits(16), bits(16)] : [[1, 1], [1, 1], [12, 11], [10, 11], [16, 11], [40, 33], [24, 11], [20, 11], [32, 11], [80, 33], [18, 11], [15, 11], [64, 33], [160, 99], [4, 3], [3, 2], [2, 1]][i] || [1, 1]; }
  if (!sar[0] || !sar[1]) sar = [1, 1];
  return { width: w * 16 - (c[0] + c[1]) * cx, height: (2 - frame) * h * 16 - (c[2] + c[3]) * cy, sar };
}

const RATES = [96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000, 7350];
/** En-tête ADTS en p : { size, head, rate, config } ou null. */
export function adts(b, p) {
  if (p + 7 > b.length || b[p] !== 0xff || (b[p + 1] & 0xf6) !== 0xf0) return null;
  const type = (b[p + 2] >> 6) + 1, fi = (b[p + 2] >> 2) & 15, ch = ((b[p + 2] & 1) << 2) | (b[p + 3] >> 6);
  const size = ((b[p + 3] & 3) << 11) | (b[p + 4] << 3) | (b[p + 5] >> 5), head = b[p + 1] & 1 ? 7 : 9;
  if (!RATES[fi] || size <= head) return null;
  return { size, head, rate: RATES[fi], channels: ch === 7 ? 8 : ch || 2, config: Uint8Array.of((type << 3) | (fi >> 1), ((fi & 1) << 7) | (ch << 3)) };
}

// ---------- MPEG-TS ----------
const WRAP = 2 ** 33;
export class TsReader {
  constructor({ onConfig, onSample, audioOnly = false }) {
    Object.assign(this, { onConfig, onSample, audioOnly, pmt: -1, pids: new Map(), tail: EMPTY, sps: new Map(), pps: new Map(), dirty: false, asig: '', aac: EMPTY, aacTime: null, last: null, scaleA: 0, es: EMPTY, marks: [], au: null, vt: null, step: 3600 });
  }

  /** Nouvelle séquence : les horloges repartent de zéro. */
  reset() { Object.assign(this, { last: null, aac: EMPTY, aacTime: null, es: EMPTY, marks: [], au: null, vt: null }); }

  push(chunk) {
    const b = concat(this.tail, chunk);
    let p = 0;
    // Calage : trois octets de synchronisation à 188 octets d'écart.
    while (p < b.length && !(b[p] === 0x47 && (p + 188 >= b.length || b[p + 188] === 0x47))) p++;
    for (; p + 188 <= b.length; p += 188) { if (b[p] !== 0x47) { while (p < b.length && b[p] !== 0x47) p++; if (p + 188 > b.length) break; } this.packet(b, p); }
    this.tail = b.slice(p);
  }

  packet(b, p) {
    const pid = ((b[p + 1] & 31) << 8) | b[p + 2], start = b[p + 1] & 64, af = (b[p + 3] >> 4) & 3;
    if (b[p + 3] & 0xc0) throw new Unsupported('chiffré');
    if (!(af & 1)) return;
    let q = p + 4, rai = 0;
    if (af & 2) { if (b[q]) rai = b[q + 1] & 64; q += 1 + b[q]; }
    const end = p + 188;
    if (q >= end) return;
    if (pid === 0 && start) { q += 1 + b[q]; const n = (((b[q + 1] & 15) << 8) | b[q + 2]) + q + 3 - 4; for (let i = q + 8; i + 4 <= Math.min(n, end); i += 4) if ((b[i] << 8) | b[i + 1]) { this.pmt = ((b[i + 2] & 31) << 8) | b[i + 3]; break; } return; }
    if (pid === this.pmt && start) {
      if (this.pids.size) return;
      q += 1 + b[q];
      const n = Math.min((((b[q + 1] & 15) << 8) | b[q + 2]) + q + 3 - 4, end);
      let other = '';
      for (let i = q + 12 + (((b[q + 10] & 15) << 8) | b[q + 11]); i + 5 <= n; ) {
        const type = b[i], id = ((b[i + 1] & 31) << 8) | b[i + 2], kind = type === 0x1b ? 'video' : type === 0x0f ? 'audio' : '';
        if (kind && ![...this.pids.values()].some((s) => s.kind === kind)) this.pids.set(id, { kind, parts: [], size: 0, rai: 0 });
        else if ([0x24, 0x02, 0x01].includes(type)) other = 'video'; else if ([0x03, 0x04, 0x81, 0x87, 0x11].includes(type)) other ||= 'audio';
        i += 5 + (((b[i + 3] & 15) << 8) | b[i + 4]);
      }
      const have = [...this.pids.values()].map((s) => s.kind);
      // Codec que l'on ne sait pas ranger dans un MP4 : l'appelant gardera le format d'origine.
      if (other && !have.includes(other) && !(this.audioOnly && other === 'video')) throw new Unsupported('codec');
      return;
    }
    const s = this.pids.get(pid);
    if (!s || (this.audioOnly && s.kind === 'video')) return;
    if (start) { this.flushPes(s); s.open = true; s.rai = rai; }
    if (s.open) { s.parts.push(b.slice(q, end)); s.size += end - q; }
  }

  flushPes(s) {
    if (!s.parts.length) return;
    const b = new Uint8Array(s.size);
    let o = 0;
    for (const x of s.parts) { b.set(x, o); o += x.length; }
    s.parts = []; s.size = 0;
    if (b.length < 9 || b[0] || b[1] || b[2] !== 1) return;
    const ts = (i) => (b[i] & 14) * 2 ** 29 + (b[i + 1] << 22) + ((b[i + 2] & 254) << 14) + (b[i + 3] << 7) + (b[i + 4] >> 1);
    const f = b[7] >> 6, head = 9 + b[8], len = (b[4] << 8) | b[5];
    let pts = f & 2 ? ts(9) : null, dts = f === 3 ? ts(14) : pts;
    if (pts != null) {
      // Compteur sur 33 bits : il revient à zéro toutes les 26 heures, parfois en plein milieu d'un flux.
      if (this.last == null) this.last = dts;
      const near = (v) => v + Math.round((this.last - v) / WRAP) * WRAP;
      dts = near(dts); pts = near(pts);
      if (s.kind === 'video' || this.audioOnly) this.last = dts;
    }
    const body = b.subarray(head, len && len + 6 <= b.length ? len + 6 : b.length);
    if (s.kind === 'video') this.video(body, dts, pts, s.rai); else this.audio(body, pts);
  }

  /**
   * Les paquets ne suivent pas toujours les images : la fin d'une image peut arriver avec la suivante. On lit donc un flux
   * continu, coupé d'après son contenu ; l'heure d'un paquet vaut pour la première image qui y commence.
   */
  video(body, dts, pts, rai) {
    if (dts != null) this.marks.push({ at: this.es.length, dts, pts, rai });
    this.es = concat(this.es, body);
    const s = nalStarts(this.es);
    for (let i = 0; i + 1 < s.length; i++) this.nal(this.es.subarray(s[i].start, s[i + 1].code), s[i].code);
    if (s.length) { const from = s[s.length - 1].code; this.es = this.es.slice(from); for (const m of this.marks) m.at -= from; }
  }

  nal(n, at) {
    let e = n.length;
    while (e && !n[e - 1]) e--;
    if (!e) return;
    n = n.subarray(0, e);
    const t = n[0] & 31, slice = t === 1 || t === 5 || t === 2;
    // Nouvelle image : séparateur, en-tête après des tranches, ou première tranche (first_mb_in_slice = 0).
    if (t === 9 || (this.au && this.au.sliced && ([6, 7, 8].includes(t) || (slice && n[1] & 128)))) this.image();
    if (t === 9 || t === 12) return;
    if (!this.au) {
      let m = null;
      while (this.marks.length && this.marks[0].at <= at + 3) m = this.marks.shift();
      this.au = { nals: [], size: 0, key: false, sliced: false, m };
    }
    if (t === 7 || t === 8) return this.param(t === 7 ? this.sps : this.pps, t === 7 ? ueAt(n, 4) : ueAt(n, 1), n);
    if (slice) this.au.sliced = true;
    if (t === 5) this.au.key = true;
    this.au.nals.push(n.slice());
    this.au.size += 4 + n.length;
  }

  image() {
    const a = this.au;
    this.au = null;
    if (!a || !a.sliced || !this.sps.size || !this.pps.size) { if (a && a.m) this.marks.unshift(a.m); return; }
    // Plusieurs images dans un paquet : seule la première est datée, les autres suivent au même rythme.
    let { dts, pts, rai } = a.m || {};
    if (dts == null) { if (this.vt == null) return; dts = pts = this.vt + this.step; }
    if (this.vt != null && dts > this.vt && dts - this.vt < 90000) this.step = dts - this.vt;
    this.vt = dts;
    if (this.dirty) { this.dirty = false; const sps = [...this.sps.values()], pps = [...this.pps.values()], d = parseSps(sps[0]); this.onConfig('video', { kind: 'video', scale: 90000, width: d.width, height: d.height, sar: d.sar, entry: avcEntry(sps, pps, d) }); }
    const data = new Uint8Array(a.size), v = new DataView(data.buffer);
    let o = 0;
    for (const n of a.nals) { v.setUint32(o, n.length); data.set(n, o + 4); o += 4 + n.length; }
    this.onSample('video', { dts, pts, dur: 0, key: a.key || !!rai, data });
  }

  param(map, id, n) {
    const old = map.get(id);
    if (old && old.length === n.length && old.every((x, i) => x === n[i])) return;
    // Nouveau SPS : les PPS de l'ancienne séquence ne valent plus.
    if (map === this.sps && old) this.pps.clear();
    map.set(id, n.slice());
    this.dirty = true;
  }

  audio(body, pts) {
    const left = this.aac.length, b = concat(this.aac, body);
    let p = 0, time = this.aacTime;
    const place = () => { if (pts != null && (p >= left || time == null)) { const t = (pts * this.scaleA) / 90000; if (time == null || Math.abs(t - time) > this.scaleA * 0.05) time = Math.round(t); pts = null; } };
    while (p + 7 <= b.length) {
      const h = adts(b, p);
      if (!h) { p++; continue; }
      if (p + h.size > b.length) break;
      const sig = h.rate + '|' + h.config;
      if (sig !== this.asig) { if (this.scaleA && this.scaleA !== h.rate) { if (time != null) time = Math.round((time * h.rate) / this.scaleA); } this.asig = sig; this.scaleA = h.rate; this.onConfig('audio', { kind: 'audio', scale: h.rate, entry: aacEntry(h) }); }
      // Le temps annoncé vaut pour la première trame qui commence dans ce paquet. Les petits écarts d'arrondi sont lissés.
      place();
      if (time != null) { this.onSample('audio', { dts: time, pts: time, dur: 1024, key: true, data: b.slice(p + h.head, p + h.size) }); time += 1024; }
      p += h.size;
    }
    this.aacTime = time;
    this.aac = b.slice(p);
  }

  /** Fin d'un morceau : l'image en cours peut se terminer dans le suivant. */
  end() { this.tail = EMPTY; }
  /** Fin d'une séquence : tout ce qui reste est écrit. */
  flush() {
    for (const s of this.pids.values()) { this.flushPes(s); s.open = false; }
    for (const s of nalStarts(this.es)) this.nal(this.es.subarray(s.start), s.code);
    this.es = EMPTY;
    this.image();
    this.tail = EMPTY;
  }
}

// ---------- Son AAC brut (ADTS, avec étiquette ID3 d'horodatage) ----------
export class AdtsReader {
  constructor({ onConfig, onSample }) { this.ts = new TsReader({ onConfig, onSample, audioOnly: true }); this.next = null; }
  reset() { this.ts.reset(); this.next = null; }
  push(b) {
    let p = 0, pts = this.next;
    while (b[p] === 0x49 && b[p + 1] === 0x44 && b[p + 2] === 0x33) {
      const size = (b[p + 6] << 21) | (b[p + 7] << 14) | (b[p + 8] << 7) | b[p + 9], tag = b.subarray(p, p + 10 + size), txt = String.fromCharCode(...tag.subarray(0, 300));
      const k = txt.indexOf('com.apple.streaming.transportStreamTimestamp\0');
      if (k >= 0) { const d = tag.subarray(k + 45, k + 53); pts = (d[3] & 1) * 2 ** 32 + ((d[4] << 24) >>> 0) + (d[5] << 16) + (d[6] << 8) + d[7]; }
      p += 10 + size;
    }
    this.ts.audio(b.subarray(p), pts ?? (this.ts.aacTime == null ? 0 : null));
  }
  end() { /* trames entières */ }
  flush() { /* trames entières */ }
}

// ---------- MP4 fragmenté ----------
const str4 = (b, p) => String.fromCharCode(b[p], b[p + 1], b[p + 2], b[p + 3]);
/** Boîtes contenues entre from et to : [{ type, start, body, end }]. */
export function boxes(b, from = 0, to = b.length) {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength), out = [];
  for (let p = from; p + 8 <= to; ) {
    let size = v.getUint32(p), body = p + 8;
    if (size === 1) { if (p + 16 > to) break; size = v.getUint32(p + 8) * 2 ** 32 + v.getUint32(p + 12); body = p + 16; } else if (size === 0) size = to - p;
    if (size < 8) break;
    out.push({ type: str4(b, p + 4), start: p, body, end: p + size });
    p += size;
  }
  return out;
}
const find = (b, box, ...path) => path.reduce((x, t) => x && boxes(b, x.body, x.end).find((y) => y.type === t), box);

export class Fmp4Reader {
  constructor({ onConfig, onSample, only = null }) { Object.assign(this, { onConfig, onSample, only, tracks: new Map(), buf: EMPTY, pos: 0, moof: null }); }
  reset() { for (const t of this.tracks.values()) t.next = null; }

  init(b) { this.buf = EMPTY; this.push(b); }
  push(chunk) {
    this.buf = concat(this.buf, chunk);
    let used = 0;
    for (const x of boxes(this.buf)) {
      // mdat : on attend qu'il soit complet ; les autres boîtes aussi.
      if (x.end > this.buf.length) break;
      if (x.type === 'moov') this.moov(this.buf, x);
      else if (x.type === 'moof') { this.moof = { bytes: this.buf.slice(x.start, x.end), size: x.end - x.start, parts: [] }; } else if (x.type === 'mdat' && this.moof) this.fragment(this.buf, x);
      used = x.end;
    }
    this.buf = this.buf.slice(used);
  }

  moov(b, moov) {
    const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
    const defaults = new Map(), ex = find(b, moov, 'mvex');
    if (ex) for (const t of boxes(b, ex.body, ex.end)) if (t.type === 'trex') defaults.set(v.getUint32(t.body + 4), { dur: v.getUint32(t.body + 12), size: v.getUint32(t.body + 16), flags: v.getUint32(t.body + 20) });
    for (const tk of boxes(b, moov.body, moov.end).filter((x) => x.type === 'trak')) {
      const hd = find(b, tk, 'tkhd'), md = find(b, tk, 'mdia', 'mdhd'), hl = find(b, tk, 'mdia', 'hdlr'), sd = find(b, tk, 'mdia', 'minf', 'stbl', 'stsd');
      if (!hd || !md || !hl || !sd) continue;
      const id = v.getUint32(hd.body + (b[hd.body] ? 20 : 12)), scale = v.getUint32(md.body + (b[md.body] ? 20 : 12)), type = str4(b, hl.body + 8);
      const kind = type === 'vide' ? 'video' : type === 'soun' ? 'audio' : '';
      if (!kind || (this.only && kind !== this.only) || [...this.tracks].some(([i, t]) => t.kind === kind && i !== id)) continue;
      const e = boxes(b, sd.body + 8, sd.end)[0];
      if (!e || /^enc[va]$/.test(e.type)) throw new Unsupported('chiffré');
      // Décalage d'affichage déclaré par le fichier (edit list).
      let shift = 0;
      const el = find(b, tk, 'edts', 'elst');
      if (el) { const n = v.getUint32(el.body + 4), w = b[el.body] ? 20 : 12; for (let i = 0; i < n; i++) { const p = el.body + 8 + i * w; const mt = w === 20 ? v.getInt32(p + 8) * 2 ** 32 + v.getUint32(p + 12) : v.getInt32(p + 4); if (mt >= 0) { shift = mt; break; } } }
      const c = { kind, scale, entry: b.slice(e.start, e.end), width: 0, height: 0, sar: [1, 1] };
      if (kind === 'video') { c.width = v.getUint16(e.body + 24); c.height = v.getUint16(e.body + 26); const ps = boxes(b, e.body + 78, e.end).find((x) => x.type === 'pasp'); if (ps) c.sar = [v.getUint32(ps.body) || 1, v.getUint32(ps.body + 4) || 1]; }
      this.tracks.set(id, { kind, scale, shift, next: null, def: defaults.get(id) || { dur: 0, size: 0, flags: 0 } });
      this.onConfig(kind, c);
    }
  }

  fragment(b, mdat) {
    const m = this.moof.bytes, v = new DataView(m.buffer, m.byteOffset, m.byteLength), moof = boxes(m)[0];
    // Position du moof dans b : juste avant le mdat, à son décalage près.
    const shift = mdat.start - this.moof.size;
    for (const tf of boxes(m, moof.body, moof.end).filter((x) => x.type === 'traf')) {
      const parts = boxes(m, tf.body, tf.end), hd = parts.find((x) => x.type === 'tfhd'), td = parts.find((x) => x.type === 'tfdt');
      const t = hd && this.tracks.get(v.getUint32(hd.body + 4));
      if (!t) continue;
      if (parts.some((x) => x.type === 'senc' || x.type === 'saiz')) throw new Unsupported('chiffré');
      const fl = v.getUint32(hd.body) & 0xffffff;
      let p = hd.body + 8;
      const d = { ...t.def };
      if (fl & 1) p += 8;
      if (fl & 2) p += 4;
      if (fl & 8) { d.dur = v.getUint32(p); p += 4; }
      if (fl & 16) { d.size = v.getUint32(p); p += 4; }
      if (fl & 32) d.flags = v.getUint32(p);
      let dts = td ? (m[td.body] ? v.getUint32(td.body + 4) * 2 ** 32 + v.getUint32(td.body + 8) : v.getUint32(td.body + 4)) : t.next || 0;
      let off = mdat.body;
      for (const r of parts.filter((x) => x.type === 'trun')) {
        const ver = m[r.body], f = v.getUint32(r.body) & 0xffffff, n = v.getUint32(r.body + 4);
        let q = r.body + 8, first = null;
        // Décalage compté depuis le début du moof (cas des flux).
        if (f & 1) { off = shift + v.getInt32(q); q += 4; if (off < mdat.body || off > mdat.end) off = mdat.body; }
        if (f & 4) { first = v.getUint32(q); q += 4; }
        for (let i = 0; i < n; i++) {
          let { dur, size, flags } = d, cts = 0;
          if (f & 0x100) { dur = v.getUint32(q); q += 4; }
          if (f & 0x200) { size = v.getUint32(q); q += 4; }
          if (f & 0x400) { flags = v.getUint32(q); q += 4; } else if (i === 0 && first != null) flags = first;
          if (f & 0x800) { cts = ver ? v.getInt32(q) : v.getUint32(q); q += 4; }
          if (off + size > mdat.end) throw new Error('morceau incomplet');
          this.onSample(t.kind, { dts: dts - t.shift, pts: dts - t.shift + cts, dur, key: t.kind === 'audio' || !(flags & 0x10000), data: b.slice(off, off + size) });
          off += size; dts += dur;
        }
      }
      t.next = dts;
    }
  }
  end() { this.flush(); }
  flush() { this.buf = EMPTY; this.moof = null; }
}

/** Choisit le lecteur d'après les premiers octets. */
export function readerFor(b, opts) {
  if (b[0] === 0x47 || (b.length > 376 && [...b.subarray(0, 188)].some((x, i) => x === 0x47 && b[i + 188] === 0x47))) return new TsReader(opts);
  if (/^(ftyp|styp|moov|moof|sidx|free|emsg|prft)$/.test(str4(b, 4))) return new Fmp4Reader(opts);
  if (str4(b, 0).startsWith('ID3') || adts(b, 0)) return new AdtsReader(opts);
  throw new Unsupported('format');
}
