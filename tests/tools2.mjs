// Tests du troisième lot : émulation, scripts par site, édition, maquette, enregistreur, exploration, code JS,
// GraphQL, RGPD, Markdown, historique, notes, carbone, QR code, alertes de surveillance, menu clic droit.
import { JSDOM } from 'jsdom';
import jsQR from 'jsqr';
import * as emu from '../extension/src/modules/emulate/lib/presets.js';
import { EmulateService } from '../extension/src/background/emulate.js';
import * as sites from '../extension/src/modules/userscripts/lib/sites.js';
import { SiteStyles } from '../extension/src/background/sitestyles.js';
import * as ed from '../extension/src/modules/edit/lib/edit.js';
import * as ov from '../extension/src/modules/overlay/lib/overlay.js';
import * as rec from '../extension/src/modules/recorder/lib/record.js';
import { Recorder } from '../extension/src/background/recorder.js';
import * as cr from '../extension/src/modules/crawl/lib/crawl.js';
import * as js from '../extension/src/modules/jscode/lib/jscode.js';
import { makeZip, crc32 } from '../extension/src/core/zip.js';
import * as gql from '../extension/src/modules/graphql/lib/gql.js';
import * as gd from '../extension/src/modules/gdpr/lib/gdpr.js';
import * as md from '../extension/src/modules/markdown/lib/markdown.js';
import { addEntry, latest } from '../extension/src/core/history.js';
import * as nt from '../extension/src/modules/notes/lib/notes.js';
import * as co2 from '../extension/src/modules/perf/lib/carbon.js';
import { makeQr, qrSvg, rsEncode } from '../extension/src/modules/toolbox/lib/qr.js';
import { webhookBody } from '../extension/src/modules/watch/lib/watch.js';
import { ctxInfo } from '../extension/src/modules/scraper/lib/ctx.js';
import { extractCustom } from '../extension/src/modules/scraper/custom.js';
import { modules } from '../extension/src/core/registry.js';
import { GROUPS, searchModules } from '../extension/src/panel/groups.js';
import { bgCommand, BG_DOWN } from '../extension/src/core/bg.js';

let passed = 0, failed = 0;
const check = (name, cond, extra = '') => (cond ? passed++ : (failed++, console.log('  ECHEC  ' + name + (extra ? '  ->  ' + extra : ''))));
const dom = (html, url = 'https://www.exemple.fr/page') => {
  const d = new JSDOM(html, { url, pretendToBeVisual: true });
  for (const k of ['document', 'window', 'location', 'NodeFilter', 'getComputedStyle', 'HTMLInputElement', 'HTMLTextAreaElement', 'HTMLSelectElement', 'Event', 'KeyboardEvent']) globalThis[k] = d.window[k];
  globalThis.CSS = { escape: (s) => String(s).replace(/[^\w-]/g, (c) => '\\' + c) };
  globalThis.scrollX = 0; globalThis.scrollY = 0; globalThis.innerHeight = 800; globalThis.innerWidth = 1200;
  d.window.HTMLElement.prototype.scrollIntoView = () => {};
  return d.window;
};
const parse = (html) => new JSDOM(html).window.document;

