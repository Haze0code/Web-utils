// Tests of the Network module: DNS-over-HTTPS, SPF/DMARC, ASN, RDAP, Certificate Transparency (simulated network).
import { normalizeDomain } from '../extension/src/modules/network/lib/domain.js';
import { query, normalizeAnswer } from '../extension/src/modules/network/lib/doh.js';
import { lookupAll, analyseEmail, reverseName, asnLookup, reverseDns, resolveMany } from '../extension/src/modules/network/lib/dns.js';
import { parseRdap, fetchRdap } from '../extension/src/modules/network/lib/rdap.js';
import { parseCerts, fetchCerts } from '../extension/src/modules/network/lib/ct.js';

let passed = 0, failed = 0;
const check = (name, cond, extra = '') => (cond ? passed++ : (failed++, console.log('  FAIL  ' + name + (extra ? '  ->  ' + extra : ''))));
const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json' } });

console.log('domain');
{
  check('URL, capitals, port, final dot', normalizeDomain('HTTPS://WWW.Exemple.FR:8443/a/b?q=1#x') === 'www.exemple.fr' && normalizeDomain('exemple.fr.') === 'exemple.fr');
  check('IDN to punycode', normalizeDomain('café.fr') === 'xn--caf-dma.fr');
  check('refused: IP, single word, empty, invalid characters', !normalizeDomain('1.2.3.4') && !normalizeDomain('localhost') && !normalizeDomain('') && !normalizeDomain('a_b.com') && !normalizeDomain('-a.com'));
}

