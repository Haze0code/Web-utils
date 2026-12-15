// Image metadata (EXIF, GPS, text): reading and removal without re-encoding the pixels. JPG, PNG and WebP.
const TAGS = {
  0x010e: 'Description', 0x010f: 'Brand', 0x0110: 'Device', 0x0112: 'Orientation', 0x0131: 'Software', 0x0132: 'Changed on', 0x013b: 'Author', 0x8298: 'Copyright',
  0x829a: 'Exposure time', 0x829d: 'Aperture', 0x8827: 'ISO', 0x9003: 'Taken on', 0x9004: 'Digitized on', 0x920a: 'Focal length', 0xa002: 'Width', 0xa003: 'Height', 0xa430: 'Owner', 0xa431: 'Serial number', 0xa433: 'Lens brand', 0xa434: 'Lens',
};
const SIZE = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 7: 1, 9: 4, 10: 8 };
const ascii = (b, o, n) => { let s = ''; for (let i = 0; i < n; i++) s += String.fromCharCode(b[o + i]); return s; };
const view = (b) => new DataView(b.buffer, b.byteOffset, b.byteLength);

/** Reads a TIFF block (the content of an EXIF segment). */
export function readTiff(b) {
  const out = { tags: {}, gps: null };
  if (b.length < 8) return out;
  const le = b[0] === 0x49, d = view(b);
  if (d.getUint16(2, le) !== 42) return out;
  const value = (type, n, o) => {
    if (type === 2) return new TextDecoder().decode(b.subarray(o, o + n)).replace(/\0[\s\S]*$/, '').trim();
    const one = (i) => {
      const p = o + i * SIZE[type];
      if (type === 3) return d.getUint16(p, le);
      if (type === 4) return d.getUint32(p, le);
      if (type === 9) return d.getInt32(p, le);
      if (type === 5) return d.getUint32(p, le) / (d.getUint32(p + 4, le) || 1);
      if (type === 10) return d.getInt32(p, le) / (d.getInt32(p + 4, le) || 1);
      return b[p];
    };
    return n === 1 ? one(0) : Array.from({ length: Math.min(n, 32) }, (_, i) => one(i));
  };
  const ifd = (o, depth = 0) => {
    const r = {};
    if (!o || o + 2 > b.length || depth > 3) return r;
    const n = d.getUint16(o, le);
    for (let i = 0; i < n; i++) {
      const p = o + 2 + i * 12;
      if (p + 12 > b.length) break;
      const tag = d.getUint16(p, le), type = d.getUint16(p + 2, le), count = d.getUint32(p + 4, le);
      const len = (SIZE[type] || 0) * count;
      if (!len) continue;
      const at = len <= 4 ? p + 8 : d.getUint32(p + 8, le);
      if (at + len > b.length) continue;
      r[tag] = value(type, count, at);
    }
    return r;
  };
  const main = ifd(d.getUint32(4, le));
  const exif = main[0x8769] ? ifd(main[0x8769], 1) : {};
  const all = { ...main, ...exif };
  for (const [k, l] of Object.entries(TAGS)) if (all[k] != null && all[k] !== '') out.tags[l] = all[k];
  const g = main[0x8825] ? ifd(main[0x8825], 1) : null;
  if (g && Array.isArray(g[2]) && Array.isArray(g[4])) {
    const deg = (v, ref) => (v[0] + (v[1] || 0) / 60 + (v[2] || 0) / 3600) * (/[SW]/i.test(ref || '') ? -1 : 1);
    const lat = deg(g[2], g[1]), lon = deg(g[4], g[3]);
    if (isFinite(lat) && isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180) out.gps = { lat: +lat.toFixed(6), lon: +lon.toFixed(6), alt: typeof g[6] === 'number' ? Math.round(g[6]) : null };
  }
  return out;
}

/** Segments of a JPG before the pixels: [{ marker, start, end }]. end = first byte after the segment. */
function jpegSegments(b) {
  const segs = [];
  let p = 2;
  while (p + 4 <= b.length && b[p] === 0xff) {
    const m = b[p + 1];
    if (m === 0xff) { p++; continue; }
    if (m === 0xda || m === 0xd9) break;
    const len = (b[p + 2] << 8) | b[p + 3];
    if (len < 2) break;
    segs.push({ marker: m, start: p, end: Math.min(b.length, p + 2 + len) });
    p += 2 + len;
  }
  return { segs, rest: p };
}
function pngChunks(b) {
  const out = [], d = view(b);
  for (let p = 8; p + 12 <= b.length; ) { const len = d.getUint32(p); out.push({ type: ascii(b, p + 4, 4), start: p, end: p + 12 + len, data: b.subarray(p + 8, p + 8 + len) }); p += 12 + len; }
  return out;
}
function webpChunks(b) {
  const out = [], d = view(b);
  for (let p = 12; p + 8 <= b.length; ) { const len = d.getUint32(p + 4, true); out.push({ type: ascii(b, p, 4), start: p, end: Math.min(b.length, p + 8 + len + (len & 1)), data: b.subarray(p + 8, p + 8 + len) }); p += 8 + len + (len & 1); }
  return out;
}
const kindOf = (b) => (b[0] === 0xff && b[1] === 0xd8 ? 'jpg' : b[0] === 0x89 && b[1] === 0x50 ? 'png' : ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 4) === 'WEBP' ? 'webp' : '');
const isExif = (b, o) => ascii(b, o, 6) === 'Exif\0\0';

