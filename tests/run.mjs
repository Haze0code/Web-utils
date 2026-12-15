// Tests of the scraper's detectors: loads each test page in jsdom, injects the detectors
// as the extension does, then checks what is suggested.
import { JSDOM } from 'jsdom';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const detDir = join(here, '..', 'extension', 'src', 'modules', 'scraper', 'detectors');
// Same order as the injection on the extension side (see src/modules/scraper/inject.js).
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
    console.log('  FAIL  ' + name + (extra ? '  ->  ' + extra : ''));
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
  check('quotes: the best suggestion is the list of quotes', top && top.kind === 'dom-list' && top.count === 10, top && top.label);
  const names = top ? top.columns.map((c) => c.name) : [];
  check('quotes: quote text column', names.includes('text'), names.join(','));
  check('quotes: author column', names.includes('author'), names.join(','));
  check('quotes: a single "tag" column (merged tags)', names.filter((n) => /^tag(_\d+)?$/.test(n)).length === 1, names.join(','));
  const firstRow = top ? w.__WU.extract(top.id).rows[0] : {};
  check('quotes: tags of the 1st quote joined with " | "', Object.values(firstRow).includes('change | deep-thoughts | thinking | world'), JSON.stringify(Object.values(firstRow)));
  const full = top ? w.__WU.extract(top.id).rows : [];
  check('quotes: 10 rows extracted', full.length === 10, String(full.length));
  check('quotes: "next" pagination detected', res.pagination.type === 'next-link' && /page\/2/.test(res.pagination.href), JSON.stringify(res.pagination));
}

// ---------- books.toscrape.com ----------
{
  console.log('books.toscrape.com');
  const w = load('books.html', 'https://books.toscrape.com/');
  const res = w.__WU.detect();
  console.log(show(res), '\n    pagination :', JSON.stringify(res.pagination), '\n    erreurs :', res.errors.join(' | ') || 'aucune', '(' + res.ms + ' ms)');
  const top = res.suggestions[0];
  check('books: the best suggestion is the grid of books', top && top.kind === 'dom-list' && top.count === 20, top && top.label);
  const cols = top ? top.columns.map((c) => c.name).join(',') : '';
  check('books: price and image columns', /(price|prix)/.test(cols) && /(image|thumbnail)/.test(cols), cols);
  const nav = res.suggestions.find((s) => s.kind === 'dom-list' && s.count > 20);
  check('books: the category menu is not first', !nav || res.suggestions.indexOf(nav) > 0);
}

// ---------- synthetic page ----------
{
  console.log('synthetic.html');
  const w = load('synthetic.html', 'https://example.com/shop?page=2');
  const res = w.__WU.detect();
  console.log(show(res), '\n    pagination :', JSON.stringify(res.pagination), '\n    erreurs :', res.errors.join(' | ') || 'aucune', '(' + res.ms + ' ms)');
  const lists = res.suggestions.filter((s) => s.kind === 'dom-list');
  const cards = lists.find((s) => s.count === 5);
  check('synthetic: cards with generated classes detected (5, despite the optional "Promo" element)', !!cards, lists.map((l) => l.label).join(' / '));
  check('synthetic: cards ranked above the menu', !!cards && lists.indexOf(cards) === 0, lists.map((l) => l.label).join(' / '));
  if (cards) {
    const rows = w.__WU.extract(cards.id).rows;
    const prices = rows.map((r) => Object.values(r).find((v) => /€/.test(v)));
    check('synthetic: the 5 prices are read in the right column', prices.filter(Boolean).length === 5 && new Set(rows.map((r) => Object.keys(r).filter((k) => /€/.test(r[k])).join())).size === 1, JSON.stringify(rows[1]));
    check('synthetic: "price" type recognized', cards.columns.some((c) => c.type === 'price'), cards.columns.map((c) => c.name + ':' + c.type).join(','));
  }
  const table = res.suggestions.find((s) => s.kind === 'table');
  check('synthetic: table detected with its headers', table && table.columns.map((c) => c.name).join(',') === 'Zone,Zone_url,Délai,Prix', table && table.columns.map((c) => c.name).join(','));
  check('synthetic: 3-row table', table && w.__WU.extract(table.id).rows.length === 3);
  const ld = res.suggestions.filter((s) => s.kind === 'json-ld');
  check('synthetic: JSON-LD Product and Organization (through @graph)', ld.length === 2, ld.map((s) => s.label).join(' / '));
  const emb = res.suggestions.find((s) => s.kind === 'embedded-json');
  check('synthetic: embedded Next.js JSON (5 products)', emb && emb.count === 5 && /products/.test(emb.label), emb && emb.label);
  check('synthetic: emails (link + text)', (res.suggestions.find((s) => s.kind === 'emails') || {}).count === 2);
  check('synthetic: phone, social network, file', ['phones', 'social', 'files'].every((k) => res.suggestions.some((s) => s.kind === k)));
  check('synthetic: numbered pagination -> page 3', res.pagination.type === 'next-link' && /page=3/.test(res.pagination.href), JSON.stringify(res.pagination));
  check('synthetic: no detector error', res.errors.length === 0, res.errors.join(' | '));
}

console.log(`\n${passed} checks passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
