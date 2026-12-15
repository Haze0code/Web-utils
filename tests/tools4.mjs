// Tests du cinquième lot : photos du Scraper, Studio image, accueil intelligent, Boîte à outils étendue, générateurs, captures habillées.
import { JSDOM } from 'jsdom';
import { createHmac, createPublicKey, createPrivateKey } from 'node:crypto';
import { baseName, clean, dedupeNames, extFor, imageColumns, imagesOfRows, looksLikeImage, originalCandidates, sniff } from '../extension/src/core/images.js';
import { plan, ratioCrop, targetType } from '../extension/src/modules/studio/lib/convert.js';
import { describeMeta, readMeta, stripMeta } from '../extension/src/modules/studio/lib/meta.js';
import { iconTags, makeIco, manifest, shareTags, wrapText } from '../extension/src/modules/studio/lib/ico.js';
import { optimizeSvg, shortPath, svgToDataUri, svgToJsx } from '../extension/src/modules/studio/lib/svg.js';
import { detectFile, detectText } from '../extension/src/panel/detect.js';
import { convertData, csvToJson, guessFormat, jsonToCsv, parseYaml } from '../extension/src/modules/toolbox/lib/data.js';
import { formatCss, formatMarkup, formatSql, guessLanguage, minifyCss, minifyMarkup, minifySql } from '../extension/src/modules/toolbox/lib/format.js';
import { ESCAPES, chmodOctal, chmodText, explainCron, hiddenChars, nextRuns, parseChmod, parseCron, searchHttp } from '../extension/src/modules/toolbox/lib/dev.js';
import { base32Decode, decryptBytes, decryptText, encryptBytes, encryptText, makeKeys, packFile, parseOtp, signJwt, totp, unpackFile } from '../extension/src/modules/toolbox/lib/secure.js';
import { cleanLink, cleanText, mockRows, slug, stats, toSql, transform } from '../extension/src/modules/toolbox/lib/text.js';
import { clampCss, contrast, gradientCss, hexToOklch, oklchToHex, shades, shadowCss, typeScale } from '../extension/src/modules/design/lib/css.js';
import { layout, makePdf } from '../extension/src/modules/capture/lib/decor.js';
import { bestType, clock } from '../extension/src/modules/capture/video.js';
import { searchModules } from '../extension/src/panel/groups.js';
import { modules } from '../extension/src/core/registry.js';

let passed = 0, failed = 0;
const check = (name, cond, extra = '') => (cond ? passed++ : (failed++, console.log('  ECHEC  ' + name + (extra !== '' ? '  ->  ' + extra : ''))));
const eq = (name, a, b) => check(name, JSON.stringify(a) === JSON.stringify(b), JSON.stringify(a) + '  attendu  ' + JSON.stringify(b));
const throws = (name, fn, re = /./) => { try { const r = fn(); check(name, false, 'aucune erreur : ' + JSON.stringify(r)); } catch (e) { check(name, re.test(e.message), e.message); } };
const rejects = async (name, p, re = /./) => { try { await p; check(name, false, 'aucune erreur'); } catch (e) { check(name, re.test(e.message), e.message); } };

console.log('Photos du Scraper');
{
  const cols = [{ key: 'a', name: 'titre', type: 'text' }, { key: 'b', name: 'lien', type: 'url' }, { key: 'c', name: 'image_url', type: 'image' }, { key: 'd', name: 'zoom', type: 'url' }];
  const rows = [{ a: 'Chaise', b: 'https://x.fr/chaise', c: 'https://cdn.x.fr/img?id=1', d: 'https://x.fr/z/1.webp' }, { a: 'Table', b: 'https://x.fr/table', c: 'https://cdn.x.fr/img?id=1', d: 'https://x.fr/z/2.webp' }, { a: 'Sans photo', b: '', c: '', d: '' }];
  eq('colonnes d\'images : type et extension', imageColumns(rows, cols).map((c) => c.key), ['c', 'd']);
  const im = imagesOfRows(rows, cols);
  check('images dédoublonnées, lignes gardées', im.length === 3 && im[0].rows.join() === '0,1');
  check('titre et page liée', im[0].title === 'Chaise' && im[0].link === 'https://x.fr/chaise');
  check('colonne sans image ignorée', imagesOfRows([{ a: 'x' }], [cols[0]]).length === 0);
  check('reconnaît une adresse d\'image', looksLikeImage('https://x.fr/a.JPG?v=2') && !looksLikeImage('https://x.fr/a.html') && !looksLikeImage('javascript:1.png') && looksLikeImage('data:image/png;base64,AA'));
  eq('original WordPress', originalCandidates('https://x.fr/wp/photo-300x200.jpg')[0], 'https://x.fr/wp/photo.jpg');
  eq('original Shopify', originalCandidates('https://x.fr/p/pull_300x300_crop_center.jpg?v=12')[0], 'https://x.fr/p/pull.jpg?v=12');
  eq('original Cloudinary', originalCandidates('https://res.cloudinary.com/d/image/upload/w_300,c_fill/v1/a.jpg')[0], 'https://res.cloudinary.com/d/image/upload/v1/a.jpg');
  eq('original Wikimedia', originalCandidates('https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/Chat.jpg/320px-Chat.jpg')[0], 'https://upload.wikimedia.org/wikipedia/commons/a/ab/Chat.jpg');
  eq('original Next.js', originalCandidates('https://x.fr/_next/image?url=%2Fimg%2Fa.png&w=640&q=75')[0], 'https://x.fr/img/a.png');
  eq('paramètres de taille retirés', originalCandidates('https://x.fr/a.jpg?w=200&v=3'), ['https://x.fr/a.jpg?v=3']);
  eq('adresse signée laissée intacte', originalCandidates('https://x.fr/a.jpg?w=200&signature=abc'), []);
  eq('sans variante', originalCandidates('https://x.fr/a.jpg'), []);
  eq('noms uniques sans casse', dedupeNames(['a.jpg', 'A.jpg', 'a.jpg', 'a-2.jpg']), ['a.jpg', 'A-2.jpg', 'a-3.jpg', 'a-2-2.jpg']);
  eq('nom de fichier sûr', clean('../a/b:c*? "d"...'), 'a b c d');
  eq('noms : titre, fichier, numéro', [baseName(im[0], 0), baseName({ url: 'https://x.fr/i/ma%20photo.jpg' }, 0, 'file'), baseName(im[0], 4, 'number', 120)], ['Chaise', 'ma photo', '005']);
  eq('extension : le type réel prime', [extFor('https://x.fr/a.jpg', 'image/webp'), extFor('https://x.fr/a.jpeg'), extFor('https://x.fr/a')], ['webp', 'jpg', 'jpg']);
  const B = (...a) => Uint8Array.from(a.flatMap((x) => (typeof x === 'string' ? [...x].map((c) => c.charCodeAt(0)) : [x])));
  eq('type réel du fichier', [sniff(B(0xff, 0xd8, 0xff)), sniff(B(0x89, 'PNG')), sniff(B('RIFF', 0, 0, 0, 0, 'WEBP')), sniff(B('<?xml version="1.0"?>\n<svg xmlns="x">')), sniff(B('<!doctype html><svg>'))], ['image/jpeg', 'image/png', 'image/webp', 'image/svg+xml', '']);
}