console.log('Émulation');
{
  const cmds = emu.emulationCommands({ device: 'iphone15', network: '3g', cpu: 4, geo: '48.8584,2.2945', locale: 'en-US', timezone: 'Asia/Tokyo', colorScheme: 'dark', reducedMotion: true, vision: 'deuteranopia', noJs: true });
  const m = Object.fromEntries(cmds.map(([k, v]) => [k, v]));
  check('appareil', m['Emulation.setDeviceMetricsOverride'].width === 393 && m['Emulation.setDeviceMetricsOverride'].mobile && m['Emulation.setTouchEmulationEnabled'].enabled);
  check('User-Agent et langue', /iPhone/.test(m['Emulation.setUserAgentOverride'].userAgent) && m['Emulation.setUserAgentOverride'].acceptLanguage === 'en-US' && m['Emulation.setLocaleOverride'].locale === 'en-US');
  check('réseau (après Network.enable)', cmds.findIndex(([k]) => k === 'Network.enable') < cmds.findIndex(([k]) => k === 'Network.emulateNetworkConditions') && m['Network.emulateNetworkConditions'].latency === 563);
  check('processeur, position, fuseau', m['Emulation.setCPUThrottlingRate'].rate === 4 && m['Emulation.setGeolocationOverride'].latitude === 48.8584 && m['Emulation.setTimezoneOverride'].timezoneId === 'Asia/Tokyo');
  check('média et vision', m['Emulation.setEmulatedMedia'].features.some((f) => f.name === 'prefers-color-scheme' && f.value === 'dark') && m['Emulation.setEmulatedMedia'].features.some((f) => f.name === 'prefers-reduced-motion') && m['Emulation.setEmulatedVisionDeficiency'].type === 'deuteranopia' && m['Emulation.setScriptExecutionDisabled'].value);
  check('rien demandé, rien envoyé', emu.emulationCommands({ device: '', network: '', vision: 'none' }).length === 0);
  check('personnalisé', emu.emulationCommands({ device: 'custom', width: 500, height: 900, dpr: 2, mobile: false })[0][1].width === 500);
  check('description', emu.describe({ device: 'pixel8', network: 'offline', colorScheme: 'dark' }).join() === 'Pixel 8,Hors ligne,Mode sombre');
  const sent = [];
  const hub = { acquire: async () => sent.push('acquire'), release: async () => sent.push('release'), send: async (t, mm) => { sent.push(mm); if (mm === 'Emulation.setTimezoneOverride') throw new Error('non pris en charge'); }, onDetach() {} };
  const svc = new EmulateService(hub);
  const r = await svc.apply(3, { device: 'laptop', timezone: 'UTC' });
  check('service : erreurs remontées sans tout bloquer', r.errors.length === 1 && sent.includes('Emulation.setDeviceMetricsOverride') && svc.active.has(3));
  await svc.clear(3);
  check('service : réinitialisation puis détachement', sent.includes('Emulation.clearDeviceMetricsOverride') && sent[sent.length - 1] === 'release' && !svc.active.has(3));
}

console.log('Scripts par site');
{
  check('correspondance d\'hôte', sites.matchesHost('exemple.fr', 'www.exemple.fr') && sites.matchesHost('*.exemple.fr', 'exemple.fr') && sites.matchesHost('*', 'a.b') && !sites.matchesHost('exemple.fr', 'exemple.fr.evil.com') && !sites.matchesHost('exemple.fr', 'monexemple.fr'));
  check('motifs Chrome', sites.toMatchPatterns('https://exemple.fr/x').join() === '*://exemple.fr/*,*://*.exemple.fr/*' && sites.toMatchPatterns('*')[0] === '*://*/*');
  check('validation', !sites.validatePattern('exemple.fr') && !sites.validatePattern('*.a.b.fr') && !!sites.validatePattern('pas un site') && !!sites.validatePattern(''));
  const css = [], store = { [sites.KEY]: [{ id: '1', pattern: 'exemple.fr', css: 'body{color:red}', js: 'console.log(1)', enabled: true }, { id: '2', pattern: 'autre.fr', css: 'x{}', enabled: true }, { id: '3', pattern: 'exemple.fr', css: 'y{}', enabled: false }] };
  let registered = null;
  const fake = { tabs: { onUpdated: { addListener() {} } }, storage: { local: { get: async (k) => ({ [k]: store[k] }) }, onChanged: { addListener() {} } }, scripting: { insertCSS: async (o) => css.push(o.css) }, userScripts: { getScripts: async () => [{ id: 'old' }], unregister: async () => {}, register: async (s) => (registered = s) } };
  const s = new SiteStyles(fake);
  await s.init();
  await s.applyCss(1, 'https://shop.exemple.fr/a');
  check('CSS appliqué aux seules règles actives du site', css.length === 1 && css[0] === 'body{color:red}');
  check('JS enregistré via userScripts', registered && registered.length === 1 && registered[0].id === 'wu-1' && registered[0].js[0].code === 'console.log(1)' && registered[0].world === 'MAIN');
  const noApi = new SiteStyles({ ...fake, userScripts: undefined });
  check('sans userScripts : signalé, pas d\'erreur', (await noApi.syncScripts()).available === false);
}

console.log('Édition');
{
  dom('<body><h1>Prix : 10 €</h1><p>Prix réduit</p><script>var prix = 1</script></body>');
  check('remplacement de texte (hors scripts)', ed.replaceText('prix', 'Tarif', false) === 2 && document.querySelector('h1').textContent === 'Tarif : 10 €' && /var prix/.test(document.querySelector('script').textContent));
  check('regex invalide', ed.replaceText('(', 'x', true) === -1);
  check('mode édition', ed.setDesignMode(true) === true && document.designMode === 'on' && ed.setDesignMode(false) === false);
  window.__wuZapped = [[document.querySelector('p'), '', '']];
  document.querySelector('p').style.setProperty('display', 'none', 'important');
  check('annuler un masquage', ed.undoZap(false) === 0 && document.querySelector('p').style.display === '');
  const html = ed.pageHtml(true);
  check('HTML exporté sans scripts, avec <base>', !/<script/.test(html) && /<base href="https:\/\/www\.exemple\.fr\/page">/.test(html));
}

