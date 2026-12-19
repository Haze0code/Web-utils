import { french as uiFrench, trUi } from '../../core/locale.js';
// Interface of the Audit module: profile of a company from its site (identity, legal notice, official registry,
// contacts, technical side, domain). Reuses the engines of the Technologies and Network modules.
import { h, clear, icon } from '../../core/dom.js';
import { download, downloadJson, fileStem } from '../../core/export.js';
import { getActiveTab, hostOf, isInjectable } from '../../core/page.js';
import { parseHtml } from '../../core/parse.js';
import { idleCard } from '../../core/idle.js';
import { collectInPage, fetchHeaders } from '../tech/lib/collect.js';
import { countTrackers, detect, globalPaths, groupByCategory, securityHeaders } from '../tech/lib/detect.js';
import { analyseEmail, lookupAll } from '../network/lib/dns.js';
import { query } from '../network/lib/doh.js';
import { fetchRdap } from '../network/lib/rdap.js';
import { fetchCerts } from '../network/lib/ct.js';
import { registrableDomain } from '../network/lib/domain.js';
import { extractFromDoc } from './lib/extract.js';
import { extractLegal, formatSiren, formatSiret } from './lib/legal.js';
import { fetchCompany } from './lib/registry.js';
import { fetchPages, probeSite } from './lib/probes.js';
import { buildChecklist, buildFindings, mergeContacts, mergeLegal, toMarkdown } from './lib/report.js';

const CONSENT_KEY = 'audit:consent';
const HTML_LIMIT = 1_500_000;
const add = (parent, ...nodes) => (parent.append(...nodes.flat().filter(Boolean)), parent);
const fmtDate = (s) => (s ? new Date(s).toLocaleDateString(trUi('en-GB', "fr-FR"), { year: 'numeric', month: 'short', day: 'numeric' }) : '—');
const parse = parseHtml;
const part = () => ({ state: 'idle', data: null, error: '' });

export async function peek() {
  return null;
}

