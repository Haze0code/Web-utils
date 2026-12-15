// Tests du module Vidéos : lecture des flux, découpe, assemblage MP4, repérage. Les morceaux sont fabriqués ici.
import { JSDOM } from 'jsdom';
import { estimate, inspect, kindOf, pickTracks, closedService, sortFound, soundSource } from '../extension/src/modules/videos/lib/find.js';
import { languages, parseMaster, parseMedia, parseMpd, qualities, qualityLabel } from '../extension/src/modules/videos/lib/manifest.js';
import { Fmp4Reader, TsReader, adts, boxes, nalStarts, parseSps, readerFor } from '../extension/src/modules/videos/lib/demux.js';
import { Mp4Writer, box, memorySink } from '../extension/src/modules/videos/lib/mp4.js';
import { CHUNK, Feed, streamToMp4, streamToRaw } from '../extension/src/modules/videos/lib/job.js';
import { detectText } from '../extension/src/panel/detect.js';

let passed = 0, failed = 0;
const check = (name, cond, extra = '') => (cond ? passed++ : (failed++, console.log('  ECHEC  ' + name + (extra !== '' ? '  ->  ' + extra : ''))));
const eq = (name, a, b) => check(name, JSON.stringify(a) === JSON.stringify(b), JSON.stringify(a) + '  attendu  ' + JSON.stringify(b));
const rejects = async (name, fn, re) => { try { await fn(); check(name, false, 'aucune erreur'); } catch (e) { check(name, re.test(e.message), e.message); } };
const { DOMParser } = new JSDOM('').window;
const hex = (s) => Uint8Array.from(s.match(/../g), (x) => parseInt(x, 16));
const cat = (...p) => Uint8Array.from(p.flatMap((x) => [...x]));
const U = 'https://cdn.fr/v/';

console.log('Flux HLS');
{
  const m = parseMaster(`#EXTM3U
#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="a",NAME="Français, VF",LANGUAGE="fr",DEFAULT=YES,URI="fr.m3u8"
#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="a",NAME="English",LANGUAGE="en",URI="en.m3u8"
#EXT-X-STREAM-INF:BANDWIDTH=900000,CODECS="avc1.4d401f,mp4a.40.2",RESOLUTION=640x360,AUDIO="a"
low.m3u8
#EXT-X-STREAM-INF:BANDWIDTH=5200000,AVERAGE-BANDWIDTH=5000000,CODECS="avc1.64002a,ac-3",RESOLUTION=1920x1080,FRAME-RATE=59.94,AUDIO="b"
hd-ac3.m3u8
#EXT-X-STREAM-INF:BANDWIDTH=5000000,CODECS="avc1.64002a,mp4a.40.2",RESOLUTION=1920x1080,FRAME-RATE=59.94,AUDIO="a"
hd.m3u8?t=1
#EXT-X-STREAM-INF:BANDWIDTH=64000,CODECS="mp4a.40.2"
son.m3u8`, U + 'x/master.m3u8');
  const q = qualities(m.videos);
  eq('qualités triées, AAC préféré, son seul à part', [q.map(qualityLabel), q[0].url, m.audios.length], [['1080p 60 i/s', '360p'], U + 'x/hd.m3u8?t=1', 1]);
  eq('langues, virgule dans un nom', languages(m.groups.a).map((a) => a.name), ['Français, VF', 'English']);
  const v = parseMedia('#EXTM3U\n#EXT-X-MAP:URI="i.mp4",BYTERANGE="100@0"\n#EXTINF:4.5,\n#EXT-X-BYTERANGE:500@100\na.mp4\n#EXTINF:4,\n#EXT-X-BYTERANGE:300\na.mp4\n#EXT-X-DISCONTINUITY\n#EXTINF:2,\npub.mp4\n#EXT-X-ENDLIST', U);
  eq('plages d\'octets, coupure, durée', [v.segments.map((s) => [s.range, s.group, s.start]), v.duration, v.live, v.segments[0].init.range], [[[[100, 599], 0, 0], [[600, 899], 0, 4.5], [null, 1, 8.5]], 10.5, false, [0, 99]]);
  check('direct reconnu', parseMedia('#EXTM3U\n#EXTINF:4,\na.ts', U).live);
  check('flux chiffré : verrouillé', parseMedia('#EXTM3U\n#EXT-X-KEY:METHOD=AES-128,URI="k"\n#EXTINF:4,\na.ts\n#EXT-X-ENDLIST', U).locked && !parseMedia('#EXTM3U\n#EXT-X-KEY:METHOD=NONE\n#EXTINF:4,\na.ts\n#EXT-X-ENDLIST', U).locked);
}

