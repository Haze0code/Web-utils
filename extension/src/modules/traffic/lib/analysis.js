// Analyse d'une liste de requêtes : filtres, domaines (1re partie / tiers), endpoints d'API.
import { typeGroup, statusClass, getHeader } from './format.js';

const SECOND_LEVEL = new Set(['co', 'com', 'org', 'net', 'gov', 'edu', 'ac', 'or', 'ne']);

/** Domaine enregistrable approximatif (sans liste des suffixes publics) : « cdn.exemple.co.uk » -> « exemple.co.uk ». */
export function registrableDomain(host) {
  if (!host || /^[\d.]+$/.test(host) || host.includes(':')) return host || '';
  const parts = host.toLowerCase().split('.');
  if (parts.length <= 2) return host.toLowerCase();
  const tld = parts[parts.length - 1];
  const sld = parts[parts.length - 2];
  return parts.slice(tld.length === 2 && SECOND_LEVEL.has(sld) ? -3 : -2).join('.');
}

export function hostOf(url) {
  try {
    return new URL(url).hostname;
  } catch {
    return '';
  }
}

/** Vrai si la requête vise un autre domaine que celui de la page affichée dans l'onglet. */
export function isThirdParty(rec) {
  const top = registrableDomain(hostOf(rec.topUrl));
  const dom = registrableDomain(rec.domain);
  return !!top && !!dom && top !== dom;
}

export function summary(recs) {
  let bytes = 0;
  let errors = 0;
  let third = 0;
  for (const r of recs) {
    bytes += r.encodedLength || 0;
    if (r.failureText || (r.status != null && r.status >= 400)) errors++;
    if (isThirdParty(r)) third++;
  }
  return { count: recs.length, bytes, errors, third, domains: new Set(recs.map((r) => r.domain)).size };
}

export function domainStats(recs) {
  const map = new Map();
  for (const r of recs) {
    let d = map.get(r.domain);
    if (!d) map.set(r.domain, (d = { domain: r.domain || '(inconnu)', key: r.domain, count: 0, bytes: 0, errors: 0, third: isThirdParty(r), types: new Set() }));
    d.count++;
    d.bytes += r.encodedLength || 0;
    if (r.failureText || (r.status != null && r.status >= 400)) d.errors++;
    d.types.add(typeGroup(r));
  }
  return [...map.values()].sort((a, b) => b.count - a.count);
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Remplace les segments variables d'un chemin : /users/42/orders/9f1c… -> /users/{id}/orders/{hash}. */
export function normalizePath(pathname) {
  return (
    pathname
      .split('/')
      .map((seg) => {
        if (!seg) return seg;
        if (/^\d+$/.test(seg)) return '{id}';
        if (UUID.test(seg)) return '{uuid}';
        if (/^[0-9a-f]{16,}$/i.test(seg)) return '{hash}';
        if (seg.length >= 20 && /\d/.test(seg) && /[a-z]/i.test(seg) && /^[\w-]+=*$/.test(seg)) return '{token}';
        return seg;
      })
      .join('/') || '/'
  );
}

export function endpointKey(rec) {
  try {
    const u = new URL(rec.url);
    return `${rec.method} ${u.host}${normalizePath(u.pathname)}`;
  } catch {
    return `${rec.method} ${rec.url}`;
  }
}

/** Vrai pour les appels qui ressemblent à une API (Fetch/XHR, ou réponse JSON). */
export function isApiCall(rec) {
  if (rec.resourceType === 'Fetch' || rec.resourceType === 'XHR') return true;
  return /json|graphql/i.test(rec.mimeType || '') && rec.resourceType !== 'Document';
}

export function endpointStats(recs) {
  const map = new Map();
  for (const r of recs) {
    if (!isApiCall(r)) continue;
    const key = endpointKey(r);
    let e = map.get(key);
    if (!e) map.set(key, (e = { key, method: r.method, count: 0, statuses: new Map(), totalMs: 0, timed: 0, bytes: 0, sample: r, hasBody: false }));
    e.count++;
    const s = r.failureText ? 'échec' : String(r.status ?? '…');
    e.statuses.set(s, (e.statuses.get(s) || 0) + 1);
    if (r.durationMs != null) (e.totalMs += r.durationMs), e.timed++;
    e.bytes += r.encodedLength || 0;
    if (r.hasRequestBody) e.hasBody = true;
  }
  return [...map.values()]
    .map((e) => ({ ...e, avgMs: e.timed ? Math.round(e.totalMs / e.timed) : null, statuses: [...e.statuses].sort((a, b) => b[1] - a[1]) }))
    .sort((a, b) => b.count - a.count);
}

/** Filtres de la liste. f : { text, type, status, domain, endpoint, party } */
export function applyFilters(recs, f = {}) {
  const text = (f.text || '').trim().toLowerCase();
  return recs.filter((r) => {
    if (f.type && f.type !== 'all' && typeGroup(r) !== f.type) return false;
    if (f.status && f.status !== 'all' && statusClass(r) !== f.status) return false;
    if (f.domain && r.domain !== f.domain) return false;
    if (f.endpoint && endpointKey(r) !== f.endpoint) return false;
    if (f.party === 'third' && !isThirdParty(r)) return false;
    if (f.party === 'first' && isThirdParty(r)) return false;
    if (text && !(r.url.toLowerCase().includes(text) || r.method.toLowerCase() === text || String(r.status) === text || getHeader(r.responseHeaders, 'content-type').toLowerCase().includes(text))) return false;
    return true;
  });
}
