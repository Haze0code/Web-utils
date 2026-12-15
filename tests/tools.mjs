// Tests des nouveaux outils : Cookies, Stockage, Sécurité, SEO, Performance, Accessibilité, Design, Médias, Liens,
// Formulaires, Archives, Mock, Surveillance, WebSocket, Rapport, Réglages, ajouts à Requêtes, API, Trafic, Boîte à outils,
// Scraper et accueil. Fonctions pures sous Node, fonctions injectées dans un DOM jsdom.
import { JSDOM } from 'jsdom';
import * as ck from '../extension/src/modules/cookies/lib/cookies.js';
import * as sto from '../extension/src/modules/storage/lib/analyze.js';
import * as sec from '../extension/src/modules/security/lib/analyze.js';
import { collectSecurity } from '../extension/src/modules/security/lib/inpage.js';
import * as seo from '../extension/src/modules/seo/lib/seo.js';
import * as perf from '../extension/src/modules/perf/lib/perf.js';
import * as a11y from '../extension/src/modules/a11y/lib/a11y.js';
import * as des from '../extension/src/modules/design/lib/design.js';
import * as med from '../extension/src/modules/media/lib/media.js';
import * as lnk from '../extension/src/modules/links/lib/links.js';
import * as frm from '../extension/src/modules/forms/lib/forms.js';
import * as wb from '../extension/src/modules/archive/lib/wayback.js';
import * as rules from '../extension/src/modules/mock/lib/rules.js';
import { MockEngine, parseHeaderLines } from '../extension/src/background/mock.js';
import { DebugHub } from '../extension/src/background/debug-hub.js';
import * as wt from '../extension/src/modules/watch/lib/watch.js';
import * as sk from '../extension/src/modules/sockets/lib/sockets.js';
import { reportHtml, esc } from '../extension/src/modules/report/lib/html.js';
import * as bk from '../extension/src/modules/settings/lib/backup.js';
import { runTests, parseLine } from '../extension/src/modules/requests/lib/tests.js';
import { importPostman, exportPostman, importPostmanEnv } from '../extension/src/modules/requests/lib/postman.js';
import { blankDraft } from '../extension/src/modules/requests/lib/draft.js';
import * as cli from '../extension/src/modules/api/lib/client.js';
import { compareSessions } from '../extension/src/modules/traffic/lib/compare.js';
import { parseUA } from '../extension/src/modules/toolbox/lib/ua.js';
import { extractCustom, generalize, pageUrls } from '../extension/src/modules/scraper/custom.js';
import { searchModules, groupOf, GROUPS } from '../extension/src/panel/groups.js';
import { modules } from '../extension/src/core/registry.js';
import { previewSelector } from '../extension/src/core/picker.js';

let passed = 0, failed = 0;
const check = (name, cond, extra = '') => (cond ? passed++ : (failed++, console.log('  ECHEC  ' + name + (extra ? '  ->  ' + extra : ''))));
const dom = (html, url = 'https://www.exemple.fr/page') => {
  const d = new JSDOM(html, { url, pretendToBeVisual: true });
  const w = d.window;
  for (const k of ['document', 'window', 'location', 'NodeFilter', 'getComputedStyle', 'HTMLInputElement', 'HTMLTextAreaElement', 'HTMLSelectElement', 'Event', 'CSS']) globalThis[k] = w[k] || globalThis[k];
  if (!globalThis.CSS) globalThis.CSS = { escape: (s) => String(s).replace(/[^\w-]/g, (c) => '\\' + c) };
  globalThis.performance.getEntriesByType = () => [];
  globalThis.scrollX = 0; globalThis.scrollY = 0; globalThis.innerHeight = 800; globalThis.innerWidth = 1200; globalThis.devicePixelRatio = 1;
  return w;
};