export function mount(root, ctx) {
  const st = { idle: false, run: 0, consent: null, tab: null, error: '', at: 0, p: fresh(), open: new Set() };
  function fresh() {
    return { page: part(), pages: part(), registry: part(), probes: part(), dns: part(), rdap: part(), ct: part() };
  }

  const statusEl = h('div', { class: 'stack' });
  const bodyEl = h('div', { class: 'stack' });
  add(root, h('div', { class: 'audit stack' }, statusEl, bodyEl));

  const track = (run, key, promise) => {
    st.p[key].state = 'loading';
    return promise.then(
      (data) => run === st.run && ((st.p[key] = { state: 'ok', data, error: '' }), render(), data),
      (e) => run === st.run && ((st.p[key] = { state: 'error', data: null, error: (e && e.message) || String(e) }), render(), null),
    );
  };

  async function analyse() {
    st.idle = false;
    const run = ++st.run;
    const tab = await getActiveTab();
    st.tab = tab;
    st.error = '';
    st.p = fresh();
    st.at = Date.now();
    if (!tab || !isInjectable(tab.url)) {
      st.error = trUi('This page cannot be audited. Open a company\'s website (http or https).', "Cette page ne peut pas être auditée. Ouvre le site d'une entreprise (http ou https).");
      return render();
    }
    render();
    const url = tab.url;
    const origin = new URL(url).origin;
    const host = new URL(url).hostname;
    const apex = registrableDomain(host);

    // Site probes (independent of the page)
    track(run, 'probes', probeSite(origin));

    // Public services (after consent): domain and network
    if (st.consent) {
      track(run, 'dns', (async () => {
        const [all, dmarc] = await Promise.all([lookupAll(host), query('_dmarc.' + host, 'TXT').catch(() => ({ answers: [] }))]);
        return { ...all, email: analyseEmail(all.records.TXT, dmarc.answers.filter((a) => a.type === 'TXT'), all.records.MX) };
      })());
      track(run, 'rdap', fetchRdap(apex));
      track(run, 'ct', fetchCerts(apex));
    }

    // Open page, then the site's legal pages
    const page = await track(run, 'page', (async () => {
      const [inj, resp] = await Promise.all([chrome.scripting.executeScript({ target: { tabId: tab.id }, world: 'MAIN', func: collectInPage, args: [globalPaths(), HTML_LIMIT] }), fetchHeaders(url)]);
      const sig = inj && inj[0] && inj[0].result;
      if (!sig) throw new Error(trUi('The page did not respond (still reloading?). Try again in a moment.', "La page n'a pas répondu (rechargement en cours ?). Réessaie dans un instant."));
      const results = detect({ ...sig, doc: parse(sig.html), headers: resp.headers });
      const sec = securityHeaders(resp.headers);
      const ex = extractFromDoc(parse(sig.html), url);
      return { sig: { title: sig.title, truncated: sig.truncated }, ex, tech: { results, trackers: countTrackers(results), consent: results.filter((r) => r.category === 'consent').map((r) => r.name), security: { headersOk: Object.keys(resp.headers).length > 0, present: sec.filter((x) => x.present).length, total: sec.length, list: sec } } };
    })());
    if (!page || run !== st.run) return;

    const wanted = [...page.ex.links.legal.slice(0, 2), ...page.ex.links.contact.slice(0, 1), ...page.ex.links.about.slice(0, 1), ...page.ex.links.terms.slice(0, 1)].map((l) => l.url).filter((u) => u.split('#')[0] !== url.split('#')[0]);
    const extra = await track(run, 'pages', (async () => {
      const fetched = await fetchPages(wanted, { limit: 5 });
      const docs = fetched.map((f) => ({ url: f.finalUrl || f.url, ex: extractFromDoc(parse(f.html), f.finalUrl || f.url) }));
      const perPage = [{ url, legal: extractLegal(page.ex.text), data: page.ex }, ...docs.map((d) => ({ url: d.url, legal: extractLegal(d.ex.text), data: d.ex }))];
      return { legal: mergeLegal(perPage), contacts: mergeContacts(perPage), fetched: docs.map((d) => d.url) };
    })());
    if (!extra || run !== st.run) return;

    if (st.consent && extra.legal.siren) track(run, 'registry', fetchCompany(extra.legal.siren));
  }

  // ---------- Consent ----------
  const setConsent = async (v) => {
    st.consent = v;
    await chrome.storage.local.set({ [CONSENT_KEY]: v });
    if (v) analyse();
    else render();
  };

  function consentCard() {
    return h(
      'section',
      { class: 'card' },
      h('div', { class: 'card-head' }, h('h2', null, trUi('Complete with public services', "Compléter avec des services publics"))),
      h('p', null, trUi('Without permission, the audit is limited to the site itself. For the official registry and the domain, these services receive the site\'s domain name, and the SIREN number found in its legal notice (never the full URL or your cookies):', "Sans autorisation, l'audit se limite au site lui-même. Pour le registre officiel et le domaine, ces services reçoivent le nom de domaine du site, et le numéro SIREN trouvé sur ses mentions légales (jamais l'URL complète ni tes cookies) :")),
      h('ul', { class: 'plain' }, h('li', null, h('b', null, 'recherche-entreprises.api.gouv.fr'), trUi(' (French government): the company\'s official record.', " (État français) : fiche officielle de l'entreprise.")), h('li', null, h('b', null, 'Cloudflare DNS'), trUi(' (fallback: Google DNS), ', " (secours : Google DNS), "), h('b', null, 'crt.sh'), trUi(' and ', " et "), h('b', null, 'rdap.org'), trUi(': DNS, certificates, domain registration.', " : DNS, certificats, enregistrement du domaine."))),
      h('button', { class: 'btn primary', onclick: () => setConsent(true) }, trUi('Allow and complete', "Autoriser et compléter")),
    );
  }

  // ---------- Assembly ----------
  function assemble() {
    const pg = st.p.page.data;
    const ex = st.p.pages.data;
    const net = st.p.dns.data || st.p.rdap.data || st.p.ct.data ? { email: st.p.dns.data && st.p.dns.data.email, rdap: st.p.rdap.data, ct: st.p.ct.data } : null;
    return {
      url: st.tab ? st.tab.url : '',
      host: st.tab ? hostOf(st.tab.url) : '',
      at: st.at,
      page: pg ? { meta: pg.ex.meta } : null,
      org: pg ? pg.ex.org : null,
      legal: ex ? ex.legal : pg ? mergeLegal([{ url: st.tab.url, legal: extractLegal(pg.ex.text) }]) : null,
      links: pg ? pg.ex.links : null,
      contacts: ex ? ex.contacts : pg ? mergeContacts([{ data: pg.ex }]) : null,
      tech: pg ? pg.tech : null,
      probes: st.p.probes.data,
      registry: st.p.registry.data,
      network: net,
      pagesFetched: ex ? ex.fetched : [],
    };
  }

  // ---------- Rendering ----------
  const kv = (rows) => h('div', { class: 'kv' }, rows.filter(Boolean).map(([k, v]) => h('div', { class: 'kv-row' }, h('span', { class: 'k' }, k), h('span', { class: 'v' }, v))));
  const card = (title, ...children) => h('section', { class: 'card' }, h('div', { class: 'card-head' }, h('h2', null, title)), ...children);
  const loading = (label) => h('p', { class: 'stats' }, label + trUi(': loading…', " : chargement…"));
  const errorNote = (label, e) => h('p', { class: 'notice error' }, icon('alert'), h('span', null, label + trUi(': ', " : ") + e));
  const src = (u) => (u ? h('a', { href: u, target: '_blank', rel: 'noopener noreferrer', class: 'link-btn' }, 'source') : null);

  function render() {
    clear(statusEl);
    clear(bodyEl);
    if (st.consent === null) return;
    if (st.idle) return void add(statusEl, idleCard(trUi('Audit this page', "Auditer cette page"), analyse));
    const busy = Object.values(st.p).some((x) => x.state === 'loading');
    add(statusEl, h('div', { class: 'row' }, h('span', { class: 'stats grow' }, st.tab ? hostOf(st.tab.url) + (busy ? trUi(' · analyzing…', " · analyse en cours…") : '') : ''), h('button', { class: 'btn', onclick: analyse }, icon('refresh'), trUi('Analyze again', "Analyser à nouveau"))));
    if (st.error) return void add(statusEl, h('p', { class: 'notice error' }, icon('alert'), h('span', null, st.error)));
    if (st.p.page.state === 'error') add(statusEl, errorNote('Page', st.p.page.error));
    const a = assemble();

    const findings = a.page ? buildFindings(a) : [];
    add(
      bodyEl,
      findings.length ? card(trUi('Points to watch', "Points d'attention"), h('ul', { class: 'plain' }, findings.map((x) => h('li', null, icon('alert', 14), ' ', h('b', null, x.area + trUi(': ', " : ")), x.text))), h('p', { class: 'stats' }, trUi('Automatic findings to check; they are not legal advice.', "Constats automatiques à vérifier ; ils ne constituent pas un avis juridique."))) : null,
      identity(a),
      legalCard(a),
      !st.consent ? consentCard() : registryCard(a),
      contactsCard(a),
      techCard(a),
      st.consent ? domainCard() : null,
      a.page ? exportCard(a) : null,
      h('p', { class: 'stats' }, trUi('The information comes from public clues (site pages, official registry, DNS): it may be incomplete or out of date. ', "Les informations viennent d'indices publics (pages du site, registre officiel, DNS) : elles peuvent être incomplètes ou périmées. ") + (a.pagesFetched.length ? a.pagesFetched.length + trUi(' site page(s) were downloaded for this analysis.', " page(s) du site ont été téléchargées pour cette analyse.") : '')),
      st.consent ? h('div', null, h('button', { class: 'link-btn', onclick: () => setConsent(false) }, trUi('Withdraw permission for public services', "Retirer l'autorisation des services publics"))) : null,
    );
  }

  function identity(a) {
    if (st.p.page.state === 'loading' || st.p.page.state === 'idle') return card(trUi('Identity', "Identité"), loading('Page'));
    if (!a.page) return null;
    const m = a.page.meta;
    const o = a.org;
    const name = (o && (o.legalName || o.name)) || (st.p.registry.data && st.p.registry.data.name) || m.siteName || m.title;
    return card(trUi('Identity', "Identité"), kv([[trUi('Name', "Nom"), name], o && o.legalName && o.name && o.legalName !== o.name ? [trUi('Trade name', "Nom commercial"), o.name] : null, [trUi('Page title', "Titre de la page"), m.title], ['Description', m.description || trUi('None', "Aucune")], [trUi('Language', "Langue"), m.lang || '—'], [trUi('Founded', "Fondée"), o && o.founded ? o.founded : null], [trUi('Connection', "Connexion"), m.https ? 'HTTPS' : trUi('HTTP (unencrypted)', "HTTP (non chiffrée)")]]));
  }

  function legalCard(a) {
    if (!a.page) return null;
    const loadingMore = st.p.pages.state === 'loading';
    const l = a.legal;
    const rows = [['SIREN', l.siren && [formatSiren(l.siren), ' ', src(l.sources.siren)]], ['SIRET', l.siret && [formatSiret(l.siret), ' ', src(l.sources.siret)]], [trUi('EU VAT number', "TVA intracommunautaire"), l.tva && [l.tva, ' ', src(l.sources.tva)]], ['RCS', l.rcs], ['Capital', l.capital], [trUi('Legal form (as stated)', "Forme (mentionnée)"), l.forme], [trUi('Publication director', "Directeur de la publication"), l.publisher], [trUi('Hosting provider', "Hébergeur"), l.host]];
    const found = rows.filter(([, v]) => v);
    return card(
      trUi('Legal information', "Informations légales"),
      loadingMore ? loading(trUi('The site\'s legal pages', "Pages légales du site")) : null,
      found.length ? kv(found) : h('p', { class: 'stats' }, trUi('No readable legal information on the analyzed pages.', "Aucune information légale lisible sur les pages analysées.")),
      st.p.pages.state === 'error' ? errorNote(trUi('Legal pages', "Pages légales"), st.p.pages.error) : null,
      h('div', { class: 'kv' }, buildChecklist(a).map((r) => h('div', { class: 'kv-row' }, h('span', { class: 'k' }, r.label), h('span', { class: 'v' }, r.present ? trUi('Present', "Présent") : trUi('Missing', "Absent"))))),
    );
  }

  function registryCard(a) {
    const r = st.p.registry;
    const l = a.legal;
    if (st.p.pages.state !== 'ok') return card(trUi('Official registry', "Registre officiel"), loading(trUi('Waiting for legal pages', "Attente des pages légales")));
    if (!l.siren) return card(trUi('Official registry', "Registre officiel"), h('p', { class: 'stats' }, trUi('No valid SIREN found on the site: the registry cannot be queried. For a French company, search its name on annuaire-entreprises.data.gouv.fr.', "Aucun SIREN valide trouvé sur le site : impossible d'interroger le registre. Pour une entreprise française, cherche son nom sur annuaire-entreprises.data.gouv.fr.")));
    if (r.state === 'loading' || r.state === 'idle') return card(trUi('Official registry', "Registre officiel"), loading(trUi('Registry', "Registre")));
    if (r.state === 'error') return card(trUi('Official registry', "Registre officiel"), errorNote(trUi('Registry', "Registre"), r.error));
    const c = r.data;
    if (c.notFound) return card(trUi('Official registry', "Registre officiel"), h('p', { class: 'stats' }, 'SIREN ' + formatSiren(l.siren) + trUi(': no record found in the registry.', " : aucune fiche trouvée dans le registre.")));
    return card(
      trUi('Official registry', "Registre officiel"),
      kv([[trUi('Legal name', "Dénomination"), c.name + (c.sigle ? ' (' + c.sigle + ')' : '')], [trUi('Status', "État"), c.active ? 'Active' : trUi('Closed', "Cessée") + (c.closed ? trUi(' on ', " le ") + fmtDate(c.closed) : '')], [trUi('Legal form', "Forme juridique"), c.forme], [trUi('Activity (NAF)', "Activité (NAF)"), c.naf], [trUi('Created', "Création"), fmtDate(c.created)], [trUi('Workforce', "Effectif"), c.effectif ? c.effectif + trUi(' employees', " salariés") : null], [trUi('Category', "Catégorie"), c.category], [trUi('Head office', "Siège"), c.siege.address], [trUi('Establishments', "Établissements"), c.establishments.total != null ? (uiFrench ? `${c.establishments.open ?? '?'} ouverts sur ${c.establishments.total}` : `${c.establishments.open ?? '?'} open out of ${c.establishments.total}`) : null], [trUi('Revenue', "Chiffre d'affaires"), c.revenue ? new Intl.NumberFormat(trUi('en-GB', "fr-FR"), { notation: 'compact', maximumFractionDigits: 1 }).format(c.revenue.ca) + ' € (' + c.revenue.year + ')' : null]]),
      c.directors.length ? h('div', { class: 'stack' }, h('b', null, trUi('Directors', "Dirigeants")), h('ul', { class: 'plain' }, c.directors.map((d) => h('li', null, d.name + (d.role ? ' — ' + d.role : ''))))) : null,
      h('a', { href: c.url, target: '_blank', rel: 'noopener noreferrer', class: 'link-btn' }, trUi('View official record', "Voir la fiche officielle")),
    );
  }

  function contactsCard(a) {
    if (!a.contacts) return null;
    const c = a.contacts;
    const none = !c.emails.length && !c.phones.length && !c.addresses.length && !c.socials.length;
    return card(trUi('Contacts and presence', "Contacts et présence"), none ? h('p', { class: 'stats' }, trUi('No contact found on the analyzed pages.', "Aucun contact repéré sur les pages analysées.")) : kv([c.emails.length ? [trUi('Emails', "E-mails"), c.emails.map((e) => e.email).join(', ')] : null, c.phones.length ? [trUi('Phone numbers', "Téléphones"), c.phones.map((p) => p.phone).join(', ')] : null, ...c.addresses.map((x, i) => [i ? '' : trUi('Addresses', "Adresses"), x]), ...c.socials.map((s) => [s.network, s.url])]));
  }

  function techCard(a) {
    if (!a.tech) return null;
    const t = a.tech;
    const real = t.results.filter((r) => !r.implied);
    const pr = st.p.probes.data;
    const groups = groupByCategory(real);
    return card(
      trUi('Technical', "Technique"),
      groups.length ? kv(groups.map((g) => [g.label, g.items.map((i) => i.name + (i.version ? ' ' + i.version : '')).join(', ')])) : h('p', { class: 'stats' }, trUi('No known technology.', "Aucune technologie reconnue.")),
      kv([[trUi('Trackers', "Traceurs"), String(t.trackers)], [trUi('Consent tool', "Outil de consentement"), t.consent.length ? t.consent.join(', ') : trUi('Not recognized', "Non reconnu")], t.security.headersOk ? [trUi('Security headers', "En-têtes de sécurité"), (uiFrench ? `${t.security.present} sur ${t.security.total}` : `${t.security.present} of ${t.security.total}`)] : [trUi('Security headers', "En-têtes de sécurité"), trUi('Unavailable', "Indisponibles")], pr ? ['robots.txt', pr.robots.found ? trUi('Present', "Présent") : trUi('Missing', "Absent")] : null, pr ? ['Sitemap', pr.sitemap.found ? (uiFrench ? `Présent (${pr.sitemap.urls} entrées)` : `Present (${pr.sitemap.urls} entries)`) : trUi('Missing', "Absent")] : null, pr ? ['security.txt', pr.securityTxt.found ? trUi('Present', "Présent") : trUi('Missing', "Absent")] : null]),
      h('p', { class: 'stats' }, trUi('Details and evidence in the Technologies module.', "Détail et preuves dans le module Technologies.")),
    );
  }

  function domainCard() {
    const dns = st.p.dns;
    const rd = st.p.rdap;
    const ct = st.p.ct;
    const rows = [];
    if (rd.state === 'ok' && !rd.data.notFound) rows.push([trUi('Registrar', "Bureau d'enregistrement"), rd.data.registrar || '—'], [trUi('Domain created', "Domaine créé"), fmtDate(rd.data.created)], [trUi('Domain expires', "Domaine expire"), fmtDate(rd.data.expires) + (rd.data.daysToExpiry != null ? (uiFrench ? ` (dans ${rd.data.daysToExpiry} j)` : ` (in ${rd.data.daysToExpiry} d)`) : '')]);
    if (dns.state === 'ok') rows.push([trUi('Mail (MX)', "Courrier (MX)"), dns.data.records.MX.length ? String(dns.data.records.MX.length) + trUi(' server(s)', " serveur(s)") : trUi('None', "Aucun")], ['SPF', dns.data.email.spf.present ? dns.data.email.spf.policy : trUi('Missing', "Absent")], ['DMARC', dns.data.email.dmarc.present ? trUi('Policy ', "Politique ") + (dns.data.email.dmarc.policy || '?') : trUi('Missing', "Absent")], [trUi('DNSSEC (resolver)', "DNSSEC (résolveur)"), dns.data.ad ? trUi('Validated', "Validé") : trUi('Not validated', "Non validé")]);
    if (ct.state === 'ok') rows.push([trUi('Valid certificates', "Certificats valides"), String(ct.data.active.length)], [trUi('Known subdomains', "Sous-domaines connus"), String(ct.data.subdomains.length)]);
    const errs = [['DNS', dns], [trUi('Registration', "Enregistrement"), rd], [trUi('Certificates', "Certificats"), ct]].filter(([, x]) => x.state === 'error');
    const busy = [dns, rd, ct].some((x) => x.state === 'loading');
    return card(trUi('Domain and network', "Domaine et réseau"), busy ? loading(trUi('Domain', "Domaine")) : null, rows.length ? kv(rows) : null, errs.map(([l, x]) => errorNote(l, x.error)), h('p', { class: 'stats' }, trUi('Details in the Network module.', "Détail dans le module Réseau.")));
  }

  function exportCard(a) {
    return card(
      trUi('Export the profile', "Exporter la fiche"),
      h('div', { class: 'row wrap' }, h('button', { class: 'btn grow', onclick: () => navigator.clipboard.writeText(toMarkdown(a)).then(() => ctx.toast(trUi('Profile copied', "Fiche copiée")), () => ctx.toast(trUi('Copy refused by the browser', "Copie refusée par le navigateur"), 'error')) }, icon('copy'), trUi('Copy (Markdown)', "Copier (Markdown)")), h('button', { class: 'btn grow', onclick: () => download(fileStem(a.host, 'profile') + '.md', toMarkdown(a), 'text/markdown') }, icon('download'), '.md'), h('button', { class: 'btn grow', onclick: () => downloadJson(fileStem(a.host, 'audit'), { ...a, page: undefined, tech: a.tech && { ...a.tech, results: a.tech.results } }) }, icon('download'), 'JSON')),
    );
  }

  // ---------- Life cycle ----------
  const start = async () => {
    if (await ctx.auto()) return analyse();
    st.run++;
    st.p = fresh();
    st.error = '';
    st.idle = true;
    render();
  };
  const off = ctx.onTabChange(start);
  (async () => {
    const r = await chrome.storage.local.get(CONSENT_KEY);
    st.consent = !!r[CONSENT_KEY];
    start();
  })();
  return {
    unmount() {
      st.run++;
      off();
    },
  };
}
