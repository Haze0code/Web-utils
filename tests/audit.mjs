// Tests of the Audit module: SIREN/VAT validation, legal and contact extraction, JSON-LD, official registry, probes, summary.
import { JSDOM } from 'jsdom';
import { luhn, validSiren, validSiret, parseTvaFr, tvaFromSiren, extractLegal, formeJuridiqueLabel, formatSiren } from '../extension/src/modules/audit/lib/legal.js';
import { extractFromDoc, findEmails, findPhones, classifySocial, textOf } from '../extension/src/modules/audit/lib/extract.js';
import { mapCompany, fetchCompany } from '../extension/src/modules/audit/lib/registry.js';
import { probeSite, fetchPages } from '../extension/src/modules/audit/lib/probes.js';
import { buildFindings, buildChecklist, mergeLegal, mergeContacts, toMarkdown } from '../extension/src/modules/audit/lib/report.js';

let passed = 0, failed = 0;
const check = (name, cond, extra = '') => (cond ? passed++ : (failed++, console.log('  FAIL  ' + name + (extra ? '  ->  ' + extra : ''))));
const doc = (html) => new JSDOM(html).window.document;

console.log('identifiers');
{
  check('Luhn', luhn('79927398713') && !luhn('79927398710'));
  check('valid SIREN (Danone) / invalid', validSiren('552 032 534') && !validSiren('552 032 535') && !validSiren('12345'));
  check('valid SIRET (Danone headquarters) / invalid', validSiret('55203253400703') && !validSiret('55203253400704'));
  const tva = tvaFromSiren('552032534');
  check('computed VAT valid, wrong key refused', parseTvaFr(tva).keyOk === true && parseTvaFr(tva).siren === '552032534' && parseTvaFr(tva.replace(/^FR\d\d/, 'FR00')).keyOk === false && parseTvaFr('FR 91 552 032 534') !== null);
  check('legal forms', formeJuridiqueLabel('5710') === 'SAS' && formeJuridiqueLabel('5599') === 'Public limited company (SA)' && formeJuridiqueLabel('9220') === 'Association' && formeJuridiqueLabel('1234') === 'Code 1234');
}

console.log('legal notice');
{
  const text = `Mentions légales
Éditeur : Exemple Conseil SAS, société par actions simplifiée au capital de 12 500 euros.
Siège social : 12 rue de la Paix, 75002 Paris.
RCS Paris B 552 032 534 - SIRET : 552 032 534 00703
TVA intracommunautaire : ${tvaFromSiren('552032534').replace(/^(FR\d\d)(\d{3})(\d{3})(\d{3})$/, '$1 $2 $3 $4')}
Directeur de la publication : Jean Dupont
Hébergeur : OVH SAS, 2 rue Kellermann, 59100 Roubaix.
Contact : contact@exemple-conseil.fr`;
  const l = extractLegal(text);
  check('SIREN, SIRET, RCS', l.siren === '552032534' && l.siret === '55203253400703' && l.rcs === 'RCS Paris 552 032 534', JSON.stringify(l));
  check('VAT, capital, form', l.tva === tvaFromSiren('552032534') && l.capital === '12 500 €' && l.forme === 'SASU' || l.forme === 'SAS', l.forme);
  check('publication director, host', l.publisher === 'Jean Dupont' && l.host.startsWith('OVH SAS'), `${l.publisher} | ${l.host}`);
  const bad = extractLegal('SIREN : 123 456 789\nTVA : FR00 123 456 789\nSIRET 123 456 789 00012');
  check('invalid numbers reported, not kept', !bad.siren && !bad.tva && !bad.siret && bad.invalid.length === 3, bad.invalid.join(' | '));
  check('nothing made up from an ordinary text', Object.values(extractLegal('Bienvenue sur notre site. Appelez le 01 23 45 67 89 pour 2024 offres.')).every((v) => !v || (Array.isArray(v) && !v.length)));
  check('SIREN alone through SIRET', extractLegal('SIRET : 552 032 534 00703').siren === '552032534');
}

