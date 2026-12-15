// Tests du module Arborescence : sitemaps, regroupement, arbres, constats, exports. Site fictif servi en mémoire.
import { gzipSync } from 'node:zlib';
import { JSDOM } from 'jsdom';
import { crawl } from '../extension/src/modules/crawl/lib/crawl.js';
import { robotsBlocks } from '../extension/src/modules/seo/lib/seo.js';
import { clickTree, depthOf, filterTree, gather, insights, keyOf, locs, pathTree, politeFetch, prune, readSitemaps, sameSite } from '../extension/src/modules/tree/lib/tree.js';
import { layout, toFreeMind, toHtml, toJson, toMarkdown, toMermaid, toRows, toSitemap, toSvg, toText } from '../extension/src/modules/tree/lib/export.js';

let passed = 0, failed = 0;
const check = (name, cond, extra = '') => (cond ? passed++ : (failed++, console.log('  ECHEC  ' + name + (extra !== '' ? '  ->  ' + extra : ''))));
const eq = (name, a, b) => check(name, JSON.stringify(a) === JSON.stringify(b), JSON.stringify(a) + '  attendu  ' + JSON.stringify(b));
const { DOMParser } = new JSDOM('').window;
const parse = (h) => new DOMParser().parseFromString(h, 'text/html');
const names = (n) => n.children.map((c) => c.name);

const O = 'https://www.ex.fr';
const page = (title, links, head = '') => `<html><head><title>${title}</title>${head}</head><body><h1>${title}</h1>${links.map((l) => `<a href="${l}">x</a>`).join('')}</body></html>`;
const urlset = (l) => `<?xml version="1.0"?><urlset>${l.map((u) => `<url><loc>${u}</loc><image:image><image:loc>${O}/i.jpg</image:loc></image:image></url>`).join('')}</urlset>`;
const SITE = {
  '/robots.txt': 'User-agent: *\nDisallow: /prive/\nSitemap: https://www.ex.fr/index.xml',
  '/index.xml': `<sitemapindex><sitemap><loc>${O}/a.xml</loc></sitemap><sitemap><loc>${O}/b.xml.gz</loc></sitemap><sitemap><loc>${O}/index.xml</loc></sitemap></sitemapindex>`,
  '/a.xml': urlset([O + '/', O + '/blog/', O + '/blog/article-2', O + '/blog/article-10', O + '/orpheline', O + '/vieux', 'https://autre.fr/x']),
  '/b.xml.gz': gzipSync(urlset([`<![CDATA[${O}/prive/fiche?a=1&b=2]]>`, O + '/recherche?q=a&amp;p=2', O + '/cach%C3%A9e'])),
  '/': page('Accueil', ['/blog', '/contact/', '/contact?utm_source=x', '/doc.pdf', 'https://shop.ex.fr/', 'https://google.fr/', '#haut']),
  '/blog': page('Le blog', ['/', '/blog/article-2', '/blog/article-10', '/nouveau']),
  '/blog/article-2': page('Article 2', ['/blog']), '/blog/article-10': page('Article 10', ['/casse']),
  '/contact': page('Contact', ['/']), '/nouveau': page('Nouveau', []), '/orpheline': page('Orpheline', []),
  '/cach%C3%A9e': page('Cachée', [], '<meta name="robots" content="noindex">'), '/recherche': page('Recherche', []), '/prive/fiche': page('Fiche', []),
};
let hits = [];
const fetchImpl = async (url) => {
  const u = new URL(url); hits.push(u.pathname + u.search);
  let k = u.pathname.replace(/(.)\/$/, '$1'), final = url, moved = false;
  if (k === '/vieux') { k = '/nouveau'; final = O + '/nouveau'; moved = true; }
  const b = SITE[k];
  const r = { ok: b != null, status: b != null ? 200 : 404, url: final, redirected: moved, headers: new Headers({ 'content-type': 'text/html' }), text: async () => String(b ?? '<h1>404</h1>'), arrayBuffer: async () => { const x = Buffer.from(b ?? ''); return x.buffer.slice(x.byteOffset, x.byteOffset + x.length); } };
  return r;
};

console.log('Sitemaps');
const sm = await readSitemaps(O, { fetchImpl });
eq('index imbriqué, fichier .gz, autre site écarté', sm.urls.map((u) => u.replace(O, '')), ['/', '/blog/', '/blog/article-2', '/blog/article-10', '/orpheline', '/vieux', '/prive/fiche?a=1&b=2', '/recherche?q=a&p=2', '/cach%C3%A9e']);
check('index qui se cite lui-même : pas de boucle', hits.filter((x) => x === '/index.xml').length === 1 && sm.maps.length === 3);
check('robots lu', sm.robots && sm.robots.groups.length === 1);
eq('adresses d\'images ignorées', locs(urlset([O + '/z'])), [O + '/z']);
{
  const alt = await readSitemaps(O, { fetchImpl: async (u) => (/wp-sitemap/.test(u) ? fetchImpl(O + '/a.xml') : fetchImpl(O + '/rien')) });
  check('sans robots.txt : emplacements habituels', alt.maps.length === 1 && alt.urls.length === 6);
  const no = await readSitemaps(O, { fetchImpl: async () => { throw new Error('x'); } });
  eq('site muet : liste vide', [no.urls.length, no.maps.length, no.robots], [0, 0, null]);
  check('limite d\'adresses signalée', (await readSitemaps(O, { fetchImpl, maxUrls: 3 })).truncated);
}

