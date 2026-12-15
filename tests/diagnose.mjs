// Tests du diagnostic vidéo : format, protection, réseau, expiration, explication. Aucune clé n'est jamais demandée.
import { JSDOM } from 'jsdom';
import { dashProtection, detectFormat, diagnose, explain, facts, fileProtection, hlsProtection, linkLife, mergeProtection, safeUrl, toText } from '../extension/src/modules/videos/lib/diagnose.js';
import { makeNet } from '../extension/src/modules/videos/net.js';

let passed = 0, failed = 0;
const check = (name, cond, extra = '') => (cond ? passed++ : (failed++, console.log('  ECHEC  ' + name + (extra !== '' ? '  ->  ' + extra : ''))));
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
  eq('par le contenu', [B('#EXTM3U\n'), B('<?xml version="1.0"?>\n<MPD xmlns="x">'), mp4, B([...mp4], [...bx('moov', [...bx('mvex', [0])])]), bx('moof', [0]), B([0x1a, 0x45, 0xdf, 0xa3], '....webm'), B([0x1a, 0x45, 0xdf, 0xa3], 'matroska'), B([0x47], Array(187).fill(0), [0x47]), B('ID3'), B('OggS'), B('<!DOCTYPE html><p>'), B('{"error":1}'), B(), B('WEBVTT\n'), B([1, 2, 3, 4, 5, 6, 7, 8, 9])].map(detectFormat),
    ['hls', 'dash', 'mp4', 'fmp4', 'fmp4', 'webm', 'mkv', 'ts', 'mp3', 'ogg', 'html', 'json', 'empty', 'vtt', 'unknown']);
}

console.log('Protection');
const FP = '#EXTM3U\n#EXT-X-KEY:METHOD=SAMPLE-AES,URI="skd://abc",KEYFORMAT="com.apple.streamingkeydelivery",KEYFORMATVERSIONS="1"\n#EXTINF:6,\na.ts\n#EXT-X-ENDLIST';
const AES = '#EXTM3U\n#EXT-X-KEY:METHOD=AES-128,URI="https://cles.fr/k?token=SECRET"\n#EXTINF:6,\na.ts\n#EXT-X-ENDLIST';
const WV = 'edef8ba9-79d6-4ace-a3c8-27dcd51d21ed', PR = '9a04f079-9840-4286-ab92-e65be0885f95';
{
  eq('HLS FairPlay', hlsProtection(FP), { level: 'drm', systems: ['FairPlay (Apple)'], schemes: [], methods: ['SAMPLE-AES'] });
  eq('HLS AES-128 : chiffré, pas un DRM', [hlsProtection(AES).level, hlsProtection(AES).methods], ['aes', ['AES-128']]);
  eq('HLS Widevine et PlayReady', hlsProtection(`#EXT-X-SESSION-KEY:METHOD=SAMPLE-AES-CTR,KEYFORMAT="urn:uuid:${WV}",URI="data:x"\n#EXT-X-KEY:METHOD=SAMPLE-AES-CTR,URI="data:y",KEYFORMAT="com.microsoft.playready"`).systems, ['Widevine (Google)', 'PlayReady (Microsoft)']);
  eq('HLS sans clé', [hlsProtection('#EXTM3U\n#EXT-X-KEY:METHOD=NONE').level, hlsProtection('#EXTM3U').level], ['none', 'none']);
  const mpd = (x) => `<MPD xmlns="urn:mpeg:dash:schema:mpd:2011" xmlns:cenc="urn:mpeg:cenc:2013"><Period><AdaptationSet mimeType="video/mp4">${x}<Representation id="v" bandwidth="1" height="360"><BaseURL>v.mp4</BaseURL></Representation></AdaptationSet></Period></MPD>`;
  eq('DASH', dashProtection(mpd(`<ContentProtection schemeIdUri="urn:mpeg:dash:mp4protection:2011" value="cbcs"/><ContentProtection schemeIdUri="urn:uuid:${PR.toUpperCase()}"/><ContentProtection schemeIdUri="urn:uuid:00000000-0000-0000-0000-000000000000"/>`), DOMParser), { level: 'drm', systems: ['PlayReady (Microsoft)', 'Système non répertorié'], schemes: ['CBCS (AES-CBC, par motifs)'], methods: [] });
  eq('DASH libre', dashProtection(mpd(''), DOMParser).level, 'none');
  const pssh = bx('pssh', [0, 0, 0, 0], hex(WV), be(0));
  const enc = B([...bx('ftyp', 'iso6')], [...bx('moov', [...bx('encv', [...bx('sinf', [...bx('schm', be(0), 'cenc', be(65536))])])], [...pssh])]);
  eq('fichier MP4 chiffré', fileProtection(enc), { level: 'drm', systems: ['Widevine (Google)'], schemes: ['CENC (AES-CTR)'], methods: [] });
  eq('fichier libre, le mot « pssh » dans les données ne suffit pas', fileProtection(B([...bx('ftyp', 'isom')], 'xxxxpssh du texte quelconque ici et encore')).level, 'none');
  eq('WebM chiffré', fileProtection(B([0x1a, 0x45, 0xdf, 0xa3], 'webm', [0x50, 0x35, 0x88, 0x47, 0xe2, 0x81, 1])).level, 'drm');
  eq('le plus strict l\'emporte', mergeProtection(hlsProtection(AES), hlsProtection(FP), null).level, 'drm');
}