console.log('contacts');
{
  const em = findEmails('Écrivez à Contact@Exemple.fr ou a@b.png ou logo@2x.png ou user@example.com.', ['mailto:ventes@exemple.fr?subject=Hello']);
  check('emails: mailto + text, files and examples excluded', em.map((e) => e.email).join() === 'ventes@exemple.fr,contact@exemple.fr', em.map((e) => e.email).join());
  const ph = findPhones('Tél : 01 23 45 67 89, ou +33 (0)1 23 45 67 89, mobile 06.12.34.56.78, intl +44 20 7946 0958. Année 2024 12 34.', ['tel:+33612345678']);
  check('phone numbers deduplicated (06… = +33 6…), no false positives', ph.length === 3 && !ph.some((p) => /2024/.test(p.phone)), ph.map((p) => p.phone).join(' | '));
  check('networks: organization yes, sharing / personal profile no', classifySocial('https://www.linkedin.com/company/exemple/').network === 'LinkedIn' && !classifySocial('https://www.linkedin.com/in/jean-dupont') && !classifySocial('https://twitter.com/intent/tweet?x=1') && classifySocial('https://x.com/exemple').network === 'X (Twitter)' && !classifySocial('https://www.facebook.com/sharer/sharer.php?u=1'));
}

console.log('extraction of a page');
{
  const html = `<html lang="fr"><head><title>Exemple Conseil – Accueil</title><meta name="description" content="Conseil en stratégie"><meta property="og:site_name" content="Exemple Conseil"><meta name="viewport" content="width=device-width"><link rel="canonical" href="https://www.exemple-conseil.fr/">
<script type="application/ld+json">{"@context":"https://schema.org","@graph":[{"@type":"WebSite","name":"x"},{"@type":"Organization","name":"Exemple Conseil","legalName":"Exemple Conseil SAS","url":"https://www.exemple-conseil.fr","telephone":"+33 1 23 45 67 89","address":{"streetAddress":"12 rue de la Paix","postalCode":"75002","addressLocality":"Paris","addressCountry":"FR"},"sameAs":["https://www.linkedin.com/company/exemple-conseil"],"vatID":"FR12345678901"}]}</script>
<script>var junk = "fake@tracker.io";</script></head>
<body><header><a href="/">Accueil</a></header><h1>Bienvenue</h1><p>Appelez-nous : <a href="tel:+33123456789">01 23 45 67 89</a></p>
<address>12 rue de la Paix, 75002 Paris</address>
<footer><a href="/mentions-legales">Mentions légales</a> <a href="/politique-de-confidentialite">Confidentialité</a> <a href="/cgv">CGV</a> <a href="/contact">Contact</a> <a href="/a-propos">À propos</a> <a href="https://exemple-conseil.fr/carrieres">Recrutement</a> <a href="https://autre-site.com/mentions-legales">Autre</a> <a href="https://www.instagram.com/exemple_conseil/">IG</a> <a href="mailto:hello@exemple-conseil.fr">Écrire</a></footer></body></html>`;
  const x = extractFromDoc(doc(html), 'https://www.exemple-conseil.fr/');
  check('meta: title, description, language, canonical, h1, viewport, https', x.meta.title.startsWith('Exemple') && x.meta.description === 'Conseil en stratégie' && x.meta.lang === 'fr' && x.meta.h1 === 1 && x.meta.viewport && x.meta.https && x.meta.siteName === 'Exemple Conseil');
  check('JSON-LD: organization (not the WebSite), formatted address', x.org && x.org.legalName === 'Exemple Conseil SAS' && x.org.address === '12 rue de la Paix, 75002 Paris, FR' && x.org.vatId === 'FR12345678901');
  check('useful links of the same site only', x.links.legal.length === 1 && x.links.legal[0].url === 'https://www.exemple-conseil.fr/mentions-legales' && x.links.privacy.length === 1 && x.links.terms.length === 1 && x.links.contact.length === 1 && x.links.about.length === 1 && x.links.careers.length === 1, JSON.stringify(Object.fromEntries(Object.entries(x.links).map(([k, v]) => [k, v.length]))));
  check('emails: mailto only (the script is ignored)', x.emails.map((e) => e.email).join() === 'hello@exemple-conseil.fr', x.emails.map((e) => e.email).join());
  check('single phone number, addresses, networks (page + sameAs)', x.phones.length === 1 && x.phones[0].phone === '01 23 45 67 89' && x.addresses.length === 1 && x.socials.map((s) => s.network).sort().join() === 'Instagram,LinkedIn');
  check('page without JSON-LD: null org', extractFromDoc(doc('<html><body>rien</body></html>'), 'https://a.fr/').org === null);
  const t = textOf(doc('<body><div>Hébergeur : OVH</div><div>Autre</div></body>'));
  check('text: blocks separated by line breaks', t.split('\n').filter(Boolean).length === 2);
}

