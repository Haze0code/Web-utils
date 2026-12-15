// Tests du module Technologies : cohérence de la base d'empreintes, moteur de détection, collecte, en-têtes.
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import { TECHS, CATEGORIES } from '../extension/src/modules/tech/lib/techs.js';
import { detect, globalPaths, groupByCategory, countTrackers, securityHeaders } from '../extension/src/modules/tech/lib/detect.js';
import { collectInPage, fetchHeaders } from '../extension/src/modules/tech/lib/collect.js';

let passed = 0, failed = 0;
const check = (name, cond, extra = '') => (cond ? passed++ : (failed++, console.log('  ECHEC  ' + name + (extra ? '  ->  ' + extra : ''))));
const by = (res, n) => res.find((r) => r.name === n);

console.log('base d\'empreintes');
{
  const names = TECHS.map((t) => t.n);
  check('noms uniques', new Set(names).size === names.length, names.filter((n, i) => names.indexOf(n) !== i).join());
  check('catégories connues', TECHS.every((t) => CATEGORIES[t.c]), TECHS.filter((t) => !CATEGORIES[t.c]).map((t) => t.n).join());
  check('implications existantes', TECHS.every((t) => (t.implies || []).every((n) => names.includes(n))));
  const SIGNALS = ['headers', 'cookies', 'meta', 'js', 'src', 'html', 'dom'];
  const bare = TECHS.filter((t) => !SIGNALS.some((k) => t[k]));
  check('toute technologie a un signal ou n\'existe que par implication', bare.every((t) => TECHS.some((o) => (o.implies || []).includes(t.n))), bare.map((t) => t.n).join());
  check('au moins 100 technologies', TECHS.length >= 100, String(TECHS.length));
  check('chemins globaux sans doublon', globalPaths().length === new Set(globalPaths()).size && globalPaths().length > 50);
}

console.log('détection');
{
  const wp = detect({
    metas: { generator: 'WordPress 6.4.2' },
    assets: ['https://site.fr/wp-content/themes/x/style.css', 'https://site.fr/wp-includes/js/jquery/jquery.min.js?ver=3.7.1', 'https://fonts.googleapis.com/css?family=Inter'],
    html: '<link href="/wp-content/plugins/woocommerce/a.css">',
    headers: { server: 'nginx/1.24.0', 'x-powered-by': 'PHP/8.2.10' },
    globals: { 'jQuery.fn.jquery': '3.7.1' },
  });
  check('WordPress + version', by(wp, 'WordPress')?.version === '6.4.2' && by(wp, 'WordPress').confidence === 100);
  check('WooCommerce détecté', !!by(wp, 'WooCommerce'));
  check('jQuery : version de la variable JS', by(wp, 'jQuery')?.version === '3.7.1');
  check('Nginx et PHP avec versions', by(wp, 'Nginx')?.version === '1.24.0' && by(wp, 'PHP')?.version === '8.2.10');
  check('PHP déjà détecté : pas marqué implicite', by(wp, 'PHP').implied === false);
  check('MySQL implicite via WordPress', by(wp, 'MySQL')?.implied === true && /WordPress/.test(by(wp, 'MySQL').evidence[0]));
  check('Google Fonts', !!by(wp, 'Google Fonts'));

  const next = detect({ globals: { __NEXT_DATA__: true }, assets: ['https://x.io/_next/static/chunks/main.js'], headers: { 'x-powered-by': 'Next.js', server: 'Vercel', 'x-vercel-id': 'cdg1::abc' } });
  check('Next.js impliquant React et Node.js (chaîne)', !!by(next, 'Next.js') && by(next, 'React')?.implied && by(next, 'Node.js')?.implied);
  check('Vercel', !!by(next, 'Vercel'));

  const trackers = detect({ assets: ['https://www.googletagmanager.com/gtm.js?id=GTM-ABC', 'https://www.googletagmanager.com/gtag/js?id=G-ABC123', 'https://connect.facebook.net/en_US/fbevents.js', 'https://static.hotjar.com/c/hotjar-1.js'], globals: { fbq: true, hj: true } });
  check('GTM, GA, Meta Pixel, Hotjar', ['Google Tag Manager', 'Google Analytics', 'Meta Pixel', 'Hotjar'].every((n) => by(trackers, n)));
  check('compte des traceurs (GA + Meta + Hotjar)', countTrackers(trackers) === 3, String(countTrackers(trackers)));

  const apacheTomcat = detect({ headers: { server: 'Apache-Coyote/1.1' } });
  check('Apache-Coyote = Tomcat, pas Apache', !by(apacheTomcat, 'Apache') && !!by(apacheTomcat, 'Apache Tomcat'));
  check('Apache avec version', by(detect({ headers: { server: 'Apache/2.4.58 (Ubuntu)' } }), 'Apache')?.version === '2.4.58');
  check('Cloudflare par en-tête', !!by(detect({ headers: { server: 'cloudflare', 'cf-ray': '8a-CDG' } }), 'Cloudflare'));
  check('cookies : Laravel, Imperva (préfixe)', !!by(detect({ cookies: ['laravel_session'] }), 'Laravel') && !!by(detect({ cookies: ['incap_ses_123_456'] }), 'Imperva'));
  check('page sans rien : aucune détection', detect({ html: '<html><body><p>Bonjour</p></body></html>', assets: ['https://site.fr/app.js'] }).length === 0);
  check('faux positif évité : "bootstrap-datepicker.js" n\'est pas Bootstrap', !by(detect({ assets: ['https://x.io/js/bootstrap-datepicker.js'] }), 'Bootstrap'));
  check('Bootstrap versionné via CDN', by(detect({ assets: ['https://cdn.jsdelivr.net/npm/bootstrap@5.3.2/dist/js/bootstrap.bundle.min.js'] }), 'Bootstrap')?.version === '5.3.2');

  const dom = new JSDOM('<html ng-version="17.1.0"><body><div id="__nuxt"></div><link rel="manifest" href="/m.json"></body></html>').window.document;
  const d = detect({ doc: dom, html: '' });
  check('DOM : Angular (version de l\'attribut), Nuxt -> Vue, PWA', by(d, 'Angular')?.version === '17.1.0' && by(d, 'Nuxt') && by(d, 'Vue.js')?.implied && by(d, 'PWA (manifest)'));
  check('tri par catégorie puis nom', (() => { const g = groupByCategory(wp); return g.length > 3 && g[0].id === 'cms'; })());
  check('preuves présentes', wp.every((r) => r.evidence.length >= 1));
}

