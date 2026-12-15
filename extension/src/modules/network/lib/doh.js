// Résolution DNS via DNS-over-HTTPS (JSON). Un navigateur ne peut pas envoyer de requêtes DNS brutes :
// on interroge un résolveur public. Cloudflare d'abord, Google en secours.
const ENDPOINTS = [
  { id: 'cloudflare', url: 'https://cloudflare-dns.com/dns-query' },
  { id: 'google', url: 'https://dns.google/resolve' },
];
export const RRTYPE = { 1: 'A', 2: 'NS', 5: 'CNAME', 6: 'SOA', 12: 'PTR', 15: 'MX', 16: 'TXT', 28: 'AAAA', 257: 'CAA' };
export const RCODE = { 0: 'NOERROR', 1: 'FORMERR', 2: 'SERVFAIL', 3: 'NXDOMAIN', 4: 'NOTIMP', 5: 'REFUSED' };

const dot = (s) => String(s || '').replace(/\.$/, '');

function hexToBytes(hex) {
  const out = [];
  for (let i = 0; i + 1 < hex.length; i += 2) out.push(parseInt(hex.slice(i, i + 2), 16));
  return out;
}

/** Enregistrement CAA : texte « 0 issue "ca.example" » ou format générique « \# 22 00 05 … ». */
function parseCaa(data) {
  const g = /^\\#\s+\d+\s+([0-9a-f\s]+)$/i.exec(data);
  if (g) {
    const b = hexToBytes(g[1].replace(/\s+/g, ''));
    const tagLen = b[1];
    const str = (a) => String.fromCharCode(...a);
    return { flags: b[0], tag: str(b.slice(2, 2 + tagLen)), value: str(b.slice(2 + tagLen)) };
  }
  const m = /^(\d+)\s+(\w+)\s+"?(.*?)"?$/.exec(data);
  return m ? { flags: +m[1], tag: m[2], value: m[3] } : { flags: 0, tag: '', value: data };
}

/** Valeur lisible et champs structurés d'une réponse brute. */
export function normalizeAnswer(a) {
  const type = RRTYPE[a.type] || String(a.type);
  const data = String(a.data ?? '');
  const base = { name: dot(a.name), type, ttl: a.TTL ?? null, raw: data };
  switch (type) {
    case 'MX': {
      const m = /^(\d+)\s+(\S+)$/.exec(data);
      return { ...base, priority: m ? +m[1] : null, value: m ? dot(m[2]) : data };
    }
    case 'TXT':
      return { ...base, value: [...data.matchAll(/"((?:[^"\\]|\\.)*)"/g)].map((x) => x[1].replace(/\\(.)/g, '$1')).join('') || data };
    case 'SOA': {
      const p = data.split(/\s+/);
      return { ...base, value: `${dot(p[0])} ${dot(p[1])}`, soa: { primary: dot(p[0]), admin: dot(p[1]), serial: +p[2], refresh: +p[3], retry: +p[4], expire: +p[5], minimum: +p[6] } };
    }
    case 'CAA': {
      const c = parseCaa(data);
      return { ...base, value: `${c.tag} ${c.value}`, caa: c };
    }
    case 'NS':
    case 'CNAME':
    case 'PTR':
      return { ...base, value: dot(data) };
    default:
      return { ...base, value: data };
  }
}

/**
 * Interroge un enregistrement. Renvoie { rcode, ad, answers, via }.
 * NXDOMAIN n'est pas une erreur ; une erreur réseau fait passer au résolveur suivant, puis lève.
 */
export async function query(name, type, { fetchImpl = globalThis.fetch, timeoutMs = 6000 } = {}) {
  let lastError;
  for (const ep of ENDPOINTS) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const url = `${ep.url}?name=${encodeURIComponent(name)}&type=${encodeURIComponent(type)}`;
      const res = await fetchImpl(url, { headers: { accept: 'application/dns-json' }, credentials: 'omit', cache: 'no-store', signal: ctrl.signal });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const j = await res.json();
      return { rcode: RCODE[j.Status] || String(j.Status), ad: !!j.AD, answers: (j.Answer || []).map(normalizeAnswer), via: ep.id };
    } catch (e) {
      lastError = e;
    } finally {
      clearTimeout(timer);
    }
  }
  throw new Error('Résolveurs DNS injoignables (' + ((lastError && lastError.message) || 'erreur réseau') + ').');
}