console.log('official registry');
{
  const api = { siren: '552032534', nom_complet: 'DANONE', sigle: null, nature_juridique: '5599', activite_principale: '70.10Z', date_creation: '1955-01-01', date_fermeture: null, etat_administratif: 'A', tranche_effectif_salarie: '42', categorie_entreprise: 'GE', nombre_etablissements: 19, nombre_etablissements_ouverts: 3, siege: { siret: '55203253400703', adresse: '59-61 RUE LA FAYETTE 75009 PARIS', etat_administratif: 'A' }, dirigeants: [{ nom: 'DUPONT', prenoms: 'JEAN', qualite: 'Directeur Général', type_dirigeant: 'personne physique' }, { denomination: 'CABINET X', qualite: 'Commissaire aux comptes', type_dirigeant: 'legal entity' }], finances: { 2024: { ca: 1000, resultat_net: 10 }, 2025: { ca: 27376000000, resultat_net: 2100000000 } }, complements: { est_ess: false } };
  const c = mapCompany(api);
  check('mapping: form, workforce, category, headquarters, activity', c.forme === 'Public limited company (SA)' && c.effectif === '1,000 to 1,999' && c.category === 'Large company' && c.naf === '70.10Z' && c.siege.siret === '55203253400703' && c.active);
  check('directors (person and company), latest revenue', c.directors[0].name === 'JEAN DUPONT' && c.directors[1].name === 'CABINET X' && c.directors[1].legalEntity && c.revenue.year === '2025' && c.revenue.ca === 27376000000);
  check('link to the official directory', c.url.endsWith('/552032534'));
  check('closed company', mapCompany({ ...api, etat_administratif: 'C', date_fermeture: '2020-01-01' }).active === false);
  const got = await fetchCompany('552032534', { fetchImpl: async (u) => { check('request: SIREN only in the URL', u.endsWith('?q=552032534&per_page=1') && !/cookie/i.test(u)); return new Response(JSON.stringify({ results: [api] })); } });
  check('fetchCompany', got.name === 'DANONE');
  check('SIREN missing from the result: notFound', (await fetchCompany('552032534', { fetchImpl: async () => new Response(JSON.stringify({ results: [{ ...api, siren: '000000000' }] })) })).notFound);
  let e = '', e2 = '';
  try { await fetchCompany('552032534', { fetchImpl: async () => new Response('', { status: 429 }) }); } catch (x) { e = x.message; }
  try { await fetchCompany('123456789'); } catch (x) { e2 = x.message; }
  check('429 and invalid SIREN: readable errors, no network call', /too many requests/i.test(e) && /Invalid/.test(e2));
}

console.log('probes');
{
  const site = {
    '/robots.txt': ['User-agent: *\nDisallow: /admin\nSitemap: https://s.fr/sm.xml', 'text/plain'],
    '/sm.xml': ['<?xml?><urlset><url><loc>a</loc></url><url><loc>b</loc></url></urlset>', 'application/xml'],
    '/.well-known/security.txt': ['<!doctype html><html>404 soft</html>', 'text/html'],
  };
  const fetchImpl = async (u) => { const p = new URL(u).pathname; const r = site[p]; return r ? new Response(r[0], { headers: { 'content-type': r[1] } }) : new Response('nf', { status: 404 }); };
  const p = await probeSite('https://s.fr', { fetchImpl });
  check('robots + declared sitemap (2 URLs)', p.robots.found && p.robots.sitemaps === 1 && p.sitemap.found && p.sitemap.urls === 2 && !p.robots.disallowAll);
  check('fake HTML 404 for security.txt rejected', !p.securityTxt.found);
  const none = await probeSite('https://s.fr', { fetchImpl: async () => new Response('<html>page</html>', { headers: { 'content-type': 'text/html' } }) });
  check('HTML soft-404: neither robots nor sitemap', !none.robots.found && !none.sitemap.found);
  const off = await probeSite('https://s.fr', { fetchImpl: async () => { throw new TypeError('offline'); } });
  check('offline: no exception', !off.robots.found && !off.sitemap.found);
  const pages = await fetchPages(['https://s.fr/a', 'https://s.fr/a', 'https://s.fr/b'], { fetchImpl: async (u) => (u.endsWith('/b') ? new Response('', { status: 500 }) : new Response('<html>x</html>', { headers: { 'content-type': 'text/html' } })) });
  check('pages: duplicates removed, failures ignored', pages.length === 1 && pages[0].url === 'https://s.fr/a');
}

