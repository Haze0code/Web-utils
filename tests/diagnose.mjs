// Tests of the video diagnosis: format, protection, network, expiry, explanation. No key is ever requested.
import { JSDOM } from 'jsdom';
import { dashProtection, detectFormat, diagnose, explain, facts, fileProtection, hlsProtection, linkLife, mergeProtection, safeUrl, toText } from '../extension/src/modules/videos/lib/diagnose.js';
import { makeNet } from '../extension/src/modules/videos/net.js';

let passed = 0, failed = 0;
const check = (name, cond, extra = '') => (cond ? passed++ : (failed++, console.log('  FAIL  ' + name + (extra !== '' ? '  ->  ' + extra : ''))));
const eq = (name, a, b) => check(name, JSON.stringify(a) === JSON.stringify(b), JSON.stringify(a) + '  attendu  ' + JSON.stringify(b));
const { DOMParser } = new JSDOM('').window;
const B = (...a) => Uint8Array.from(a.flatMap((x) => (typeof x === 'string' ? [...x].map((c) => c.charCodeAt(0)) : x)));
const hex = (s) => s.replace(/-/g, '').match(/../g).map((x) => parseInt(x, 16));
const be = (n) => [(n >> 24) & 255, (n >> 16) & 255, (n >> 8) & 255, n & 255];
const bx = (t, ...p) => { const b = B(...p); return B(be(b.length + 8), t, [...b]); };
const NOW = Date.UTC(2026, 11, 14, 12), sec = NOW / 1000;

console.log('Format');
{
  const mp4 = bx('ftyp', 'isom');
  eq('from the content', [B('#EXTM3U\n'), B('<?xml version="1.0"?>\n<MPD xmlns="x">'), mp4, B([...mp4], [...bx('moov', [...bx('mvex', [0])])]), bx('moof', [0]), B([0x1a, 0x45, 0xdf, 0xa3], '....webm'), B([0x1a, 0x45, 0xdf, 0xa3], 'matroska'), B([0x47], Array(187).fill(0), [0x47]), B('ID3'), B('OggS'), B('<!DOCTYPE html><p>'), B('{"error":1}'), B(), B('WEBVTT\n'), B([1, 2, 3, 4, 5, 6, 7, 8, 9])].map(detectFormat),
    ['hls', 'dash', 'mp4', 'fmp4', 'fmp4', 'webm', 'mkv', 'ts', 'mp3', 'ogg', 'html', 'json', 'empty', 'vtt', 'unknown']);
}

console.log('Protection');
const FP = '#EXTM3U\n#EXT-X-KEY:METHOD=SAMPLE-AES,URI="skd://abc",KEYFORMAT="com.apple.streamingkeydelivery",KEYFORMATVERSIONS="1"\n#EXTINF:6,\na.ts\n#EXT-X-ENDLIST';
const AES = '#EXTM3U\n#EXT-X-KEY:METHOD=AES-128,URI="https://cles.fr/k?token=SECRET"\n#EXTINF:6,\na.ts\n#EXT-X-ENDLIST';
const WV = 'edef8ba9-79d6-4ace-a3c8-27dcd51d21ed', PR = '9a04f079-9840-4286-ab92-e65be0885f95';
{
  eq('HLS FairPlay', hlsProtection(FP), { level: 'drm', systems: ['FairPlay (Apple)'], schemes: [], methods: ['SAMPLE-AES'] });
  eq('HLS AES-128: encrypted, not a DRM', [hlsProtection(AES).level, hlsProtection(AES).methods], ['aes', ['AES-128']]);
  eq('HLS Widevine and PlayReady', hlsProtection(`#EXT-X-SESSION-KEY:METHOD=SAMPLE-AES-CTR,KEYFORMAT="urn:uuid:${WV}",URI="data:x"\n#EXT-X-KEY:METHOD=SAMPLE-AES-CTR,URI="data:y",KEYFORMAT="com.microsoft.playready"`).systems, ['Widevine (Google)', 'PlayReady (Microsoft)']);
  eq('HLS without a key', [hlsProtection('#EXTM3U\n#EXT-X-KEY:METHOD=NONE').level, hlsProtection('#EXTM3U').level], ['none', 'none']);
  const mpd = (x) => `<MPD xmlns="urn:mpeg:dash:schema:mpd:2011" xmlns:cenc="urn:mpeg:cenc:2013"><Period><AdaptationSet mimeType="video/mp4">${x}<Representation id="v" bandwidth="1" height="360"><BaseURL>v.mp4</BaseURL></Representation></AdaptationSet></Period></MPD>`;
  eq('DASH', dashProtection(mpd(`<ContentProtection schemeIdUri="urn:mpeg:dash:mp4protection:2011" value="cbcs"/><ContentProtection schemeIdUri="urn:uuid:${PR.toUpperCase()}"/><ContentProtection schemeIdUri="urn:uuid:00000000-0000-0000-0000-000000000000"/>`), DOMParser), { level: 'drm', systems: ['PlayReady (Microsoft)', 'Unlisted system'], schemes: ['CBCS (AES-CBC, pattern)'], methods: [] });
  eq('free DASH', dashProtection(mpd(''), DOMParser).level, 'none');
  const pssh = bx('pssh', [0, 0, 0, 0], hex(WV), be(0));
  const enc = B([...bx('ftyp', 'iso6')], [...bx('moov', [...bx('encv', [...bx('sinf', [...bx('schm', be(0), 'cenc', be(65536))])])], [...pssh])]);
  eq('encrypted MP4 file', fileProtection(enc), { level: 'drm', systems: ['Widevine (Google)'], schemes: ['CENC (AES-CTR)'], methods: [] });
  eq('free file, the word "pssh" in the data is not enough', fileProtection(B([...bx('ftyp', 'isom')], 'xxxxpssh du texte quelconque ici et encore')).level, 'none');
  eq('encrypted WebM', fileProtection(B([0x1a, 0x45, 0xdf, 0xa3], 'webm', [0x50, 0x35, 0x88, 0x47, 0xe2, 0x81, 1])).level, 'drm');
  eq('the strictest wins', mergeProtection(hlsProtection(AES), hlsProtection(FP), null).level, 'drm');
}