console.log('Flux DASH');
{
  const rep = (id, w, h, c = 'avc1.64001f') => `<Representation id="${id}" bandwidth="${h * 1000}" width="${w}" height="${h}" codecs="${c}"/>`;
  const mpd = (sets, extra = 'mediaPresentationDuration="PT10S"') => `<?xml version="1.0"?><MPD xmlns="urn:mpeg:dash:schema:mpd:2011" type="static" ${extra}><BaseURL>media/</BaseURL><Period>${sets}</Period></MPD>`;
  const a = parseMpd(mpd(`<AdaptationSet mimeType="video/mp4"><SegmentTemplate timescale="1000" duration="4000" startNumber="5" media="$RepresentationID$-$Number%03d$.m4s" initialization="$RepresentationID$-i.mp4"/>${rep('v1', 640, 360)}${rep('v2', 1280, 720)}</AdaptationSet><AdaptationSet mimeType="audio/mp4" lang="fr"><SegmentTemplate timescale="10" media="s-$Time$.m4s"><SegmentTimeline><S t="20" d="40" r="1"/><S d="20"/></SegmentTimeline></SegmentTemplate><Representation id="a" bandwidth="128000" codecs="mp4a.40.2"/></AdaptationSet>`), U + 'x.mpd', DOMParser);
  const v = qualities(a.videos)[0];
  eq('modèle numéroté', [v.height, v.segments.map((s) => s.url.replace(U, '')), v.segments[0].init.url.replace(U, '')], [720, ['media/v2-005.m4s', 'media/v2-006.m4s', 'media/v2-007.m4s'], 'media/v2-i.mp4']);
  eq('chronologie', a.audios[0].segments.map((s) => [s.url.split('/').pop(), s.start, s.dur]), [['s-20.m4s', 2, 4], ['s-60.m4s', 6, 4], ['s-100.m4s', 10, 2]]);
  const b = parseMpd(mpd(`<AdaptationSet contentType="video" mimeType="video/mp4"><Representation id="1" bandwidth="1" height="480"><BaseURL>tout.mp4</BaseURL><SegmentBase indexRange="0-9"/></Representation></AdaptationSet>`), U + 'x.mpd', DOMParser);
  check('fichier unique', b.videos[0].segments[0].whole && b.videos[0].segments[0].url === U + 'media/tout.mp4');
  check('DRM : verrouillé', parseMpd(mpd(`<AdaptationSet mimeType="video/mp4"><ContentProtection schemeIdUri="urn:uuid:edef8ba9"/>${rep('v', 1, 2)}</AdaptationSet>`), U, DOMParser).locked);
  check('direct', parseMpd(mpd('', '').replace('static', 'dynamic'), U, DOMParser).live);
  const p = (d, f) => `<Period duration="PT${d}S"><AdaptationSet mimeType="video/mp4"><SegmentTemplate duration="5" media="${f}-$Number$.m4s"/>${rep(f, 640, 360)}</AdaptationSet></Period>`;
  const c = parseMpd(`<MPD xmlns="x" type="static">${p(10, 'a')}${p(5, 'pub')}</MPD>`, U, DOMParser);
  eq('périodes enchaînées', [c.duration, c.videos.length, c.videos[0].segments.map((s) => [s.group, s.start])], [15, 1, [[0, 0], [0, 5], [1, 10]]]);
}