console.log('summary');
{
  const legalA = { url: 'https://s.fr/ml', legal: extractLegal('SIREN : 552 032 534\nCapital de 1000 euros') };
  const legalB = { url: 'https://s.fr/cgv', legal: extractLegal('SIRET : 552 032 534 00703\nSIREN : 111 111 111') };
  const ml = mergeLegal([legalA, legalB]);
  check('merge: first value wins, source kept, invalid ones accumulated', ml.siren === '552032534' && ml.siret === '55203253400703' && ml.sources.siren === 'https://s.fr/ml' && ml.sources.siret === 'https://s.fr/cgv' && ml.invalid.length === 1);
  const mc = mergeContacts([{ url: 'a', data: { emails: [{ email: 'a@b.fr', via: 'text' }], phones: [], addresses: ['x'], socials: [] } }, { url: 'b', data: { emails: [{ email: 'a@b.fr' }, { email: 'c@d.fr' }], phones: [{ phone: '01' }], addresses: ['x', 'y'], socials: [] } }]);
  check('contacts merged without duplicates', mc.emails.length === 2 && mc.addresses.length === 2 && mc.phones.length === 1);

  const audit = {
    url: 'http://s.fr/', host: 's.fr', at: Date.now(), page: { meta: { https: false, title: 'T', description: 'D', lang: 'fr' } }, org: null,
    legal: { ...ml, tva: tvaFromSiren('111111118'), invalid: ['SIREN 111 111 111'] }, links: { legal: [], privacy: [], terms: [], contact: [], about: [], careers: [], cookies: [] },
    contacts: { emails: [{ email: 'a@b.fr' }], phones: [], addresses: [], socials: [] },
    tech: { results: [{ name: 'Meta Pixel', category: 'ads', version: '', implied: false }], trackers: 1, consent: [], security: { headersOk: true, present: 1, total: 6 } },
    registry: { name: 'X', active: false, closed: '2020-01-01', created: '2010-01-01', directors: [], siege: {}, url: 'u' },
    network: { rdap: { daysToExpiry: 10 }, email: { receivesMail: true, spf: { present: false }, dmarc: { present: false } }, ct: { active: [{ daysLeft: 5 }] } },
  };
  const f = buildFindings(audit).map((x) => x.text).join(' | ');
  check('findings: HTTP, invalid, VAT/SIREN, privacy, trackers, headers, closed, domain, SPF, DMARC, certificate', ['HTTP', 'Invalid', 'VAT', 'privacy policy', 'tracker', 'header', 'closed on', 'expires in 10', 'SPF', 'DMARC', 'certificate'].every((k) => f.includes(k)), f);
  const ck = buildChecklist(audit);
  check('checklist: boolean presence', ck.find((r) => r.label === 'Legal notice').present && !ck.find((r) => r.label === 'Privacy policy').present && ck.find((r) => r.label === 'Contact method (email or phone)').present);
  const md = toMarkdown(audit);
  check('Markdown: title, legal, registry, technical, disclaimer', md.startsWith('# Profile') && md.includes('## Legal information') && md.includes('## Official registry') && md.includes('Advertising') && md.includes('not legal advice'));
  check('empty audit: no finding made up, no exception', buildFindings({}).length === 0 && toMarkdown({ host: 'x', url: 'u', at: 0 }).includes('# Profile'));
}

console.log(`\n${passed} checks passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