console.log('DNS-over-HTTPS');
{
  const zone = {
    'example.com|A': [{ name: 'example.com.', type: 1, TTL: 300, data: '93.184.216.34' }],
    'example.com|MX': [{ name: 'example.com.', type: 15, TTL: 3600, data: '10 mail.example.com.' }, { name: 'example.com.', type: 15, TTL: 3600, data: '20 mail2.example.com.' }],
    'example.com|TXT': [{ name: 'example.com.', type: 16, TTL: 60, data: '"v=spf1 include:_spf.google.com ~all"' }, { name: 'example.com.', type: 16, TTL: 60, data: '"google-site-verification=abc" "def"' }],
    'example.com|NS': [{ name: 'example.com.', type: 2, TTL: 60, data: 'a.iana-servers.net.' }],
    'example.com|SOA': [{ name: 'example.com.', type: 6, TTL: 60, data: 'ns.icann.org. noc.dns.icann.org. 2024010101 7200 3600 1209600 3600' }],
    'example.com|CAA': [{ name: 'example.com.', type: 257, TTL: 60, data: '\\# 22 000569737375656c657473656e63727970742e6f7267' }],
    '_dmarc.example.com|TXT': [{ name: '_dmarc.example.com.', type: 16, TTL: 60, data: '"v=DMARC1; p=reject; rua=mailto:d@example.com"' }],
    'www.example.com|CNAME': [{ name: 'www.example.com.', type: 5, TTL: 60, data: 'example.com.' }],
    '34.216.184.93.origin.asn.cymru.com|TXT': [{ name: 'x', type: 16, TTL: 60, data: '"15133 | 93.184.216.0/24 | US | ripencc | 2008-06-02"' }],
    'AS15133.asn.cymru.com|TXT': [{ name: 'x', type: 16, TTL: 60, data: '"15133 | US | arin | 2008-06-02 | EDGECAST, US"' }],
    '34.216.184.93.in-addr.arpa|PTR': [{ name: 'x', type: 12, TTL: 60, data: 'edge.example.net.' }],
  };
  const calls = [];
  const fakeDoh = async (url) => {
    const u = new URL(url);
    calls.push(u.host);
    if (u.host === 'cloudflare-dns.com' && u.searchParams.get('name') === 'down.test') throw new TypeError('Failed to fetch');
    const key = u.searchParams.get('name') + '|' + u.searchParams.get('type');
    if (u.searchParams.get('name') === 'nx.test') return json({ Status: 3 });
    return json({ Status: 0, AD: u.searchParams.get('name') === 'example.com', Answer: zone[key] });
  };
  const o = { fetchImpl: fakeDoh };
  const mx = await query('example.com', 'MX', o);
  check('MX: priority and host', mx.answers[0].priority === 10 && mx.answers[0].value === 'mail.example.com' && mx.via === 'cloudflare');
  const txt = (await query('example.com', 'TXT', o)).answers;
  check('TXT: quotes removed, fragments joined', txt[0].value.startsWith('v=spf1') && txt[1].value === 'google-site-verification=abcdef');
  check('NXDOMAIN: empty response, no error', (await query('nx.test', 'A', o)).rcode === 'NXDOMAIN');
  check('falls back to Google if Cloudflare fails', (await query('down.test', 'A', o)).via === 'google');
  let err = '';
  try { await query('x.test', 'A', { fetchImpl: async () => { throw new TypeError('offline'); } }); } catch (e) { err = e.message; }
  check('all resolvers down: readable error', /unreachable/.test(err));
  check('CAA: generic format decoded', normalizeAnswer({ name: 'a.', type: 257, TTL: 1, data: '\\# 22 000569737375656c657473656e63727970742e6f7267' }).caa.value === 'letsencrypt.org');
  check('CAA: text format (Google)', normalizeAnswer({ name: 'a.', type: 257, TTL: 1, data: '0 issue "pki.goog"' }).caa.value === 'pki.goog');
  check('SOA decoded', normalizeAnswer(zone['example.com|SOA'][0]).soa.serial === 2024010101);

  const all = await lookupAll('example.com', o);
  check('lookupAll: 8 types, values, DNSSEC (AD)', all.records.A[0].value === '93.184.216.34' && all.records.MX.length === 2 && all.records.CAA[0].value === 'issue letsencrypt.org' && all.records.AAAA.length === 0 && all.ad === true && !all.partial);
  const cn = await lookupAll('www.example.com', o);
  check('CNAME alone', cn.records.CNAME[0].value === 'example.com');
  let allDown = '';
  try { await lookupAll('x.test', { fetchImpl: async () => { throw new TypeError('offline'); } }); } catch (e) { allDown = e.message; }
  check('lookupAll offline: an error, not a misleading empty result', /unreachable/.test(allDown));

  const em = analyseEmail(all.records.TXT, (await query('_dmarc.example.com', 'TXT', o)).answers, all.records.MX);
  check('SPF: include, soft policy', em.spf.present && em.spf.policy === 'soft (~all)' && em.spf.includes[0] === '_spf.google.com' && !em.spf.risky);
  check('DMARC: reject + reports', em.dmarc.policy === 'reject' && em.dmarc.reporting && em.receivesMail);
  check('SPF +all reported as risky; absence handled', analyseEmail([{ value: 'v=spf1 +all' }]).spf.risky && !analyseEmail([]).spf.present && !analyseEmail([], [], []).dmarc.present);
  check('multiple SPF detected', analyseEmail([{ value: 'v=spf1 -all' }, { value: 'v=spf1 ~all' }]).multipleSpf);

  check('reverseName IPv4 / IPv6', reverseName('1.2.3.4') === '4.3.2.1.in-addr.arpa' && reverseName('2001:db8::1') === '1.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.8.b.d.0.1.0.0.2.ip6.arpa');
  const asn = await asnLookup('93.184.216.34', o);
  check('ASN: number, prefix, country, name', asn.asn === '15133' && asn.prefix === '93.184.216.0/24' && asn.country === 'US' && asn.name === 'EDGECAST, US');
  check('PTR', (await reverseDns('93.184.216.34', o))[0] === 'edge.example.net');
  check('ASN missing: null', (await asnLookup('10.0.0.1', { fetchImpl: async () => json({ Status: 3 }) })) === null);

  const prog = [];
  const m = await resolveMany(['example.com', 'nx.test', 'down.test'], o, { concurrency: 2, onProgress: (d, t) => prog.push(d + '/' + t) });
  check('resolveMany: alive / dead, progress', m.get('example.com').alive && m.get('example.com').ips[0] === '93.184.216.34' && !m.get('nx.test').alive && prog.length === 3 && prog.at(-1) === '3/3');
}