console.log('Maquette');
{
  check('conversions de couleur', ov.hexToRgb('#ff8000').join() === '255,128,0' && ov.rgbToHsl([255, 0, 0]).join() === '0,100,50' && ov.colorFormats('#FFFFFF')[2][1] === 'hsl(0, 0%, 100%)');
  dom('<body></body>');
  ov.setOverlay({ src: 'data:image/png;base64,AA', opacity: 0.3, x: 5, difference: true });
  const o = document.getElementById('__wu_overlay');
  check('superposition', o && o.style.opacity === '0.3' && o.style.left === '5px' && o.style.mixBlendMode === 'difference' && ov.setOverlay(null) === false && !document.getElementById('__wu_overlay'));
  ov.setGrid({ columns: 12, gutter: 20, margin: 10, maxWidth: 1200 });
  check('grille', document.getElementById('__wu_grid').children.length === 12 && ov.setGrid(null) === false);
}

console.log('Enregistreur');
{
  const steps = [];
  rec.pushStep(steps, { type: 'fill', selector: '#q', value: 'a' });
  rec.pushStep(steps, { type: 'fill', selector: '#q', value: 'ab' });
  rec.pushStep(steps, { type: 'click', selector: 'button' });
  rec.pushStep(steps, { type: 'navigate', url: 'https://x.fr/2' });
  rec.pushStep(steps, { type: 'navigate', url: 'https://x.fr/2' });
  check('fusion des saisies et navigations', steps.length === 3 && steps[0].value === 'ab');
  const sc = [{ type: 'navigate', url: 'https://x.fr/' }, { type: 'fill', selector: '#email', value: "l'ami@x.fr" }, { type: 'fill', selector: '#pw', value: '', secret: true }, { type: 'select', selector: 'select[name="pays"]', value: 'FR' }, { type: 'check', selector: '#cgu' }, { type: 'press', selector: '#pw', key: 'Enter' }, { type: 'navigate', url: 'https://x.fr/compte' }, { type: 'wait', ms: 500 }];
  const pw = rec.toPlaywright(sc);
  check('Playwright JS', pw.includes("await page.goto('https://x.fr/');") && pw.includes(".fill('l\\'ami@x.fr')") && pw.includes('.fill(process.env.MOT_DE_PASSE)') && pw.includes(".selectOption('FR')") && pw.includes('.check()') && pw.includes(".press('Enter')") && pw.includes("waitForURL('https://x.fr/compte')") && pw.includes('waitForTimeout(500)'));
  const py = rec.toPlaywright(sc, { lang: 'python' });
  check('Playwright Python', py.includes('page.goto("https://x.fr/")') && py.includes('os.environ["MOT_DE_PASSE"]') && py.includes('.select_option("FR")'));
  const pp = rec.toPuppeteer(sc);
  check('Puppeteer', pp.includes("await page.goto('https://x.fr/'") && pp.includes("page.select('select[name=\"pays\"]', 'FR')") && pp.includes("page.keyboard.press('Enter')"));
  check('descriptions', rec.describeStep(sc[2]) === '#pw = (mot de passe)' && rec.describeStep(sc[1]).includes("l'ami"));
  dom('<body><form><input id="q" name="q"><select id="s"><option value="a">A</option><option value="b">B</option></select><input type="checkbox" id="c"><button id="b" type="button">Go</button></form></body>');
  let clicked = 0, input = 0;
  document.getElementById('b').addEventListener('click', () => clicked++);
  document.getElementById('q').addEventListener('input', () => input++);
  const r1 = await rec.replayStep({ type: 'fill', selector: '#q', value: 'chaise' }, 500);
  const r2 = await rec.replayStep({ type: 'select', selector: '#s', value: 'b' }, 500);
  const r3 = await rec.replayStep({ type: 'check', selector: '#c' }, 500);
  const r4 = await rec.replayStep({ type: 'click', selector: '#b' }, 500);
  const r5 = await rec.replayStep({ type: 'click', selector: '#absent' }, 300);
  check('relecture', r1.ok && document.getElementById('q').value === 'chaise' && input === 1 && r2.ok && document.getElementById('s').value === 'b' && r3.ok && document.getElementById('c').checked && r4.ok && clicked === 1 && !r5.ok && /introuvable/.test(r5.error));
  // Service d'arrière-plan
  const store = {};
  const fake = { tabs: { onUpdated: { addListener() {} }, onRemoved: { addListener() {} } }, storage: { local: { get: async () => ({}), set: async (o) => Object.assign(store, o) } }, runtime: { sendMessage: async () => {} }, scripting: { executeScript: async () => [{ result: 'ok' }] } };
  const R = new Recorder(fake);
  await R.init();
  await R.handleMessage({ type: 'rec:start', tabId: 4, url: 'https://x.fr/' });
  R.step(4, { type: 'fill', selector: '#pw', value: 'secret123', secret: true });
  R.step(5, { type: 'click', selector: '#autre-onglet' });
  R.step(4, { type: 'click', selector: '#ok', text: 'OK' });
  check('service : étapes de l\'onglet enregistré seulement, secret vidé', R.s.steps.length === 3 && R.s.steps[1].value === '' && R.s.steps[1].secret && R.s.steps[2].selector === '#ok' && store['rec:state'].steps.length === 3);
  await R.handleMessage({ type: 'rec:stop' });
  R.step(4, { type: 'click', selector: '#apres' });
  check('service : rien après l\'arrêt', R.s.steps.length === 3 && !R.s.recording);
}

