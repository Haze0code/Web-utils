import { french as uiFrench, trUi } from '../../core/locale.js';
// Interface of the Network module: DNS, IP and hosting network, domain registration, certificates, subdomains.
import { h, clear, icon } from '../../core/dom.js';
import { idleCard } from '../../core/idle.js';
import { getActiveTab, hostOf, isInjectable } from '../../core/page.js';
import { downloadCsv, downloadJson, fileStem } from '../../core/export.js';
import { normalizeDomain, registrableDomain } from './lib/domain.js';
import { RECORD_TYPES, analyseEmail, asnLookup, lookupAll, resolveMany, reverseDns } from './lib/dns.js';
import { query } from './lib/doh.js';
import { fetchRdap } from './lib/rdap.js';
import { fetchCerts } from './lib/ct.js';

const CONSENT_KEY = 'network:consent';
const RESOLVE_LIMIT = 80;
const SUB_PAGE = 150;
const add = (parent, ...nodes) => (parent.append(...nodes.flat().filter(Boolean)), parent);
const fmtDate = (s) => (s ? new Date(s).toLocaleDateString(trUi('en-GB', "fr-FR"), { year: 'numeric', month: 'short', day: 'numeric' }) : '—');
const ageText = (s) => {
  if (!s) return '';
  const y = (Date.now() - Date.parse(s)) / 31557600000;
  return y >= 1 ? ` (${Math.floor(y)} an${Math.floor(y) > 1 ? 's' : ''})` : trUi(' (less than a year)', " (moins d'un an)");
};
const sec = () => ({ state: 'idle', data: null, error: '' });

export async function peek() {
  return null;
}