console.log('RDAP');
{
  const j = { ldhName: 'EXAMPLE.COM', status: ['client delete prohibited'], events: [{ eventAction: 'registration', eventDate: '1995-08-14T04:00:00Z' }, { eventAction: 'expiration', eventDate: '2027-08-13T04:00:00Z' }, { eventAction: 'last changed', eventDate: '2024-08-14T07:01:34Z' }], entities: [{ roles: ['registrar'], vcardArray: ['vcard', [['version', {}, 'text', '4.0'], ['fn', {}, 'text', 'RESERVED-Internet Assigned Numbers Authority']]] }], nameservers: [{ ldhName: 'A.IANA-SERVERS.NET' }], secureDNS: { delegationSigned: true } };
  const r = parseRdap(j, Date.parse('2026-12-09T00:00:00Z'));
  check('RDAP: registrar, dates, DNSSEC, NS', r.registrar.startsWith('RESERVED') && r.created.startsWith('1995') && r.expires.startsWith('2027') && r.dnssec && r.nameservers[0] === 'a.iana-servers.net' && r.domain === 'example.com');
  check('RDAP: days before expiry', r.daysToExpiry === 247, String(r.daysToExpiry));
  check('RDAP: 404 = unknown domain', (await fetchRdap('x.test', { fetchImpl: async () => new Response('', { status: 404 }) })).notFound === true);
  let e = '';
  try { await fetchRdap('x.test', { fetchImpl: async () => { throw new TypeError('offline'); } }); } catch (x) { e = x.message; }
  check('RDAP: readable error', /RDAP unavailable/.test(e));
}

console.log('certificates (CT)');
{
  const now = Date.parse('2026-12-09T00:00:00Z');
  const rows = [
    { id: 3, issuer_name: 'C=US, O=Let\'s Encrypt, CN=R11', common_name: 'example.com', name_value: 'example.com\nwww.example.com', not_before: '2026-11-01T00:00:00', not_after: '2027-01-30T00:00:00' },
    { id: 2, issuer_name: 'C=US, O=Let\'s Encrypt, CN=R10', common_name: '*.example.com', name_value: '*.example.com\napi.example.com\nmail.example.com', not_before: '2026-01-01T00:00:00', not_after: '2026-03-31T00:00:00' },
    { id: 2, issuer_name: 'dup', common_name: 'dup', name_value: 'dup.example.com', not_before: '2026-01-01T00:00:00', not_after: '2026-03-31T00:00:00' },
    { id: 1, issuer_name: 'C=BE, O=GlobalSign nv-sa, CN=GlobalSign', common_name: 'old.example.com', name_value: 'old.example.com\nautre-domaine.net\nuser@example.com', not_before: '2023-01-01T00:00:00', not_after: '2024-01-01T00:00:00' },
  ];
  const c = parseCerts(rows, 'example.com', now);
  check('duplicate ids ignored, most recent first', c.certs.length === 3 && c.certs[0].id === 3);
  check('active / expired and days left', c.active.length === 1 && c.certs[0].daysLeft === 52 && c.certs[2].expired);
  check('subdomains: other domains and emails excluded, wildcards apart', c.subdomains.join() === 'example.com,api.example.com,mail.example.com,old.example.com,www.example.com' && c.wildcards.join() === '*.example.com', c.subdomains.join());
  check('issuers counted, first appearance', c.issuers[0][0] === 'Let\'s Encrypt' && c.issuers[0][1] === 2 && c.firstSeen.startsWith('2023'));
  const ok = await fetchCerts('example.com', { now, fetchImpl: async () => json(rows) });
  check('fetchCerts: merge of the two requests', ok.certs.length === 3);
  let calls = 0;
  const flaky = await fetchCerts('example.com', { now, fetchImpl: async () => (++calls <= 2 ? new Response('', { status: 502 }) : json(rows)) });
  check('one retry after a 502', flaky.certs.length === 3);
  let ee = '';
  try { await fetchCerts('example.com', { fetchImpl: async () => new Response('', { status: 502 }) }); } catch (x) { ee = x.message; }
  check('final failure: explicit message', /crt\.sh/.test(ee) && /try again/.test(ee));
  check('empty response = no certificate', (await fetchCerts('example.com', { fetchImpl: async () => new Response('', { status: 200 }) })).certs.length === 0);
}

console.log(`\n${passed} checks passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