console.log('Link validity');
{
  const L = (u) => { const l = linkLife(u, NOW); return l && [l.expired, Math.round((l.at - NOW) / 60000)]; };
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  eq('simple parameter', [L(`https://x/v.mp4?expires=${sec - 600}`), L(`https://x/v.mp4?Expires=${sec + 600}&Signature=a`)], [[true, -10], [false, 10]]);
  eq('Akamai, in the path or a token', [L(`https://x/exp=${sec - 60}~acl=%2F*~hmac=ab/v.m3u8`), L(`https://x/v.m3u8?hdnts=st=1~exp=${sec + 3600}~acl=/*`)], [[true, -1], [false, 60]]);
  eq('Amazon S3', L('https://x/v.mp4?X-Amz-Date=20261214T110000Z&X-Amz-Expires=1800'), [true, -30]);
  eq('CloudFront', L('https://x/v.mp4?Policy=' + Buffer.from(JSON.stringify({ Statement: [{ Condition: { DateLessThan: { 'AWS:EpochTime': sec + 120 } } }] })).toString('base64').replace(/\+/g, '-').replace(/=/g, '_').replace(/\//g, '~')), [false, 2]);
  eq('JWT', L(`https://x/v.m3u8?token=${b64({ alg: 'HS256' })}.${b64({ exp: sec - 120 })}.sig`), [true, -2]);
  eq('nothing to read, or any number', [L('https://x/v.mp4'), L('https://x/v.mp4?id=1234567890&size=99'), L('https://x/v.mp4?e=5'), L('pas une adresse')], [null, null, null, null]);
}

console.log('Full examination');
const O = 'https://cdn.fr/';
const netOf = (files, log = []) => ({ log, sample: async (u) => { log.push(u.replace(O, '')); const x = files[u.replace(O, '').split('?')[0]]; if (typeof x === 'number') throw Object.assign(new Error('refused'), { status: x, retryAfter: x === 429 ? 120 : 0 }); if (x == null) throw new Error(''); return { bytes: typeof x === 'string' ? B(x) : x, type: 'video/x', status: 200, via: 'direct' }; } });
const run = (u, files, o = {}, log) => diagnose({ url: O + u }, netOf(files, log), { Parser: DOMParser, now: NOW, ...o });
const MASTER = '#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=1,RESOLUTION=640x360\nv.m3u8';
const FREE = '#EXTM3U\n#EXTINF:6,\na.ts\n#EXT-X-ENDLIST', TS = B([0x47], Array(187).fill(0), [0x47]);
{
  const ok = await run('m.m3u8', { 'm.m3u8': MASTER, 'v.m3u8': FREE, 'a.ts': TS });
  eq('free stream', [ok.verdict.code, ok.verdict.blocked, ok.format, ok.piece, ok.duration, ok.probes.length], ['ok', false, 'hls', 'ts', 6, 3]);
  const log = [], a = await run('m.m3u8', { 'm.m3u8': MASTER, 'v.m3u8': AES, 'a.ts': B('zzzzzzzzz') }, {}, log);
  eq('key announced in the list of a quality', [a.verdict.code, a.protection.methods], ['aes', ['AES-128']]);
  check('the key is never requested', !log.some((u) => /cles/.test(u)) && log.join() === 'm.m3u8,v.m3u8,a.ts', log.join());
  const d = await run('m.m3u8', { 'm.m3u8': FP, 'a.ts': TS });
  check('DRM named and explained', d.verdict.code === 'drm' && /FairPlay/.test(d.verdict.why) && d.verdict.todo.length >= 2);
  const codes = {};
  for (const s of [400, 401, 402, 403, 404, 410, 429, 451, 500, 503]) codes[s] = (await run('v.mp4', { 'v.mp4': s })).verdict.code;
  eq('server errors', codes, { 400: 'http', 401: 'auth', 402: 'paid', 403: 'forbidden', 404: 'gone', 410: 'gone', 429: 'busy', 451: 'legal', 500: 'server', 503: 'server' });
  check('delay announced by the server', /2 min/.test((await run('v.mp4', { 'v.mp4': 429 })).verdict.why));
  eq('no response', (await run('v.mp4', {})).verdict.code, 'network');
  const x = await run(`v.mp4?expires=${sec - 7200}`, { 'v.mp4': 403 });
  check('403 with an expired link: it is the expiry', x.verdict.code === 'expired' && /2 h/.test(x.verdict.why), x.verdict.why);
  eq('403 with a link that is still valid', (await run(`v.mp4?expires=${sec + 7200}`, { 'v.mp4': 403 })).verdict.code, 'forbidden');
  eq('link expired but accepted: nothing to say', (await run(`v.mp4?expires=${sec - 7200}`, { 'v.mp4': bx('ftyp', 'isom') })).verdict.code, 'ok');
  check('link about to expire', /10 min/.test((await run(`v.mp4?expires=${sec + 600}`, { 'v.mp4': bx('ftyp', 'isom') })).verdict.todo[0]));
  const p = await run('m.m3u8', { 'm.m3u8': MASTER, 'v.m3u8': FREE, 'a.ts': 403 });
  check('only the segments are refused', p.verdict.code === 'forbidden' && /first segment/.test(p.verdict.why));
  eq('login page instead', (await run('v.mp4', { 'v.mp4': '<html>login' })).verdict.code, 'notvideo');
  eq('live', (await run('v.m3u8', { 'v.m3u8': '#EXTM3U\n#EXTINF:6,\na.ts', 'a.ts': TS })).verdict.code, 'live');
  const log2 = [], y = await diagnose({ url: 'https://www.youtube.com/watch?v=1' }, netOf({}, log2), { service: 'YouTube' });
  check('closed service: explained, without any request', y.verdict.code === 'service' && /Premium/.test(y.verdict.todo[0]) && !log2.length);
  eq('locked player', explain({ pageLocked: true, probes: [] }).code, 'drm');
  eq('empty DASH stream', (await run('x.mpd', { 'x.mpd': '<MPD xmlns="x"></MPD>' })).verdict.code, 'notvideo');
}

console.log('Report');
{
  eq('address without token', [safeUrl('https://x.fr/a/v.mp4?token=SECRET'), safeUrl('https://x.fr/exp=1~hmac=SECRET/v.m3u8')], ['https://x.fr/a/v.mp4?…', 'https://x.fr/…/v.m3u8']);
  const d = await run(`v.mp4?expires=${sec - 60}&token=SECRET`, { 'v.mp4': 403 }), t = toText(d);
  check('text: cause, solutions, details, no secret', /expired/.test(t) && /What to do/.test(t) && /403: access refused/.test(t) && !/SECRET/.test(t), t);
  check('details of a stream', facts(await run('m.m3u8', { 'm.m3u8': FP, 'a.ts': TS })).some(([k, v]) => k === 'System' && v === 'FairPlay (Apple)'));
  check('protection not checked if nothing was read', facts(d).find(([k]) => k === 'Protection')[1] === 'Not checked');
}

console.log('Network');
{
  let pulled = 0;
  globalThis.fetch = async (u) => {
    if (u === 'gros') return new Response(new ReadableStream({ pull(c) { pulled++; c.enqueue(new Uint8Array(1000)); } }), { headers: { 'content-type': 'video/mp4' } });
    return new Response('', { status: +u, headers: { 'retry-after': '30' } });
  };
  globalThis.chrome = { scripting: { executeScript: async () => [{ result: { error: 'HTTP 403', status: 403 } }] } };
  const n = makeNet({ tabId: 1, tries: 0 }), s = await n.sample('gros', 5000);
  check('reads only the start, even if the server sends everything', s.bytes.length === 5000 && pulled < 10, pulled);
  const e = await n.sample('429', 10).catch((x) => x);
  eq('code and delay passed on', [e.status, e.retryAfter], [429, 30]);
  globalThis.fetch = async () => { throw new TypeError('Failed to fetch'); };
  eq('refusal seen by the page', (await n.sample('x', 10).catch((x) => x)).status, 403);
}

console.log(`\n${passed} checks passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