console.log('en-têtes de sécurité');
{
  const s = securityHeaders({ 'strict-transport-security': 'max-age=1', 'content-security-policy': "default-src 'self'; frame-ancestors 'none'" });
  const m = Object.fromEntries(s.map((x) => [x.key, x.present]));
  check('HSTS et CSP présents, frame-ancestors remplace X-Frame-Options', m['strict-transport-security'] && m['content-security-policy'] && m['x-frame-options'] && !m['referrer-policy'] && !m['permissions-policy']);
}

console.log('collecte dans une page (jsdom)');
{
  const html = readFileSync(new URL('./fixtures/quotes.html', import.meta.url), 'utf8').replace('<head>', '<head><meta name="generator" content="Hugo 0.120.4"><script src="/a/jquery-3.6.0.min.js"></script><link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/bootstrap@5.3.2/dist/css/bootstrap.min.css">');
  const dom = new JSDOM(html, { url: 'https://quotes.example.com/p/1', runScripts: 'outside-only' });
  const w = dom.window;
  w.eval('window.jQuery = { fn: { jquery: "3.6.0" } }; window.Sentry = { SDK_VERSION: "7.1.0" }; document.cookie = "csrftoken=abc"');
  const fn = new w.Function('return (' + collectInPage.toString() + ')')();
  const sig = fn(globalPaths(), 1_500_000);
  check('assets absolus, metas, globals, cookies', sig.assets.some((a) => a === 'https://quotes.example.com/a/jquery-3.6.0.min.js') && sig.metas.generator === 'Hugo 0.120.4' && sig.globals['jQuery.fn.jquery'] === '3.6.0' && sig.globals['Sentry.SDK_VERSION'] === '7.1.0' && sig.cookies.includes('csrftoken'));
  check('chemin absent ignoré sans erreur', !('React.version' in sig.globals));
  const res = detect({ ...sig, doc: new JSDOM(sig.html).window.document, headers: {} });
  check('chaîne complète : Hugo, jQuery, Bootstrap, Sentry, Django (cookie) -> Python', ['Hugo', 'jQuery', 'Bootstrap', 'Sentry', 'Django', 'Python'].every((n) => by(res, n)), res.map((r) => r.name).join());
  const cut = fn([], 100);
  check('HTML tronqué à la limite', cut.html.length === 100 && cut.truncated === true);
}

console.log('en-têtes de la réponse');
{
  const h = await fetchHeaders('https://x.io', { fetchImpl: async () => new Response('x', { headers: { Server: 'nginx', 'X-Powered-By': 'Express' } }) });
  check('en-têtes en minuscules', h.headers.server === 'nginx' && h.headers['x-powered-by'] === 'Express');
  const e = await fetchHeaders('https://x.io', { fetchImpl: async () => { throw new TypeError('Failed to fetch'); } });
  check('échec : objet vide + message, sans exception', Object.keys(e.headers).length === 0 && /Failed/.test(e.error));
}

console.log(`\n${passed} vérifications réussies, ${failed} échec(s)`);
process.exit(failed ? 1 : 0);