// ---------- Fabrique de flux MPEG-TS ----------
const SPS = hex('274d401fa9181e02dd8035010101b6c2b5ef7c04'), PPS = hex('28de09c8'), SC = [0, 0, 0, 1];
const stamp = (v, tag) => { const x = ((v % 2 ** 33) + 2 ** 33) % 2 ** 33; const hi = Math.floor(x / 2 ** 30), mid = Math.floor(x / 2 ** 15) & 0x7fff, lo = x % 2 ** 15; return [(tag << 4) | (hi << 1) | 1, mid >> 7, ((mid & 127) << 1) | 1, lo >> 7, ((lo & 127) << 1) | 1]; };
const pes = (id, pts, dts, body) => { const h = dts === pts ? [0x80, 5, ...stamp(pts, 2)] : [0xc0, 10, ...stamp(pts, 3), ...stamp(dts, 1)]; return cat([0, 0, 1, id, 0, 0, 0x80], h, body); };
const packets = (pid, data) => { const out = []; for (let o = 0, first = true; o < data.length; first = false) { const n = Math.min(184, data.length - o), pad = 184 - n; out.push(0x47, (first ? 0x40 : 0) | (pid >> 8), pid & 255, pad ? 0x30 : 0x10, ...(pad ? [pad - 1, ...(pad > 1 ? [0, ...Array(pad - 2).fill(255)] : [])] : []), ...data.slice(o, o + n)); o += n; } return out; };
const psi = (pid, b) => packets(pid, [0, ...b, ...Array(183 - b.length).fill(255)]);
const PAT = psi(0, [0, 0xb0, 13, 0, 1, 0xc1, 0, 0, 0, 1, 0xe1, 0, 0, 0, 0, 0]);
const pmt = (types) => psi(256, [2, 0xb0, 13 + types.length * 5, 0, 1, 0xc1, 0, 0, 0xe1, 1, 0xf0, 0, ...types.flatMap((t, i) => [t, 0xe1, i + 1, 0xf0, 0]), 0, 0, 0, 0]);
const slice = (key, n, first = true) => [...SC, key ? 0x65 : 0x41, first ? 0x88 : 0x28, ...Array(40).fill(n + 2)];
const frame = (n, key) => [...SC, 9, 0xf0, ...(key ? [...SC, ...SPS, ...SC, ...PPS] : []), ...slice(key, n)];
const aac = (n, size = 20) => { const L = size + 7; return [0xff, 0xf1, 0x4c, 0x80 | (L >> 11), (L >> 3) & 255, ((L & 7) << 5) | 31, 0xfc, ...Array(size).fill(n)]; }; // 48 kHz, stéréo
/** Morceau de nv images à 25 i/s et na sons, à partir de l'heure t (90 kHz). */
const tsSeg = (t, nv = 25, na = 47, { tail = false } = {}) => {
  let out = [...PAT, ...pmt([0x1b, 0x0f])];
  for (let i = 0; i < nv; i++) {
    // tail : la dernière tranche d'une image est rangée dans le paquet suivant.
    const body = [...(tail && i ? slice(false, i - 1, false) : []), ...frame(i, i === 0)];
    out = out.concat(packets(257, pes(0xe0, t + i * 3600 + 3600, t + i * 3600, body)));
  }
  for (let i = 0; i < na; i += 8) { const b = []; for (let k = i; k < Math.min(na, i + 8); k++) b.push(...aac(k & 127)); out = out.concat(packets(258, pes(0xc0, t + 3600 + i * 1920, t + 3600 + i * 1920, b))); }
  return Uint8Array.from(out);
};
const collect = (bytes, opts = {}) => { const s = { video: [], audio: [], conf: [] }; const r = new TsReader({ onConfig: (k, c) => s.conf.push([k, c.width || 0, c.height || 0, c.scale]), onSample: (k, x) => s[k].push(x), ...opts }); for (const b of [bytes].flat()) { r.push(b); r.end(); } r.flush(); return s; };

