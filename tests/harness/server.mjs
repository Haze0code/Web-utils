// Serveur statique du banc d'essai : sert l'extension, les pages de test et la page de simulation.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(fileURLToPath(import.meta.url), '..', '..', '..');
const fixtures = (f) => join(root, 'tests', 'fixtures', f);
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json' };

// Pages « du site » vues dans l'iframe cible.
function route(path) {
  if (path === '/site/' || path === '/site/page/1/') return fixtures('quotes.html');
  const m = path.match(/^\/site\/page\/(\d+)\/$/);
  if (m) return fixtures(`quotes-${m[1]}.html`);
  if (path === '/books/') return fixtures('books.html');
  if (path === '/synthetic/') return fixtures('synthetic.html');
  if (path === '/entreprise/') return fixtures('entreprise.html');
  if (path === '/infinite/') return fixtures('infinite.html');
  if (path === '/api-site/') return fixtures('api-site.html');
  if (path === '/openapi.json') return fixtures('api-openapi.json');
  if (path === '/api/v1/products' || path === '/api/v1/products/101') return fixtures('api-openapi.json');
  if (path === '/entreprise/mentions-legales') return fixtures('entreprise-mentions.html');
  return null;
}

function demoSite(path) {
  const O = 'http://localhost:5173';
  const products = Array.from({ length: 60 }, (_, i) => `/demo/boutique/${i % 2 ? 'chaises' : 'tables'}/modele-${i + 1}`);
  const links = { '/demo': ['/demo/boutique', '/demo/blog', '/demo/contact', '/demo/absente'], '/demo/boutique': ['/demo/boutique/chaises', '/demo/boutique/tables'], '/demo/boutique/chaises': products.filter((_, i) => i % 2), '/demo/boutique/tables': products.filter((_, i) => !(i % 2)), '/demo/blog': ['/demo/blog/bois-massif', '/demo/blog/entretien'], '/demo/contact': [], '/demo/blog/bois-massif': [], '/demo/blog/entretien': [], '/demo/oubliee': [] };
  if (path === '/sitemap.xml') return { status: 200, type: 'application/xml', body: '<urlset>' + ['/demo/', '/demo/oubliee', ...Object.keys(links).slice(1, 5), ...products].map((p) => `<url><loc>${O}${p}</loc></url>`).join('') + '</urlset>' };
  if (!path.startsWith('/demo')) return null;
  const k = path.replace(/\/$/, ''), l = links[k] || (products.includes(k) ? [] : null), type = 'text/html; charset=utf-8';
  const name = k.split('/').pop().replace(/-/g, ' ');
  return l ? { status: 200, type, body: `<!doctype html><html lang="fr"><title>Page ${name}</title><h1>${name}</h1><a href="/demo/">Accueil</a>${l.map((h) => `<p><a href="${h}">${h}</a>`).join('')}</html>` } : { status: 404, type, body: '<h1>404</h1>' };
}

createServer(async (req, res) => {
  const path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  // Couvertures de la page « books » : images dessinées à la volée, une couleur par livre.
  const cover = path.match(/^\/books\/media\/.*?([0-9a-f]{6})[0-9a-f]*\.jpg$/);
  if (cover) {
    res.writeHead(200, { 'content-type': 'image/svg+xml', 'cache-control': 'no-store' });
    return res.end(`<svg xmlns="http://www.w3.org/2000/svg" width="400" height="560" viewBox="0 0 400 560"><rect width="400" height="560" fill="#${cover[1]}"/><circle cx="200" cy="240" r="110" fill="#fff" fill-opacity=".5"/></svg>`);
  }
  // Page de vidéos : flux publics de test, flux protégé, fichier ordinaire.
  if (path === '/video-page/') {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
    return res.end(`<!doctype html><title>Mes vidéos</title><h1>Mes vidéos</h1><video controls width="320"></video><a href="/refus/403/film.mp4?expires=1700000000&token=SECRET">Lien périmé</a> <a href="/refus/429/film2.mp4">Trop de demandes</a> <a href="/refus/401/film3.mp4">Réservé</a>
<script>window.player={hls:"https:\\/\\/test-streams.mux.dev\\/x36xhzz\\/x36xhzz.m3u8",dash:"https://dash.akamaized.net/akamai/bbb_30fps/bbb_30fps.mpd",drm:"/locked.m3u8",full:"http://localhost:5173/locked.m3u8"}</script>`);
  }
  // Cas d'échec pour le diagnostic : /refus/403/video.mp4, /refus/429/…
  const no = path.match(/^\/refus\/(\d{3})\//);
  if (no) {
    res.writeHead(+no[1], { 'content-type': 'text/plain', 'retry-after': '90' });
    return res.end('refus');
  }
  if (path === '/locked.m3u8') {
    res.writeHead(200, { 'content-type': 'application/vnd.apple.mpegurl' });
    return res.end('#EXTM3U\n#EXT-X-KEY:METHOD=SAMPLE-AES,URI="skd://x",KEYFORMAT="com.apple.streamingkeydelivery"\n#EXTINF:6,\na.ts\n#EXT-X-ENDLIST\n');
  }
  // Petit site fictif avec sitemap, pour le module Arborescence : départ sur /demo/.
  const demo = demoSite(path);
  if (demo) {
    res.writeHead(demo.status, { 'content-type': demo.type, 'cache-control': 'no-store' });
    return res.end(demo.body);
  }
  try {
    let file = route(path);
    if (!file) {
      const safe = normalize(path).replace(/^([/\\])+/, '');
      file = join(root, safe === '' ? 'tests/harness/outer.html' : safe);
      if (!file.startsWith(root)) throw new Error('hors racine');
    }
    let body = await readFile(file);
    // Les pages « quotes » utilisent des liens absolus (/page/2/) : on les ramène sous /site/.
    if (/tests[\\/]fixtures[\\/]quotes/.test(file)) body = Buffer.from(body.toString('utf8').replace(/(href|src)="\/(?!site\/)/g, '$1="/site/'));
    res.writeHead(200, { 'content-type': TYPES[extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' });
    res.end(body);
  } catch {
    res.writeHead(404, { 'content-type': 'text/html; charset=utf-8' });
    res.end('<!doctype html><title>404</title><h1>404</h1>');
  }
}).listen(5173, () => console.log('banc d\'essai : http://localhost:5173/'));