console.log('Validité du lien');
{
  const L = (u) => { const l = linkLife(u, NOW); return l && [l.expired, Math.round((l.at - NOW) / 60000)]; };
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  eq('paramètre simple', [L(`https://x/v.mp4?expires=${sec - 600}`), L(`https://x/v.mp4?Expires=${sec + 600}&Signature=a`)], [[true, -10], [false, 10]]);
  eq('Akamai, dans le chemin ou un jeton', [L(`https://x/exp=${sec - 60}~acl=%2F*~hmac=ab/v.m3u8`), L(`https://x/v.m3u8?hdnts=st=1~exp=${sec + 3600}~acl=/*`)], [[true, -1], [false, 60]]);
  eq('Amazon S3', L('https://x/v.mp4?X-Amz-Date=20261214T110000Z&X-Amz-Expires=1800'), [true, -30]);
  eq('CloudFront', L('https://x/v.mp4?Policy=' + Buffer.from(JSON.stringify({ Statement: [{ Condition: { DateLessThan: { 'AWS:EpochTime': sec + 120 } } }] })).toString('base64').replace(/\+/g, '-').replace(/=/g, '_').replace(/\//g, '~')), [false, 2]);
  eq('JWT', L(`https://x/v.m3u8?token=${b64({ alg: 'HS256' })}.${b64({ exp: sec - 120 })}.sig`), [true, -2]);
  eq('rien à lire, ou nombre quelconque', [L('https://x/v.mp4'), L('https://x/v.mp4?id=1234567890&size=99'), L('https://x/v.mp4?e=5'), L('pas une adresse')], [null, null, null, null]);
}

console.log('Examen complet');
const O = 'https://cdn.fr/';
const netOf = (files, log = []) => ({ log, sample: async (u) => { log.push(u.replace(O, '')); const x = files[u.replace(O, '').split('?')[0]]; if (typeof x === 'number') throw Object.assign(new Error('refus'), { status: x, retryAfter: x === 429 ? 120 : 0 }); if (x == null) throw new Error(''); return { bytes: typeof x === 'string' ? B(x) : x, type: 'video/x', status: 200, via: 'direct' }; } });
const run = (u, files, o = {}, log) => diagnose({ url: O + u }, netOf(files, log), { Parser: DOMParser, now: NOW, ...o });
const MASTER = '#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=1,RESOLUTION=640x360\nv.m3u8';
const FREE = '#EXTM3U\n#EXTINF:6,\na.ts\n#EXT-X-ENDLIST', TS = B([0x47], Array(187).fill(0), [0x47]);
{
  const ok = await run('m.m3u8', { 'm.m3u8': MASTER, 'v.m3u8': FREE, 'a.ts': TS });
  eq('flux libre', [ok.verdict.code, ok.verdict.blocked, ok.format, ok.piece, ok.duration, ok.probes.length], ['ok', false, 'hls', 'ts', 6, 3]);
  const log = [], a = await run('m.m3u8', { 'm.m3u8': MASTER, 'v.m3u8': AES, 'a.ts': B('zzzzzzzzz') }, {}, log);
  eq('clé annoncée dans la liste d\'une qualité', [a.verdict.code, a.protection.methods], ['aes', ['AES-128']]);
  check('la clé n\'est jamais demandée', !log.some((u) => /cles/.test(u)) && log.join() === 'm.m3u8,v.m3u8,a.ts', log.join());
  const d = await run('m.m3u8', { 'm.m3u8': FP, 'a.ts': TS });
  check('DRM nommé et expliqué', d.verdict.code === 'drm' && /FairPlay/.test(d.verdict.why) && d.verdict.todo.length >= 2);
  const codes = {};
  for (const s of [400, 401, 402, 403, 404, 410, 429, 451, 500, 503]) codes[s] = (await run('v.mp4', { 'v.mp4': s })).verdict.code;
  eq('erreurs du serveur', codes, { 400: 'http', 401: 'auth', 402: 'paid', 403: 'forbidden', 404: 'gone', 410: 'gone', 429: 'busy', 451: 'legal', 500: 'server', 503: 'server' });
  check('délai annoncé par le serveur', /2 min/.test((await run('v.mp4', { 'v.mp4': 429 })).verdict.why));
  eq('aucune réponse', (await run('v.mp4', {})).verdict.code, 'network');
  const x = await run(`v.mp4?expires=${sec - 7200}`, { 'v.mp4': 403 });
  check('403 avec lien périmé : c\'est l\'expiration', x.verdict.code === 'expired' && /2 h/.test(x.verdict.why), x.verdict.why);
  eq('403 avec lien encore valable', (await run(`v.mp4?expires=${sec + 7200}`, { 'v.mp4': 403 })).verdict.code, 'forbidden');
  eq('lien périmé mais accepté : rien à dire', (await run(`v.mp4?expires=${sec - 7200}`, { 'v.mp4': bx('ftyp', 'isom') })).verdict.code, 'ok');
  check('lien qui expire bientôt', /10 min/.test((await run(`v.mp4?expires=${sec + 600}`, { 'v.mp4': bx('ftyp', 'isom') })).verdict.todo[0]));
  const p = await run('m.m3u8', { 'm.m3u8': MASTER, 'v.m3u8': FREE, 'a.ts': 403 });
  check('seuls les morceaux sont refusés', p.verdict.code === 'forbidden' && /premier morceau/.test(p.verdict.why));
  eq('page de connexion à la place', (await run('v.mp4', { 'v.mp4': '<html>login' })).verdict.code, 'notvideo');
  eq('direct', (await run('v.m3u8', { 'v.m3u8': '#EXTM3U\n#EXTINF:6,\na.ts', 'a.ts': TS })).verdict.code, 'live');
  const log2 = [], y = await diagnose({ url: 'https://www.youtube.com/watch?v=1' }, netOf({}, log2), { service: 'YouTube' });
  check('service fermé : expliqué, sans aucune requête', y.verdict.code === 'service' && /Premium/.test(y.verdict.todo[0]) && !log2.length);
  eq('lecteur verrouillé', explain({ pageLocked: true, probes: [] }).code, 'drm');
  eq('flux DASH vide', (await run('x.mpd', { 'x.mpd': '<MPD xmlns="x"></MPD>' })).verdict.code, 'notvideo');
}

console.log('Rapport');
{
  eq('adresse sans jeton', [safeUrl('https://x.fr/a/v.mp4?token=SECRET'), safeUrl('https://x.fr/exp=1~hmac=SECRET/v.m3u8')], ['https://x.fr/a/v.mp4?…', 'https://x.fr/…/v.m3u8']);
  const d = await run(`v.mp4?expires=${sec - 60}&token=SECRET`, { 'v.mp4': 403 }), t = toText(d);
  check('texte : cause, solutions, détails, aucun secret', /a expiré/.test(t) && /Que faire/.test(t) && /403 : accès refusé/.test(t) && !/SECRET/.test(t), t);
  check('détails d\'un flux', facts(await run('m.m3u8', { 'm.m3u8': FP, 'a.ts': TS })).some(([k, v]) => k === 'Système' && v === 'FairPlay (Apple)'));
  check('protection non vérifiée si rien n\'a été lu', facts(d).find(([k]) => k === 'Protection')[1] === 'Non vérifiée');
}

console.log('Réseau');
{
  let pulled = 0;
  globalThis.fetch = async (u) => {
    if (u === 'gros') return new Response(new ReadableStream({ pull(c) { pulled++; c.enqueue(new Uint8Array(1000)); } }), { headers: { 'content-type': 'video/mp4' } });
    return new Response('', { status: +u, headers: { 'retry-after': '30' } });
  };
  globalThis.chrome = { scripting: { executeScript: async () => [{ result: { error: 'HTTP 403', status: 403 } }] } };
  const n = makeNet({ tabId: 1, tries: 0 }), s = await n.sample('gros', 5000);
  check('ne lit que le début, même si le serveur envoie tout', s.bytes.length === 5000 && pulled < 10, pulled);
  const e = await n.sample('429', 10).catch((x) => x);
  eq('code et délai transmis', [e.status, e.retryAfter], [429, 30]);
  globalThis.fetch = async () => { throw new TypeError('Failed to fetch'); };
  eq('refus vu par la page', (await n.sample('x', 10).catch((x) => x)).status, 403);
}

console.log(`\n${passed} vérifications réussies, ${failed} échec(s)`);
process.exit(failed ? 1 : 0);
