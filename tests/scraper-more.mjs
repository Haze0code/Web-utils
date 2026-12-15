// Scraper: real Accor Arena page (CSS background images, repeated links, rare columns), price/date normalization,
// and loading by scrolling (infinite scroll, virtualized list, "load more" button).
import { JSDOM } from 'jsdom';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { enrich, parseDates, parsePrice } from '../extension/src/modules/scraper/enrich.js';

const here = dirname(fileURLToPath(import.meta.url));
const detDir = join(here, '..', 'extension', 'src', 'modules', 'scraper', 'detectors');
const FILES = ['util.js', 'lists.js', 'tables.js', 'structured.js', 'elements.js', 'pagination.js', 'scroll.js', 'api.js'];
let passed = 0, failed = 0;
const check = (name, cond, extra = '') => (cond ? passed++ : (failed++, console.log('  FAIL  ' + name + (extra ? '  ->  ' + extra : ''))));
const inject = (dom) => FILES.forEach((f) => dom.window.eval(readFileSync(join(detDir, f), 'utf8')));

// Copy of a third-party site, not published in the repository: this part is skipped when the file is missing.
const ACCOR = join(here, 'fixtures', 'accorarena-programmation.html');
console.log('Accor Arena (page réelle)' + (existsSync(ACCOR) ? '' : ' : page absente, tests sautés'));
if (existsSync(ACCOR)) {
  const html = readFileSync(ACCOR, 'utf8');
  const dom = new JSDOM(html, { url: 'https://www.accorarena.com/fr/programmation', runScripts: 'outside-only', pretendToBeVisual: true });
  inject(dom);
  const res = dom.window.__WU.detect();
  const top = res.suggestions.find((s) => s.kind === 'dom-list');
  check('list of the 6 events detected', top && top.count === 6, top && top.label);
  const byName = Object.fromEntries(top.columns.map((c) => [c.name, c]));
  const names = top.columns.map((c) => c.name);
  check('meaningful columns: title, date, price', ['title', 'date', 'price'].every((n) => names.includes(n)), names.join(','));
  check('price and date types recognized', byName.price && byName.price.type === 'price' && byName.date && byName.date.type === 'date');
  check('CSS background image read (image_url, image type)', byName.image_url && byName.image_url.type === 'image' && byName.image_url.selected);
  check('links: item link + booking', byName.link_url && byName.booking_url && byName.link_url.selected && byName.booking_url.selected);
  check('repeated links (image/title) unchecked, not the same column three times', top.columns.filter((c) => c.type === 'url' && c.selected).length === 2, names.join(','));
  check('rare columns offered but unchecked (Spotify, resale)', top.columns.some((c) => /spotify/.test(c.name) && !c.selected) && top.columns.some((c) => /stamp/.test(c.name) && !c.selected), names.join(','));
  const rows = dom.window.__WU.extract(top.id).rows;
  const val = (r, n) => r[top.columns.find((c) => c.name === n).key];
  check('6 rows, 6 distinct images as absolute URLs', rows.length === 6 && new Set(rows.map((r) => val(r, 'image_url'))).size === 6 && rows.every((r) => /^https:\/\/www\.accorarena\.com\/uploads\//.test(val(r, 'image_url'))));
  check('booking link to the ticket office', rows.every((r) => /^https:\/\/billetterie\.accorarena\.com\//.test(val(r, 'booking_url'))));
  check('title and dates read', val(rows[0], 'title') === 'Orelsan' && val(rows[3], 'date') === '06 & 07 janvier 2027', val(rows[3], 'date'));
  const img = res.suggestions.find((s) => s.kind === 'images');
  check('"Images" suggestion: the 6 CSS backgrounds', img && img.count === 6 && /CSS background/.test(img.label), img && img.label);

  // Normalization
  const cols = top.columns.map((c) => ({ ...c }));
  const en = enrich(rows, cols);
  const row0 = en.rows[0];
  const k = (n) => en.columns.find((c) => c.name === n).key;
  check('columns added: price_value, price_currency, date_start, date_end', ['price_value', 'price_currency', 'date_start', 'date_end'].every((n) => en.added.includes(n)), en.added.join(','));
  check('Orelsan : 48 EUR, 2026-12-10 → 2026-12-28', row0[k('price_value')] === '48' && row0[k('price_currency')] === 'EUR' && row0[k('date_start')] === '2026-12-10' && row0[k('date_end')] === '2026-12-28');
  check('Florent Pagny (no price): empty value; January 6 → 7, 2027', en.rows[3][k('price_value')] === '' && en.rows[3][k('date_start')] === '2027-01-06' && en.rows[3][k('date_end')] === '2027-01-07');
}

console.log('Prices and dates');
{
  const p = (t) => parsePrice(t);
  check('"À partir de : 48,00 €"', p('À partir de : 48,00 €').value === 48 && p('À partir de : 48,00 €').currency === 'EUR');
  check('thousands and decimals', p('1 299,90 €').value === 1299.9 && p('$1,299.90').value === 1299.9 && p('$1,299.90').currency === 'USD' && p('1.299,90 €').value === 1299.9 && p('1,299').value === 1299 && p('12.5 £').value === 12.5);
  check('free, text without a price', p('Gratuit').value === 0 && p('Sur devis') === null && p('') === null);
  const d = (t) => parseDates(t);
  check('single day', JSON.stringify(d('30 décembre 2026')) === '{"start":"2026-12-30","end":"","time":""}', JSON.stringify(d('30 décembre 2026')));
  check('period "10 au 28 décembre 2026"', d('10 au 28 décembre 2026').start === '2026-12-10' && d('10 au 28 décembre 2026').end === '2026-12-28');
  check('"06 & 07 janvier 2027"', d('06 & 07 janvier 2027').start === '2027-01-06' && d('06 & 07 janvier 2027').end === '2027-01-07');
  check('spanning two months and two years', d('28 déc. – 3 janv. 2027').start === '2026-12-28' && d('28 déc. – 3 janv. 2027').end === '2027-01-03', JSON.stringify(d('28 déc. – 3 janv. 2027')));
  check('time: "Sam 5 avr. 2026 20h30"', d('Sam 5 avr. 2026 20h30').start === '2026-04-05' && d('Sam 5 avr. 2026 20h30').time === '20:30', JSON.stringify(d('Sam 5 avr. 2026 20h30')));
  check('English "March 3-5, 2026"', d('March 3-5, 2026').start === '2026-03-03' && d('March 3-5, 2026').end === '2026-03-05');
  check('ISO and DD/MM/YYYY', d('2026-12-30T20:00').start === '2026-12-30' && d('30/12/2026').start === '2026-12-30');
  check('without a year: MM-DD (not guessed)', d('12 mai').start === '05-12');
  check('text without a date: null', d('Bientôt disponible') === null && d('') === null);
}

console.log('Scrolling');
{
  // jsdom has no layout: an 800 px viewport, scrolling and a growing page are simulated.
  function page(kind) {
    const dom = new JSDOM('<!doctype html><body><ul id="l"></ul><button id="more" style="display:none">Voir plus de résultats</button></body>', { url: 'https://ex.test/', runScripts: 'outside-only', pretendToBeVisual: true });
    const w = dom.window;
    const doc = w.document;
    const ul = doc.getElementById('l');
    let pos = 0;
    let total = 0;
    const li = (i) => `<li class="card"><h3 class="title">Item ${i}</h3><span class="price">${i},00 €</span><a href="/p/${i}">voir</a></li>`;
    const add = (n) => {
      for (let i = 0; i < n; i++) ul.insertAdjacentHTML('beforeend', li(++total));
    };
    const height = () => (kind === 'virtual' ? 250 * 40 : Math.max(800, ul.children.length * 250));
    const render = () => {
      if (kind !== 'virtual') return;
      const first = Math.min(Math.floor(pos / 250), 32);
      ul.innerHTML = '';
      total = 0;
      for (let i = first; i < first + 8; i++) ul.insertAdjacentHTML('beforeend', li(i + 1));
    };
    const onScroll = () => {
      if (kind === 'infinite' && pos + 800 >= height() - 100 && ul.children.length < 30) setTimeout(() => add(5), 20);
      if (kind === 'virtual') render();
    };
    const root = doc.documentElement;
    Object.defineProperty(root, 'scrollHeight', { get: height });
    Object.defineProperty(root, 'clientHeight', { get: () => 800 });
    Object.defineProperty(root, 'scrollWidth', { get: () => 1000 });
    Object.defineProperty(root, 'clientWidth', { get: () => 1000 });
    Object.defineProperty(root, 'scrollTop', { get: () => pos, set: (v) => ((pos = v), onScroll()) });
    Object.defineProperty(w, 'innerHeight', { value: 800 });
    Object.defineProperty(w, 'innerWidth', { value: 1000 });
    Object.defineProperty(w, 'scrollY', { get: () => pos });
    w.scrollBy = (x, y) => {
      pos = Math.max(0, Math.min(height() - 800, pos + y));
      onScroll();
    };
    w.scrollTo = (x, y) => {
      pos = Math.max(0, Math.min(height() - 800, y));
      onScroll();
    };
    if (kind === 'more') {
      const btn = doc.getElementById('more');
      btn.style.display = 'block';
      btn.addEventListener('click', () => {
        if (ul.children.length < 20) add(5);
        if (ul.children.length >= 20) btn.style.display = 'none';
      });
      add(5);
    } else if (kind === 'virtual') render();
    else add(5);
    FILES.forEach((f) => w.eval(readFileSync(join(detDir, f), 'utf8')));
    return w;
  }
  const run = async (kind, opts) => {
    const w = page(kind);
    const res = w.__WU.detect();
    const s = res.suggestions.find((x) => x.kind === 'dom-list');
    const before = w.__WU.extract(s.id).rows.length;
    const out = await w.__WU.harvest(s.id, { pause: 40, ...opts });
    return { before, out, w, s };
  };

  let r = await run('infinite');
  check('infinite scroll: 5 → 30 elements', r.before === 5 && r.out.rows.length === 30, r.before + ' → ' + r.out.rows.length + ' ' + r.out.reason);
  check('infinite scroll: end detected, page back at the top', r.out.reason === 'everything loaded' && r.w.scrollY === 0, r.out.reason);

  r = await run('virtual');
  check('virtualized list: all 40 elements accumulated (8 at a time in the DOM)', r.before === 8 && r.out.rows.length === 40 && r.out.virtualized === true, r.before + ' → ' + r.out.rows.length);
  const titles = new Set(r.out.rows.map((x) => Object.values(x).find((v) => /^Item \d+$/.test(v))));
  check('virtualized list: no duplicates, elements 1 to 40', titles.size === 40);

  r = await run('more');
  check('"Show more" button: clicked until exhausted (5 → 20)', r.out.rows.length === 20 && r.out.clicks === 3, r.out.rows.length + ' clics ' + r.out.clicks);

  r = await run('infinite', { maxMs: 60 });
  check('maximum duration respected', r.out.reason === 'maximum duration reached' && r.out.rows.length < 30, r.out.reason);

  const w = page('infinite');
  const s = w.__WU.detect().suggestions.find((x) => x.kind === 'dom-list');
  const p = w.__WU.harvest(s.id, { pause: 40 });
  setTimeout(() => w.__WU.stopHarvest(), 90);
  const stopped = await p;
  check('stop requested: interrupted cleanly', stopped.reason === 'stopped', stopped.reason);
  check('readable progress state', typeof w.__WU.harvestStatus().rows === 'number');
}

console.log(`\n${passed} checks passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
