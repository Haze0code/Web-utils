// Scraper : page Accor Arena réelle (images en fond CSS, liens répétés, colonnes rares), normalisation prix/dates,
// et chargement par défilement (scroll infini, liste virtualisée, bouton « charger plus »).
import { JSDOM } from 'jsdom';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { enrich, parseDates, parsePrice } from '../extension/src/modules/scraper/enrich.js';

const here = dirname(fileURLToPath(import.meta.url));
const detDir = join(here, '..', 'extension', 'src', 'modules', 'scraper', 'detectors');
const FILES = ['util.js', 'lists.js', 'tables.js', 'structured.js', 'elements.js', 'pagination.js', 'scroll.js', 'api.js'];
let passed = 0, failed = 0;
const check = (name, cond, extra = '') => (cond ? passed++ : (failed++, console.log('  ECHEC  ' + name + (extra ? '  ->  ' + extra : ''))));
const inject = (dom) => FILES.forEach((f) => dom.window.eval(readFileSync(join(detDir, f), 'utf8')));

// Copie d'un site tiers, non publiée dans le dépôt : cette partie est sautée quand le fichier manque.
const ACCOR = join(here, 'fixtures', 'accorarena-programmation.html');
console.log('Accor Arena (page réelle)' + (existsSync(ACCOR) ? '' : ' : page absente, tests sautés'));
if (existsSync(ACCOR)) {
  const html = readFileSync(ACCOR, 'utf8');
  const dom = new JSDOM(html, { url: 'https://www.accorarena.com/fr/programmation', runScripts: 'outside-only', pretendToBeVisual: true });
  inject(dom);
  const res = dom.window.__WU.detect();
  const top = res.suggestions.find((s) => s.kind === 'dom-list');
  check('liste des 6 événements détectée', top && top.count === 6, top && top.label);
  const byName = Object.fromEntries(top.columns.map((c) => [c.name, c]));
  const names = top.columns.map((c) => c.name);
  check('colonnes parlantes : titre, date, prix', ['titre', 'date', 'prix'].every((n) => names.includes(n)), names.join(','));
  check('type prix et date reconnus', byName.prix && byName.prix.type === 'price' && byName.date && byName.date.type === 'date');
  check('image de fond CSS lue (image_url, type image)', byName.image_url && byName.image_url.type === 'image' && byName.image_url.selected);
  check('liens : lien de la fiche + réservation', byName.lien_url && byName.reservation_url && byName.lien_url.selected && byName.reservation_url.selected);
  check('liens répétés (image/titre) décochés, pas trois fois la même colonne', top.columns.filter((c) => c.type === 'url' && c.selected).length === 2, names.join(','));
  check('colonnes rares proposées mais décochées (Spotify, revente)', top.columns.some((c) => /spotify/.test(c.name) && !c.selected) && top.columns.some((c) => /stamp/.test(c.name) && !c.selected), names.join(','));
  const rows = dom.window.__WU.extract(top.id).rows;
  const val = (r, n) => r[top.columns.find((c) => c.name === n).key];
  check('6 lignes, 6 images distinctes en URL absolue', rows.length === 6 && new Set(rows.map((r) => val(r, 'image_url'))).size === 6 && rows.every((r) => /^https:\/\/www\.accorarena\.com\/uploads\//.test(val(r, 'image_url'))));
  check('lien de réservation sur la billetterie', rows.every((r) => /^https:\/\/billetterie\.accorarena\.com\//.test(val(r, 'reservation_url'))));
  check('titre et dates lus', val(rows[0], 'titre') === 'Orelsan' && val(rows[3], 'date') === '06 & 07 janvier 2027', val(rows[3], 'date'));
  const img = res.suggestions.find((s) => s.kind === 'images');
  check('suggestion « Images » : les 6 fonds CSS', img && img.count === 6 && /fond CSS/.test(img.label), img && img.label);

  // Normalisation
  const cols = top.columns.map((c) => ({ ...c }));
  const en = enrich(rows, cols);
  const row0 = en.rows[0];
  const k = (n) => en.columns.find((c) => c.name === n).key;
  check('colonnes ajoutées : prix_valeur, prix_devise, date_debut, date_fin', ['prix_valeur', 'prix_devise', 'date_debut', 'date_fin'].every((n) => en.added.includes(n)), en.added.join(','));
  check('Orelsan : 48 EUR, 2026-12-10 → 2026-12-28', row0[k('prix_valeur')] === '48' && row0[k('prix_devise')] === 'EUR' && row0[k('date_debut')] === '2026-12-10' && row0[k('date_fin')] === '2026-12-28');
  check('Florent Pagny (sans prix) : valeur vide ; 6 → 7 janvier 2027', en.rows[3][k('prix_valeur')] === '' && en.rows[3][k('date_debut')] === '2027-01-06' && en.rows[3][k('date_fin')] === '2027-01-07');
}

console.log('Prix et dates');
{
  const p = (t) => parsePrice(t);
  check('« À partir de : 48,00 € »', p('À partir de : 48,00 €').value === 48 && p('À partir de : 48,00 €').currency === 'EUR');
  check('milliers et décimales', p('1 299,90 €').value === 1299.9 && p('$1,299.90').value === 1299.9 && p('$1,299.90').currency === 'USD' && p('1.299,90 €').value === 1299.9 && p('1,299').value === 1299 && p('12.5 £').value === 12.5);
  check('gratuit, texte sans prix', p('Gratuit').value === 0 && p('Sur devis') === null && p('') === null);
  const d = (t) => parseDates(t);
  check('jour unique', JSON.stringify(d('30 décembre 2026')) === '{"start":"2026-12-30","end":"","time":""}', JSON.stringify(d('30 décembre 2026')));
  check('période « 10 au 28 décembre 2026 »', d('10 au 28 décembre 2026').start === '2026-12-10' && d('10 au 28 décembre 2026').end === '2026-12-28');
  check('« 06 & 07 janvier 2027 »', d('06 & 07 janvier 2027').start === '2027-01-06' && d('06 & 07 janvier 2027').end === '2027-01-07');
  check('à cheval sur deux mois et deux années', d('28 déc. – 3 janv. 2027').start === '2026-12-28' && d('28 déc. – 3 janv. 2027').end === '2027-01-03', JSON.stringify(d('28 déc. – 3 janv. 2027')));
  check('heure : « Sam 5 avr. 2026 20h30 »', d('Sam 5 avr. 2026 20h30').start === '2026-04-05' && d('Sam 5 avr. 2026 20h30').time === '20:30', JSON.stringify(d('Sam 5 avr. 2026 20h30')));
  check('anglais « March 3-5, 2026 »', d('March 3-5, 2026').start === '2026-03-03' && d('March 3-5, 2026').end === '2026-03-05');
  check('ISO et JJ/MM/AAAA', d('2026-12-30T20:00').start === '2026-12-30' && d('30/12/2026').start === '2026-12-30');
  check('sans année : MM-JJ (on ne devine pas)', d('12 mai').start === '05-12');
  check('texte sans date : null', d('Bientôt disponible') === null && d('') === null);
}

console.log('Défilement');
{
  // jsdom n'a pas de mise en page : on simule un viewport de 800 px, un défilement et une page qui grandit.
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
  check('scroll infini : 5 → 30 éléments', r.before === 5 && r.out.rows.length === 30, r.before + ' → ' + r.out.rows.length + ' ' + r.out.reason);
  check('scroll infini : fin détectée, page remise en haut', r.out.reason === 'tout chargé' && r.w.scrollY === 0, r.out.reason);

  r = await run('virtual');
  check('liste virtualisée : les 40 éléments sont cumulés (8 à la fois dans le DOM)', r.before === 8 && r.out.rows.length === 40 && r.out.virtualized === true, r.before + ' → ' + r.out.rows.length);
  const titles = new Set(r.out.rows.map((x) => Object.values(x).find((v) => /^Item \d+$/.test(v))));
  check('liste virtualisée : aucun doublon, éléments 1 à 40', titles.size === 40);

  r = await run('more');
  check('bouton « Voir plus » : cliqué jusqu\'à épuisement (5 → 20)', r.out.rows.length === 20 && r.out.clicks === 3, r.out.rows.length + ' clics ' + r.out.clicks);

  r = await run('infinite', { maxMs: 60 });
  check('durée maximale respectée', r.out.reason === 'durée maximale atteinte' && r.out.rows.length < 30, r.out.reason);

  const w = page('infinite');
  const s = w.__WU.detect().suggestions.find((x) => x.kind === 'dom-list');
  const p = w.__WU.harvest(s.id, { pause: 40 });
  setTimeout(() => w.__WU.stopHarvest(), 90);
  const stopped = await p;
  check('arrêt demandé : interrompu proprement', stopped.reason === 'arrêté', stopped.reason);
  check('état de progression lisible', typeof w.__WU.harvestStatus().rows === 'number');
}

console.log(`\n${passed} vérifications réussies, ${failed} échec(s)`);
process.exit(failed ? 1 : 0);