console.log('Exploration');
{
  const site = {
    'https://x.fr/': ['<html lang="fr"><title>Accueil</title><meta name="description" content="Bienvenue"><h1>Accueil</h1><a href="/a">A</a><a href="/b">B</a><a href="/mort">Mort</a><a href="https://ailleurs.fr/">ext</a><a href="/doc.pdf">pdf</a><img src="x.png">', 200],
    'https://x.fr/a': ['<html lang="fr"><title>Page</title><h1>A</h1><h1>A2</h1><a href="/">Accueil</a><a href="/c">C</a>', 200],
    'https://x.fr/b': ['<html lang="fr"><title>Page</title><meta name="robots" content="noindex"><p>court</p>', 200],
    'https://x.fr/c': ['<html><title>C</title><h1>C</h1>', 200],
    'https://x.fr/mort': ['introuvable', 404],
  };
  const fetchImpl = async (url) => { const [body, status] = site[url] || ['', 404]; return { status, url, redirected: false, headers: new Map([['content-type', status === 200 ? 'text/html' : 'text/plain']]), text: async () => body }; };
  let seen = 0;
  const res = await cr.crawl('https://x.fr/', { max: 20, concurrency: 2, delay: 0, fetchImpl, parse, onPage: () => seen++ });
  const byUrl = Object.fromEntries(res.pages.map((p) => [p.url, p]));
  check('parcours limité au site, sans fichiers', res.pages.length === 5 && seen === 5 && !byUrl['https://ailleurs.fr/'] && !byUrl['https://x.fr/doc.pdf'], res.pages.map((p) => p.url).join(','));
  check('profondeur et liens entrants', byUrl['https://x.fr/c'].depth === 2 && byUrl['https://x.fr/'].inbound === 1 && byUrl['https://x.fr/mort'].inbound === 1);
  const f = cr.siteIssues(res.pages).map((x) => x.title).join(' | ');
  check('constats', /Pages en erreur \(1\)/.test(f) && /Titres en double/.test(f) && /sans H1 \(1\)/.test(f) && /plusieurs H1 \(1\)/.test(f) && /noindex\) \(1\)/.test(f) && /sans texte alternatif/.test(f) && /Langue non déclarée \(1\)/.test(f), f);
  const lim = await cr.crawl('https://x.fr/', { max: 2, delay: 0, fetchImpl, parse });
  check('limite de pages', lim.pages.length === 2 && lim.pending > 0);
  check('export', cr.toRows(res.pages).length === 5 && 'Liens_entrants' in cr.toRows(res.pages)[0] && cr.summary(res.pages).errors === 1);
}

