// Tests du module Requêtes : variables, lecture de cURL, construction et envoi (fetch simulé), brouillons.
import { substitute, varNames } from '../extension/src/modules/requests/lib/vars.js';
import { parseCurl, tokenize } from '../extension/src/modules/requests/lib/curl.js';
import { blankDraft, draftFromRecord, splitQuery, isForbiddenHeader } from '../extension/src/modules/requests/lib/draft.js';
import { buildRequest, sendRequest } from '../extension/src/modules/requests/lib/send.js';
import { toCurl } from '../extension/src/modules/traffic/lib/snippets.js';

let passed = 0, failed = 0;
const check = (name, cond, extra = '') => (cond ? passed++ : (failed++, console.log('  ECHEC  ' + name + (extra ? '  ->  ' + extra : ''))));

console.log('variables');
{
  const r = substitute('{{host}}/u/{{ id }}?t={{$timestamp}}&x={{nope}}', { host: 'https://a.io', id: '7' });
  check('remplacement, espaces tolérés, dynamique', r.text.startsWith('https://a.io/u/7?t=') && /t=\d{10}&/.test(r.text));
  check('variable manquante signalée et laissée telle quelle', r.missing.join() === 'nope' && r.text.endsWith('x={{nope}}'));
  check('uuid unique', substitute('{{$uuid}}').text !== substitute('{{$uuid}}').text);
  check('varNames ignore les variables dynamiques', varNames('{{a}} {{$uuid}} {{b}} {{a}}').join() === 'a,b');
  check('une valeur contenant {{…}} n\'est pas ré-évaluée', substitute('{{a}}', { a: '{{b}}', b: 'X' }).text === '{{b}}');
}

console.log('cURL');
{
  check('tokenize : guillemets et continuation', tokenize("curl 'https://a.io/x y' \\\n  -H \"A: b c\"").join('|') === 'curl|https://a.io/x y|-H|A: b c');
  const { draft: d } = parseCurl(`curl 'https://api.io/v1/items?page=2&q=a%20b' -X POST -H 'Content-Type: application/json' -H 'Authorization: Bearer tok123' -H 'X-Foo: bar' --data-raw '{"a":"it'\\''s"}' --compressed`);
  check('méthode, URL sans query, params décodés', d.method === 'POST' && d.url === 'https://api.io/v1/items' && d.params.length === 2 && d.params[1].v === 'a b');
  check('Bearer extrait vers l\'auth', d.auth.type === 'bearer' && d.auth.token === 'tok123' && !d.headers.some((h) => /authorization/i.test(h.k)));
  check('JSON : corps conservé, Content-Type retiré (ajouté à l\'envoi)', d.bodyType === 'json' && d.body === `{"a":"it's"}` && d.headers.length === 1 && d.headers[0].k === 'X-Foo');
  check('méthode déduite : -d sans -X => POST', parseCurl("curl https://a.io -d 'x=1&y=2'").draft.method === 'POST');
  const f = parseCurl("curl https://a.io/login -d 'user=a%40b.c&pw=x+y'").draft;
  check('formulaire détecté et décodé', f.bodyType === 'form' && f.form[0].v === 'a@b.c' && f.form[1].v === 'x y');
  const b = parseCurl('curl -u me:pa:ss https://a.io').draft;
  check('-u => Basic (mot de passe avec :)', b.auth.type === 'basic' && b.auth.user === 'me' && b.auth.pass === 'pa:ss');
  check('-I => HEAD ; cookie => en-tête', parseCurl('curl -I -b "a=1" https://a.io').draft.method === 'HEAD' && parseCurl('curl -b "a=1" https://a.io').draft.headers[0].k === 'Cookie');
  check('URL sans schéma => https', parseCurl('curl example.com/x').draft.url === 'https://example.com/x');
  check('multipart signalé', parseCurl("curl -F 'a=@f.png' https://a.io").notes.length === 1);
  let e1 = '', e2 = '';
  try { parseCurl('wget https://a.io'); } catch (e) { e1 = e.message; }
  try { parseCurl('curl -s'); } catch (e) { e2 = e.message; }
  check('erreurs lisibles', /curl/.test(e1) && /URL/.test(e2));
  check('aller-retour avec le générateur du module Trafic', (() => {
    const rec = { url: 'https://x.io/a?b=1', method: 'PUT', requestHeaders: { 'X-A': '1' } };
    const back = parseCurl(toCurl(rec, '{"k":1}')).draft;
    return back.method === 'PUT' && back.url === 'https://x.io/a' && back.params[0].k === 'b' && back.body === '{"k":1}' && back.headers[0].k === 'X-A';
  })());
}

console.log('brouillons');
{
  check('splitQuery', splitQuery('https://a.io/p?x=1&y=2#h').params.length === 2 && splitQuery('https://a.io/p?x=1').base === 'https://a.io/p' && splitQuery('https://a.io/?x=1').base === 'https://a.io');
  check('en-têtes interdits', isForbiddenHeader('Cookie') && isForbiddenHeader('sec-fetch-mode') && !isForbiddenHeader('X-Api-Key'));
  const d = draftFromRecord({ url: 'https://a.io/u?z=1', method: 'POST', requestHeaders: { Authorization: 'Bearer T', Cookie: 'sid=1', 'Content-Type': 'application/json', 'X-A': '1', 'User-Agent': 'x' } }, '{"a":1}');
  check('depuis Trafic : cookie/UA écartés, Bearer en auth, JSON', d.auth.token === 'T' && d.headers.map((h) => h.k).join() === 'X-A' && d.bodyType === 'json' && d.params[0].k === 'z');
}