console.log('Studio image : cadrage et métadonnées');
{
  eq('carré centré', ratioCrop(400, 200, '1:1'), { x: 100, y: 0, w: 200, h: 200 });
  const p = plan(4000, 3000, { maxW: 1000 });
  check('réduction proportionnelle', p.w === 1000 && p.h === 750);
  check('jamais agrandi', plan(100, 50, { maxW: 1000 }).w === 100);
  const r = plan(400, 200, { rotate: 90, ratio: '1:1', maxW: 100 });
  check('rotation et proportion', r.w === 100 && r.h === 100 && r.sw === 200);
  const s = plan(400, 200, { rotate: 90 });
  check('rotation : dimensions échangées', s.w === 200 && s.h === 400);
  const t = plan(1600, 900, { rotate: 90, ratio: '16:9' });
  check('proportion après rotation', Math.abs(t.w / t.h - 16 / 9) < 0.02, t.w + 'x' + t.h);
  check('recadrage à la main', plan(1000, 500, { crop: { x: 0.1, y: 0.2, w: 0.5, h: 0.5 } }).sx === 100);
  eq('format de sortie', [targetType('keep', 'image/gif'), targetType('keep', 'image/jpeg'), targetType('image/webp', 'image/png')], ['image/png', 'image/jpeg', 'image/webp']);

  // JPG minimal avec EXIF : appareil, orientation 6, GPS (48°51'30" N, 2°17'40" O).
  const tiff = () => {
    const b = new Uint8Array(400), d = new DataView(b.buffer); let data = 200;
    b.set([0x49, 0x49]); d.setUint16(2, 42, true); d.setUint32(4, 8, true);
    const ent = (o, tag, type, n, v) => { d.setUint16(o, tag, true); d.setUint16(o + 2, type, true); d.setUint32(o + 4, n, true); v(o + 8); };
    const txt = (s) => (o) => { const z = s + '\0'; if (z.length <= 4) [...z].forEach((c, i) => (b[o + i] = c.charCodeAt(0))); else { d.setUint32(o, data, true); [...z].forEach((c, i) => (b[data + i] = c.charCodeAt(0))); data += z.length; } };
    const rat = (l) => (o) => { d.setUint32(o, data, true); for (const x of l) { d.setUint32(data, x, true); d.setUint32(data + 4, 1, true); data += 8; } };
    d.setUint16(8, 3, true);
    ent(10, 0x0110, 2, 7, txt('Pixel9')); ent(22, 0x0112, 3, 1, (o) => d.setUint16(o, 6, true)); ent(34, 0x8825, 4, 1, (o) => d.setUint32(o, 60, true));
    d.setUint16(60, 4, true);
    ent(62, 1, 2, 2, txt('N')); ent(74, 2, 5, 3, rat([48, 51, 30])); ent(86, 3, 2, 2, txt('W')); ent(98, 4, 5, 3, rat([2, 17, 40]));
    return b;
  };
  const seg = (m, data) => [0xff, m, (data.length + 2) >> 8, (data.length + 2) & 255, ...data];
  const asc = (x) => [...x].map((c) => c.charCodeAt(0));
  const pixels = [0xff, 0xda, 0, 4, 1, 2, 9, 8, 7, 0xff, 0xd9];
  const jpg = Uint8Array.from([0xff, 0xd8, ...seg(0xe0, asc('JFIF\0')), ...seg(0xe1, [...asc('Exif\0\0'), ...tiff()]), ...seg(0xe2, asc('ICC_PROFILE\0')), ...seg(0xfe, asc('Photo de Paul')), ...seg(0xdb, [1, 2, 3]), ...pixels]);
  const m = readMeta(jpg);
  check('EXIF : appareil et orientation', m.tags.Appareil === 'Pixel9' && m.tags.Orientation === 6, JSON.stringify(m.tags));
  check('GPS en degrés, ouest négatif', m.gps && Math.abs(m.gps.lat - 48.858333) < 1e-4 && Math.abs(m.gps.lon + 2.294444) < 1e-4, JSON.stringify(m.gps));
  check('commentaire lu', m.extras.some((x) => /Photo de Paul/.test(x)));
  const c = stripMeta(jpg), after = readMeta(c);
  check('retrait : plus de GPS, d\'appareil ni de commentaire', !after.gps && !after.tags.Appareil && !after.extras.length);
  check('orientation gardée pour ne pas coucher la photo', after.tags.Orientation === 6, JSON.stringify(after.tags));
  const txt = Buffer.from(c).toString('latin1');
  check('profil de couleurs et pixels intacts', txt.includes('ICC_PROFILE') && Buffer.from(c.slice(-pixels.length)).equals(Buffer.from(pixels)));
  check('présentation lisible', describeMeta({ tags: { 'Temps de pose': 0.004, Ouverture: 1.8, Focale: 26 } }).map((x) => x[1]).join(' ') === '1/250 s f/1,8 26 mm');
  const chunk = (type, data) => { const b = Buffer.alloc(12 + data.length); b.writeUInt32BE(data.length); b.write(type, 4, 'latin1'); Buffer.from(data).copy(b, 8); return b; };
  const png = new Uint8Array(Buffer.concat([Buffer.from([0x89, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', [0, 0, 0, 1]), chunk('tEXt', asc('Author\0Paul')), chunk('IDAT', [1, 2]), chunk('IEND', [])]));
  check('PNG : texte lu puis retiré', readMeta(png).extras[0] === 'Author : Paul' && readMeta(stripMeta(png)).bytes === 0 && Buffer.from(stripMeta(png)).includes('IDAT'));
  const rc = (type, data) => Buffer.concat([Buffer.from(type), Buffer.from([data.length, 0, 0, 0]), Buffer.from(data), Buffer.alloc(data.length & 1)]);
  const body = Buffer.concat([rc('VP8X', [0x0c, 0, 0, 0, 0, 0, 0, 0, 0, 0]), rc('VP8 ', [1, 2, 3]), rc('XMP ', asc('<x/>'))]);
  const webp = new Uint8Array(Buffer.concat([Buffer.from('RIFF'), Buffer.from([body.length + 4, 0, 0, 0]), Buffer.from('WEBP'), body]));
  const w2 = stripMeta(webp);
  check('WebP : XMP retiré, taille et indicateurs corrigés', readMeta(webp).bytes > 0 && readMeta(w2).bytes === 0 && new DataView(w2.buffer).getUint32(4, true) === w2.length - 8 && w2[20] === 0);
  throws('GIF refusé clairement', () => stripMeta(Uint8Array.from(asc('GIF89a'))), /JPG, PNG et WebP/);
}

console.log('Studio image : icônes, partage, SVG');
{
  const ico = makeIco([{ size: 16, png: Uint8Array.of(1, 2, 3) }, { size: 256, png: Uint8Array.of(4, 5) }]);
  const d = new DataView(ico.buffer);
  check('fichier .ico', d.getUint16(2, true) === 1 && d.getUint16(4, true) === 2 && ico[6] === 16 && ico[22] === 0 && d.getUint32(18, true) === 38 && ico[38] === 1 && d.getUint32(34, true) === 41 && ico[41] === 4);
  check('manifeste et balises', JSON.parse(manifest({ name: 'Été "x"' })).icons.length === 3 && iconTags('#fff').includes('apple-touch-icon'));
  check('balises de partage échappées', shareTags({ title: 'A "b" <c>' }).includes('A &quot;b&quot; &lt;c>'));
  eq('retour à la ligne avec points de suspension', wrapText('un deux trois quatre cinq', 9, (s) => s.length, 2), ['un deux', 'trois…']);
  eq('texte court intact', wrapText('un deux', 20, (s) => s.length, 2), ['un deux']);

  const w = new JSDOM('').window;
  const opt = (s, o) => optimizeSvg(s, o, w.DOMParser, w.XMLSerializer);
  eq('tracé raccourci', shortPath('M 10.12345 , 20.500 L 0.5 -0.25 z'), 'M10.12 20.5L.5-.25z');
  eq('drapeaux d\'arc collés', shortPath('M0 0a1.556 1.556 0 01.5.5'), 'M0 0a1.56 1.56 0 0 1 .5 .5');
  eq('tracé illisible laissé tel quel', shortPath('M10 20 L abc'), 'M10 20 L abc');
  eq('paramètres répétés', shortPath('m1,2,3,4'), 'm1 2 3 4');
  const src = `<?xml version="1.0"?><!-- Généré par X --><svg xmlns="http://www.w3.org/2000/svg" xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape" width="24" height="24" viewBox="0 0 24 24" inkscape:version="1.0"><metadata>x</metadata><!-- c --><g><path fill-opacity="1" d="M 1.23456 2.00000 L 3 4" onclick="x()"/></g><script>alert(1)</script></svg>`;
  const r = opt(src);
  check('allégé, sans script ni données d\'éditeur', !/inkscape|metadata|<!--|script|onclick|<g|fill-opacity/.test(r.svg) && r.svg.includes('d="M1.23 2L3 4"') && r.svg.includes('viewBox'), r.svg);
  check('taille libre', !/ width=/.test(opt(src, { dims: true }).svg));
  check('valeur par défaut gardée si un parent la change', opt('<svg xmlns="http://www.w3.org/2000/svg"><g fill-rule="evenodd"><path fill-rule="nonzero" d="M0 0"/></g></svg>').svg.includes('fill-rule="nonzero"'));
  check('petit repère : plus de décimales', opt('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"><path d="M0.12345 0.5"/></svg>').svg.includes('.12345'));
  check('espaces des textes gardés', opt('<svg xmlns="http://www.w3.org/2000/svg"><text>a <tspan>b</tspan> <tspan>c</tspan></text></svg>').svg.includes('</tspan> <tspan>'));
  throws('SVG invalide', () => opt('<div>'), /SVG valide/);
  check('data URI pour le CSS', svgToDataUri('<svg a="#1"/>') === "data:image/svg+xml,%3Csvg a='%231'/%3E");
  const jsx = svgToJsx('<svg class="a"><path stroke-width="2" style="fill-rule:evenodd;color:red"/></svg>');
  check('composant React', jsx.includes('className="a"') && jsx.includes('strokeWidth="2"') && jsx.includes('fillRule: "evenodd"') && jsx.includes('{...props}'), jsx);
}

console.log('Accueil : reconnaissance');
{
  const k = (t) => { const r = detectText(t); return r && r.kind; };
  const first = (t) => { const a = detectText(t).actions[0]; return a.module + ':' + (a.payload.tool || a.payload.view || ''); };
  eq('JWT', [k('Bearer eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiI0MiJ9.abc'), first('eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiI0MiJ9.abc')], ['Jeton JWT', 'toolbox:jwt']);
  eq('cURL', first('curl -X POST https://x.fr'), 'requests:');
  eq('JSON', first('{"a":[1,2]}'), 'toolbox:json');
  eq('SVG', first('<svg xmlns="x"><path/></svg>'), 'studio:svg');
  eq('lien', k('https://exemple.fr/page'), 'Adresse web');
  eq('lien avec pisteurs', first('https://exemple.fr/?utm_source=x'), 'toolbox:links');
  eq('lien d\'image', first('https://exemple.fr/a.webp?x=1'), 'studio:');
  eq('cron', [k('*/5 * * * *'), k('@daily'), k('0 9 * * mon-fri')], Array(3).fill('Expression cron'));
  eq('phrase de cinq mots', k('je mange une pomme verte'), 'Texte');
  eq('IP et plage', [k('192.168.1.0/24'), k('2001:db8::/32'), k('999.1.1.1')], ['Adresse IP', 'Adresse IPv6', 'Texte']);
  eq('SQL, CSS, HTML, XML', [k('SELECT * FROM t WHERE a=1'), k('.a { color: red; }'), k('<!doctype html><p>a'), k('<a><b>1</b></a>')], ['Requête SQL', 'CSS', 'Page HTML', 'XML ou HTML']);
  eq('CSV et YAML', [k('nom;ville\nAda;Paris\nLéo;Lyon'), k('name: x\non:\n  push: true')], ['Tableau CSV', 'YAML']);
  eq('horodatage, date, otp', [k('1700000000'), k('2024-05-17T10:30:00Z'), k('otpauth://totp/x?secret=ABCDEFGH')], ['Horodatage', 'Date', 'Compte de double authentification']);
  eq('texte ordinaire et vide', [k('Bonjour, ça va ?'), detectText('  ')], ['Texte', null]);
  check('adresse avec apostrophe : cURL sûr', detectText("https://x.fr/?q=l'été").actions.find((a) => a.module === 'requests').payload.curl === "curl 'https://x.fr/?q=l%27été'");
  const f = async (name, content, type = '') => { const r = await detectFile(new File([content], name, { type })); return r.kind + ' / ' + r.actions[0].label; };
  eq('fichiers', [await f('a.png', 'x', 'image/png'), await f('a.svg', '<svg/>', 'image/svg+xml'), await f('a.mp4', 'x', 'video/mp4'), await f('a.json', '{"a":1}', 'application/json'), await f('a.zip', 'PK'), await f('a.pdf.wuenc', 'x')],
    ['Image / Compresser ou convertir', 'Image SVG / Alléger le SVG', 'Vidéo / Extraire des images', 'JSON / Formater et interroger', 'Fichier / Calculer l\'empreinte', 'Fichier chiffré / Chiffrer ou déchiffrer']);
  check('tous les outils proposés existent', ['studio', 'toolbox', 'requests'].every((id) => modules.some((m) => m.id === id)));
  eq('recherche d\'outil', [searchModules(modules, 'favicon')[0].id, searchModules(modules, '2fa')[0].id, searchModules(modules, 'dégradé')[0].id], ['studio', 'toolbox', 'design']);
}

console.log('Données : CSV et YAML');
{
  eq('CSV : guillemets et retours à la ligne', csvToJson('nom;note\n"Durand; ""Jo""";"a\nb"\n'), [{ nom: 'Durand; "Jo"', note: 'a\nb' }]);
  eq('CSV : nombres sûrs seulement', csvToJson('cp,tel,n,id,ok\n01000,0612345678,12.5,12345678901234567890,true'), [{ cp: '01000', tel: '0612345678', n: 12.5, id: '12345678901234567890', ok: true }]);
  throws('CSV : guillemet ouvert', () => csvToJson('a\n"b'), /jamais refermé/);
  eq('JSON imbriqué vers CSV', jsonToCsv({ results: [{ a: { b: 1 }, c: [1, 2] }, { d: 'x;y' }] }), 'a.b;c;d\n1;1, 2;\n;;"x;y"');
  check('formules Excel neutralisées', jsonToCsv([{ a: '=1+1' }, { a: -5 }]) === "a\n'=1+1\n-5");
  const y = `# config
version: "3.8"
on: [push, pull_request]
services:
  web:
    image: nginx:1.25   # dernière
    ports:
    - "80:80"
    - 443:443
    env: {A: 1, B: 'x # y', C: null}
  db:
    command: >-
      lancer
      la base

      vite
script: |
  a: 1
    b
  fin
base: &b
  x: 1
  y: 0644
fils:
  <<: *b
  x: 2
liste:
  - nom: a
    v: 1.5
  -
    nom: b
  - - 1
    - 2
url: https://x.fr/a:b
vide:
heure: 12:30
`;
  const o = parseYaml(y);
  eq('YAML : chaînes, listes, commentaires', [o.version, o.on, o.services.web], ['3.8', ['push', 'pull_request'], { image: 'nginx:1.25', ports: ['80:80', '443:443'], env: { A: 1, B: 'x # y', C: null } }]);
  eq('YAML : blocs', [o.services.db.command, o.script], ['lancer la base\nvite', 'a: 1\n  b\nfin\n']);
  eq('YAML : ancres et fusion', [o.fils, o.base], [{ x: 2, y: '0644' }, { x: 1, y: '0644' }]);
  eq('YAML : listes imbriquées, adresse, vide', [o.liste, o.url, o.vide, o.heure], [[{ nom: 'a', v: 1.5 }, { nom: 'b' }, [1, 2]], 'https://x.fr/a:b', null, '12:30']);
  eq('YAML : plusieurs documents', parseYaml('---\na: 1\n---\n- 2\n'), [{ a: 1 }, [2]]);
  eq('YAML : scalaire, JSON', [parseYaml('bonjour'), parseYaml('{"a": [1, {"b": true}]}'), parseYaml('')], ['bonjour', { a: [1, { b: true }] }, null]);
  eq('YAML : texte sur plusieurs lignes', parseYaml('a: un\n  deux\nb: "x\n  y"'), { a: 'un deux', b: 'x y' });
  throws('YAML : clé en double', () => parseYaml('a: 1\na: 2'), /Ligne 2.*deux fois/);
  throws('YAML : tabulation', () => parseYaml('a:\n\tb: 1'), /tabulation|retrait/i);
  throws('YAML : retrait incohérent', () => parseYaml('a: 1\n   b: 2'), /Ligne 2/);
  throws('YAML : liste jamais refermée', () => parseYaml('a: [1, 2'), /refermée/);
  check('YAML : pas de pollution de prototype', parseYaml('__proto__:\n  x: 1') && ({}).x === undefined);
  const data = { a: [{ b: 'oui: non', c: ['1', 2, true, null] }, []], d: { e: 'x\ny', f: '' } };
  eq('JSON -> YAML -> JSON', JSON.parse(convertData(convertData(JSON.stringify(data), 'json', 'yaml'), 'yaml', 'json')), data);
  eq('format deviné', [guessFormat('{"a":1}'), guessFormat('a: 1\nb: 2'), guessFormat('a;b\n1;2'), guessFormat('- a, b\n- c, d')], ['json', 'yaml', 'csv', 'yaml']);
}

console.log('Mise en forme');
{
  eq('SQL', formatSql("select id, name as \"from\", count(*) from users u left join orders o on o.user_id=u.id where u.age between 18 and 30 and name='a, b' or x in (1,2) group by id order by name desc limit 10;"),
    "SELECT\n  id,\n  name AS \"from\",\n  COUNT(*)\nFROM users u\nLEFT JOIN orders o ON o.user_id = u.id\nWHERE\n  u.age BETWEEN 18 AND 30\n  AND name = 'a, b'\n  OR x IN (1, 2)\nGROUP BY\n  id\nORDER BY\n  name DESC\nLIMIT 10;");
  const sub = formatSql('select * from (select a from t where b = 1) s');
  check('SQL : sous-requête en retrait', /FROM \(\n\s+SELECT\n/.test(sub) && /\n\s*\) s$/.test(sub), sub);
  check('SQL réduit, commentaires retirés, chaînes intactes', minifySql("select a , b -- c\nfrom t where x = 'a  --b'") === "select a,b from t where x='a  --b'", minifySql("select a , b -- c\nfrom t where x = 'a  --b'"));
  const strip = (s) => s.replace(/\s+/g, '').toLowerCase();
  const long = "with x as (select 1) insert into t (a,b) values (1,'é') on conflict (a) do update set b = excluded.b returning *";
  check('SQL : aucun caractère perdu', strip(formatSql(long)) === strip(long), formatSql(long));
  eq('XML', formatMarkup('<a x="1>2"><b>t</b><c/><!-- n --></a>'), '<a x="1>2">\n  <b>t</b>\n  <c/>\n  <!-- n -->\n</a>');
  const html = formatMarkup('<!doctype html><html><body><div><p>Un <b>mot</b> <i>ici</i></p><img src=a><pre>  x\n   y</pre><script>\nif(a<b){}\n</script></div></body></html>', { html: true });
  check('HTML : espace entre éléments en ligne gardé', html.includes('<p>Un <b>mot</b> <i>ici</i></p>'), html);
  check('HTML : pre et script intacts', html.includes('<pre>  x\n   y</pre>') && html.includes('if(a<b){}'), html);
  check('HTML : balise vide sans retrait parasite', /\n {6}<img src=a>\n {6}<pre>/.test(html), html);
  check('HTML réduit', minifyMarkup('<p>\n a  <b>c</b>\n</p><!-- x -->', { html: true }) === '<p> a <b>c</b> </p>');
  eq('CSS', formatCss('@media (min-width:10px){.a,.b>c{color:red;background:url(data:image/png;base64,AA==)}}/* n */a:hover{content:"}{;"}'),
    '@media (min-width:10px) {\n  .a,\n  .b>c {\n    color: red;\n    background: url(data:image/png;base64,AA==);\n  }\n}\n/* n */\na:hover {\n  content: "}{;";\n}');
  check('CSS réduit : « a :hover » et calc() gardés', minifyCss('a :hover { width: calc(1px + 2px) ; }\n/* x */ b{}') === 'a :hover{width: calc(1px + 2px)}b{}', minifyCss('a :hover { width: calc(1px + 2px) ; }\n/* x */ b{}'));
  eq('langage deviné', [guessLanguage('-- x\nselect 1'), guessLanguage('<div>a</div>'), guessLanguage('<note><to/></note>'), guessLanguage('.a{}')], ['sql', 'html', 'xml', 'css']);
}

console.log('Cron, HTTP, droits, échappements');
{
  const ex = (s) => explainCron(parseCron(s));
  eq('cron en français', ['* * * * *', '*/15 * * * *', '0 * * * *', '0 3 * * *', '30 9 * * 1-5', '0 8,20 * * *', '0 0 1 * *', '0 9 * 1 mon', '*/15 8-18 * * 1-5', '0 0 13 * 5', '0 */2 * * *'].map(ex), [
    'Chaque minute.', 'Toutes les 15 minutes.', 'Toutes les heures, à l\'heure pile.', 'À 3 h 00, tous les jours.', 'À 9 h 30, du lundi au vendredi.', 'À 8 h 00 et 20 h 00, tous les jours.', 'À 0 h 00, le 1er du mois.', 'À 9 h 00, le lundi, en janvier.',
    'Toutes les 15 minutes, de 8 h à 18 h, du lundi au vendredi.', 'À 0 h 00, le 13 du mois ou le vendredi.', 'Toutes les 2 heures, à la minute 0, tous les jours.']);
  const from = new Date(2026, 11, 14, 10, 7, 30);
  const nx = (s, n = 2) => nextRuns(parseCron(s), n, from).map((d) => `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()} ${d.getHours()}:${d.getMinutes()}`);
  eq('prochaines exécutions', [nx('*/15 * * * *'), nx('0 9 * * 1'), nx('0 0 29 2 *', 1)], [['2026-12-14 10:15', '2026-12-14 10:30'], ['2026-12-21 9:0', '2026-12-28 9:0'], ['2028-2-29 0:0']]);
  eq('jour du mois OU jour de la semaine', nx('0 0 15 * 5', 2), ['2026-12-15 0:0', '2026-12-18 0:0']);
  eq('date impossible', nx('0 0 31 2 *'), []);
  eq('7 = dimanche', parseCron('0 0 * * 7').dow.values, [0]);
  throws('valeur hors limites', () => parseCron('61 * * * *'), /minute/);
  throws('six champs expliqués', () => parseCron('0 0 0 * * *'), /secondes/);
  eq('codes HTTP', [searchHttp('404').length, searchHttp('5xx').every((x) => x.code >= 500), searchHttp('cloudflare').length > 3, searchHttp('trop de requetes')[0].code], [1, true, true, 429]);
  eq('droits', [chmodText(0o755), chmodText(0o4755), chmodText(0o1777), chmodOctal(parseChmod('-rw-r--r--')), chmodOctal(parseChmod('rwsr-xr-t')), chmodOctal(parseChmod('0644'))], ['rwxr-xr-x', 'rwsr-xr-x', 'rwxrwxrwt', '644', '5755', '644']);
  throws('droits invalides', () => parseChmod('899'), /755/);
  const s = 'L\'été <b> & "é€😀"\n';
  for (const [id, e] of Object.entries(ESCAPES)) eq('aller-retour ' + id, e.dec(e.enc(s)), s);
  eq('entités courantes', ESCAPES.html.dec('&eacute;&nbsp;&#x1F600;&amp;lt;&inconnu;'), 'é\u00a0😀&lt;&inconnu;');
  eq('caractères invisibles', hiddenChars('a\u200bb\u202e').map((x) => x.code), ['U+200B', 'U+202E']);
}

console.log('Sécurité');
{
  // Vecteurs officiels de la RFC 6238 (8 chiffres).
  const k20 = new TextEncoder().encode('12345678901234567890'), k32 = new TextEncoder().encode('12345678901234567890123456789012');
  eq('TOTP, vecteurs RFC 6238', [(await totp({ secret: k20, digits: 8, period: 30, algo: 'SHA-1' }, 59000)).code, (await totp({ secret: k20, digits: 8, period: 30, algo: 'SHA-1' }, 20000000000000)).code, (await totp({ secret: k32, digits: 8, period: 30, algo: 'SHA-256' }, 59000)).code], ['94287082', '65353130', '46119246']);
  eq('Base32', new TextDecoder().decode(base32Decode('JBSW y3dp-EHPK 3PXP').slice(0, 6)), 'Hello!');
  const o = parseOtp('otpauth://totp/ACME:ada%40x.fr?secret=JBSWY3DPEHPK3PXP&issuer=ACME&digits=8&period=60&algorithm=SHA256');
  eq('adresse otpauth', [o.digits, o.period, o.algo, o.issuer, o.label], [8, 60, 'SHA-256', 'ACME', 'ACME:ada@x.fr']);
  throws('clé 2FA invalide', () => parseOtp('1890!'), /Clé invalide/);
  const j = await signJwt({ sub: 'é' }, 'secret');
  const [a, b, c] = j.split('.');
  check('JWT signé, vérifié par Node', createHmac('sha256', 'secret').update(a + '.' + b).digest('base64url') === c && JSON.parse(Buffer.from(b, 'base64url')).sub === 'é');
  await rejects('JWT : charge utile non objet', signJwt([1], 's'), /objet JSON/);
  const enc = await encryptText('Mot secret é', 'pa$$');
  eq('AES aller-retour', await decryptText(enc, 'pa$$'), 'Mot secret é');
  check('AES : deux chiffrements différents', enc !== (await encryptText('Mot secret é', 'pa$$')));
  await rejects('AES : mauvais mot de passe', decryptText(enc, 'autre'), /incorrect/);
  const bad = Uint8Array.from(Buffer.from(enc, 'base64')); bad[bad.length - 1] ^= 1;
  await rejects('AES : données modifiées', decryptBytes(bad, 'pa$$'), /incorrect|modifiées/);
  await rejects('AES : mot de passe vide', encryptText('x', ''), /mot de passe/);
  const f = unpackFile(await decryptBytes(await encryptBytes(packFile('relevé.pdf', Uint8Array.of(0, 1, 255)), 'p'), 'p'));
  eq('fichier : nom et contenu', [f.name, [...f.bytes]], ['relevé.pdf', [0, 1, 255]]);
  eq('fichier : chemin neutralisé', unpackFile(packFile('../../x.sh', new Uint8Array(1))).name, '.._.._x.sh');
  const rsa = await makeKeys('rsa');
  check('RSA : PEM lus par Node, paire cohérente', createPublicKey(createPrivateKey(rsa.private)).export({ type: 'spki', format: 'pem' }).trim() === rsa.public.trim());
  const ec = await makeKeys('ec');
  check('ECDSA : PEM lus par Node', createPublicKey(ec.public).asymmetricKeyDetails.namedCurve === 'prime256v1');
  const ed = await makeKeys('ed25519', 'test é');
  check('Ed25519 : format OpenSSH', /^ssh-ed25519 AAAA\S+ test é\n$/.test(ed.public) && ed.private.startsWith('-----BEGIN OPENSSH') && /^SHA256:\S{43}$/.test(ed.fingerprint));
}

console.log('Texte, liens, données de test');
{
  const s = stats('Bonjour le monde. L\'été arrive !\n\nFin');
  check('compteurs', s.words === 6 && s.lines === 3 && s.paragraphs === 2 && s.sentences === 3, JSON.stringify(s));
  eq('casse pour le code', ['slug', 'camel', 'snake', 'const', 'pascal'].map((t) => transform(t, 'L\'été à Paris, monURLPublique 2')), ['l-ete-a-paris-mon-url-publique-2', 'lEteAParisMonUrlPublique2', 'l_ete_a_paris_mon_url_publique_2', 'L_ETE_A_PARIS_MON_URL_PUBLIQUE_2', 'LEteAParisMonUrlPublique2']);
  eq('lignes', [transform('dedupe', 'b\na\nb'), transform('sort', 'é10\ne2\nA'), transform('blank', 'a\n \nb'), transform('split', 'a, b;c')], ['b\na', 'A\ne2\né10', 'a\nb', 'a\nb\nc']);
  eq('phrases', transform('sentence', 'BONJOUR. ÇA VA ?'), 'Bonjour. Ça va ?');
  eq('e-mails et liens', [transform('emails', 'a@b.fr, A <c.d@e.co.uk> a@b.fr'), transform('urls', 'voir (https://x.fr/a) ok')], ['a@b.fr\nc.d@e.co.uk', 'https://x.fr/a']);
  eq('slug', slug('Œuvre d’Élodie'), 'oeuvre-d-elodie');
  const l = cleanLink('https://x.fr/p?id=3&utm_source=a&UTM_Medium=b&q=a+b%20c&fbclid=z#top');
  eq('pisteurs retirés, le reste intact', [l.url, l.removed.length], ['https://x.fr/p?id=3&q=a+b%20c#top', 3]);
  eq('« si » : YouTube oui, ailleurs non', [cleanLink('https://youtu.be/abc?si=xyz&t=10').url, cleanLink('https://x.fr/?si=1').url], ['https://youtu.be/abc?t=10', 'https://x.fr/?si=1']);
  eq('adresse cachée derrière Google', cleanLink('https://www.google.com/url?q=https%3A%2F%2Fx.fr%2Fa%3Futm_source%3Dg&sa=D').url, 'https://x.fr/a');
  eq('redirection non http ignorée', cleanLink('https://www.google.com/url?q=javascript:alert(1)').unwrapped, false);
  eq('Amazon', cleanLink('https://www.amazon.fr/Livre-Truc/dp/2070360024/ref=sr_1_1?keywords=x&qid=1').url, 'https://www.amazon.fr/dp/2070360024');
  eq('liens dans un texte', cleanText('Voir https://x.fr/?utm_source=a. Et (https://y.fr/?gclid=1), fin').text, 'Voir https://x.fr/. Et (https://y.fr/), fin');
  const m = mockRows(['id', 'email', 'telephone', 'prix'], 50);
  check('données fictives sûres', m.length === 50 && m.every((r) => /^[a-z-]+\.[a-z-]+\d+@example\.com$/.test(r.email) && /^(01 99 00|02 61 91|03 53 01|04 65 71|05 36 49|06 39 98)( \d\d){2}$/.test(r.telephone)) && new Set(m.map((r) => r.email)).size === 50);
  eq('SQL échappé', toSql([{ a: "l'été", b: null, c: true, d: 2 }], 't"x'), 'INSERT INTO "t""x" ("a", "b", "c", "d") VALUES\n  (\'l\'\'été\', NULL, TRUE, 2);');
}

console.log('Générateurs Design et captures');
{
  eq('dégradé trié', gradientCss({ angle: 90, stops: [{ color: '#fff', at: 100 }, { color: '#000', at: 0 }] }), 'linear-gradient(90deg, #000 0%, #fff 100%)');
  check('mélange oklch', gradientCss({ type: 'conic', angle: 0, smooth: true, stops: [{ color: '#000', at: 0 }] }).startsWith('conic-gradient(from 0deg in oklch'));
  eq('ombre en une couche', shadowCss({ y: 10, blur: 20, alpha: 0.5, layers: 1 }), '0 10px 20px 0 rgb(0 0 0 / 50%)');
  check('ombre en trois couches', shadowCss({ layers: 3 }).split('), ').length === 3);
  eq('clamp()', clampCss({ min: 16, max: 32, minVw: 320, maxVw: 1280 }), 'clamp(1rem, 0.6667rem + 1.6667vw, 2rem)');
  eq('clamp() décroissant', clampCss({ min: 32, max: 16, minVw: 320, maxVw: 1280 }), 'clamp(1rem, 2.3333rem - 1.6667vw, 2rem)');
  const t = typeScale(16, 1.25);
  check('échelle', t.length === 8 && t[2].px === 16 && t[3].px === 20);
  check('OKLCH aller-retour', ['#4f6bed', '#ff0000', '#0a0a0a', '#ffffff'].every((c) => oklchToHex(...hexToOklch(c)) === c), ['#4f6bed', '#ff0000'].map((c) => oklchToHex(...hexToOklch(c))).join());
  const sh = shades('#4f6bed');
  check('nuances : départ exact, du clair au foncé', sh.length === 11 && sh.find((x) => x.base).hex === '#4f6bed' && sh.every((x, i) => !i || hexToOklch(x.hex)[0] < hexToOklch(sh[i - 1].hex)[0]) && sh.every((x) => /^#[0-9a-f]{6}$/.test(x.hex)), sh.map((x) => x.hex).join());
  check('contraste', Math.abs(contrast('#000000', '#ffffff') - 21) < 0.01);
  const L = layout(1000, 600, { bg: '#fff', pad: 6, frame: 'browser', radius: 0 });
  check('habillage : dimensions', L.pad === 60 && L.bar === 40 && L.w === 1120 && L.h === 760 && L.iy === 100, JSON.stringify(L));
  check('téléphone sans fond', layout(400, 800, { bg: 'none', pad: 6, frame: 'phone', radius: 0 }).w === 424);
  const pdf = Buffer.from(makePdf([{ jpeg: Uint8Array.of(0xff, 0xd8, 1), w: 100, h: 50 }, { jpeg: Uint8Array.of(0xff, 0xd8), w: 10, h: 40000 }], 'Été')).toString('latin1');
  const xref = +/startxref\n(\d+)/.exec(pdf)[1];
  const offs = [...pdf.slice(xref).matchAll(/(\d{10}) 00000 n/g)].map((m) => +m[1]);
  check('PDF : table des objets exacte', pdf.slice(xref, xref + 4) === 'xref' && offs.length === 9 && offs.every((o, i) => pdf.startsWith(`${i + 1} 0 obj`, o)));
  check('PDF : pages aux bonnes dimensions', pdf.includes('/MediaBox [0 0 75 37.5]') && pdf.includes(' 14400]') && pdf.includes('/Count 2'));
  eq('format vidéo', [bestType((t) => t.startsWith('video/mp4')), bestType((t) => t === 'video/webm'), bestType(() => false)], ['video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'video/webm', '']);
  eq('chronomètre', [clock(0), clock(65400), clock(3605000)], ['00:00', '01:05', '60:05']);
}

console.log(`\n${passed} vérifications réussies, ${failed} en échec`);
process.exit(failed ? 1 : 0);