console.log('Découpe MPEG-TS');
{
  const s = collect(tsSeg(90000));
  eq('configuration lue', s.conf, [['video', 960, 720, 90000], ['audio', 0, 0, 48000]]);
  eq('images et sons', [s.video.length, s.audio.length, s.video.filter((x) => x.key).length], [25, 47, 1]);
  eq('horloges', [s.video[0].dts, s.video[0].pts, s.video[24].dts, s.audio[0].pts, s.audio[46].pts], [90000, 93600, 90000 + 24 * 3600, 49920, 49920 + 46 * 1024]);
  check('image : longueur devant chaque unité, sans séparateur', new DataView(s.video[1].data.buffer).getUint32(0) === s.video[1].data.length - 4 && nalStarts(s.video[1].data).length === 0);
  const t = collect(tsSeg(0, 10, 0, { tail: true }));
  check('tranche rangée dans le paquet suivant', t.video.length === 10 && t.video[0].data.length === 2 * 46 && t.video[9].data.length === 46, t.video.map((x) => x.data.length).join());
  const b = tsSeg(0), c = collect([b.slice(0, 1000), b.slice(1000, 1111), b.slice(1111)].map((x) => x));
  check('paquet coupé entre deux lectures : pas de plantage', c.video.length > 20);
  const w = collect(tsSeg(2 ** 33 - 10 * 3600));
  check('compteur 33 bits qui repasse à zéro', w.video.every((x, i) => !i || x.dts - w.video[i - 1].dts === 3600) && w.audio.every((x, i) => !i || x.pts - w.audio[i - 1].pts === 1024));
  check('son seulement', collect(tsSeg(0), { audioOnly: true }).video.length === 0);
  eq('SPS', [parseSps(SPS).width, parseSps(SPS).height], [960, 720]);
  eq('en-tête AAC', (({ size, rate, channels }) => [size, rate, channels])(adts(Uint8Array.from(aac(1)), 0)), [27, 48000, 2]);
  let msg = '';
  try { collect(Uint8Array.from([...PAT, ...pmt([0x24, 0x0f])])); } catch (e) { msg = e.message; }
  eq('HEVC en TS : signalé', msg, 'codec');
}

// ---------- Lecture du MP4 produit ----------
const at = (b, o) => new DataView(b.buffer, b.byteOffset).getUint32(o);
function readMp4(b) {
  const top = boxes(b), moov = top.find((x) => x.type === 'moov');
  const find = (x, ...p) => p.reduce((y, t) => y && boxes(b, y.body, y.end).find((z) => z.type === t), x);
  const tracks = boxes(b, moov.body, moov.end).filter((x) => x.type === 'trak').map((t) => {
    const st = find(t, 'mdia', 'minf', 'stbl'), g = (n) => find(st, n), el = find(t, 'edts', 'elst');
    const n = at(b, g('stsz').body + 8), sizes = Array.from({ length: n }, (_, i) => at(b, g('stsz').body + 12 + i * 4));
    const chunks = Array.from({ length: at(b, g('stco').body + 4) }, (_, i) => at(b, g('stco').body + 8 + i * 4));
    const sc = Array.from({ length: at(b, g('stsc').body + 4) }, (_, i) => [0, 4, 8].map((k) => at(b, g('stsc').body + 8 + i * 12 + k)));
    const offs = [], desc = [];
    let k = 0;
    chunks.forEach((o, c) => { const e = sc.filter((x) => x[0] <= c + 1).pop(); for (let i = 0; i < e[1]; i++) { offs.push(o); desc.push(e[2]); o += sizes[k++]; } });
    const times = []; let dt = 0;
    for (let i = 0; i < at(b, g('stts').body + 4); i++) for (let c = at(b, g('stts').body + 8 + i * 8); c--; ) { times.push(dt); dt += at(b, g('stts').body + 12 + i * 8); }
    return { type: String.fromCharCode(...b.slice(find(t, 'mdia', 'hdlr').body + 8, find(t, 'mdia', 'hdlr').body + 12)), n, sizes, offs, desc, times, total: dt, scale: at(b, find(t, 'mdia', 'mdhd').body + 12), entries: at(b, g('stsd').body + 4), keys: g('stss') ? at(b, g('stss').body + 4) : null, edits: Array.from({ length: at(b, el.body + 4) }, (_, i) => [at(b, el.body + 8 + i * 12), at(b, el.body + 12 + i * 12) | 0]) };
  });
  return { top: top.map((x) => x.type), mdat: top.find((x) => x.type === 'mdat'), duration: at(b, find(moov, 'mvhd').body + 16) / 1000, tracks, end: top[top.length - 1].end === b.length };
}