console.log('construction et envoi');
{
  const d = { ...blankDraft(), method: 'POST', url: '{{base}}/items', params: [{ on: true, k: 'page', v: '{{p}}' }, { on: false, k: 'off', v: '1' }], headers: [{ on: true, k: 'X-Id', v: '{{$uuid}}' }, { on: true, k: 'Cookie', v: 'a=1' }], bodyType: 'json', body: '{"a":"{{p}}"}', auth: { type: 'basic', user: 'é', pass: 'x', token: '', name: '', value: '' } };
  const r = buildRequest(d, { base: 'https://api.io', p: '2' });
  check('URL, params activés seulement', r.url === 'https://api.io/items?page=2');
  check('JSON : Content-Type ajouté, corps résolu', r.headers['Content-Type'] === 'application/json' && r.body === '{"a":"2"}');
  check('Basic encodé en UTF-8', r.headers.Authorization === 'Basic ' + Buffer.from('é:x').toString('base64'));
  check('Cookie ignoré avec avertissement', !('Cookie' in r.headers) && r.warnings.some((w) => /Cookie/.test(w)));
  check('variable manquante bloque', buildRequest(d, {}).missing.join() === 'base,p');
  check('URL invalide / schéma refusé', !!buildRequest({ ...blankDraft(), url: 'http://' }).error && /http/.test(buildRequest({ ...blankDraft(), url: 'ftp://a.io' }).error));
  check('GET sans corps, avertissement', (() => { const g = buildRequest({ ...blankDraft(), url: 'https://a.io', bodyType: 'json', body: '{}' }); return g.body === undefined && g.warnings.length === 1; })());
  check('formulaire encodé', buildRequest({ ...blankDraft(), method: 'POST', url: 'https://a.io', bodyType: 'form', form: [{ on: true, k: 'a b', v: 'é&' }] }).body === 'a+b=%C3%A9%26');
  check('clé d\'API en en-tête', buildRequest({ ...blankDraft(), url: 'https://a.io', auth: { type: 'apikey', name: 'X-Key', value: 'k', token: '', user: '', pass: '' } }).headers['X-Key'] === 'k');
  check('JSON invalide : avertissement mais envoyé', (() => { const j = buildRequest({ ...blankDraft(), method: 'POST', url: 'https://a.io', bodyType: 'json', body: '{bad' }); return j.body === '{bad' && j.warnings.length === 1; })());

  const mkRes = (body, type, status = 200) => new Response(body, { status, headers: { 'content-type': type } });
  const ok = await sendRequest({ url: 'https://a.io', method: 'GET', headers: {} }, { fetchImpl: async () => mkRes('{"a":1}', 'application/json; charset=utf-8') });
  check('réponse JSON lue', ok.status === 200 && ok.mime === 'application/json' && ok.text === '{"a":1}' && ok.size === 7 && ok.headers.some(([k]) => k === 'content-type'));
  const bin = await sendRequest({ url: 'https://a.io', method: 'GET', headers: {} }, { fetchImpl: async () => mkRes(new Uint8Array([1, 2, 3]), 'image/png') });
  check('binaire : taille sans texte', bin.text === null && bin.size === 3);
  const nf = await sendRequest({ url: 'https://a.io', method: 'GET', headers: {} }, { fetchImpl: async () => mkRes('no', 'text/plain', 404) });
  check('404 : pas une erreur d\'envoi', nf.status === 404 && nf.ok === false && !nf.error);
  const net = await sendRequest({ url: 'https://a.io', method: 'GET', headers: {} }, { fetchImpl: async () => { throw new TypeError('Failed to fetch'); } });
  check('échec réseau : message lisible', /Échec réseau/.test(net.error));
  const slow = (_u, o) => new Promise((_, rej) => o.signal.addEventListener('abort', () => rej(new Error('aborted'))));
  check('délai dépassé', /Délai/.test((await sendRequest({ url: 'https://a.io', method: 'GET', headers: {} }, { fetchImpl: slow, timeoutMs: 30 })).error));
  const ac = new AbortController();
  setTimeout(() => ac.abort(), 20);
  const cancelled = await sendRequest({ url: 'https://a.io', method: 'GET', headers: {} }, { fetchImpl: slow, signal: ac.signal });
  check('annulation', cancelled.canceled === true);
  let seen;
  await sendRequest({ url: 'https://a.io', method: 'GET', headers: {} }, { credentials: true, fetchImpl: async (_u, o) => ((seen = o), mkRes('', 'text/plain')) });
  check('cookies : credentials include seulement si demandé', seen.credentials === 'include');
}

console.log(`\n${passed} vérifications réussies, ${failed} échec(s)`);
process.exit(failed ? 1 : 0);