{
  let n = 0;
  const busy = politeFetch(async (u, o) => (++n <= 2 ? { ok: false, status: 429, headers: new Headers() } : fetchImpl(u, o)), { base: 5 });
  const r = await readSitemaps(O, { fetchImpl: busy });
  check('site occupé : attend puis lit tout', r.urls.length === 9 && !r.missed.length, r.urls.length);
  n = 0;
  const never = politeFetch(async () => (n++, { ok: false, status: 429, headers: new Headers({ 'retry-after': '1' }) }), { tries: 2, max: 5 });
  check('abandonne après quelques essais', (await never('x')).status === 429 && n === 3);
  const part = await readSitemaps(O, { fetchImpl: async (u) => (/a\.xml/.test(u) ? { ok: false, status: 429, headers: new Headers() } : fetchImpl(u)) });
  eq('sitemap illisible signalé', part.missed, [O + '/a.xml']);
  check('refus provisoire : pas une erreur', (() => { const l = insights(gather({ start: O, crawled: [{ url: O + '/z', status: 429 }] })); return l.length === 1 && l[0].sev === 'info'; })());
}

console.log('Adresses et arbre');
eq('clés : barre finale, ancre, pisteurs', [keyOf(O + '/a/'), keyOf(O + '/a#x'), keyOf(O + '/a?utm_source=x'), keyOf(O), keyOf(O + '/a/?p=2')], ['/a', '/a', '/a', '/', '/a?p=2']);
check('www et domaine nu : même site', sameSite('https://ex.fr/a', O) && !sameSite('https://shop.ex.fr', O));
const c = await crawl(O + '/', { max: 100, concurrency: 1, delay: 0, fetchImpl, parse, lateSeeds: sm.urls });
check('toutes les pages visitées, une seule fois', c.pending === 0 && new Set(c.pages.map((p) => p.url)).size === c.pages.length, c.pending);
const iBlog = c.pages.findIndex((p) => /nouveau$/.test(p.url)), iOrph = c.pages.findIndex((p) => /orpheline/.test(p.url));
check('liens d\'abord, oubliées du sitemap ensuite', iBlog < iOrph, iBlog + ' / ' + iOrph);
const small = await crawl(O + '/', { max: 2, concurrency: 1, delay: 0, fetchImpl, parse, lateSeeds: sm.urls });
check('limite : le reste est compté', small.pages.length === 2 && small.pending > 5, small.pending);
const only = await crawl(O + '/blog/', { max: 50, concurrency: 1, delay: 0, fetchImpl, parse, accept: (u) => new URL(u).pathname.startsWith('/blog') });
check('un seul dossier', only.pages.every((p) => /\/blog/.test(p.url)) && only.pages.length >= 3);

const g = gather({ start: O + '/', sitemap: sm.urls, crawled: c.pages });
const P = (k) => g.pages.get(k);
check('page unique malgré les variantes', P('/contact') && ![...g.pages.keys()].some((k) => /utm/.test(k)) && P('/blog').title === 'Le blog');
check('fichier, redirection, erreur, noindex', P('/doc.pdf').file && P('/vieux').redirect === O + '/nouveau' && P('/casse').status === 404 && P('/cach%C3%A9e').noindex);
check('barre finale : pas une redirection', !P('/blog').redirect);
eq('sous-domaines seulement', [...g.subs], [['shop.ex.fr', 1]]);

const t = pathTree(g.pages, 'ex.fr');
check('total et racine', t.count === g.pages.size && t.page.key === '/', t.count + ' / ' + g.pages.size);
eq('dossiers d\'abord, puis ordre naturel', names(t).slice(0, 3), ['blog', 'prive', 'recherche']);
eq('article-2 avant article-10', names(t.children[0]), ['article-2', 'article-10']);
check('dossier sans page propre', t.children[1].page === null && t.children[1].children[0].name === 'fiche');
check('nom lisible et paramètres', names(t).includes('cachée') && t.children[2].children[0].name === '?q=a&p=2', JSON.stringify(names(t)));
const k = clickTree(g.pages, O + '/', 'ex.fr');
eq('par clics : accueil puis ses liens', names(k), ['/blog', '/contact', '/doc.pdf', 'Sans lien trouvé']);
check('par clics : rien de perdu ni en double', k.count === g.pages.size, k.count);
check('pages sans lien regroupées', k.children[3].children.some((n) => n.name === '/orpheline') && k.children[3].group);
eq('profondeur (prive > fiche > paramètres)', depthOf(t), 3);
const f = filterTree(t, (n) => /article-10/.test(n.name));
check('recherche : parents gardés, totaux justes', f.count === 1 && names(f).join() === 'blog' && filterTree(t, () => false) === null);
check('adresses bizarres sans plantage', pathTree(gather({ start: O, sitemap: [O + '/%E0%A4%A', O + '/__proto__/constructor', O + '//a//b'] }).pages, 'x').count === 3);