console.log('Assemblage');
const server = (files) => async (url, range) => { const b = files[url]; if (!b) throw new Error('404 ' + url); return range ? { bytes: b.slice(range[0], range[1] + 1), total: b.length } : { bytes: b, total: 0 }; };
const segs = (list, extra = {}) => list.map((url, i) => ({ url, range: null, dur: 1, start: i, group: 0, init: null, pto: 0, ...extra[url] }));
const quick = { wait: 1 };
{
  const files = { a: tsSeg(900000), b: tsSeg(990000), c: tsSeg(1080000) }, sink = memorySink();
  let ticks = 0;
  const r = await streamToMp4({ tracks: [{ kind: 'video', segments: segs(['a', 'b', 'c']) }], fetcher: server(files), sink, title: 'Été', onProgress: () => ticks++, feedOptions: quick });
  const b = sink.bytes(), m = readMp4(b), [v, a] = m.tracks;
  eq('structure du fichier', [m.top, m.end, r.size === b.length, ticks], [['ftyp', 'mdat', 'moov'], true, true, 3]);
  eq('images et sons', [v.type, v.n, v.keys, a.type, a.n], ['vide', 75, 3, 'soun', 141]);
  check('durée de 3 s', Math.abs(m.duration - 3) < 0.06, m.duration);
  check('positions justes : longueur de la première unité', v.offs.every((o, i) => at(b, o) === v.sizes[i] - 4));
  check('positions justes : contenu du son', a.offs.every((o, i) => b[o] === (i % 47) && a.sizes[i] === 20));
  check('rythme régulier', v.times.every((t, i) => t === i * 3600) && v.total === 75 * 3600);
  eq('début : décalage des images B compensé', v.edits[v.edits.length - 1][1], 3600);
  check('titre', Buffer.from(b).includes(Buffer.from('Été')));
}
{
  // Publicité au milieu : horloge et réglages différents, puis retour.
  const files = { a: tsSeg(900000), pub: tsSeg(50), b: tsSeg(990000) }, sink = memorySink();
  await streamToMp4({ tracks: [{ kind: 'video', segments: segs(['a', 'pub', 'b'], { pub: { group: 1 }, b: { group: 2 } }) }], fetcher: server(files), sink, feedOptions: quick });
  const m = readMp4(sink.bytes());
  check('coupure annoncée : temps recollé', m.tracks[0].n === 75 && Math.abs(m.duration - 3) < 0.1 && m.tracks[0].times.every((t, i, l) => !i || (t > l[i - 1] && t - l[i - 1] < 7300)), m.duration);
  const s2 = memorySink();
  await streamToMp4({ tracks: [{ kind: 'video', segments: segs(['a', 'pub', 'b']) }], fetcher: server({ ...files, pub: tsSeg(900000 + 90000 * 500), b: tsSeg(900000 + 90000 * 501) }), sink: s2, feedOptions: quick });
  check('saut d\'horloge non annoncé', Math.abs(readMp4(s2.bytes()).duration - 3) < 0.2, readMp4(s2.bytes()).duration);
}
{
  const files = { a: tsSeg(0), b: tsSeg(90000) }, sink = memorySink();
  const r = await streamToMp4({ tracks: [{ kind: 'video', segments: segs(['a', 'b']) }], audioOnly: true, fetcher: server(files), sink, feedOptions: quick });
  eq('son seulement', [readMp4(sink.bytes()).tracks.map((t) => t.type), r.tracks[0].samples], [['soun'], 94]);
}