console.log('Code JS');
{
  const b = js.analyzeBundle('/*! lodash v4.17.15 | MIT */\n!function(){var __webpack_require__=1;console.log("react-dom")}();\n//# sourceMappingURL=app.js.map', 'https://x.fr/static/app.js');
  check('analyse de bundle', b.bundlers.includes('webpack') && b.libs.some((l) => l.name === 'lodash' && l.version === '4.17.15') && b.libs.some((l) => l.name === 'React DOM') && b.mapRef === 'app.js.map');
  check('adresse de la source map', js.mapUrlFor('https://x.fr/static/app.js', b).url === 'https://x.fr/static/app.js.map' && js.mapUrlFor('https://x.fr/a.js?v=2', { mapRef: '' }).url === 'https://x.fr/a.js.map?v=2' && js.mapUrlFor('https://x.fr/a.js', { mapRef: '' }, { sourcemap: '/m/a.map' }).url === 'https://x.fr/m/a.map');
  const map = { version: 3, sources: ['webpack:///./src/index.js', 'webpack:///./node_modules/react/index.js', 'webpack:///./node_modules/@scope/pkg/x.js'], sourcesContent: ['console.log(1)', 'module.exports=1', null], mappings: '' };
  const parsed = js.readMap(JSON.stringify(map));
  const files = js.mapFiles(parsed);
  check('lecture de source map', files.files.length === 3 && files.own.length === 1 && files.own[0].path === 'src/index.js' && files.packages.map(([p]) => p).join() === 'react,@scope/pkg' && files.withContent === 2);
  const inline = js.readMap('data:application/json;base64,' + Buffer.from(JSON.stringify(map)).toString('base64'));
  check('source map en ligne (base64)', inline.sources.length === 3);
  const tree = js.fileTree(files.files);
  check('arbre de fichiers', tree.children.get('src').children.get('index.js').file.content === 'console.log(1)');
  check('CRC32', crc32(new TextEncoder().encode('123456789')) === 0xcbf43926);
  const z = makeZip([{ name: 'src/a.js', content: 'abc' }, { name: '../../b.txt', content: 'é' }]);
  const dv = new DataView(z.buffer);
  check('archive ZIP', dv.getUint32(0, true) === 0x04034b50 && dv.getUint32(z.length - 22, true) === 0x06054b50 && dv.getUint16(z.length - 12, true) === 2 && new TextDecoder().decode(z).includes('b.txt') && !new TextDecoder().decode(z).includes('../'));
}

console.log('GraphQL');
{
  const T = (kind, name, ofType) => ({ kind, name: name || null, ofType: ofType || null });
  const NN = (t) => T('NON_NULL', null, t), L = (t) => T('LIST', null, t);
  const intro = { data: { __schema: { queryType: { name: 'Query' }, mutationType: { name: 'Mutation' }, subscriptionType: null, types: [
    { kind: 'OBJECT', name: 'Query', fields: [{ name: 'user', args: [{ name: 'id', type: NN(T('SCALAR', 'ID')) }], type: T('OBJECT', 'User') }, { name: 'users', args: [{ name: 'first', type: T('SCALAR', 'Int'), defaultValue: '10' }], type: NN(L(NN(T('OBJECT', 'User')))) }] },
    { kind: 'OBJECT', name: 'Mutation', fields: [{ name: 'createUser', args: [{ name: 'input', type: NN(T('INPUT_OBJECT', 'UserInput')) }], type: T('OBJECT', 'User') }] },
    { kind: 'OBJECT', name: 'User', fields: [{ name: 'id', args: [], type: NN(T('SCALAR', 'ID')) }, { name: 'name', args: [], type: T('SCALAR', 'String') }, { name: 'role', args: [], type: T('ENUM', 'Role') }, { name: 'friends', args: [], type: L(T('OBJECT', 'User')) }, { name: 'old', args: [], type: T('SCALAR', 'String'), isDeprecated: true }] },
    { kind: 'INPUT_OBJECT', name: 'UserInput', inputFields: [{ name: 'name', type: NN(T('SCALAR', 'String')) }, { name: 'role', type: NN(T('ENUM', 'Role')) }, { name: 'age', type: T('SCALAR', 'Int') }] },
    { kind: 'ENUM', name: 'Role', enumValues: [{ name: 'ADMIN' }, { name: 'USER' }] },
    { kind: 'SCALAR', name: 'String' }, { kind: 'SCALAR', name: 'ID' }, { kind: 'SCALAR', name: 'Int' }, { kind: 'OBJECT', name: '__Schema', fields: [] },
  ] } } };
  const m = gql.schemaModel(intro);
  check('modèle', m.query === 'Query' && m.mutation === 'Mutation' && m.types.has('User') && !m.types.has('__Schema'));
  check('types en texte', gql.typeString(NN(L(NN(T('OBJECT', 'User'))))) === '[User!]!');
  const q = gql.buildOperation(m, 'query', 'user');
  check('requête générée', q.query.startsWith('query User($id: ID!) {\n  user(id: $id) {') && q.query.includes('    name') && q.query.includes('    friends {') && !q.query.includes('old') && q.variables.id === '1', q.query);
  const mu = gql.buildOperation(m, 'mutation', 'createUser');
  check('mutation et variables d\'exemple', mu.query.startsWith('mutation CreateUser($input: UserInput!)') && JSON.stringify(mu.variables) === '{"input":{"name":"","role":"ADMIN"}}');
  const sdl = gql.toSdl(m);
  check('SDL', sdl.includes('type User {') && sdl.includes('  users(first: Int): [User!]!') && sdl.includes('enum Role {') && sdl.includes('input UserInput {') && sdl.includes('@deprecated'));
  let err = '';
  try { gql.schemaModel({ errors: [{ message: 'introspection is disabled' }] }); } catch (e) { err = e.message; }
  check('introspection désactivée', err === 'introspection is disabled');
  check('en-têtes', JSON.stringify(gql.parseHeaders('Authorization: Bearer a:b\nX: 1')) === '{"Authorization":"Bearer a:b","X":"1"}');
}