export function mount(root, ctx) {
  const st = {
    consent: null,
    domain: '',
    custom: false,
    run: 0,
    tab: 'overview',
    s: { dns: sec(), ips: sec(), rdap: sec(), ct: sec(), http: sec() },
    showExpired: false,
    subFilter: '',
    subLimit: SUB_PAGE,
    resolved: new Map(),
    resolving: null,
  };
  let resolveAbort = null;

  const input = h('input', { type: 'text', class: 'grow mono', placeholder: 'exemple.com', 'aria-label': trUi('Domain to analyze', "Domaine à analyser"), spellcheck: 'false', onkeydown: (e) => e.key === 'Enter' && submit(), oninput: () => (st.custom = true) });
  const topCard = h('section', { class: 'card' }, h('div', { class: 'row' }, input, h('button', { class: 'btn primary', onclick: submit }, trUi('Analyze', "Analyser"))));
  const bodyEl = h('div', { class: 'stack' });
  add(root, h('div', { class: 'network stack' }, topCard, bodyEl));

  // ---------- Consent ----------
  async function loadConsent() {
    const r = await chrome.storage.local.get(CONSENT_KEY);
    st.consent = !!r[CONSENT_KEY];
  }
  const setConsent = async (v) => {
    st.consent = v;
    await chrome.storage.local.set({ [CONSENT_KEY]: v });
    render();
    if (v) analyse();
  };

  function consentCard() {
    return h(
      'section',
      { class: 'card' },
      h('div', { class: 'card-head' }, h('h2', null, trUi('Before you start', "Avant de commencer"))),
      h('p', null, trUi('This module queries public services. A browser cannot make these requests on its own: the analyzed domain name (never the full URL or your cookies) is sent to them.', "Ce module interroge des services publics. Un navigateur ne peut pas faire ces requêtes seul : le nom de domaine analysé (jamais l'URL complète ni tes cookies) leur est envoyé.")),
      h('ul', { class: 'plain' }, h('li', null, h('b', null, 'Cloudflare'), trUi(' (cloudflare-dns.com), with Google DNS as a fallback: DNS resolution, IP addresses, hosting network.', " (cloudflare-dns.com), avec Google DNS en secours : résolution DNS, adresses IP, réseau d'hébergement.")), h('li', null, h('b', null, 'crt.sh'), trUi(': issued certificates and subdomains (Certificate Transparency logs).', " : certificats émis et sous-domaines (journaux Certificate Transparency).")), h('li', null, h('b', null, 'rdap.org'), trUi(': domain registration (registrar, dates).', " : enregistrement du domaine (bureau d'enregistrement, dates)."))),
      h('div', { class: 'row' }, h('button', { class: 'btn primary grow', onclick: () => setConsent(true) }, trUi('Allow and analyze', "Autoriser et analyser"))),
    );
  }

  // ---------- Analysis ----------
  async function submit() {
    const d = normalizeDomain(input.value);
    if (!d) return ctx.toast(trUi('Enter a valid domain name, for example example.com.', "Saisis un nom de domaine valide, par exemple exemple.com."), 'error');
    st.domain = d;
    input.value = d;
    if (st.consent) analyse();
  }

  function orgDomain() {
    return registrableDomain(st.domain);
  }

  function analyse() {
    if (!st.domain) return;
    const run = ++st.run;
    if (resolveAbort) resolveAbort.abort();
    resolveAbort = null;
    st.resolving = null;
    st.resolved = new Map();
    st.subLimit = SUB_PAGE;
    st.s = { dns: sec(), ips: sec(), rdap: sec(), ct: sec(), http: sec() };
    const domain = st.domain;
    const apex = orgDomain();
    const live = () => run === st.run;
    const track = (key, promise) => {
      st.s[key].state = 'loading';
      return promise.then(
        (data) => live() && ((st.s[key] = { state: 'ok', data, error: '' }), render()),
        (e) => live() && ((st.s[key] = { state: 'error', data: null, error: (e && e.message) || String(e) }), render()),
      );
    };

    track(
      'dns',
      (async () => {
        const [all, dmarc] = await Promise.all([lookupAll(domain), query('_dmarc.' + domain, 'TXT').catch(() => ({ answers: [] }))]);
        const email = analyseEmail(all.records.TXT, dmarc.answers.filter((a) => a.type === 'TXT'), all.records.MX);
        // IPs are resolved as soon as the A/AAAA records are known.
        const ips = [...all.records.A.slice(0, 3), ...all.records.AAAA.slice(0, 1)].map((r) => r.value);
        track('ips', Promise.all(ips.map(async (ip) => ({ ip, asn: await asnLookup(ip).catch(() => null), ptr: await reverseDns(ip).catch(() => []) }))));
        return { ...all, email, dmarcRaw: dmarc.answers };
      })(),
    );
    track('rdap', fetchRdap(apex));
    track('ct', fetchCerts(apex));
    getActiveTab().then((tab) => {
      if (tab && isInjectable(tab.url) && hostOf(tab.url) === domain.replace(/^www\./, '')) {
        track('http', chrome.scripting.executeScript({ target: { tabId: tab.id }, world: 'MAIN', func: () => { const n = performance.getEntriesByType('navigation')[0]; return n ? n.nextHopProtocol : ''; } }).then((r) => (r && r[0] && r[0].result) || ''));
      }
    });
    render();
  }

  // ---------- Rendering ----------
  function render() {
    clear(bodyEl);
    if (st.consent === null) return;
    if (!st.consent) return void add(bodyEl, consentCard());
    if (!st.domain) return void add(bodyEl, h('p', { class: 'notice' }, icon('network'), h('span', null, trUi('Enter a domain, or open a site to analyze it.', "Saisis un domaine, ou ouvre un site pour l'analyser."))));
    if (Object.values(st.s).every((x) => x.state === 'idle')) return void add(bodyEl, idleCard('Analyser ' + st.domain, analyse));

    const tabs = h('div', { class: 'seg', role: 'tablist' }, [['overview', trUi('Preview', "Aperçu")], ['dns', 'DNS'], ['certs', trUi('Certificates', "Certificats")], ['subs', trUi('Subdomains', "Sous-domaines") + (st.s.ct.data ? ' (' + st.s.ct.data.subdomains.length + ')' : '')]].map(([id, l]) => h('button', { class: 'seg-btn', role: 'tab', 'aria-selected': String(st.tab === id), onclick: () => ((st.tab = id), render()) }, l)));
    const apex = orgDomain();
    add(bodyEl, apex !== st.domain ? h('p', { class: 'stats' }, (uiFrench ? `Certificats et enregistrement : domaine « ${apex} ».` : `Certificates and registration: domain "${apex}".`)) : null, tabs, st.tab === 'overview' ? overview() : st.tab === 'dns' ? dnsTab() : st.tab === 'certs' ? certsTab() : subsTab(), footer());
  }

  const loadingOr = (key, label, build) => {
    const s = st.s[key];
    if (s.state === 'loading' || s.state === 'idle') return h('p', { class: 'stats' }, label + trUi(': loading…', " : chargement…"));
    if (s.state === 'error') return h('p', { class: 'notice error' }, icon('alert'), h('span', null, label + trUi(': ', " : ") + s.error));
    return build(s.data);
  };

  const kv = (rows) => h('div', { class: 'kv' }, rows.filter(Boolean).map(([k, v]) => h('div', { class: 'kv-row' }, h('span', { class: 'k' }, k), h('span', { class: 'v' }, v))));
  const card = (title, ...children) => h('section', { class: 'card' }, h('div', { class: 'card-head' }, h('h2', null, title)), ...children);

  // ----- Overview -----
  function attention() {
    const items = [];
    const d = st.s.dns.data;
    const r = st.s.rdap.data;
    const c = st.s.ct.data;
    if (d && d.rcode === 'NXDOMAIN') items.push(trUi('This domain does not exist in DNS (NXDOMAIN).', "Ce domaine n'existe pas dans le DNS (NXDOMAIN)."));
    if (d && d.email.receivesMail) {
      if (!d.email.spf.present) items.push(trUi('The domain receives mail but has no SPF record.', "Le domaine reçoit du courrier mais n'a pas d'enregistrement SPF."));
      if (d.email.spf.risky) items.push(trUi('Permissive SPF (+all): any server can send mail on behalf of the domain.', "SPF permissif (+all) : n'importe quel serveur peut envoyer du courrier au nom du domaine."));
      if (!d.email.dmarc.present) items.push(trUi('No DMARC policy: address spoofing is not blocked.', "Pas de politique DMARC : l'usurpation d'adresse n'est pas bloquée."));
      else if (d.email.dmarc.policy === 'none') items.push(trUi('DMARC in "none" mode: monitoring only, nothing is blocked.', "DMARC en mode « none » : surveillance seule, rien n'est bloqué."));
    }
    if (d && d.email.multipleSpf) items.push(trUi('Several SPF records: the check fails (only one is allowed).', "Plusieurs enregistrements SPF : la vérification échoue (un seul est permis)."));
    if (r && !r.notFound && r.daysToExpiry != null && r.daysToExpiry < 30) items.push(r.daysToExpiry < 0 ? trUi('The domain appears to have expired.', "Le domaine semble expiré.") : (uiFrench ? `Le domaine expire dans ${r.daysToExpiry} jours.` : `The domain expires in ${r.daysToExpiry} days.`));
    if (c && c.active.length) {
      const soon = Math.min(...c.active.map((x) => x.daysLeft));
      if (soon < 14) items.push((uiFrench ? `Un certificat expire dans ${soon} jour${soon > 1 ? 's' : ''}.` : `A certificate expires in ${soon} day${soon > 1 ? 's' : ''}.`));
    } else if (c && c.certs.length) items.push(trUi('No valid certificate found in CT logs.', "Aucun certificat valide trouvé dans les journaux CT."));
    return items;
  }

  function overview() {
    const out = [];
    const att = attention();
    if (att.length) out.push(h('section', { class: 'card' }, h('div', { class: 'card-head' }, h('h2', null, trUi('Points to watch', "Points d'attention"))), h('ul', { class: 'plain' }, att.map((a) => h('li', null, icon('alert', 14), ' ', a)))));

    out.push(
      card(
        trUi('Resolution', "Résolution"),
        loadingOr('dns', 'DNS', (d) => {
          const ips = st.s.ips;
          return h(
            'div',
            { class: 'stack' },
            d.records.CNAME.length ? kv([['Alias (CNAME)', d.records.CNAME.map((r) => r.value).join(', ')]]) : null,
            !d.records.A.length && !d.records.AAAA.length ? h('p', { class: 'stats' }, trUi('No IP address.', "Aucune adresse IP.")) : null,
            ips.state === 'ok' ? ips.data.map(ipBlock) : ips.state === 'loading' ? h('p', { class: 'stats' }, trUi('Hosting network: loading…', "Réseau d'hébergement : chargement…")) : null,
            kv([[trUi('Name servers', "Serveurs de noms"), d.records.NS.map((r) => r.value).join(', ') || '—'], [trUi('DNSSEC (resolver)', "DNSSEC (résolveur)"), d.ad ? trUi('Validated', "Validé") : trUi('Not validated', "Non validé")]]),
          );
        }),
      ),
      card(trUi('Domain registration', "Enregistrement du domaine"), loadingOr('rdap', 'RDAP', (r) => (r.notFound ? h('p', { class: 'stats' }, trUi('No public registration record for this domain (some extensions are not covered by RDAP).', "Aucune fiche d'enregistrement publique pour ce domaine (certaines extensions ne sont pas couvertes par RDAP).")) : kv([[trUi('Registrar', "Bureau d'enregistrement"), r.registrar || '—'], [trUi('Created on', "Créé le"), fmtDate(r.created) + ageText(r.created)], [trUi('Expires on', "Expire le"), fmtDate(r.expires) + (r.daysToExpiry != null ? (uiFrench ? ` (dans ${r.daysToExpiry} j)` : ` (in ${r.daysToExpiry} d)`) : '')], [trUi('Changed on', "Modifié le"), fmtDate(r.changed)], [trUi('DNSSEC (registry)', "DNSSEC (registre)"), r.dnssec ? trUi('Signed', "Signé") : trUi('Not signed', "Non signé")], [trUi('Statuses', "Statuts"), r.status.join(', ') || '—']])))),
      card(
        trUi('Mail', "Messagerie"),
        loadingOr('dns', 'DNS', (d) =>
          kv([
            [trUi('Mail servers (MX)', "Serveurs de courrier (MX)"), d.records.MX.length ? d.records.MX.sort((a, b) => a.priority - b.priority).map((m) => `${m.priority} ${m.value}`).join(', ') : trUi('None', "Aucun")],
            ['SPF', d.email.spf.present ? d.email.spf.policy + (d.email.spf.includes.length ? ` · ${d.email.spf.includes.length} include` : '') : trUi('Missing', "Absent")],
            ['DMARC', d.email.dmarc.present ? trUi('Policy ', "Politique ") + (d.email.dmarc.policy || '?') + (d.email.dmarc.reporting ? trUi(' · reports enabled', " · rapports activés") : '') : trUi('Missing', "Absent")],
          ]),
        ),
      ),
      card(
        trUi('Certificates', "Certificats"),
        loadingOr('ct', 'Certificate Transparency', (c) => {
          if (!c.certs.length) return h('p', { class: 'stats' }, trUi('No certificate found in public logs.', "Aucun certificat trouvé dans les journaux publics."));
          const last = c.active[0] || c.certs[0];
          return kv([[trUi('Valid certificates', "Certificats valides"), String(c.active.length) + trUi(' of ', " sur ") + c.certs.length], [trUi('Last issued by', "Dernier émis par"), last.issuer], [trUi('Next expiry', "Plus proche expiration"), c.active.length ? fmtDate(c.active.reduce((m, x) => (Date.parse(x.to) < Date.parse(m.to) ? x : m)).to) : '—'], [trUi('Wildcards (*.)', "Jokers (*.)"), c.wildcards.length ? c.wildcards.join(', ') : trUi('None', "Aucun")], [trUi('First known certificate', "Premier certificat connu"), fmtDate(c.firstSeen)]]);
        }),
      ),
      st.s.http.state === 'ok' && st.s.http.data ? card(trUi('Connection', "Connexion"), kv([[trUi('Negotiated HTTP protocol', "Protocole HTTP négocié"), { 'h2': 'HTTP/2', 'h3': 'HTTP/3', 'http/1.1': 'HTTP/1.1' }[st.s.http.data] || st.s.http.data]])) : null,
      exportRow(),
    );
    return h('div', { class: 'stack' }, out);
  }

  function ipBlock(x) {
    const a = x.asn;
    return h('div', { class: 'ip-block' }, h('b', { class: 'mono' }, x.ip), h('span', { class: 'stats' }, a ? `AS${a.asn} ${a.name || ''} · ${a.country || '?'} · ${a.prefix}` : trUi('Unknown network', "Réseau inconnu")), x.ptr.length ? h('span', { class: 'stats mono' }, 'PTR ' + x.ptr.join(', ')) : null);
  }

  // ----- DNS -----
  function dnsTab() {
    return loadingOr('dns', 'DNS', (d) => {
      const filled = RECORD_TYPES.filter((t) => d.records[t].length);
      const empty = RECORD_TYPES.filter((t) => !d.records[t].length);
      return h(
        'div',
        { class: 'stack' },
        d.rcode === 'NXDOMAIN' ? h('p', { class: 'notice error' }, icon('alert'), h('span', null, trUi('This domain does not exist (NXDOMAIN).', "Ce domaine n'existe pas (NXDOMAIN)."))) : null,
        d.partial ? h('p', { class: 'notice' }, trUi('Some requests failed: the list may be incomplete.', "Certaines requêtes ont échoué : la liste peut être incomplète.")) : null,
        filled.map((t) => card(t, h('div', { class: 'kv' }, d.records[t].map((r) => h('div', { class: 'kv-row' }, h('span', { class: 'k' }, (r.priority != null ? r.priority + ' · ' : '') + 'TTL ' + r.ttl + ' s'), h('span', { class: 'v' }, t === 'SOA' ? (uiFrench ? `${r.soa.primary} ${r.soa.admin} série ${r.soa.serial}` : `${r.soa.primary} ${r.soa.admin} serial ${r.soa.serial}`) : r.value)))))),
        empty.length ? h('p', { class: 'stats' }, trUi('No records: ', "Aucun enregistrement : ") + empty.join(', ') + '.') : null,
        d.dmarcRaw.length ? card('DMARC (_dmarc)', h('p', { class: 'v mono' }, d.dmarcRaw[0].value)) : null,
        exportRow(),
      );
    });
  }

  // ----- Certificates -----
  function certsTab() {
    return loadingOr('ct', 'Certificate Transparency', (c) => {
      if (!c.certs.length) return h('p', { class: 'notice' }, trUi('No certificate found in public logs for this domain.', "Aucun certificat trouvé dans les journaux publics pour ce domaine."));
      const list = (st.showExpired ? c.certs : c.active).slice(0, 40);
      return h(
        'div',
        { class: 'stack' },
        card(trUi('Issuers', "Émetteurs"), kv(c.issuers.slice(0, 6).map(([n, k]) => [n, k + ' certificat' + (k > 1 ? 's' : '')]))),
        h('p', { class: 'stats' }, trUi('Public logs: certificates issued for this domain, not necessarily the one being served right now.', "Journaux publics : certificats émis pour ce domaine, pas nécessairement celui servi à l'instant.") + (c.truncated ? trUi(' List truncated to the 5,000 most recent.', " Liste tronquée aux 5000 plus récents.") : '')),
        h('div', { class: 'row' }, h('button', { class: 'seg-btn', 'aria-selected': String(!st.showExpired), onclick: () => ((st.showExpired = false), render()) }, trUi('Valid (', "Valides (") + c.active.length + ')'), h('button', { class: 'seg-btn', 'aria-selected': String(st.showExpired), onclick: () => ((st.showExpired = true), render()) }, trUi('All (', "Tous (") + c.certs.length + ')')),
        list.length
          ? h('div', { class: 'reqs' }, list.map((x) => h('a', { class: 'req', href: 'https://crt.sh/?id=' + x.id, target: '_blank', rel: 'noopener noreferrer' }, h('span', { class: 'req-top' }, h('b', { class: 'mono path' }, x.commonName || x.names[0]), h('span', { class: 'status' }, x.expired ? trUi('expired', "expiré") : x.daysLeft + ' j')), h('span', { class: 'req-sub' }, h('span', null, x.issuer), h('span', null, fmtDate(x.from) + ' → ' + fmtDate(x.to)), h('span', null, x.names.length + trUi(' name', " nom") + (x.names.length > 1 ? 's' : ''))))))
          : h('p', { class: 'notice' }, trUi('No valid certificate.', "Aucun certificat valide.")),
      );
    });
  }

  // ----- Subdomains -----
  function subsTab() {
    return loadingOr('ct', 'Certificate Transparency', (c) => {
      if (!c.subdomains.length) return h('p', { class: 'notice' }, trUi('No subdomain found in public certificates.', "Aucun sous-domaine trouvé dans les certificats publics."));
      const f = st.subFilter;
      const all = c.subdomains.filter((n) => !f || n.includes(f));
      const shown = all.slice(0, st.subLimit);
      const r = st.resolved;
      const alive = [...r.values()].filter((v) => v.alive).length;
      return h(
        'div',
        { class: 'stack' },
        h('p', { class: 'stats' }, (uiFrench ? `${c.subdomains.length} noms trouvés dans les certificats` : `${c.subdomains.length} names found in certificates`) + (c.wildcards.length ? (uiFrench ? ` · ${c.wildcards.length} joker(s)` : ` · ${c.wildcards.length} wildcard(s)`) : '') + trUi('. A name listed here may no longer exist, and subdomains without a public certificate do not appear.', ". Un nom présent ici peut ne plus exister, et des sous-domaines sans certificat public n'apparaissent pas.")),
        h('input', { type: 'search', class: 'subfilter', placeholder: trUi('Filter…', "Filtrer…"), 'aria-label': trUi('Filter subdomains', "Filtrer les sous-domaines"), value: f, oninput: (e) => ((st.subFilter = e.target.value.trim().toLowerCase()), (st.subLimit = SUB_PAGE), renderSubList()) }),
        h('div', { class: 'row wrap' }, st.resolving ? [h('button', { class: 'btn danger solid', onclick: () => resolveAbort && resolveAbort.abort() }, icon('stop'), trUi('Cancel', "Annuler")), h('span', { class: 'stats' }, (uiFrench ? `Vérification ${st.resolving.done} / ${st.resolving.total}…` : `Checking ${st.resolving.done} / ${st.resolving.total}…`))] : [h('button', { class: 'btn', onclick: () => checkAlive(all) }, trUi('Check which ones respond', "Vérifier lesquels répondent") + (all.length > RESOLVE_LIMIT ? (uiFrench ? ` (${RESOLVE_LIMIT} premiers)` : ` (first ${RESOLVE_LIMIT})`) : '')), r.size ? h('span', { class: 'stats' }, (uiFrench ? `${alive} répondent sur ${r.size} vérifiés` : `${alive} respond out of ${r.size} checked`)) : null], h('button', { class: 'btn', onclick: () => exportSubs(c) }, icon('download'), 'CSV')),
        h('div', { class: 'reqs', id: 'sublist' }, subRows(shown)),
        all.length > st.subLimit ? h('button', { class: 'btn', onclick: () => ((st.subLimit += SUB_PAGE), render()) }, (uiFrench ? `Afficher ${Math.min(SUB_PAGE, all.length - st.subLimit)} de plus (${all.length - st.subLimit} restants)` : `Show ${Math.min(SUB_PAGE, all.length - st.subLimit)} more (${all.length - st.subLimit} left)`)) : null,
      );
    });
  }

  function renderSubList() {
    const c = st.s.ct.data;
    const list = bodyEl.querySelector('#sublist');
    if (!c || !list) return;
    clear(list);
    add(list, subRows(c.subdomains.filter((n) => !st.subFilter || n.includes(st.subFilter)).slice(0, st.subLimit)));
  }

  function subRows(names) {
    return names.map((n) => {
      const v = st.resolved.get(n);
      return h('div', { class: 'req-line' }, h('div', { class: 'req' }, h('span', { class: 'req-top' }, h('span', { class: 'path mono', title: n }, n), v ? h('span', { class: 'status' }, v.alive ? trUi('responds', "répond") : v.error ? trUi('error', "erreur") : trUi('no IP', "sans IP")) : null), v && (v.ips.length || v.cname) ? h('span', { class: 'req-sub' }, v.cname ? h('span', null, '→ ' + v.cname) : null, v.ips.length ? h('span', { class: 'mono' }, v.ips.slice(0, 3).join(', ')) : null) : null), h('button', { class: 'link-btn', title: trUi('Analyze this name', "Analyser ce nom"), onclick: () => ((input.value = n), (st.custom = true), (st.tab = 'overview'), submit()) }, trUi('Analyze', "Analyser")));
    });
  }

  async function checkAlive(all) {
    const names = all.slice(0, RESOLVE_LIMIT);
    const run = st.run;
    resolveAbort = new AbortController();
    st.resolving = { done: 0, total: names.length };
    render();
    const res = await resolveMany(names, undefined, { signal: resolveAbort.signal, onProgress: (done, total) => { if (run === st.run) { st.resolving = { done, total }; if (st.tab === 'subs') render(); } } });
    if (run !== st.run) return;
    res.forEach((v, k) => st.resolved.set(k, v));
    st.resolving = null;
    resolveAbort = null;
    render();
  }

  // ----- Exports and footer -----
  function exportRow() {
    if (st.s.dns.state !== 'ok') return null;
    return h('section', { class: 'card' }, h('div', { class: 'card-head' }, h('h2', null, trUi('Export the analysis', "Exporter l'analyse"))), h('div', { class: 'row' }, h('button', { class: 'btn grow', onclick: exportJson }, icon('download'), 'JSON')));
  }
  function exportJson() {
    const out = { domaine: st.domain, analyse: new Date().toISOString(), dns: st.s.dns.data && { enregistrements: Object.fromEntries(Object.entries(st.s.dns.data.records).map(([k, v]) => [k, v.map((r) => r.raw)])), dnssec_resolver: st.s.dns.data.ad, messagerie: st.s.dns.data.email }, ip: st.s.ips.data, enregistrement: st.s.rdap.data, certificats: st.s.ct.data && { valides: st.s.ct.data.active, total: st.s.ct.data.certs.length, jokers: st.s.ct.data.wildcards }, subdomains: st.s.ct.data && st.s.ct.data.subdomains };
    downloadJson(fileStem(st.domain, 'network'), out);
  }
  function exportSubs(c) {
    downloadCsv(fileStem(st.domain, 'subdomains'), c.subdomains.map((n) => { const v = st.resolved.get(n); return { Name: n, Checked: v ? 'yes' : 'no', Responds: v ? (v.alive ? 'yes' : 'no') : '', IP: v ? v.ips.join(' ') : '', CNAME: v ? v.cname : '' }; }));
  }

  function footer() {
    return h('details', { class: 'foot' }, h('summary', null, trUi('Services queried', "Services interrogés")), h('p', { class: 'stats' }, trUi('Cloudflare DNS (fallback: Google DNS) for DNS, IPs and networks; crt.sh for certificates; rdap.org for registration. Only the domain name is sent to them.', "Cloudflare DNS (secours : Google DNS) pour le DNS, les IP et les réseaux ; crt.sh pour les certificats ; rdap.org pour l'enregistrement. Seul le nom de domaine leur est transmis.")), h('button', { class: 'link-btn', onclick: () => setConsent(false) }, trUi('Withdraw my consent', "Retirer mon accord")));
  }

  // ---------- Following the tab ----------
  async function followTab() {
    if (st.custom) return;
    const tab = await getActiveTab();
    const d = tab && isInjectable(tab.url) ? normalizeDomain(hostOf(tab.url)) : '';
    if (d && d !== st.domain) {
      st.domain = d;
      input.value = d;
      st.s = { dns: sec(), ips: sec(), rdap: sec(), ct: sec(), http: sec() };
      st.run++;
      if (st.consent && (await ctx.auto())) analyse();
      else render();
    }
  }
  const off = ctx.onTabChange(followTab);

  (async () => {
    await loadConsent();
    const tab = await getActiveTab();
    const d = tab && isInjectable(tab.url) ? normalizeDomain(hostOf(tab.url)) : '';
    if (d) {
      st.domain = d;
      input.value = d;
    }
    render();
    if (st.consent && st.domain && (await ctx.auto())) analyse();
  })();

  return {
    unmount() {
      st.run++;
      off();
      if (resolveAbort) resolveAbort.abort();
    },
  };
}