// ---------- MP4 fragmenté, fabriqué ----------
const be = (n) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255], fb = (t, v, f, ...p) => box(t, be(((v << 24) | f) >>> 0), ...p.map((x) => Uint8Array.from(x)));
const z = (n) => Array(n).fill(0), A4 = (s) => [...s].map((c) => c.charCodeAt(0));
const initOf = (id, kind, scale, entry, { elst = null } = {}) => cat(box('ftyp', Uint8Array.from(A4('iso6'))), box('moov', box('trak', fb('tkhd', 0, 3, z(8), be(id), z(60)), ...(elst != null ? [box('edts', fb('elst', 0, 0, be(1), be(0), be(elst), be(65536)))] : []), box('mdia', fb('mdhd', 0, 0, z(8), be(scale), z(8)), fb('hdlr', 0, 0, z(4), A4(kind), z(12)), box('minf', box('stbl', fb('stsd', 0, 0, be(1), box(entry, Uint8Array.from(z(90)))))))), box('mvex', fb('trex', 0, 0, be(id), be(1), be(1000), be(10), be(0x10000)))));
const fragOf = (id, time, n, fill, { first = 0x2000000, enc = false, cts = 1000 } = {}) => {
  const make = (off) => box('moof', fb('mfhd', 0, 0, be(1)), box('traf', fb('tfhd', 0, 0x20000, be(id)), fb('tfdt', 1, 0, be(0), be(time)), ...(enc ? [fb('senc', 0, 0, be(0))] : []), fb('trun', 1, 0x805, be(n), be(off), be(first), Array.from({ length: n }, (_, i) => be(i % 2 ? 0 : cts)).flat())));
  return cat(make(make(0).length + 8), box('mdat', Uint8Array.from(Array.from({ length: n }, (_, i) => Array(10).fill(fill + i)).flat())));
};
{
  const files = { vi: initOf(1, 'vide', 25000, 'avc1'), v0: fragOf(1, 50000, 25, 0), v1: fragOf(1, 75000, 25, 50), ai: initOf(1, 'soun', 48000, 'mp4a'), a0: fragOf(1, 96000, 40, 100, { cts: 0 }), a1: fragOf(1, 136000, 40, 150, { cts: 0 }) };
  const tr = (k) => ({ kind: k === 'v' ? 'video' : 'audio', segments: segs([k + '0', k + '1'], Object.fromEntries([0, 1].map((i) => [k + i, { init: { url: k + 'i', range: null } }]))) });
  const sink = memorySink();
  await streamToMp4({ tracks: [tr('v'), tr('a')], fetcher: server(files), sink, feedOptions: quick });
  const b = sink.bytes(), m = readMp4(b);
  eq('image et son séparés réunis', m.tracks.map((t) => [t.type, t.n, t.scale]), [['vide', 50, 25000], ['soun', 80, 48000]]);
  check('contenu à la bonne place', m.tracks[0].offs.every((o, i) => b[o] === (i < 25 ? i : 25 + i)) && m.tracks[1].offs.every((o, i) => b[o] === (i < 40 ? 100 + i : 110 + i)));
  eq('images clés', m.tracks[0].keys, 2);
  const o = m.tracks.map((t) => t.offs[0]), e = m.tracks.map((t) => t.offs[t.n - 1]);
  check('image et son entrelacés', o[1] < e[0]);
  check('départ du son aligné sur l\'image (40 ms d\'écart)', m.tracks[1].edits.length === 1 && m.tracks[0].edits.length === 2 && m.tracks[0].edits[0][0] === 40, JSON.stringify(m.tracks.map((t) => t.edits)));
  await rejects('morceau chiffré refusé', () => streamToMp4({ tracks: [tr('v')], fetcher: server({ ...files, v0: fragOf(1, 0, 2, 0, { enc: true }) }), sink: memorySink(), feedOptions: quick }), /protégée/);
  await rejects('piste chiffrée refusée', () => streamToMp4({ tracks: [tr('v')], fetcher: server({ ...files, vi: initOf(1, 'vide', 25000, 'encv') }), sink: memorySink(), feedOptions: quick }), /protégée/);
  const got = [];
  const r = new Fmp4Reader({ onConfig() {}, onSample: (k, s) => got.push(s) });
  const all = cat(initOf(1, 'vide', 1000, 'avc1', { elst: 1000 }), fragOf(1, 5000, 3, 0));
  for (let i = 0; i < all.length; i += 37) r.push(all.slice(i, i + 37));
  eq('lecture par petits bouts, décalage déclaré', got.map((s) => [s.dts, s.pts, s.key, s.data.length]), [[4000, 5000, true, 10], [5000, 5000, false, 10], [6000, 7000, false, 10]]);
}