console.log('RGPD');
{
  check('traceurs reconnus', gd.trackersFrom(['www.google-analytics.com', 'connect.facebook.net', 'cdn.exemple.fr', 'o1.ingest.sentry.io']).map((t) => t.name).join() === 'Google Analytics,Meta Pixel');
  const page = { cmps: [], banner: false, accept: [], reject: [], settings: [], privacy: false, legal: true, cookiePolicy: false, hosts: ['www.google-analytics.com'], bannerText: '' };
  const r = gd.analyzeConsent(page, [{ name: '_ga', domain: '.x.fr', category: 'analytics', session: false, expirationDate: Date.now() / 1000 + 500 * 86400 }]);
  const t = r.findings.map((f) => f.title).join(' | ');
  check('sans gestionnaire', r.findings[0].sev === 'danger' && /sans gestionnaire/.test(t) && /13 mois/.test(t) && /politique de confidentialité/.test(t), t);
  const r2 = gd.analyzeConsent({ ...page, cmps: ['Didomi'], banner: true, accept: ['Tout accepter'], settings: ['Personnaliser'], privacy: true }, [], { cold: true });
  check('pas de refus au premier niveau, traceur avant choix', r2.findings.some((f) => /Refuser/.test(f.title)) && r2.findings.some((f) => /avant tout choix/.test(f.title)));
  dom('<body><div id="didomi-notice" style="width:300px;height:100px"><button>Tout accepter</button><button>Continuer sans accepter</button><button>Personnaliser</button></div><footer><a href="/p">Politique de confidentialité</a><a href="/m">Mentions légales</a></footer></body>');
  globalThis.window.HTMLElement.prototype.getBoundingClientRect = () => ({ width: 300, height: 100, top: 0, left: 0 });
  globalThis.performance.getEntriesByType = () => [{ name: 'https://www.googletagmanager.com/gtm.js' }];
  window.Didomi = {};
  const p = gd.collectConsent();
  check('collecte de la bannière', p.cmps.includes('Didomi') && p.banner && p.accept[0] === 'Tout accepter' && p.reject[0] === 'Continuer sans accepter' && p.settings[0] === 'Personnaliser' && p.privacy && p.legal && p.hosts[0].host === 'www.googletagmanager.com' && p.hosts[0].url === 'https://www.googletagmanager.com/gtm.js' && p.accept.length === 1, JSON.stringify(p));
}