console.log('Cookies');
{
  const now = Date.UTC(2026, 11, 11) / 1000;
  const sess = { name: 'PHPSESSID', value: 'abc', domain: 'www.exemple.fr', path: '/', secure: false, httpOnly: false, sameSite: 'unspecified', session: true, hostOnly: true };
  const ga = { name: '_ga', value: 'GA1.2.3', domain: '.exemple.fr', path: '/', secure: true, httpOnly: false, sameSite: 'lax', session: false, expirationDate: now + 500 * 86400, hostOnly: false };
  const fb = { name: '_fbp', value: 'fb.1', domain: '.facebook.com', path: '/', secure: true, httpOnly: false, sameSite: 'no_restriction', session: false, expirationDate: now + 90 * 86400 };
  check('classement', ck.classify('_ga').category === 'analytics' && ck.classify('_fbp').category === 'ads' && ck.classify('PHPSESSID').category === 'session' && ck.classify('zz').category === 'unknown');
  const a = ck.auditCookie(sess, { now: now * 1000 });
  check('audit session sans Secure ni HttpOnly = danger', a.filter((x) => x.sev === 'danger').length === 2, JSON.stringify(a));
  check('audit durée > 400 jours', ck.auditCookie(ga, { now: now * 1000 }).some((x) => /400 jours/.test(x.text)));
  check('tiers', ck.isThirdParty(fb, 'www.exemple.fr') && !ck.isThirdParty(ga, 'www.exemple.fr') && ck.siteOf('a.b.co.uk') === 'b.co.uk');
  const s = ck.summarize([sess, ga, fb], 'www.exemple.fr', { now: now * 1000 });
  check('synthèse', s.total === 3 && s.third === 1 && s.byCat.analytics === 1 && s.issues >= 1);
  const net = ck.toNetscape([sess, { ...ga, httpOnly: true }]);
  check('export Netscape', /www\.exemple\.fr\tFALSE\t\/\tFALSE\t0\tPHPSESSID\tabc/.test(net) && /#HttpOnly_\.exemple\.fr\tTRUE/.test(net));
  const back = ck.parseNetscape(net);
  check('relecture Netscape', back.length === 2 && back[1].httpOnly && back[1].name === '_ga' && back[0].session);
  const imp = ck.parseImport(JSON.stringify([{ name: 'x', value: '1', domain: '.a.fr', sameSite: 'None', expirationDate: 2e9 }]));
  check('import JSON (format EditThisCookie)', imp[0].sameSite === 'no_restriction' && !imp[0].hostOnly && imp[0].expirationDate === 2e9);
  const det = ck.toSetDetails({ ...ga });
  check('détails chrome.cookies.set', det.url === 'https://exemple.fr/' && det.domain === '.exemple.fr' && det.sameSite === 'lax' && det.expirationDate === ga.expirationDate);
  check('hôte exact : pas de domain', !('domain' in ck.toSetDetails(sess)) && ck.toSetDetails(sess).url === 'http://www.exemple.fr/');
  check('en-tête et curl', ck.toHeader([sess, ga]) === 'PHPSESSID=abc; _ga=GA1.2.3' && /-H 'Cookie: PHPSESSID=abc/.test(ck.toCurl('https://x.fr', [sess])));
  check('JWT', ck.isJwt('eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.sig') && !ck.isJwt('abc'));
}

console.log('Stockage');
{
  const e1 = { key: 'auth_token', value: 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NSJ9.abc', size: 40 };
  const e2 = { key: 'user', value: '{"email":"a@b.fr"}', size: 20 };
  check('JWT repéré', sto.inspectEntry(e1).some((f) => /JWT/.test(f.text)));
  check('e-mail repéré', sto.inspectEntry(e2).some((f) => /e-mail/.test(f.text)));
  check('JSON mis en forme', sto.pretty('{"a":1}') === '{\n  "a": 1\n}' && sto.pretty('texte') === 'texte');
  const s = sto.summarize({ local: [e1], session: [e2], idb: [{ stores: [{ count: 4 }, { count: 2 }] }], caches: [], workers: [] });
  check('synthèse', s.local === 1 && s.session === 1 && s.records === 6 && s.flagged === 1);
}

console.log('Sécurité');
{
  const f = sec.analyzeHeaders({ 'content-type': 'text/html', server: 'nginx/1.18.0', 'x-powered-by': 'PHP/7.4' }, true);
  check('en-têtes manquants', ['Pas de HSTS', 'Pas de Content-Security-Policy', 'Intégration dans un cadre non bloquée'].every((t) => f.some((x) => x.title.startsWith(t))), f.map((x) => x.title).join(' | '));
  check('version serveur exposée', f.some((x) => /Version du serveur/.test(x.title)) && f.some((x) => /X-Powered-By/.test(x.detail || '')));
  const csp = sec.evaluateCsp("default-src 'self'; script-src 'self' 'unsafe-inline' 'unsafe-eval' https:");
  check('CSP faible', csp.some((x) => /unsafe-inline/.test(x.title)) && csp.some((x) => /unsafe-eval/.test(x.title)) && csp.some((x) => /trop large/.test(x.title)));
  const strict = sec.evaluateCsp("script-src 'nonce-abc' 'strict-dynamic'; object-src 'none'; base-uri 'none'; frame-ancestors 'self'");
  check('CSP stricte sans alerte', !strict.some((x) => x.sev === 'warn'), JSON.stringify(strict));
  check('HSTS court', sec.analyzeHeaders({ 'strict-transport-security': 'max-age=3600', 'content-security-policy': "script-src 'self'; frame-ancestors 'none'" }).some((x) => /HSTS court/.test(x.title)));
  check('HTTP = critique', sec.analyzeHeaders({}, false).some((x) => x.sev === 'danger' && /HTTP/.test(x.title)));
  const secrets = sec.scanSecrets('const k="AKIAIOSFODNN7EXAMPLF"; stripe="sk_live_' + 'a'.repeat(24) + '"; g="AIza' + 'b'.repeat(35) + '"; x="sk_live_' + 'x'.repeat(24) + '"', 'app.js');
  check('secrets trouvés et masqués', secrets.some((s) => s.label.includes('AWS') && s.preview === 'AKIAIO…EMPLF'.replace('EMPLF', 'MPLF')) && secrets.some((s) => /Stripe/.test(s.label) && s.sev === 'danger') && secrets.some((s) => s.sev === 'info'), JSON.stringify(secrets));
  check('faux secret ignoré', !secrets.some((s) => /xxxx/.test(s.preview)));
  check('versions', sec.cmpVersion('3.4.1', '3.5.0') < 0 && sec.cmpVersion('3.10', '3.9') > 0 && sec.cmpVersion('1.0', '1.0.0') === 0);
  const libs = sec.vulnerableLibs([{ name: 'jQuery', version: '1.12.4' }, { name: 'Lodash', version: '4.17.21' }, { name: 'Bootstrap', version: '4.1.0' }, { name: 'AngularJS', version: '' }]);
  check('bibliothèques vulnérables', libs.length === 3 && libs.some((l) => /jQuery 1\.12\.4/.test(l.title)) && libs.some((l) => /Bootstrap/.test(l.title)) && !libs.some((l) => /Lodash/.test(l.title)), libs.map((l) => l.title).join(' | '));
  dom(`<html><body><script src="http://cdn.tiers.com/a.js"></script><script src="https://cdn.tiers.com/b.js"></script><script src="/c.js"></script><script>var s="sk_live_${'z'.repeat(24)}"</script>
    <form action="http://www.exemple.fr/login" method="get"><input type="password" autocomplete="off"></form><a target="_blank" href="https://x.fr">x</a><button onclick="go()">g</button><iframe src="https://pub.tiers.com/x"></iframe><!-- TODO mot de passe admin --></body></html>`);
  const p = collectSecurity(100000);
  check('collecte de la page', p.https && p.scripts.length === 4 && p.sameSiteScripts.length === 1 && p.blankLinks === 1 && p.inlineHandlers === 1 && p.comments.length === 1 && /sk_live/.test(p.inline));
  const pf = sec.analyzePage(p);
  check('contenu mixte, formulaire HTTP, GET, SRI', pf.some((x) => /active\(s\) en HTTP/.test(x.title)) && pf.some((x) => /mot de passe envoyé\(s\) en HTTP/.test(x.title)) && sec.analyzePage({ https: false, forms: Array(5).fill({ action: "http://a.fr/x", method: "post" }) }).length === 0 && pf.some((x) => /GET/.test(x.title)) && pf.some((x) => /SRI/.test(x.title)) && pf.some((x) => /sandbox/.test(x.title)), pf.map((x) => x.title).join(' | '));
}

console.log('SEO');
{
  dom(`<html lang="fr"><head><title>Court</title><meta name="robots" content="noindex"><link rel="canonical" href="https://www.exemple.fr/autre"><meta property="og:title" content="OG">
    <script type="application/ld+json">{"@context":"https://schema.org","@graph":[{"@type":"Product","name":"Chaise"},{"@type":"Organization","name":"Ex","url":"https://exemple.fr"}]}</script></head>
    <body><h1>A</h1><h3>B</h3><img src="a.png"><img src="b.png" alt=""><a href="/x">x</a><a href="https://autre.fr" rel="nofollow">y</a></body></html>`);
  const d = seo.collectSeo();
  check('collecte', d.title === 'Court' && d.lang === 'fr' && d.og.title === 'OG' && d.imagesNoAlt === 1 && d.imagesEmptyAlt === 1 && d.links.internal === 1 && d.links.nofollow === 1 && d.headings.length === 2);
  const items = seo.schemaItems(d.jsonld);
  check('JSON-LD @graph', items.length === 2 && seo.checkSchema(items[0]).missing.includes('offers ou review ou aggregateRating') && !seo.checkSchema(items[1]).missing.length);
  const f = seo.analyzeSeo(d, { robotsTxt: 'x', blocked: 'Disallow: /page', sitemaps: [] });
  const t = f.map((x) => x.title).join(' | ');
  check('constats', /Titre trop court/.test(t) && /noindex/.test(t) && /meta description/.test(t) && /Niveau de titre sauté/.test(t) && /canonique pointe ailleurs/.test(t) && /robots\.txt bloque/.test(t) && /sitemap/.test(t), t);
  const r = seo.parseRobots('User-agent: *\nDisallow: /admin\nAllow: /admin/public\nDisallow: /*.pdf$\n\nUser-agent: Googlebot\nDisallow: /nogoogle\nSitemap: https://x.fr/sitemap.xml');
  check('robots.txt', r.sitemaps[0] === 'https://x.fr/sitemap.xml' && seo.robotsBlocks(r, '/nogoogle/a') === 'Disallow: /nogoogle' && seo.robotsBlocks(r, '/admin/x', 'bingbot') === 'Disallow: /admin' && seo.robotsBlocks(r, '/admin/public/x', 'bingbot') === '' && seo.robotsBlocks(r, '/doc.pdf', 'bingbot') === 'Disallow: /*.pdf$' && seo.robotsBlocks(r, '/doc.pdf?x', 'bingbot') === '');
  const sm = seo.parseSitemap('<urlset><url><loc>https://x.fr/a</loc></url><url><loc> https://x.fr/b </loc></url></urlset>');
  check('sitemap', sm.count === 2 && !sm.index && sm.sample[1] === 'https://x.fr/b');
  check('troncature SERP', seo.serpCut('un deux trois quatre cinq', 12) === 'un deux …' && seo.serpCut('court', 60) === 'court');
}

console.log('Performance');
{
  check('seuils', perf.rate('lcp', 2000) === 'good' && perf.rate('lcp', 3000) === 'mid' && perf.rate('cls', 0.3) === 'poor' && perf.rate('inp', null) === 'na');
  const p = { url: 'https://www.exemple.fr/', lcp: 5200, lcpEl: 'img#hero', cls: 0.15, inp: 120, fcp: 1500, nav: { ttfb: 2000, redirect: 0 }, longTasks: [{ duration: 400 }, { duration: 300 }], dom: 3500, dpr: 1,
    images: [{ src: 'big.jpg', natural: [3000, 2000], shown: [600, 400], aboveFold: true, lazy: false }, ...Array(4).fill({ src: 'x', natural: [100, 100], shown: [100, 100], aboveFold: false, lazy: false })],
    resources: [{ url: 'https://www.exemple.fr/app.js', type: 'script', transfer: 1_200_000, blocking: 'blocking', protocol: 'h2' }, { url: 'https://cdn.tiers.com/hero.jpg', type: 'img', transfer: 900_000, protocol: 'h2' }, { url: 'https://www.exemple.fr/s.css', type: 'link', transfer: 20_000, protocol: 'h2' }] };
  const f = perf.analyzePerf(p);
  const t = f.map((x) => x.title).join(' | ');
  check('constats', /Largest Contentful Paint mauvais/.test(t) && /Cumulative Layout Shift à améliorer/.test(t) && /Serveur lent/.test(t) && /bloquent/.test(t) && /300 Ko/.test(t) && /plus grandes/.test(t) && /hors écran/.test(t) && /Mo de JavaScript/.test(t) && /tâche\(s\) longue/.test(t) && /éléments dans la page/.test(t), t);
  const b = perf.breakdown(p.resources, 'www.exemple.fr');
  check('poids par type', b.by.script.bytes === 1_200_000 && b.by.image.count === 1 && b.by.css.count === 1 && b.third === 900_000);
}

console.log('Accessibilité');
{
  check('contraste', Math.abs(a11y.contrast('#000', '#fff') - 21) < 0.01 && a11y.contrast('#777777', '#ffffff') < 4.5 && a11y.contrast('#595959', '#ffffff') >= 7);
  const f = a11y.toFindings({ rules: { 'img-alt': { items: [{ sel: 'img' }], more: 2 }, tabindex: { items: [{}], more: 0 }, 'heading-order': { items: [{}], more: 0 } }, doc: { lang: '', title: 'x' }, landmarks: { main: false, skip: false } });
  check('constats triés', f[0].sev === 'danger' && f.some((x) => x.id === 'lang') && f.find((x) => x.id === 'img-alt').title.includes('(3)') && f[f.length - 1].sev === 'info');
  dom('<html><head><meta name="viewport" content="width=device-width, user-scalable=no"></head><body><img src="a.png"><a href="/x"></a><input id="q" type="text" placeholder="Recherche"><div onclick="x()">clic</div><div role="buton">r</div><h1>T</h1><h4>S</h4><span tabindex="3">t</span></body></html>');
  // jsdom ne calcule pas la mise en page : on considère tout visible.
  globalThis.window.HTMLElement.prototype.getBoundingClientRect = () => ({ width: 10, height: 10, top: 0, left: 0, bottom: 10, right: 10 });
  const res = a11y.auditA11y(10);
  const ids = Object.keys(res.rules);
  check('contrôles dans la page', ['img-alt', 'link-name', 'label', 'zoom', 'click-div', 'aria-role', 'heading-order', 'tabindex'].every((k) => ids.includes(k)), ids.join(','));
  check('placeholder seul signalé', /placeholder seul/.test(res.rules.label.items[0].extra));
}

console.log('Design');
{
  check('rgb -> hex', des.toHex('rgb(255, 0, 16)') === '#ff0010' && des.toHex('rgba(0, 0, 0, 0.5)') === '#00000080' && des.toHex('#ABC') === '#abc' && des.toHex('bleu') === null);
  const pal = des.palette({ 'rgb(10, 10, 10)': 5, 'rgb(12, 11, 10)': 3, 'rgb(250, 250, 250)': 2 });
  check('regroupement des teintes proches', pal.length === 2 && pal[0].count === 8 && pal[0].variants.length === 2);
  const t = des.buildTokens({ colors: { 'rgb(0, 0, 0)': 3 }, bgs: { 'rgb(255, 255, 255)': 9 }, borders: {}, fonts: { Inter: 9, Georgia: 1 }, sizes: { '16px': 9, '32px': 2 }, weights: { 400: 3, 700: 1 }, lines: { '1.50': 4 }, spaces: { '8px': 4, '16px': 9 }, radii: { '6px': 2 }, shadows: {}, vars: { '--a': '#fff' } });
  check('jetons', t.font.family[0] === 'Inter' && t.font.size.join() === '16px,32px' && t.space.join() === '8px,16px' && t.color.background[0] === '#ffffff');
  const css = des.tokensToCss(t);
  check('export CSS / Tailwind', /--color-text-1: #000000;/.test(css) && /--space-2: 16px;/.test(css) && /module\.exports/.test(des.tokensToTailwind(t)) && /"sp1": "8px"/.test(des.tokensToTailwind(t)));
}

console.log('Médias');
{
  check('extension', med.extOf('https://x.fr/a/photo.JPG?w=2') === 'jpg' && med.extOf('data:image/svg+xml;base64,AAA') === 'svg' && med.extOf('https://x.fr/img', 'image/webp') === 'webp');
  check('nom de fichier sûr', med.fileNameFor({ url: 'https://x.fr/a/ma%20photo.png', kind: 'image' }, 'x.fr', 0) === 'web-utils/x.fr/ma_photo.png');
  check('noms uniques', med.uniqueNames(['a/x.png', 'a/x.png', 'a/y.png']).join() === 'a/x.png,a/x-2.png,a/y.png');
  dom('<body><img src="/a.png" srcset="/a-2x.png 2x" alt="A"><div style="background-image:url(/bg.jpg)"></div><video src="/v.mp4" poster="/p.jpg"></video><link rel="icon" href="/favicon.ico"><svg width="20" height="20"><title>logo</title></svg></body>');
  globalThis.window.Element.prototype.getBoundingClientRect = () => ({ width: 20, height: 20, top: 0, left: 0 });
  const m = med.collectMedia(100);
  const urls = m.items.map((x) => x.url.replace('https://www.exemple.fr', ''));
  check('inventaire', ['/a.png', '/a-2x.png', '/bg.jpg', '/v.mp4', '/p.jpg', '/favicon.ico'].every((u) => urls.includes(u)) && m.svgs.length === 1 && m.svgs[0].label === 'logo', urls.join(','));
}

console.log('Liens');
{
  dom('<body><a href="/a">A</a><a href="/a#x">A bis</a><a href="https://blog.exemple.fr/">Blog</a><a href="https://autre.fr" rel="nofollow sponsored"></a><a href="mailto:a@b.fr">mail</a><a href="#absent">ancre</a><a href="#ok">ok</a><p id="ok"></p></body>');
  const { links } = lnk.collectLinks();
  const s = lnk.summarize(links);
  check('inventaire', s.internal === 1 && links.find((l) => l.url.endsWith('/a')).count === 2 && links.some((l) => l.scope === 'subdomain') && s.nofollow === 1 && s.mail === 1 && s.brokenAnchors === 1 && s.empty === 1, JSON.stringify(s));
  const fake = async (url, o) => (url.includes('mort') ? { status: 404, ok: false, url } : url.includes('405') && o.method === 'HEAD' ? { status: 405, ok: false, url } : url.includes('redir') ? { status: 200, ok: true, url: 'https://x.fr/fin', redirected: true } : { status: 200, ok: true, url });
  const res = await lnk.checkLinks(['https://x.fr/mort', 'https://x.fr/405', 'https://x.fr/redir', 'https://x.fr/ok'], { fetchImpl: fake, concurrency: 2 });
  check('vérification', res.get('https://x.fr/mort').status === 404 && res.get('https://x.fr/405').ok && res.get('https://x.fr/redir').final === 'https://x.fr/fin' && lnk.statusClass(res.get('https://x.fr/redir')) === 'redir');
  const tree = lnk.linkTree(['https://x.fr/a/b', 'https://x.fr/a/c', 'https://x.fr/d']);
  check('arborescence', tree.count === 3 && tree.children.get('a').count === 2 && tree.children.get('a').children.size === 2);
}

console.log('Formulaires');
{
  dom('<body><form id="f" action="/envoi" method="post"><label for="e">Courriel</label><input id="e" name="email" required><input name="prenom" placeholder="Prénom"><input type="password" name="pw" value="secret"><input type="hidden" name="csrf" value="tok"><select name="pays"><option value="">Choisir</option><option value="FR">France</option></select><input type="checkbox" name="cgu" required><input type="number" name="age" min="18" max="20"><button type="submit">OK</button></form></body>');
  const { forms } = frm.collectForms();
  const f = forms[0];
  check('collecte', forms.length === 1 && f.method === 'post' && f.fields.find((x) => x.name === 'email').label === 'Courriel' && f.fields.find((x) => x.name === 'pw').value === '••••' && f.fields.find((x) => x.name === 'csrf').hidden);
  const vals = frm.testValues(f, () => 0.5);
  const byName = (n) => vals[f.fields.find((x) => x.name === n).i];
  check('données de test', /@example\.com$/.test(byName('email')) && byName('prenom') !== 'Test' && byName('pays') === 'FR' && byName('cgu') === true && +byName('age') >= 18 && +byName('age') <= 20 && !(f.fields.find((x) => x.name === 'csrf').i in vals));
  const n = frm.fillForm(0, vals);
  check('remplissage', n === Object.keys(vals).length && document.querySelector('[name=email]').value === byName('email') && document.querySelector('[name=cgu]').checked);
  const d = frm.formToDraft(frm.collectForms().forms[0], blankDraft());
  check('brouillon Requêtes', d.method === 'POST' && d.bodyType === 'form' && d.url === 'https://www.exemple.fr/envoi' && d.form.some((x) => x.k === 'csrf' && x.v === 'tok') && d.form.find((x) => x.k === 'pw').v === '');
  frm.revealHidden(true);
  check('champs cachés révélés puis remasqués', document.querySelector('[name=csrf]').type === 'text' && (frm.revealHidden(false), document.querySelector('[name=csrf]').type === 'hidden'));
}

console.log('Archives');
{
  const s = wb.parseCdx([['timestamp', 'original', 'statuscode', 'mimetype', 'digest', 'length'], ['20200101120000', 'https://x.fr/', '200', 'text/html', 'A', '100'], ['20231231000000', 'https://x.fr/', '200', 'text/html', 'B', '200']]);
  check('CDX', s.length === 2 && s[0].ts === '20231231000000' && s[0].date.getUTCFullYear() === 2023 && s[1].length === 100);
  check('par année', wb.byYear(s).map((y) => y.year).join() === '2023,2020');
  check('URL', wb.rawUrl('2020', 'https://x.fr/') === 'https://web.archive.org/web/2020id_/https://x.fr/' && /limit=-1000/.test(wb.cdxUrl('x.fr')));
  const w = dom('<body><h1>Titre</h1><script>x()</script><p>Un  paragraphe</p></body>');
  check('texte du document', wb.docText(w.document) === 'Titre\nUn paragraphe');
}

console.log('Mock');
{
  check('correspondance', rules.matchRule({ pattern: '/api/' }, 'https://x.fr/API/v1', 'GET') && rules.matchRule({ pattern: 'https://*.x.fr/a/*', match: 'glob' }, 'https://api.x.fr/a/b') && !rules.matchRule({ pattern: '/api', method: 'POST' }, 'https://x.fr/api', 'GET') && rules.matchRule({ pattern: '^https://x\\.fr/\\d+$', match: 'regex' }, 'https://x.fr/12') && !rules.matchRule({ pattern: '(', match: 'regex' }, 'x'));
  check('validation', /JSON/.test(rules.validateRule({ ...rules.newRule(), pattern: 'x', body: '{bad' })) && rules.validateRule({ ...rules.newRule(), pattern: 'x' }) === '' && /http/.test(rules.validateRule({ ...rules.newRule(), pattern: 'x', action: 'redirect', redirectTo: 'ftp://' })));
  check('base64 UTF-8', rules.toBase64('é') === 'w6k=' && rules.toBase64('{"ok":true}') === 'eyJvayI6dHJ1ZX0=');
  check('en-têtes', JSON.stringify(parseHeaderLines('A: 1\nB:\nmauvais')) === '[{"name":"A","value":"1"},{"name":"B","value":""}]');
  const r = rules.ruleFromRecord({ url: 'https://x.fr/api/items?page=2', method: 'GET', status: 201, mimeType: 'application/json' }, '[1]');
  check('règle depuis Trafic', r.pattern === 'https://x.fr/api/items' && r.status === 201 && r.body === '[1]');
  // Moteur avec faux chrome
  const sent = [], events = new Set(), detach = new Set(), store = {};
  let attaches = 0, detaches = 0;
  const fakeChrome = {
    debugger: { attach: async () => void attaches++, detach: async () => void detaches++, sendCommand: async (t, m, p) => void sent.push([m, p]), onEvent: { addListener: (f) => events.add(f) }, onDetach: { addListener: (f) => detach.add(f) } },
    storage: { local: { get: async (k) => ({ [k]: store[k] }), set: async (o) => Object.assign(store, o) }, onChanged: { addListener() {} } },
    runtime: { sendMessage: async () => {} },
  };
  const hub = new DebugHub(fakeChrome);
  hub.listen();
  const eng = new MockEngine(hub, fakeChrome);
  eng.listen();
  await eng.init();
  await eng.handleMessage({ type: 'mock:setRules', rules: [{ ...rules.newRule(), id: 'r1', pattern: '/api/', body: '{"a":1}', status: 418 }, { ...rules.newRule(), id: 'r2', pattern: 'pub.js', action: 'block' }, { ...rules.newRule(), id: 'r3', pattern: '/h', action: 'headers', headers: 'X-T: 1\nCookie:' }] });
  await eng.handleMessage({ type: 'mock:enable', tabId: 7 });
  await hub.acquire(7, 'traffic');
  check('une seule attache partagée', attaches === 1 && sent.some(([m]) => m === 'Fetch.enable'));
  const fire = (id, url, headers = {}) => [...events].forEach((f) => f({ tabId: 7 }, 'Fetch.requestPaused', { requestId: id, request: { url, method: 'GET', headers }, resourceType: 'Fetch' }));
  fire('1', 'https://x.fr/api/z');
  fire('2', 'https://x.fr/pub.js');
  fire('3', 'https://x.fr/h', { Cookie: 'a=1', Accept: '*/*' });
  fire('4', 'https://x.fr/rien');
  await new Promise((r) => setTimeout(r, 20));
  const find = (id) => sent.find(([, p]) => p && p.requestId === id) || [];
  check('réponse simulée', find('1')[0] === 'Fetch.fulfillRequest' && find('1')[1].responseCode === 418 && find('1')[1].body === rules.toBase64('{"a":1}'));
  check('blocage', find('2')[0] === 'Fetch.failRequest' && find('2')[1].errorReason === 'BlockedByClient');
  check('en-têtes modifiés (et supprimés)', find('3')[0] === 'Fetch.continueRequest' && find('3')[1].headers.some((x) => x.name === 'X-T') && !find('3')[1].headers.some((x) => x.name === 'Cookie'));
  check('sans règle : la requête continue', find('4')[0] === 'Fetch.continueRequest' && !find('4')[1].headers);
  check('compteurs', eng.hits.r1 === 1 && eng.hits.r2 === 1 && eng.state().log.length === 3);
  await eng.handleMessage({ type: 'mock:disable', tabId: 7 });
  check('détachement seulement au dernier preneur', detaches === 0 && (await hub.release(7, 'traffic'), detaches === 1));
}

console.log('Surveillance');
{
  const w = dom('<body><div class="prix">12,90 €</div><div class="prix">8 €</div><script>x</script></body>');
  check('sélecteur CSS', wt.selectText(w.document, '.prix') === '12,90 €\n8 €');
  check('sélecteur XPath', wt.selectText(w.document, '//div[2]') === '8 €');
  check('toute la page', /12,90 €/.test(wt.selectText(w.document, '')) && !/x$/.test(wt.selectText(w.document, '')));
  const c = wt.extractChange('a\nb\nc', 'a\nc\nd');
  check('changement', c.added.join() === 'd' && c.removed.join() === 'b');
  check('empreinte stable', (await wt.digestText('abc')) === (await wt.digestText('abc')) && (await wt.digestText('abc')) !== (await wt.digestText('abd')));
}

console.log('WebSocket / SSE');
{
  check('type de message', sk.msgType('{"type":"ping"}') === 'type=ping' && sk.msgType('42["chat",{}]') === 'socket.io 42 chat' && sk.msgType('["evt",1]') === 'evt' && sk.msgType('texte') === '');
  const frames = [{ dir: 'sent', payload: '{"op":"sub"}', time: 0, length: 12 }, { dir: 'received', payload: '{"op":"data"}', time: 1000, length: 13 }, { dir: 'received', payload: '{"op":"data"}', time: 2000, length: 13 }];
  const s = sk.socketStats(frames);
  check('statistiques', s.sent === 1 && s.received === 2 && s.types[0][0] === 'op=data' && s.rate === '1.5');
  check('protocole', sk.guessProtocol({ url: 'wss://x.fr/socket.io/?EIO=4', requestHeaders: {} }, []) === 'Socket.IO' && sk.guessProtocol({ url: 'wss://x.fr/graphql', requestHeaders: {} }, []) === 'GraphQL (subscriptions)' && sk.guessProtocol({ url: 'https://x.fr/ev', resourceType: 'EventSource', sse: true }, []) === 'Server-Sent Events');
  check('détection', sk.isSocket({ url: 'wss://a' }) && sk.isSocket({ url: 'https://a', mimeType: 'text/event-stream' }) && !sk.isSocket({ url: 'https://a' }));
}

console.log('Rapport et Réglages');
{
  const html = reportHtml({ url: 'https://x.fr/<script>', title: 'T & co', at: new Date(0), sections: [{ title: 'Sécurité', score: 80, findings: [{ sev: 'danger', title: '<b>', detail: 'a\nb' }] }, { title: 'SEO', error: 'oups' }] });
  check('rapport échappé', !html.includes('<script>') && html.includes('&lt;b&gt;') && html.includes('T &amp; co') && html.includes('a<br>b') && html.includes('Analyse impossible : oups') && esc('"') === '&quot;');
  const data = { 'requests:saved': [{ id: 'a' }], 'settings:auto': true, 'mock:state': { rules: [{ id: 'r1' }] }, trafficState: {}, 'requests:pending': {} };
  const b = bk.buildBackup(data, ['requests', 'settings', 'mock']);
  check('sauvegarde sans état technique', b.data['requests:saved'] && !('trafficState' in b.data) && !('requests:pending' in b.data) && bk.groupKeys(data).some((g) => g.id === 'mock'));
  const p = bk.parseBackup(JSON.stringify(b));
  check('relecture', p.version === 1 && p.data['settings:auto'] === true);
  let err = '';
  try { bk.parseBackup('{"a":1}'); } catch (e) { err = e.message; }
  check('fichier étranger refusé', /pas une sauvegarde/.test(err));
  const m = bk.mergeBackup({ 'requests:saved': [{ id: 'a' }], 'mock:state': { rules: [{ id: 'r1' }], tabs: [] } }, { 'requests:saved': [{ id: 'a' }, { id: 'b' }], 'mock:state': { rules: [{ id: 'r1' }, { id: 'r2' }] }, 'settings:auto': false });
  check('fusion par identifiant', m['requests:saved'].length === 2 && m['mock:state'].rules.length === 2 && m['settings:auto'] === false);
}

console.log('Requêtes : tests, Postman');
{
  const res = { status: 200, ms: 120, size: 300, text: '{"data":[{"id":7,"name":"Chaise"}],"total":12,"ok":true}', headers: [['Content-Type', 'application/json']] };
  const r = runTests('status == 200\ntime < 500\nsize < 100\nbody contains chaise\nheader content-type contains json\njson $.data[0].id exists\njson $.total > 10\njson $.ok == true\njson $.missing exists\n# commentaire\nnimporte quoi', res);
  check('assertions', r.length === 10 && r.filter((x) => x.pass).length === 7 && !r[2].pass && r[2].actual === 300 && !r[8].pass && r[9].error, JSON.stringify(r.map((x) => [x.line, x.pass])));
  check('analyse de ligne', parseLine('header X-Id == "a b"').expected === 'a b' && parseLine('json $.a matches ^\\d+$').op === 'matches');
  const col = { info: { name: 'Boutique' }, variable: [{ key: 'base', value: 'https://api.x.fr' }], item: [{ name: 'Produits', item: [{ name: 'Liste', request: { method: 'GET', url: { raw: '{{base}}/products?page=1', query: [{ key: 'page', value: '1' }] }, header: [{ key: 'Accept', value: 'application/json' }] }, event: [{ listen: 'test', script: { exec: ['pm.response.to.have.status(200);'] } }] }, { name: 'Créer', request: { method: 'POST', url: 'https://api.x.fr/products', body: { mode: 'raw', raw: '{"a":1}', options: { raw: { language: 'json' } } }, auth: { type: 'bearer', bearer: [{ key: 'token', value: '{{token}}' }] } } }] }] };
  const imp = importPostman(col);
  check('import Postman', imp.drafts.length === 2 && imp.drafts[0].name === 'Produits / Liste' && imp.drafts[0].url === '{{base}}/products' && imp.drafts[0].params[0].k === 'page' && imp.drafts[0].tests === 'status == 200' && imp.drafts[1].bodyType === 'json' && imp.drafts[1].auth.token === '{{token}}' && imp.vars.base === 'https://api.x.fr', JSON.stringify(imp.drafts[0]));
  const exp = exportPostman(imp.drafts);
  check('export Postman sans secret', exp.item.length === 2 && exp.item[1].request.auth.bearer[0].value === '{{secret}}' && exp.item[0].request.url.raw === '{{base}}/products?page=1');
  check('environnement Postman', importPostmanEnv({ name: 'Prod', values: [{ key: 'a', value: '1' }, { key: 'b', value: '2', enabled: false }] }).vars.a === '1' && !('b' in importPostmanEnv({ name: 'P', values: [{ key: 'b', value: '2', enabled: false }] }).vars));
}

console.log('API : clients, comparaison, robustesse');
{
  const e = { method: 'GET', origin: 'https://api.x.fr', host: 'api.x.fr', path: '/v1/users/{userId}/orders', pathParams: [{ name: 'userId' }], query: [{ name: 'page' }], contentType: 'application/json', responses: { '2xx': { type: 'object', properties: { id: { type: 'integer' }, items: { type: 'array', items: { type: 'object', properties: { sku: { type: 'string' } } } } } } } };
  check('nom d\'opération', cli.opName(e) === 'getUsersOrders' && cli.opName({ method: 'POST', path: '/' }) === 'postRoot');
  const js = cli.toFetch(e);
  check('client fetch', js.includes('export async function getUsersOrders(userId, query = {}, options = {})') && js.includes('${encodeURIComponent(userId)}') && js.includes('URLSearchParams'));
  check('client axios et Python', cli.toAxios(e).includes("url: `/v1/users/${encodeURIComponent(userId)}/orders`, params") && cli.toPython(e).includes('def get_users_orders(userId, params=None)') && cli.toPython(e).includes('f"/v1/users/{userId}/orders"'));
  const mod = cli.toClientModule([e, { ...e }], 'api.x.fr');
  check('module client sans doublon de nom', mod.includes('getUsersOrders(') && mod.includes('getUsersOrders_(') && (mod.match(/const BASE_URL/g) || []).length === 1);
  const e2 = { ...e, responses: { '2xx': { type: 'object', properties: { id: { type: 'string' }, total: { type: 'integer' }, items: e.responses['2xx'].properties.items } } } };
  const c = cli.compareModels({ endpoints: [e, { ...e, path: '/old' }] }, { endpoints: [e2, { ...e, path: '/new' }] });
  check('comparaison de modèles', c.added.join() === 'GET api.x.fr/new' && c.removed.join() === 'GET api.x.fr/old' && c.changed[0].added.includes('id:string') && c.changed[0].removed.includes('id:integer') && c.changed[0].added.includes('total:integer'));
  const probes = cli.probeUrls(e, 'https://api.x.fr/v1/users/42/orders?page=1', 12);
  check('variantes réparties', probes.length === 12 && probes.some((p) => p.target === 'page') && probes.some((p) => p.target === '{userId}') && probes.every((p) => p.url.startsWith('https://api.x.fr/v1/users/')));
  const judge = (status, text, label = 'balise', value = '<wu-probe>') => cli.judgeProbe({ label, value }, { status, text, size: text.length }, { status: 200, size: 500 });
  check('jugement', judge(500, 'x').sev === 'danger' && judge(200, 'hello <wu-probe>').sev === 'warn' && judge(400, 'Traceback (most recent call last)').sev === 'danger' && judge(400, 'bad').sev === 'ok');
}

console.log('Trafic : comparaison de sessions');
{
  const rec = (url, status, ms) => ({ url, method: 'GET', status, durationMs: ms, resourceType: 'Fetch', mimeType: 'application/json' });
  const c = compareSessions([rec('https://x.fr/api/a', 200, 100), rec('https://x.fr/api/old', 200, 100), rec('https://x.fr/api/b', 200, 100)], [rec('https://x.fr/api/a', 500, 100), rec('https://x.fr/api/new', 200, 50), rec('https://x.fr/api/b', 200, 900)]);
  check('apparus, disparus, modifiés', c.added.length === 1 && c.removed.length === 1 && c.changed.length === 2 && c.changed[0].statusChanged && c.changed[1].slower, JSON.stringify(c));
}

console.log('Boîte à outils : User-Agent');
{
  const chrome = parseUA('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36');
  check('Chrome Windows', chrome.browser === 'Chrome' && chrome.version === '131.0.0.0' && chrome.engine === 'Blink' && chrome.os.name === 'Windows' && chrome.device === 'Ordinateur');
  const iphone = parseUA('Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1');
  check('Safari iPhone', iphone.browser === 'Safari' && iphone.os.name === 'iOS' && iphone.os.version === '17.5' && iphone.device === 'Mobile' && iphone.engine === 'WebKit');
  const edge = parseUA('Mozilla/5.0 (Linux; Android 14; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Mobile Safari/537.36 EdgA/120.0');
  check('Edge Android et modèle', edge.browser === 'Microsoft Edge' && edge.model === 'SM-S918B' && edge.device === 'Mobile');
  check('robots', parseUA('Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)').bot === 'Googlebot 2.1' && parseUA('curl/8.4.0').bot === 'curl 8.4.0' && parseUA('Mozilla/5.0 (X11; Linux x86_64; rv:121.0) Gecko/20100101 Firefox/121.0').engine === 'Gecko');
}

console.log('Scraper : sélecteur personnalisé');
{
  const w = dom('<body><ul><li class="card"><a href="/p/1">Chaise</a><span class="prix">10 €</span></li><li class="card"><a href="/p/2">Table</a><span class="prix">50 €</span></li></ul></body>');
  const rows = extractCustom({ item: '.card', fields: [{ name: 'nom', sel: 'a', attr: 'text' }, { name: 'lien', sel: 'a', attr: 'href' }, { name: 'prix', sel: '.prix', attr: 'text' }] }, w.document, 'https://www.exemple.fr/liste');
  check('extraction CSS', rows.length === 2 && rows[1].nom === 'Table' && rows[0].lien === 'https://www.exemple.fr/p/1' && rows[1].prix === '50 €', JSON.stringify(rows));
  const x = extractCustom({ item: '//li', fields: [{ name: 'p', sel: './/span', attr: 'text' }] }, w.document);
  check('extraction XPath', x.length === 2 && x[0].p === '10 €', JSON.stringify(x));
  check('généralisation', generalize('ul > li.card:nth-child(2)') === 'ul > li.card' && generalize('#x') === '#x');
  check('pages', pageUrls('https://x.fr/?p={page}', 2, 6, 2).join() === 'https://x.fr/?p=2,https://x.fr/?p=4,https://x.fr/?p=6' && pageUrls('{page}', 1, 999).length === 200);
  const pv = previewSelector('.prix');
  check('aperçu de sélecteur', pv.count === 2 && pv.texts[0] === '10 €' && previewSelector('[[').error);
}

console.log('Accueil');
{
  check('tous les modules classés', modules.every((m) => GROUPS.some((g) => g.ids.includes(m.id))), modules.filter((m) => !GROUPS.some((g) => g.ids.includes(m.id))).map((m) => m.id).join());
  check('recherche tolérante', searchModules(modules, 'securite')[0].id === 'security' && searchModules(modules, 'wayback')[0].id === 'archive' && searchModules(modules, 'websocket')[0].id === 'sockets' && searchModules(modules, 'zzzz').length === 0 && groupOf('cookies') === 'browser');
  const ids = new Set(modules.map((m) => m.id));
  check('identifiants uniques', ids.size === modules.length && modules.length === 40);
}

console.log(`\n${passed} vérifications réussies, ${failed} échec(s)`);
process.exit(failed ? 1 : 0);