console.log('Lecture des morceaux');
{
  const files = Object.fromEntries(Array.from({ length: 10 }, (_, i) => ['s' + i, Uint8Array.of(i)]));
  let now = 0, max = 0;
  const slow = async (u, r) => { now++; max = Math.max(max, now); await new Promise((ok) => setTimeout(ok, u === 's0' ? 20 : 2)); now--; return server(files)(u, r); };
  const s1 = memorySink();
  await streamToRaw({ segments: segs(Object.keys(files)), fetcher: slow, sink: s1, feedOptions: quick });
  eq('ordre gardé, 4 à la fois', [[...s1.bytes()], max], [[0, 1, 2, 3, 4, 5, 6, 7, 8, 9], 4]);
  let fails = 2;
  const flaky = async (u, r) => { if (u === 's3' && fails-- > 0) throw new Error('réseau'); return server(files)(u, r); };
  const s2 = memorySink();
  check('réessaie', (await streamToRaw({ segments: segs(Object.keys(files)), fetcher: flaky, sink: s2, feedOptions: quick })).missing === 0 && s2.bytes().length === 10);
  const hole = (bad) => streamToRaw({ segments: segs(Object.keys(files)), fetcher: async (u, r) => { if (bad.includes(u)) throw new Error('404'); return server(files)(u, r); }, sink: memorySink(), feedOptions: quick });
  eq('un morceau absent : toléré et compté', (await hole(['s4'])).missing, 1);
  await rejects('trop de morceaux absents : abandon', () => hole(['s4', 's5', 's6']), /404/);
  await rejects('premier morceau absent : abandon', () => hole(['s0']), /404/);
  const big = new Uint8Array(CHUNK * 2 + 5).map((_, i) => i % 251), asked = [], s3 = memorySink();
  await streamToRaw({ segments: [{ url: 'big', whole: true, start: 0, dur: 10 }], fetcher: async (u, r) => { asked.push(r); return server({ big })(u, r); }, sink: s3, feedOptions: quick });
  check('gros fichier lu par tranches', asked.length === 3 && Buffer.from(s3.bytes()).equals(Buffer.from(big)), JSON.stringify(asked));
  const s4 = memorySink();
  await streamToRaw({ segments: [{ url: 'big', whole: true, start: 0, dur: 10 }], fetcher: async () => ({ bytes: big, total: 0 }), sink: s4, feedOptions: quick });
  check('serveur sans lecture partielle', s4.bytes().length === big.length);
  const ctrl = new AbortController();
  await rejects('arrêt', () => streamToRaw({ segments: segs(Object.keys(files)), fetcher: async (u, r) => { if (u === 's5') ctrl.abort(); return slow(u, r); }, sink: memorySink(), signal: ctrl.signal, feedOptions: { wait: 1, ahead: 1 } }), /Arrêté/);
  check('format inconnu', (() => { try { readerFor(Uint8Array.from(A4('RIFFxxxxWEBM'.repeat(20))), {}); return false; } catch (e) { return e.message === 'format'; } })());
}
{
  // Écriture : deux descriptions pour une même piste.
  const sink = memorySink(), w = new Mp4Writer(sink), c = (n) => ({ kind: 'video', scale: 1000, width: 2, height: 2, entry: box('avc1', Uint8Array.of(n)) });
  await w.start(); w.config('video', c(1)); await w.sample('video', { dts: 0, pts: 0, dur: 40, key: true, data: Uint8Array.of(1) }); w.config('video', c(2)); await w.sample('video', { dts: 0, pts: 0, dur: 40, key: true, data: Uint8Array.of(2) });
  await w.finish();
  const t = readMp4(sink.bytes()).tracks[0];
  eq('changement de réglages, horaires toujours croissants', [t.entries, t.desc, t.times], [2, [1, 2], [0, 1]]);
  await rejects('rien à écrire', async () => { const x = new Mp4Writer(memorySink()); await x.start(); await x.finish(); }, /Aucune image/);
}