console.log('Markdown');
{
  const doc = parse(`<html><head><title>Article</title><meta property="article:published_time" content="2026-01-02"></head><body><nav><a href="/">Menu</a></nav>
    <article><h1>Titre <em>principal</em></h1><p>Un <strong>texte</strong> avec un <a href="/lien">lien</a> et du <code>code</code>.</p>
    <ul><li>Un</li><li>Deux<ul><li>Deux A</li></ul></li></ul><ol start="3"><li>Trois</li></ol><pre><code class="language-js">const a = 1;</code></pre>
    <blockquote><p>Citation</p></blockquote><table><tr><th>A</th><th>B</th></tr><tr><td>1</td><td>x|y</td></tr></table><img src="/i.png" alt="Image"><p>Prix : 5 * 3 = 15 [vrai]</p></article><footer>Pied</footer></body></html>`);
  const out = md.htmlToMarkdown(md.mainContent(doc), 'https://x.fr/blog/a');
  const expect = ['# Titre *principal*', 'Un **texte** avec un [lien](https://x.fr/lien) et du `code`.', '- Un\n- Deux\n  - Deux A', '3. Trois', '```js\nconst a = 1;\n```', '> Citation', '| A | B |\n| --- | --- |\n| 1 | x\\|y |', '![Image](https://x.fr/i.png)', 'Prix : 5 \\* 3 = 15 \\[vrai\\]'];
  const miss = expect.filter((e) => !out.includes(e));
  check('conversion', !miss.length && !out.includes('Menu') && !out.includes('Pied'), JSON.stringify(miss) + '\n' + out);
  check('sans images ni liens', !md.htmlToMarkdown(md.mainContent(doc), 'https://x.fr/', { images: false, links: false }).includes('](') );
  const meta = md.docMeta(doc);
  check('en-tête', meta.title === 'Article' && meta.date === '2026-01-02' && md.frontMatter({ ...meta, url: 'https://x.fr' }).startsWith('---\ntitle: "Article"\nsource: "https://x.fr"\npublished: "2026-01-02"'));
  const blog = parse('<body><div class="menu"><a>a</a><a>b</a></div><div class="contenu"><p>' + 'mot '.repeat(80) + '</p><p>' + 'autre '.repeat(80) + '</p></div></body>');
  check('contenu principal sans <article>', md.mainContent(blog).className === 'contenu');
  check('mots', md.wordCount('# Un deux\n\n- trois') === 3);
}

console.log('Historique, notes, carbone');
{
  const all = {};
  addEntry(all, 'x.fr', { kind: 'seo', score: 60, at: 0 });
  addEntry(all, 'x.fr', { kind: 'seo', score: 70, at: 120000 });
  addEntry(all, 'x.fr', { kind: 'seo', score: 75, at: 130000 }); // moins d'une minute : remplace
  addEntry(all, 'x.fr', { kind: 'perf', score: 90, at: 200000 });
  const l = latest(all['x.fr']);
  check('historique', all['x.fr'].length === 3 && l.seo.score === 75 && l.seo.delta === 15 && l.perf.delta === null && l.seo.series.join() === '60,75');
  const capped = {};
  for (let i = 0; i < 10; i++) addEntry(capped, 'y', { kind: 'seo', score: i, at: i * 100000 }, 5);
  check('historique plafonné', capped.y.length === 5 && capped.y[0].score === 5);
  const notes = { 'x.fr': { text: 'Accès FTP chez OVH', links: [{ url: 'https://x.fr/a', title: 'Page A', at: 1 }], updated: 2 }, 'y.fr': { text: 'Rien', links: [], updated: 1 }, 'vide.fr': { text: '', links: [] } };
  check('recherche dans les notes', nt.searchNotes(notes, 'ovh')[0].host === 'x.fr' && nt.searchNotes(notes, '').length === 2 && nt.searchNotes(notes, 'page a')[0].host === 'x.fr' && nt.hostKey('https://www.x.fr/p') === 'x.fr' && nt.hostKey('chrome://x') === '');
  check('notes en Markdown', nt.toMarkdown(notes).includes('## x.fr\n\nAccès FTP chez OVH\n\n### Repères\n- [Page A](https://x.fr/a)'));
  const c = co2.carbon(2_000_000);
  check('carbone', Math.abs(c.kwh - 0.0006) < 1e-9 && Math.abs(c.grams - 0.2964) < 1e-6 && c.rating === 'E' && co2.carbon(100_000).rating === 'A+' && co2.carbon(2_000_000, co2.GRIDS.france).grams < 0.04);
  check('octets d\'une visite', co2.visitBytes({ resources: [{ transfer: 100 }, { transfer: 0, encoded: 50 }], nav: { transfer: 10 } }) === 160);
}