console.log('Constats');
const find = (l, re) => l.find((x) => re.test(x.title));
const ins = insights(g, { full: true, hasSitemap: true, robots: sm.robots, blocks: robotsBlocks });
check('erreur 404 localisée', find(ins, /en erreur \(1\)/).sev === 'danger' && find(ins, /en erreur/).where[0].url === O + '/casse');
check('orphelines', find(ins, /orphelines/).where.some((w) => /orpheline/.test(w.url)) && !find(ins, /orphelines/).where.some((w) => w.url === O + '/'));
check('sitemap contradictoire', find(ins, /redirigées \(1\)/) && find(ins, /noindex\) \(1\)/) && find(ins, /robots\.txt \(1\)/));
eq('absentes du sitemap : pages valides seulement', find(ins, /absentes/).where.map((w) => keyOf(w.url)).sort(), ['/contact', '/nouveau']);
check('lecture partielle : pas de fausses orphelines', !find(insights(g, { full: false, hasSitemap: true }), /orphelines/));
eq('sitemap seul : aucun faux problème', insights(gather({ start: O, sitemap: sm.urls }), { hasSitemap: true }).length, 0);

console.log('Exports');
{
  const all = prune(t, { cap: 0 });
  const txt = toText(all);
  check('texte en arbre', txt.startsWith('ex.fr\n├── blog\n│   ├── article-2\n│   └── article-10\n├── prive/\n│   └── fiche'), txt);
  const big = pathTree(gather({ start: O, sitemap: Array.from({ length: 500 }, (_, i) => `${O}/produits/p${i}`) }).pages, 'ex.fr');
  const cut = prune(big, { cap: 12 });
  check('longue liste résumée', cut.children[0].children.length === 12 && cut.children[0].more === 488 && toText(cut).includes('… 488 autres'));
  check('« 1 autre » évité', prune({ name: 'x', children: Array.from({ length: 13 }, () => ({ name: 'a', children: [], count: 1 })), count: 13 }, { cap: 12 }).children.length === 13);
  const d1 = prune(t, { depth: 1 });
  check('profondeur limitée, reste compté', d1.children[0].more === 2 && !d1.children[0].children.length);
  check('titres', prune(t, { titles: true }).children[0].label === 'Le blog');
  const evil = pathTree(new Map([['/', { key: '/', url: O + '/?a="><script>', title: '<b>"X"] & *y*', links: [] }]]), 'ex.fr');
  const e = prune(evil, { titles: true });
  const html = toHtml(e, { title: '<i>' });
  check('HTML échappé', !/<script>|<b>|<i>/.test(html) && html.includes('&lt;b&gt;'));
  check('Markdown échappé', toMarkdown(e).includes('\\<b>"X"\\] & \\*y\\*') && toMarkdown(e).includes('%3Cscript%3E'), toMarkdown(e));
  check('Mermaid échappé', toMermaid(e).includes('["<b>#quot;X#quot;] & *y*"]') && toMermaid(all).split('-->').length === layout(all).boxes.length, toMermaid(e));
  const X = new DOMParser();
  const ok = (s, m = 'application/xml') => !X.parseFromString(s, m).querySelector('parsererror');
  check('carte mentale et SVG bien formés', ok(toFreeMind(e)) && ok(toFreeMind(all)) && ok(toSvg(e, { title: 'A & B', interactive: true }).svg) && ok(toSvg(all).svg));
  const L = layout(cut);
  const over = L.boxes.some((a, i) => L.boxes.some((b, j) => j > i && a.x === b.x && Math.abs(a.y - b.y) < 34));
  check('schéma : aucune case superposée', !over && L.links.length === L.boxes.length - 1);
  check('schéma : page en erreur signalée', toSvg(all).svg.includes('#c4261d'));
  const s = toSitemap(g.pages);
  const inS = locs(s.xml).map(keyOf);
  check('nouveau sitemap : valides seulement', ok(s.xml) && inS.includes('/contact') && inS.includes('/orpheline') && !inS.some((x) => /vieux|casse|cach|pdf/.test(x)) && s.count === inS.length, inS.join());
  const rows = toRows(g.pages);
  check('tableau', rows.length === g.pages.size && rows.find((r) => r.URL.endsWith('/casse')).Etat === 'erreur 404' && rows.find((r) => /article-2/.test(r.URL)).Dossier === '/blog');
  check('JSON', toJson(all).enfants[0].enfants.length === 2 && toJson(all).pages === g.pages.size);
}

console.log(`\n${passed} vérifications réussies, ${failed} échec(s)`);
process.exit(failed ? 1 : 0);
