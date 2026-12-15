// Tests des détecteurs du scraper : charge chaque page de test dans jsdom, injecte les détecteurs
// comme le fait l'extension, puis vérifie ce qui est proposé.
import { JSDOM } from 'jsdom';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const detDir = join(here, '..', 'extension', 'src', 'modules', 'scraper', 'detectors');
// Même ordre que l'injection côté extension (voir src/modules/scraper/inject.js).
const FILES = ['util.js', 'lists.js', 'tables.js', 'structured.js', 'elements.js', 'pagination.js', 'scroll.js', 'api.js'];

function load(fixture, url) {
  const html = readFileSync(join(here, 'fixtures', fixture), 'utf8');
  const dom = new JSDOM(html, { url, runScripts: 'outside-only', pretendToBeVisual: true });
  for (const f of FILES) dom.window.eval(readFileSync(join(detDir, f), 'utf8'));
  return dom.window;
}

let failed = 0;
let passed = 0;
function check(name, cond, extra = '') {
  if (cond) passed++;
  else {
    failed++;
    console.log('  ECHEC  ' + name + (extra ? '  ->  ' + extra : ''));
  }
}
const show = (res) => res.suggestions.map((s) => `    [${String(s.confidence).padStart(3)}] ${s.kind.padEnd(13)} ${s.label}`).join('\n');

// ---------- quotes.toscrape.com ----------
{
  console.log('quotes.toscrape.com');
  const w = load('quotes.html', 'https://quotes.toscrape.com/');
  const res = w.__WU.detect();
  console.log(show(res), '\n    pagination :', JSON.stringify(res.pagination), '\n    erreurs :', res.errors.join(' | ') || 'aucune', '(' + res.ms + ' ms)');
  const top = res.suggestions[0];
  check('quotes : la meilleure suggestion est la liste des citations', top && top.kind === 'dom-list' && top.count === 10, top && top.label);
  const names = top ? top.columns.map((c) => c.name) : [];
  check('quotes : colonne texte de la citation', names.includes('text'), names.join(','));
  check('quotes : colonne auteur', names.includes('author'), names.join(','));
  check('quotes : une seule colonne « tag » (tags fusionnés)', names.filter((n) => /^tag(_\d+)?$/.test(n)).length === 1, names.join(','));
  const firstRow = top ? w.__WU.extract(top.id).rows[0] : {};
  check('quotes : tags de la 1re citation joints par « | »', Object.values(firstRow).includes('change | deep-thoughts | thinking | world'), JSON.stringify(Object.values(firstRow)));
  const full = top ? w.__WU.extract(top.id).rows : [];
  check('quotes : extraction de 10 lignes', full.length === 10, String(full.length));
  check('quotes : pagination « suivant » détectée', res.pagination.type === 'next-link' && /page\/2/.test(res.pagination.href), JSON.stringify(res.pagination));
}

// ---------- books.toscrape.com ----------
{
  console.log('books.toscrape.com');
  const w = load('books.html', 'https://books.toscrape.com/');
  const res = w.__WU.detect();
  console.log(show(res), '\n    pagination :', JSON.stringify(res.pagination), '\n    erreurs :', res.errors.join(' | ') || 'aucune', '(' + res.ms + ' ms)');
  const top = res.suggestions[0];
  check('books : la meilleure suggestion est la grille de livres', top && top.kind === 'dom-list' && top.count === 20, top && top.label);
  const cols = top ? top.columns.map((c) => c.name).join(',') : '';
  check('books : colonnes prix et image', /(price|prix)/.test(cols) && /(image|thumbnail)/.test(cols), cols);
  const nav = res.suggestions.find((s) => s.kind === 'dom-list' && s.count > 20);
  check('books : le menu des catégories n\'est pas en tête', !nav || res.suggestions.indexOf(nav) > 0);
}

// ---------- page synthétique ----------
{
  console.log('synthetic.html');
  const w = load('synthetic.html', 'https://example.com/shop?page=2');
  const res = w.__WU.detect();
  console.log(show(res), '\n    pagination :', JSON.stringify(res.pagination), '\n    erreurs :', res.errors.join(' | ') || 'aucune', '(' + res.ms + ' ms)');
  const lists = res.suggestions.filter((s) => s.kind === 'dom-list');
  const cards = lists.find((s) => s.count === 5);
  check('synthetic : cartes à classes générées détectées (5, malgré l\'élément optionnel « Promo »)', !!cards, lists.map((l) => l.label).join(' / '));
  check('synthetic : cartes mieux classées que le menu', !!cards && lists.indexOf(cards) === 0, lists.map((l) => l.label).join(' / '));
  if (cards) {
    const rows = w.__WU.extract(cards.id).rows;
    const prices = rows.map((r) => Object.values(r).find((v) => /€/.test(v)));
    check('synthetic : les 5 prix sont lus à la bonne colonne', prices.filter(Boolean).length === 5 && new Set(rows.map((r) => Object.keys(r).filter((k) => /€/.test(r[k])).join())).size === 1, JSON.stringify(rows[1]));
    check('synthetic : type « price » reconnu', cards.columns.some((c) => c.type === 'price'), cards.columns.map((c) => c.name + ':' + c.type).join(','));
  }
  const table = res.suggestions.find((s) => s.kind === 'table');
  check('synthetic : tableau détecté avec ses en-têtes', table && table.columns.map((c) => c.name).join(',') === 'Zone,Zone_url,Délai,Prix', table && table.columns.map((c) => c.name).join(','));
  check('synthetic : tableau 3 lignes', table && w.__WU.extract(table.id).rows.length === 3);
  const ld = res.suggestions.filter((s) => s.kind === 'json-ld');
  check('synthetic : JSON-LD Product et Organization (via @graph)', ld.length === 2, ld.map((s) => s.label).join(' / '));
  const emb = res.suggestions.find((s) => s.kind === 'embedded-json');
  check('synthetic : JSON embarqué Next.js (5 produits)', emb && emb.count === 5 && /products/.test(emb.label), emb && emb.label);
  check('synthetic : e-mails (lien + texte)', (res.suggestions.find((s) => s.kind === 'emails') || {}).count === 2);
  check('synthetic : téléphone, réseau social, fichier', ['phones', 'social', 'files'].every((k) => res.suggestions.some((s) => s.kind === k)));
  check('synthetic : pagination numérotée -> page 3', res.pagination.type === 'next-link' && /page=3/.test(res.pagination.href), JSON.stringify(res.pagination));
  check('synthetic : pas d\'erreur de détecteur', res.errors.length === 0, res.errors.join(' | '));
}

console.log(`\n${passed} vérifications réussies, ${failed} échec(s)`);
process.exit(failed ? 1 : 0);