/** { kind, tags, gps, extras: [text], bytes }; bytes = weight of the metadata. */
export function readMeta(b) {
  const kind = kindOf(b);
  const out = { kind, tags: {}, gps: null, extras: [], bytes: 0 };
  const exif = (t) => { const r = readTiff(t); Object.assign(out.tags, r.tags); out.gps ||= r.gps; };
  if (kind === 'jpg') {
    for (const s of jpegSegments(b).segs) {
      const len = s.end - s.start;
      if (s.marker === 0xe1 && isExif(b, s.start + 4)) { exif(b.subarray(s.start + 10, s.end)); out.bytes += len; }
      else if (s.marker === 0xe1) { out.extras.push('XMP (' + len + ' bytes)'); out.bytes += len; }
      else if (s.marker === 0xed) { out.extras.push('IPTC / Photoshop (' + len + ' bytes)'); out.bytes += len; }
      else if (s.marker === 0xfe) { out.extras.push('Comment: ' + new TextDecoder().decode(b.subarray(s.start + 4, s.end)).slice(0, 200)); out.bytes += len; }
    }
  } else if (kind === 'png') {
    for (const c of pngChunks(b)) {
      if (c.type === 'eXIf') exif(c.data);
      else if (c.type === 'tEXt' || c.type === 'iTXt' || c.type === 'zTXt') { const s = new TextDecoder().decode(c.data); const z = s.indexOf('\0'); out.extras.push(s.slice(0, z) + (c.type === 'zTXt' ? ' (compressed)' : ': ' + s.slice(z + 1).replace(/\0/g, ' ').trim().slice(0, 300))); } else continue;
      out.bytes += c.end - c.start;
    }
  } else if (kind === 'webp') {
    for (const c of webpChunks(b)) {
      if (c.type === 'EXIF') exif(isExif(c.data, 0) ? c.data.subarray(6) : c.data);
      else if (c.type === 'XMP ') out.extras.push('XMP (' + c.data.length + ' bytes)'); else continue;
      out.bytes += c.end - c.start;
    }
  }
  return out;
}

const join = (parts) => { const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; } return out; };
/** EXIF reduced to the orientation: without it, a phone photo would show on its side. */
const orientationOnly = (v) => Uint8Array.of(0xff, 0xe1, 0, 34, 0x45, 0x78, 0x69, 0x66, 0, 0, 0x4d, 0x4d, 0, 42, 0, 0, 0, 8, 0, 1, 0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, v, 0, 0, 0, 0, 0, 0);

/** Removes the metadata without touching the pixels or the color profile. */
export function stripMeta(b) {
  const kind = kindOf(b);
  if (kind === 'jpg') {
    const { segs, rest } = jpegSegments(b);
    const o = readMeta(b).tags.Orientation;
    const parts = [b.subarray(0, 2)];
    let placed = !(o > 1 && o <= 8);
    for (const s of segs) {
      if ([0xe1, 0xed, 0xfe].includes(s.marker)) continue;
      if (!placed && s.marker !== 0xe0) { parts.push(orientationOnly(o)); placed = true; }
      parts.push(b.subarray(s.start, s.end));
    }
    if (!placed) parts.push(orientationOnly(o));
    return join([...parts, b.subarray(rest)]);
  }
  if (kind === 'png') return join([b.subarray(0, 8), ...pngChunks(b).filter((c) => !['eXIf', 'tEXt', 'iTXt', 'zTXt', 'tIME'].includes(c.type)).map((c) => b.subarray(c.start, c.end))]);
  if (kind === 'webp') {
    const out = join([b.subarray(0, 12), ...webpChunks(b).filter((c) => c.type !== 'EXIF' && c.type !== 'XMP ').map((c) => b.subarray(c.start, c.end))]);
    view(out).setUint32(4, out.length - 8, true);
    if (ascii(out, 12, 4) === 'VP8X') out[20] &= ~0x0c; // "contains EXIF / XMP" flags
    return out;
  }
  throw new Error('Removal only possible on JPG, PNG and WebP.');
}

/** Readable presentation of the fields. */
export function describeMeta(m) {
  const t = m.tags, n = (v, d = 1) => (+v).toFixed(d).replace(/\.?0+$/, '');
  const ORI = { 1: 'normal', 3: 'rotated 180°', 6: 'rotated 90° right', 8: 'rotated 90° left' };
  return Object.entries(t).map(([k, v]) => [k, k === 'Exposure time' ? (v < 1 ? '1/' + Math.round(1 / v) : n(v)) + ' s' : k === 'Aperture' ? 'f/' + n(v) : k === 'Focal length' ? n(v) + ' mm' : k === 'Orientation' ? ORI[v] || String(v) : Array.isArray(v) ? v.join(', ') : String(v)]);
}
