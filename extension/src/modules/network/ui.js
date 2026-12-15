// Interface du module Réseau : DNS, IP et réseau d'hébergement, enregistrement du domaine, certificats, sous-domaines.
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
const fmtDate = (s) => (s ? new Date(s).toLocaleDateString('fr-FR', { year: 'numeric', month: 'short', day: 'numeric' }) : '—');
const ageText = (s) => {
  if (!s) return '';
  const y = (Date.now() - Date.parse(s)) / 31557600000;
  return y >= 1 ? ` (${Math.floor(y)} an${Math.floor(y) > 1 ? 's' : ''})` : ' (moins d\'un an)';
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

  const input = h('input', { type: 'text', class: 'grow mono', placeholder: 'exemple.com', 'aria-label': 'Domaine à analyser', spellcheck: 'false', onkeydown: (e) => e.key === 'Enter' && submit(), oninput: () => (st.custom = true) });
  const topCard = h('section', { class: 'card' }, h('div', { class: 'row' }, input, h('button', { class: 'btn primary', onclick: submit }, 'Analyser')));
  const bodyEl = h('div', { class: 'stack' });
  add(root, h('div', { class: 'network stack' }, topCard, bodyEl));

  // ---------- Consentement ----------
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
      h('div', { class: 'card-head' }, h('h2', null, 'Avant de commencer')),
      h('p', null, 'Ce module interroge des services publics. Un navigateur ne peut pas faire ces requêtes seul : le nom de domaine analysé (jamais l\'URL complète ni tes cookies) leur est envoyé.'),
      h('ul', { class: 'plain' }, h('li', null, h('b', null, 'Cloudflare'), ' (cloudflare-dns.com), avec Google DNS en secours : résolution DNS, adresses IP, réseau d\'hébergement.'), h('li', null, h('b', null, 'crt.sh'), ' : certificats émis et sous-domaines (journaux Certificate Transparency).'), h('li', null, h('b', null, 'rdap.org'), ' : enregistrement du domaine (bureau d\'enregistrement, dates).')),
      h('div', { class: 'row' }, h('button', { class: 'btn primary grow', onclick: () => setConsent(true) }, 'Autoriser et analyser')),
    );
  }

  // ---------- Analyse ----------
  async function submit() {
    const d = normalizeDomain(input.value);
    if (!d) return ctx.toast('Saisis un nom de domaine valide, par exemple exemple.com.', 'error');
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
        // Les IP sont résolues dès que les enregistrements A/AAAA sont connus.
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

  // ---------- Rendu ----------
  function render() {
    clear(bodyEl);
    if (st.consent === null) return;
    if (!st.consent) return void add(bodyEl, consentCard());
    if (!st.domain) return void add(bodyEl, h('p', { class: 'notice' }, icon('network'), h('span', null, 'Saisis un domaine, ou ouvre un site pour l\'analyser.')));
    if (Object.values(st.s).every((x) => x.state === 'idle')) return void add(bodyEl, idleCard('Analyser ' + st.domain, analyse));

    const tabs = h('div', { class: 'seg', role: 'tablist' }, [['overview', 'Aperçu'], ['dns', 'DNS'], ['certs', 'Certificats'], ['subs', 'Sous-domaines' + (st.s.ct.data ? ' (' + st.s.ct.data.subdomains.length + ')' : '')]].map(([id, l]) => h('button', { class: 'seg-btn', role: 'tab', 'aria-selected': String(st.tab === id), onclick: () => ((st.tab = id), render()) }, l)));
    const apex = orgDomain();
    add(bodyEl, apex !== st.domain ? h('p', { class: 'stats' }, `Certificats et enregistrement : domaine « ${apex} ».`) : null, tabs, st.tab === 'overview' ? overview() : st.tab === 'dns' ? dnsTab() : st.tab === 'certs' ? certsTab() : subsTab(), footer());
  }

  const loadingOr = (key, label, build) => {
    const s = st.s[key];
    if (s.state === 'loading' || s.state === 'idle') return h('p', { class: 'stats' }, label + ' : chargement…');
    if (s.state === 'error') return h('p', { class: 'notice error' }, icon('alert'), h('span', null, label + ' : ' + s.error));
    return build(s.data);
  };

  const kv = (rows) => h('div', { class: 'kv' }, rows.filter(Boolean).map(([k, v]) => h('div', { class: 'kv-row' }, h('span', { class: 'k' }, k), h('span', { class: 'v' }, v))));
  const card = (title, ...children) => h('section', { class: 'card' }, h('div', { class: 'card-head' }, h('h2', null, title)), ...children);

  // ----- Aperçu -----
  function attention() {
    const items = [];
    const d = st.s.dns.data;
    const r = st.s.rdap.data;
    const c = st.s.ct.data;
    if (d && d.rcode === 'NXDOMAIN') items.push('Ce domaine n\'existe pas dans le DNS (NXDOMAIN).');
    if (d && d.email.receivesMail) {
      if (!d.email.spf.present) items.push('Le domaine reçoit du courrier mais n\'a pas d\'enregistrement SPF.');
      if (d.email.spf.risky) items.push('SPF permissif (+all) : n\'importe quel serveur peut envoyer du courrier au nom du domaine.');
      if (!d.email.dmarc.present) items.push('Pas de politique DMARC : l\'usurpation d\'adresse n\'est pas bloquée.');
      else if (d.email.dmarc.policy === 'none') items.push('DMARC en mode « none » : surveillance seule, rien n\'est bloqué.');
    }
    if (d && d.email.multipleSpf) items.push('Plusieurs enregistrements SPF : la vérification échoue (un seul est permis).');
    if (r && !r.notFound && r.daysToExpiry != null && r.daysToExpiry < 30) items.push(r.daysToExpiry < 0 ? 'Le domaine semble expiré.' : `Le domaine expire dans ${r.daysToExpiry} jours.`);
    if (c && c.active.length) {
      const soon = Math.min(...c.active.map((x) => x.daysLeft));
      if (soon < 14) items.push(`Un certificat expire dans ${soon} jour${soon > 1 ? 's' : ''}.`);
    } else if (c && c.certs.length) items.push('Aucun certificat valide trouvé dans les journaux CT.');
    return items;
  }

  function overview() {
    const out = [];
    const att = attention();
    if (att.length) out.push(h('section', { class: 'card' }, h('div', { class: 'card-head' }, h('h2', null, 'Points d\'attention')), h('ul', { class: 'plain' }, att.map((a) => h('li', null, icon('alert', 14), ' ', a)))));

    out.push(
      card(
        'Résolution',
        loadingOr('dns', 'DNS', (d) => {
          const ips = st.s.ips;
          return h(
            'div',
            { class: 'stack' },
            d.records.CNAME.length ? kv([['Alias (CNAME)', d.records.CNAME.map((r) => r.value).join(', ')]]) : null,
            !d.records.A.length && !d.records.AAAA.length ? h('p', { class: 'stats' }, 'Aucune adresse IP.') : null,
            ips.state === 'ok' ? ips.data.map(ipBlock) : ips.state === 'loading' ? h('p', { class: 'stats' }, 'Réseau d\'hébergement : chargement…') : null,
            kv([['Serveurs de noms', d.records.NS.map((r) => r.value).join(', ') || '—'], ['DNSSEC (résolveur)', d.ad ? 'Validé' : 'Non validé']]),
          );
        }),
      ),
      card('Enregistrement du domaine', loadingOr('rdap', 'RDAP', (r) => (r.notFound ? h('p', { class: 'stats' }, 'Aucune fiche d\'enregistrement publique pour ce domaine (certaines extensions ne sont pas couvertes par RDAP).') : kv([['Bureau d\'enregistrement', r.registrar || '—'], ['Créé le', fmtDate(r.created) + ageText(r.created)], ['Expire le', fmtDate(r.expires) + (r.daysToExpiry != null ? ` (dans ${r.daysToExpiry} j)` : '')], ['Modifié le', fmtDate(r.changed)], ['DNSSEC (registre)', r.dnssec ? 'Signé' : 'Non signé'], ['Statuts', r.status.join(', ') || '—']])))),
      card(
        'Messagerie',
        loadingOr('dns', 'DNS', (d) =>
          kv([
            ['Serveurs de courrier (MX)', d.records.MX.length ? d.records.MX.sort((a, b) => a.priority - b.priority).map((m) => `${m.priority} ${m.value}`).join(', ') : 'Aucun'],
            ['SPF', d.email.spf.present ? d.email.spf.policy + (d.email.spf.includes.length ? ` · ${d.email.spf.includes.length} include` : '') : 'Absent'],
            ['DMARC', d.email.dmarc.present ? 'Politique ' + (d.email.dmarc.policy || '?') + (d.email.dmarc.reporting ? ' · rapports activés' : '') : 'Absent'],
          ]),
        ),
      ),
      card(
        'Certificats',
        loadingOr('ct', 'Certificate Transparency', (c) => {
          if (!c.certs.length) return h('p', { class: 'stats' }, 'Aucun certificat trouvé dans les journaux publics.');
          const last = c.active[0] || c.certs[0];
          return kv([['Certificats valides', String(c.active.length) + ' sur ' + c.certs.length], ['Dernier émis par', last.issuer], ['Plus proche expiration', c.active.length ? fmtDate(c.active.reduce((m, x) => (Date.parse(x.to) < Date.parse(m.to) ? x : m)).to) : '—'], ['Jokers (*.)', c.wildcards.length ? c.wildcards.join(', ') : 'Aucun'], ['Premier certificat connu', fmtDate(c.firstSeen)]]);
        }),
      ),
      st.s.http.state === 'ok' && st.s.http.data ? card('Connexion', kv([['Protocole HTTP négocié', { 'h2': 'HTTP/2', 'h3': 'HTTP/3', 'http/1.1': 'HTTP/1.1' }[st.s.http.data] || st.s.http.data]])) : null,
      exportRow(),
    );
    return h('div', { class: 'stack' }, out);
  }

  function ipBlock(x) {
    const a = x.asn;
    return h('div', { class: 'ip-block' }, h('b', { class: 'mono' }, x.ip), h('span', { class: 'stats' }, a ? `AS${a.asn} ${a.name || ''} · ${a.country || '?'} · ${a.prefix}` : 'Réseau inconnu'), x.ptr.length ? h('span', { class: 'stats mono' }, 'PTR ' + x.ptr.join(', ')) : null);
  }

  // ----- DNS -----
  function dnsTab() {
    return loadingOr('dns', 'DNS', (d) => {
      const filled = RECORD_TYPES.filter((t) => d.records[t].length);
      const empty = RECORD_TYPES.filter((t) => !d.records[t].length);
      return h(
        'div',
        { class: 'stack' },
        d.rcode === 'NXDOMAIN' ? h('p', { class: 'notice error' }, icon('alert'), h('span', null, 'Ce domaine n\'existe pas (NXDOMAIN).')) : null,
        d.partial ? h('p', { class: 'notice' }, 'Certaines requêtes ont échoué : la liste peut être incomplète.') : null,
        filled.map((t) => card(t, h('div', { class: 'kv' }, d.records[t].map((r) => h('div', { class: 'kv-row' }, h('span', { class: 'k' }, (r.priority != null ? r.priority + ' · ' : '') + 'TTL ' + r.ttl + ' s'), h('span', { class: 'v' }, t === 'SOA' ? `${r.soa.primary} ${r.soa.admin} série ${r.soa.serial}` : r.value)))))),
        empty.length ? h('p', { class: 'stats' }, 'Aucun enregistrement : ' + empty.join(', ') + '.') : null,
        d.dmarcRaw.length ? card('DMARC (_dmarc)', h('p', { class: 'v mono' }, d.dmarcRaw[0].value)) : null,
        exportRow(),
      );
    });
  }

  // ----- Certificats -----
  function certsTab() {
    return loadingOr('ct', 'Certificate Transparency', (c) => {
      if (!c.certs.length) return h('p', { class: 'notice' }, 'Aucun certificat trouvé dans les journaux publics pour ce domaine.');
      const list = (st.showExpired ? c.certs : c.active).slice(0, 40);
      return h(
        'div',
        { class: 'stack' },
        card('Émetteurs', kv(c.issuers.slice(0, 6).map(([n, k]) => [n, k + ' certificat' + (k > 1 ? 's' : '')]))),
        h('p', { class: 'stats' }, 'Journaux publics : certificats émis pour ce domaine, pas nécessairement celui servi à l\'instant.' + (c.truncated ? ' Liste tronquée aux 5000 plus récents.' : '')),
        h('div', { class: 'row' }, h('button', { class: 'seg-btn', 'aria-selected': String(!st.showExpired), onclick: () => ((st.showExpired = false), render()) }, 'Valides (' + c.active.length + ')'), h('button', { class: 'seg-btn', 'aria-selected': String(st.showExpired), onclick: () => ((st.showExpired = true), render()) }, 'Tous (' + c.certs.length + ')')),
        list.length
          ? h('div', { class: 'reqs' }, list.map((x) => h('a', { class: 'req', href: 'https://crt.sh/?id=' + x.id, target: '_blank', rel: 'noopener noreferrer' }, h('span', { class: 'req-top' }, h('b', { class: 'mono path' }, x.commonName || x.names[0]), h('span', { class: 'status' }, x.expired ? 'expiré' : x.daysLeft + ' j')), h('span', { class: 'req-sub' }, h('span', null, x.issuer), h('span', null, fmtDate(x.from) + ' → ' + fmtDate(x.to)), h('span', null, x.names.length + ' nom' + (x.names.length > 1 ? 's' : ''))))))
          : h('p', { class: 'notice' }, 'Aucun certificat valide.'),
      );
    });
  }

  // ----- Sous-domaines -----
  function subsTab() {
    return loadingOr('ct', 'Certificate Transparency', (c) => {
      if (!c.subdomains.length) return h('p', { class: 'notice' }, 'Aucun sous-domaine trouvé dans les certificats publics.');
      const f = st.subFilter;
      const all = c.subdomains.filter((n) => !f || n.includes(f));
      const shown = all.slice(0, st.subLimit);
      const r = st.resolved;
      const alive = [...r.values()].filter((v) => v.alive).length;
      return h(
        'div',
        { class: 'stack' },
        h('p', { class: 'stats' }, `${c.subdomains.length} noms trouvés dans les certificats` + (c.wildcards.length ? ` · ${c.wildcards.length} joker(s)` : '') + '. Un nom présent ici peut ne plus exister, et des sous-domaines sans certificat public n\'apparaissent pas.'),
        h('input', { type: 'search', class: 'subfilter', placeholder: 'Filtrer…', 'aria-label': 'Filtrer les sous-domaines', value: f, oninput: (e) => ((st.subFilter = e.target.value.trim().toLowerCase()), (st.subLimit = SUB_PAGE), renderSubList()) }),
        h('div', { class: 'row wrap' }, st.resolving ? [h('button', { class: 'btn danger solid', onclick: () => resolveAbort && resolveAbort.abort() }, icon('stop'), 'Annuler'), h('span', { class: 'stats' }, `Vérification ${st.resolving.done} / ${st.resolving.total}…`)] : [h('button', { class: 'btn', onclick: () => checkAlive(all) }, 'Vérifier lesquels répondent' + (all.length > RESOLVE_LIMIT ? ` (${RESOLVE_LIMIT} premiers)` : '')), r.size ? h('span', { class: 'stats' }, `${alive} répondent sur ${r.size} vérifiés`) : null], h('button', { class: 'btn', onclick: () => exportSubs(c) }, icon('download'), 'CSV')),
        h('div', { class: 'reqs', id: 'sublist' }, subRows(shown)),
        all.length > st.subLimit ? h('button', { class: 'btn', onclick: () => ((st.subLimit += SUB_PAGE), render()) }, `Afficher ${Math.min(SUB_PAGE, all.length - st.subLimit)} de plus (${all.length - st.subLimit} restants)`) : null,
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
      return h('div', { class: 'req-line' }, h('div', { class: 'req' }, h('span', { class: 'req-top' }, h('span', { class: 'path mono', title: n }, n), v ? h('span', { class: 'status' }, v.alive ? 'répond' : v.error ? 'erreur' : 'sans IP') : null), v && (v.ips.length || v.cname) ? h('span', { class: 'req-sub' }, v.cname ? h('span', null, '→ ' + v.cname) : null, v.ips.length ? h('span', { class: 'mono' }, v.ips.slice(0, 3).join(', ')) : null) : null), h('button', { class: 'link-btn', title: 'Analyser ce nom', onclick: () => ((input.value = n), (st.custom = true), (st.tab = 'overview'), submit()) }, 'Analyser'));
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

  // ----- Exports et pied de page -----
  function exportRow() {
    if (st.s.dns.state !== 'ok') return null;
    return h('section', { class: 'card' }, h('div', { class: 'card-head' }, h('h2', null, 'Exporter l\'analyse')), h('div', { class: 'row' }, h('button', { class: 'btn grow', onclick: exportJson }, icon('download'), 'JSON')));
  }
  function exportJson() {
    const out = { domaine: st.domain, analyse: new Date().toISOString(), dns: st.s.dns.data && { enregistrements: Object.fromEntries(Object.entries(st.s.dns.data.records).map(([k, v]) => [k, v.map((r) => r.raw)])), dnssec_resolveur: st.s.dns.data.ad, messagerie: st.s.dns.data.email }, ip: st.s.ips.data, enregistrement: st.s.rdap.data, certificats: st.s.ct.data && { valides: st.s.ct.data.active, total: st.s.ct.data.certs.length, jokers: st.s.ct.data.wildcards }, sous_domaines: st.s.ct.data && st.s.ct.data.subdomains };
    downloadJson(fileStem(st.domain, 'reseau'), out);
  }
  function exportSubs(c) {
    downloadCsv(fileStem(st.domain, 'sous-domaines'), c.subdomains.map((n) => { const v = st.resolved.get(n); return { Nom: n, Verifie: v ? 'oui' : 'non', Repond: v ? (v.alive ? 'oui' : 'non') : '', IP: v ? v.ips.join(' ') : '', CNAME: v ? v.cname : '' }; }));
  }

  function footer() {
    return h('details', { class: 'foot' }, h('summary', null, 'Services interrogés'), h('p', { class: 'stats' }, 'Cloudflare DNS (secours : Google DNS) pour le DNS, les IP et les réseaux ; crt.sh pour les certificats ; rdap.org pour l\'enregistrement. Seul le nom de domaine leur est transmis.'), h('button', { class: 'link-btn', onclick: () => setConsent(false) }, 'Retirer mon accord'));
  }

  // ---------- Suivi de l'onglet ----------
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