console.log('Repérage');
{
  const data = { page: 'https://site.fr/film', title: 'Film', poster: 'p.jpg', players: [{ area: 5, poster: 'q.jpg' }], subs: [], items: [
    { url: 'https://cdn.fr/a/init-1.mp4', how: 'réseau' }, { url: 'https://cdn.fr/a/seg_0001.mp4', how: 'réseau' }, { url: 'https://cdn.fr/a/master.m3u8?t=1', how: 'code' }, { url: 'https://cdn.fr/bande.mp4', how: 'lien', label: 'Bande-annonce' }, { url: 'https://r1.googlevideo.com/videoplayback.mp4', how: 'réseau' }] };
  const l = sortFound([{ frameId: 0, data }, { frameId: 7, data: { ...data, items: [data.items[2]] } }]);
  eq('flux d\'abord, morceaux et doublons écartés', l.map((x) => [x.kind, x.title, x.frameId]), [['hls', 'Film', 0], ['file', 'Bande-annonce', 0]]);
  eq('type d\'adresse', [kindOf('https://x/a.M3U8?b'), kindOf('https://x/a.mpd'), kindOf('https://x/a.mp4#m3u8')], ['hls', 'dash', 'file']);
  eq('services fermés', [closedService('https://www.youtube.com/watch?v=1'), closedService('https://music.youtube.com/'), closedService('https://notyoutube.com/'), closedService('https://www.netflix.com/x')], ['YouTube', 'YouTube', '', 'Netflix']);
  const texts = { 'https://c/m.m3u8': '#EXTM3U\n#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="a",NAME="VF",LANGUAGE="fr",URI="fr.m3u8"\n#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="a",NAME="VO",LANGUAGE="en",URI="en.m3u8"\n#EXT-X-STREAM-INF:BANDWIDTH=800000,RESOLUTION=640x360,AUDIO="a"\nv.m3u8', 'https://c/v.m3u8': '#EXTM3U\n#EXTINF:10,\n1.ts\n#EXT-X-ENDLIST', 'https://c/en.m3u8': '#EXTM3U\n#EXTINF:10,\nen1.aac\n#EXT-X-ENDLIST', 'https://c/html.m3u8': '<html>' };
  const net = { text: async (u) => texts[u], head: async () => ({ size: 5, type: 'text/html; charset=utf-8', direct: true }) };
  const x = await inspect({ url: 'https://c/m.m3u8', kind: 'hls' }, net);
  eq('flux ouvert', [x.duration, x.live, x.langs.map((a) => a.name), x.children.includes('https://c/v.m3u8'), estimate(x, x.qualities[0])], [10, false, ['VF', 'VO'], true, 1000000]);
  const tr = await pickTracks(x, x.qualities[0], x.langs[1].id, net);
  eq('langue choisie', tr.map((t) => [t.kind, t.segments[0].url]), [['video', 'https://c/1.ts'], ['audio', 'https://c/en1.aac']]);
  const Q = [1080, 480, 180].map((height) => ({ height, bandwidth: height * 1000 }));
  eq('son seul : source la plus légère', [soundSource({ kind: 'hls', qualities: Q }, Q[0]).height, soundSource({ kind: 'hls', qualities: Q, sounds: [{ id: 's', bandwidth: 1 }] }, Q[0]).id, soundSource({ kind: 'hls', qualities: Q }, Q[2]).height, soundSource({ kind: 'dash', qualities: Q }, Q[0]).height], [480, 's', 180, 1080]);
  await rejects('page au lieu d\'un flux', () => inspect({ url: 'https://c/html.m3u8', kind: 'hls' }, net), /illisible/);
  await rejects('page au lieu d\'un fichier', () => inspect({ url: 'https://c/a.mp4', kind: 'file' }, net), /ne mène pas/);
  eq('accueil : adresse de vidéo', detectText('https://cdn.fr/film/master.m3u8?t=2').actions[0].module, 'videos');
}

console.log(`\n${passed} vérifications réussies, ${failed} échec(s)`);
process.exit(failed ? 1 : 0);
