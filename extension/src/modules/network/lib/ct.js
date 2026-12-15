// Certificats et sous-domaines via les journaux Certificate Transparency (crt.sh).
// Ce sont les certificats émis pour le domaine, pas forcément celui servi à l'instant (illisible depuis une extension).
const MAX_ENTRIES = 5000;

const utc = (s) => (s && !/[zZ]|[+-]\d\d:?\d\d$/.test(s) ? s + 'Z' : s);

export function parseCerts(rows, domain, now = Date.now()) {
  const byId = new Map();
  for (const r of rows.slice(0, MAX_ENTRIES)) {
    if (byId.has(r.id)) continue;
    const names = [...new Set(String(r.name_value || '').split(/\s+/).map((n) => n.toLowerCase().trim()).filter(Boolean))];
    const to = Date.parse(utc(r.not_after));
    byId.set(r.id, { id: r.id, commonName: (r.common_name || '').toLowerCase(), names, issuer: issuerName(r.issuer_name), from: utc(r.not_before), to: utc(r.not_after), expired: to < now, daysLeft: Math.floor((to - now) / 86400000) });
  }
  const certs = [...byId.values()].sort((a, b) => Date.parse(b.from) - Date.parse(a.from));
  const subs = new Set();
  const wildcards = new Set();
  const inScope = (n) => n === domain || n.endsWith('.' + domain);
  for (const c of certs) {
    for (const n of c.names) {
      if (!inScope(n.replace(/^\*\./, ''))) continue;
      if (n.startsWith('*.')) wildcards.add(n);
      else if (n.includes('.') && !/[@\s]/.test(n)) subs.add(n);
    }
  }
  const issuers = new Map();
  for (const c of certs) issuers.set(c.issuer, (issuers.get(c.issuer) || 0) + 1);
  const active = certs.filter((c) => !c.expired);
  return {
    certs,
    active,
    subdomains: [...subs].sort((a, b) => a.split('.').reverse().join('.').localeCompare(b.split('.').reverse().join('.'))),
    wildcards: [...wildcards].sort(),
    issuers: [...issuers].sort((a, b) => b[1] - a[1]),
    firstSeen: certs.length ? certs[certs.length - 1].from : '',
    truncated: rows.length > MAX_ENTRIES,
  };
}

function issuerName(dn) {
  const o = /(?:^|,\s*)O=([^,]+)/.exec(dn || '');
  const cn = /(?:^|,\s*)CN=([^,]+)/.exec(dn || '');
  return (o && o[1].replace(/^"|"$/g, '')) || (cn && cn[1]) || dn || 'Inconnu';
}

async function getJson(url, { fetchImpl, timeoutMs }) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetchImpl(url, { credentials: 'omit', signal: ctrl.signal });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const text = await res.text();
    return text.trim() ? JSON.parse(text) : [];
  } finally {
    clearTimeout(timer);
  }
}

/** crt.sh est parfois lent ou saturé : un nouvel essai, puis une erreur explicite. */
export async function fetchCerts(domain, { fetchImpl = globalThis.fetch, timeoutMs = 25000, now } = {}) {
  const urls = [`https://crt.sh/?q=${encodeURIComponent('%.' + domain)}&output=json`, `https://crt.sh/?q=${encodeURIComponent(domain)}&output=json`];
  let lastError;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const parts = await Promise.all(urls.map((u) => getJson(u, { fetchImpl, timeoutMs })));
      return parseCerts(parts.flat(), domain, now);
    } catch (e) {
      lastError = e;
    }
  }
  const timeout = lastError && /abort/i.test(lastError.name + lastError.message);
  throw new Error('crt.sh ne répond pas' + (timeout ? ' à temps' : ' (' + ((lastError && lastError.message) || 'erreur') + ')') + '. Le service est souvent saturé ; réessaie dans un moment (les domaines très grands peuvent dépasser le délai).');
}
