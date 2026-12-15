// DNS analysis of a domain: records, email security, IPs (PTR, ASN through Team Cymru over DNS).
import { query } from './doh.js';

export const RECORD_TYPES = ['A', 'AAAA', 'CNAME', 'MX', 'NS', 'TXT', 'SOA', 'CAA'];

export async function lookupAll(domain, opts) {
  const results = await Promise.all(
    RECORD_TYPES.map((t) =>
      query(domain, t, opts).then(
        (r) => [t, r],
        (e) => [t, { error: e.message, answers: [] }],
      ),
    ),
  );
  const records = {};
  let ad = false;
  let rcode = 'NOERROR';
  const errors = [];
  for (const [t, r] of results) {
    if (r.error) errors.push(r.error);
    // Only the records of the requested name count (a CNAME may return the target as well).
    records[t] = r.answers.filter((a) => a.type === t);
    if (r.ad) ad = true;
    if (r.rcode && r.rcode !== 'NOERROR') rcode = r.rcode;
  }
  if (errors.length === RECORD_TYPES.length) throw new Error(errors[0]);
  return { records, ad, rcode, partial: errors.length > 0 };
}

// ---------- SPF / DMARC ----------
export function analyseEmail(txt = [], dmarcTxt = [], mx = []) {
  const spfRaw = txt.map((r) => r.value).find((v) => /^v=spf1\b/i.test(v)) || '';
  const all = /(?:^|\s)([+\-~?]?)all\b/i.exec(spfRaw);
  const spf = {
    present: !!spfRaw,
    raw: spfRaw,
    includes: [...spfRaw.matchAll(/\binclude:(\S+)/gi)].map((m) => m[1]),
    policy: !spfRaw ? '' : !all ? 'without "all"' : { '-': 'strict (-all)', '~': 'soft (~all)', '?': 'neutral (?all)', '+': 'permissive (+all)', '': 'permissive (+all)' }[all[1]],
    risky: !!all && (all[1] === '+' || all[1] === ''),
  };
  const dRaw = dmarcTxt.map((r) => r.value).find((v) => /^v=DMARC1\b/i.test(v)) || '';
  const p = /\bp=(\w+)/i.exec(dRaw);
  const dmarc = {
    present: !!dRaw,
    raw: dRaw,
    policy: p ? p[1].toLowerCase() : '',
    reporting: /\bru[af]=/i.test(dRaw),
  };
  return { spf, dmarc, receivesMail: mx.some((m) => m.value && m.value !== '.'), multipleSpf: txt.filter((r) => /^v=spf1\b/i.test(r.value)).length > 1 };
}

// ---------- IP ----------
function expandV6(ip) {
  let [head, tail] = ip.toLowerCase().split('::');
  const h = head ? head.split(':') : [];
  const t = tail !== undefined && tail ? tail.split(':') : [];
  const fill = tail === undefined ? 0 : 8 - h.length - t.length;
  return [...h, ...Array(Math.max(fill, 0)).fill('0'), ...t].map((x) => x.padStart(4, '0'));
}

/** Reverse zone name (PTR); `suffix`: 'in-addr.arpa' / 'ip6.arpa'. */
export function reverseName(ip) {
  if (ip.includes(':')) return expandV6(ip).join('').split('').reverse().join('.') + '.ip6.arpa';
  return ip.split('.').reverse().join('.') + '.in-addr.arpa';
}

export async function reverseDns(ip, opts) {
  const r = await query(reverseName(ip), 'PTR', opts);
  return r.answers.filter((a) => a.type === 'PTR').map((a) => a.value);
}

/** ASN, prefix and country of an IP through Team Cymru's TXT records (no extra service). */
export async function asnLookup(ip, opts) {
  const zone = ip.includes(':') ? expandV6(ip).join('').split('').reverse().join('.') + '.origin6.asn.cymru.com' : ip.split('.').reverse().join('.') + '.origin.asn.cymru.com';
  const r = await query(zone, 'TXT', opts);
  const line = (r.answers.find((a) => a.type === 'TXT') || {}).value;
  if (!line) return null;
  const [asnPart, prefix, country, registry] = line.split('|').map((x) => x.trim());
  const asn = asnPart.split(/\s+/)[0];
  const out = { asn, prefix, country, registry, name: '' };
  try {
    const n = await query(`AS${asn}.asn.cymru.com`, 'TXT', opts);
    const l = (n.answers.find((a) => a.type === 'TXT') || {}).value;
    if (l) out.name = l.split('|').slice(4).join('|').trim();
  } catch {
    /* the AS name is optional */
  }
  return out;
}

/**
 * Checks which names answer (A/AAAA/CNAME), `concurrency` requests at a time.
 * Returns Map(name -> { alive, ips: [], cname }). `onProgress(done, total)` is called along the way.
 */
export async function resolveMany(names, opts, { concurrency = 6, onProgress, signal } = {}) {
  const out = new Map();
  let i = 0;
  let done = 0;
  const worker = async () => {
    while (i < names.length && !(signal && signal.aborted)) {
      const name = names[i++];
      try {
        const [a, aaaa] = await Promise.all([query(name, 'A', opts), query(name, 'AAAA', opts)]);
        const all = [...a.answers, ...aaaa.answers];
        const ips = all.filter((r) => r.type === 'A' || r.type === 'AAAA').map((r) => r.value);
        const cname = (all.find((r) => r.type === 'CNAME') || {}).value || '';
        out.set(name, { alive: ips.length > 0, ips, cname, rcode: a.rcode });
      } catch (e) {
        out.set(name, { alive: false, ips: [], cname: '', error: true });
      }
      onProgress && onProgress(++done, names.length);
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, names.length) }, worker));
  return out;
}