console.log('QR code');
{
  check('Reed-Solomon (exemple de la norme)', rsEncode([32, 91, 11, 120, 209, 114, 220, 77, 67, 64, 236, 17, 236, 17, 236, 17], 10).join() === '196,35,39,119,235,215,231,226,93,23');
  const read = (q) => {
    const sc = 4, quiet = 4, n = (q.size + quiet * 2) * sc;
    const px = new Uint8ClampedArray(n * n * 4).fill(255);
    for (let r = 0; r < q.size; r++) for (let cc = 0; cc < q.size; cc++) if (q.modules[r][cc]) for (let y = 0; y < sc; y++) for (let x = 0; x < sc; x++) { const i = (((r + quiet) * sc + y) * n + (cc + quiet) * sc + x) * 4; px[i] = px[i + 1] = px[i + 2] = 0; }
    const res = jsQR(px, n, n);
    return res && res.data;
  };
  let ok = 0, total = 0;
  for (const lvl of ['L', 'M', 'Q', 'H']) for (const t of ['A', 'https://www.exemple.fr/', 'Café ☕ « é »', 'x'.repeat(150), 'https://exemple.fr/?' + 'p=1&'.repeat(90)]) { total++; if (read(makeQr(t, lvl)) === t) ok++; }
  check('relus par un décodeur indépendant (jsQR)', ok === total, ok + ' / ' + total);
  check('version 7 et plus (bloc de version)', read(makeQr('v'.repeat(200), 'M')) === 'v'.repeat(200) && makeQr('v'.repeat(200), 'M').version >= 7);
  let err = '';
  try { makeQr('z'.repeat(2000), 'H'); } catch (e) { err = e.message; }
  check('texte trop long', /trop long/.test(err));
  check('SVG', /^<svg[^>]+viewBox="0 0 29 29"/.test(qrSvg(makeQr('A')) ));
}

console.log('Surveillance : alertes externes');
{
  const it = { url: 'https://x.fr/prix', label: 'Prix', selector: '.p' };
  const ch = { at: 1000, added: ['12 €'], removed: ['15 €'] };
  check('Discord', webhookBody({ ...it, webhook: 'https://discord.com/api/webhooks/1/abc' }, ch).content.includes('− 15 €\n+ 12 €'));
  check('Slack', /Changement détecté : Prix/.test(webhookBody({ ...it, webhook: 'https://hooks.slack.com/services/T/B/x' }, ch).text));
  const gen = webhookBody({ ...it, webhook: 'https://exemple.fr/hook' }, ch);
  check('générique', gen.event === 'web-utils.change' && gen.added[0] === '12 €' && gen.at === "1970-01-01T00:00:01.000Z");
}

console.log('Menu clic droit');
{
  dom('<body><table id="t"><thead><tr><th>Nom</th><th>Prix</th></tr></thead><tbody><tr><td>Chaise</td><td>10 €</td></tr><tr><td>Table</td><td>50 €</td></tr></tbody></table><ul class="liste"><li class="it"><a href="/1">Un</a></li><li class="it"><a href="/2">Deux</a></li><li class="it"><a href="/3">Trois</a></li></ul></body>');
  const t = ctxInfo('table', document.querySelector('td'));
  const rows = extractCustom(t.spec, document, 'https://www.exemple.fr/');
  check('tableau -> sélecteur personnalisé', t.spec.item === '#t > tbody > tr' && t.spec.fields.map((f) => f.name).join() === 'Nom,Prix' && rows.length === 2 && rows[1].Prix === '50 €', JSON.stringify({ spec: t.spec, rows }));
  const l = ctxInfo('table', document.querySelector('li a'));
  const lr = extractCustom(l.spec, document, 'https://www.exemple.fr/');
  check('liste répétée', lr.length === 3 && lr[2].lien === 'https://www.exemple.fr/3' && lr[0].texte === 'Un', JSON.stringify({ spec: l.spec, lr }));
  check('élément absent', !!ctxInfo('copy', null).error);
}

console.log('Service d\'arrière-plan absent');
{
  globalThis.chrome = { runtime: { sendMessage: async () => undefined } };
  let e1 = ''; try { await bgCommand('x:y'); } catch (e) { e1 = e.message; }
  globalThis.chrome.runtime.sendMessage = async () => { throw new Error('Could not establish connection. Receiving end does not exist.'); };
  let e2 = ''; try { await bgCommand('x:y'); } catch (e) { e2 = e.message; }
  globalThis.chrome.runtime.sendMessage = async () => ({ error: 'refusé' });
  let e3 = ''; try { await bgCommand('x:y'); } catch (e) { e3 = e.message; }
  check('messages clairs', e1 === BG_DOWN && e2 === BG_DOWN && e3 === 'refusé');
}

console.log('Accueil');
{
  check('40 outils, tous classés', modules.length === 40 && modules.every((m) => GROUPS.some((g) => g.ids.includes(m.id))));
  check('recherche', searchModules(modules, 'playwright')[0].id === 'recorder' && searchModules(modules, 'daltonien')[0].id === 'emulate' && searchModules(modules, 'source map')[0].id === 'jscode' && searchModules(modules, 'cnil')[0].id === 'gdpr' && searchModules(modules, 'crawler')[0].id === 'crawl');
}

console.log(`\n${passed} vérifications réussies, ${failed} échec(s)`);
process.exit(failed ? 1 : 0);
