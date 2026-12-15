// Extraction from a parsed HTML page (Document): identity, JSON-LD, contacts, social networks, useful links, metadata.
import { registrableDomain } from '../../traffic/lib/analysis.js';

const BLOCKS = 'br,p,div,li,h1,h2,h3,h4,h5,h6,tr,td,th,section,article,footer,header,address,dt,dd,blockquote';

/** Page text with line breaks between blocks; scripts and styles excluded. Modifies the given document (a copy is advised). */
export function textOf(doc) {
  const body = doc.body;
  if (!body) return '';
  body.querySelectorAll('script,style,noscript,template').forEach((e) => e.remove());
  body.querySelectorAll(BLOCKS).forEach((e) => (e.tagName === 'BR' ? e.after('\n') : e.append('\n')));
  return (body.textContent || '').replace(/[ \t ]+/g, ' ').replace(/ ?\n ?/g, '\n').replace(/\n{3,}/g, '\n\n');
}

// ---------- Emails and phone numbers ----------
const EMAIL = /[A-Z0-9._%+-]+@[A-Z0-9-]+(?:\.[A-Z0-9-]+)*\.[A-Z]{2,}/gi;
const FILE_EXT = /\.(?:png|jpe?g|gif|webp|svg|css|js|woff2?|ico)$/i;

export function findEmails(text, hrefs = []) {
  const found = new Map();
  const push = (e, via) => {
    const k = e.toLowerCase().replace(/[.,;:]+$/, '');
    if (FILE_EXT.test(k) || /@\d+x\./.test(k) || /^(?:example|user|name|email|your|votre)@|@(?:example|domain|sentry|wixpress)\./.test(k)) return;
    if (!found.has(k)) found.set(k, via);
  };
  for (const h of hrefs) {
    const m = /^mailto:([^?]+)/i.exec(h);
    if (m) decodeURIComponent(m[1]).split(',').forEach((e) => push(e.trim(), 'mailto link'));
  }
  for (const m of text.matchAll(EMAIL)) push(m[0], 'text');
  return [...found].map(([email, via]) => ({ email, via }));
}

const PHONE_FR = /(?:(?:\+|00)33[\s.()-]*(?:\(0\)[\s.-]*)?|0)[1-9](?:[\s.-]?\d{2}){4}\b/g;
const PHONE_INTL = /\+\d{1,3}[\s.-]?\(?\d{1,4}\)?(?:[\s.-]?\d{2,4}){2,4}\b/g;

export function findPhones(text, hrefs = []) {
  const found = new Map();
  const push = (raw, via) => {
    const d = raw.replace(/[^\d+]/g, '').replace(/^00/, '+');
    const n = d.replace(/\D/g, '');
    if (n.length < 9 || n.length > 15) return;
    const key = d.startsWith('+33') ? '0' + d.slice(3).replace(/^0/, '') : d.replace(/^\+330/, '0');
    if (!found.has(key)) found.set(key, { phone: raw.replace(/\s+/g, ' ').trim(), via });
  };
  for (const m of text.matchAll(PHONE_FR)) push(m[0], 'text');
  for (const m of text.matchAll(PHONE_INTL)) push(m[0], 'text');
  for (const h of hrefs) {
    const m = /^tel:(.+)$/i.exec(h);
    if (m) push(decodeURIComponent(m[1]), 'tel link');
  }
  return [...found.values()];
}

// ---------- Social networks ----------
const SOCIAL_HOSTS = [
  ['linkedin.com', 'LinkedIn', /^\/(?:company|school|showcase)\//],
  ['twitter.com', 'X (Twitter)', /^\/(?!intent|share|home|i\/)[\w]{1,15}\/?$/],
  ['x.com', 'X (Twitter)', /^\/(?!intent|share|home|i\/)[\w]{1,15}\/?$/],
  ['facebook.com', 'Facebook', /^\/(?!sharer|share|dialog|tr\b|plugins)[^/]+/],
  ['instagram.com', 'Instagram', /^\/(?!p\/|explore|accounts)[\w.]+\/?$/],
  ['youtube.com', 'YouTube', /^\/(?:@|c\/|channel\/|user\/)/],
  ['tiktok.com', 'TikTok', /^\/@/],
  ['github.com', 'GitHub', /^\/[\w-]+\/?$/],
  ['pinterest.com', 'Pinterest', /^\/[\w-]+\/?$/],
  ['threads.net', 'Threads', /^\/@/],
  ['medium.com', 'Medium', /^\/@?[\w-]+\/?$/],
];

export function classifySocial(url) {
  let u;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  const host = u.hostname.replace(/^(?:www|m|fr|mobile)\./, '');
  const hit = SOCIAL_HOSTS.find(([h]) => host === h);
  return hit && hit[2].test(u.pathname) ? { network: hit[1], url: u.origin + u.pathname.replace(/\/$/, '') } : null;
}

export function findSocials(urls) {
  const seen = new Map();
  for (const url of urls) {
    const s = classifySocial(url);
    if (s && !seen.has(s.url.toLowerCase())) seen.set(s.url.toLowerCase(), s);
  }
  return [...seen.values()];
}

// ---------- Useful links (legal pages, contact…) ----------
const KINDS = [
  ['legal', /mentions?[\s-]?l[ée]gales?|legal[\s-]?(?:notice|information)|impressum|informations?[\s-]l[ée]gales?/i],
  ['privacy', /confidentialit[ée]|privacy|donn[ée]es[\s-]personnelles|rgpd|gdpr|protection[\s-]des[\s-]donn[ée]es/i],
  ['terms', /\bcgv\b|\bcgu\b|conditions[\s-]g[ée]n[ée]rales|terms(?:[\s-]of[\s-](?:use|service|sale))?\b|conditions[\s-]d.utilisation/i],
  ['cookies', /\bcookies?\b/i],
  ['contact', /contact|nous[\s-]joindre|nous[\s-]contacter/i],
  ['about', /[àa][\s-]propos|about|qui[\s-]sommes|notre[\s-]histoire|l.[ée]quipe|\bteam\b|notre[\s-]soci[ée]t[ée]/i],
  ['careers', /recrutement|carri[èe]res?|careers?|\bjobs?\b|emploi|rejoignez/i],
];

/** Site links for each kind of page: { legal: [{url,text}], … } (same registrable domain only). */
export function findPageLinks(doc, baseUrl) {
  const base = new URL(baseUrl);
  const own = registrableDomain(base.hostname);
  const out = Object.fromEntries(KINDS.map(([k]) => [k, []]));
  const seen = new Set();
  for (const a of doc.querySelectorAll('a[href]')) {
    let u;
    try {
      u = new URL(a.getAttribute('href'), base);
    } catch {
      continue;
    }
    if (!/^https?:$/.test(u.protocol) || registrableDomain(u.hostname) !== own || /\.(?:pdf|zip|png|jpe?g|docx?)$/i.test(u.pathname)) continue;
    u.hash = '';
    const key = u.href;
    if (seen.has(key)) continue;
    const text = (a.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 80);
    const hay = text + ' ' + decodeURIComponent(u.pathname);
    for (const [kind, re] of KINDS) {
      if (re.test(hay)) {
        out[kind].push({ url: u.href, text });
        seen.add(key);
        break;
      }
    }
  }
  return out;
}

// ---------- JSON-LD and metadata ----------
const ORG_TYPES = /^(?:Organization|Corporation|NGO|LocalBusiness|Store|Restaurant|Hotel|ProfessionalService|OnlineBusiness|OnlineStore|[A-Za-z]*(?:Business|Shop|Clinic|Agency))$/;

function flattenLd(node, out = []) {
  if (Array.isArray(node)) node.forEach((n) => flattenLd(n, out));
  else if (node && typeof node === 'object') {
    out.push(node);
    if (node['@graph']) flattenLd(node['@graph'], out);
  }
  return out;
}

const asText = (v) => (typeof v === 'string' ? v : v && typeof v === 'object' ? v.name || v.url || v['@id'] || '' : '');
const asList = (v) => (v == null ? [] : Array.isArray(v) ? v : [v]);

function formatAddress(a) {
  if (!a) return '';
  if (typeof a === 'string') return a;
  return [a.streetAddress, [a.postalCode, a.addressLocality].filter(Boolean).join(' '), asText(a.addressCountry)].filter(Boolean).join(', ');
}

export function findOrganization(doc) {
  const nodes = [];
  doc.querySelectorAll('script[type="application/ld+json"]').forEach((s) => {
    try {
      flattenLd(JSON.parse(s.textContent), nodes);
    } catch {
      /* invalid JSON-LD: ignored */
    }
  });
  const org = nodes.find((n) => asList(n['@type']).some((t) => ORG_TYPES.test(String(t))));
  if (!org) return null;
  const contact = asList(org.contactPoint).map((c) => ({ type: c.contactType || '', phone: c.telephone || '', email: c.email || '' }));
  return {
    name: asText(org.name),
    legalName: asText(org.legalName),
    url: asText(org.url),
    logo: asText(org.logo),
    description: asText(org.description),
    phone: asText(org.telephone) || (contact.find((c) => c.phone) || {}).phone || '',
    email: asText(org.email) || (contact.find((c) => c.email) || {}).email || '',
    address: formatAddress(asList(org.address)[0]),
    founded: asText(org.foundingDate),
    vatId: asText(org.vatID),
    taxId: asText(org.taxID),
    sameAs: asList(org.sameAs).filter((x) => typeof x === 'string'),
  };
}

export function pageMeta(doc, url) {
  const meta = (n) => {
    const e = doc.querySelector(`meta[name="${n}"], meta[property="${n}"]`);
    return e ? (e.getAttribute('content') || '').trim() : '';
  };
  const canonical = doc.querySelector('link[rel="canonical"]');
  return {
    title: (doc.title || '').trim(),
    description: meta('description') || meta('og:description'),
    siteName: meta('og:site_name') || meta('application-name'),
    lang: (doc.documentElement.getAttribute('lang') || '').trim(),
    canonical: canonical ? canonical.getAttribute('href') : '',
    h1: doc.querySelectorAll('h1').length,
    viewport: !!meta('viewport'),
    hreflang: doc.querySelectorAll('link[rel="alternate"][hreflang]').length,
    https: /^https:/i.test(url),
  };
}

/** Everything that can be drawn from a page. `doc` is a disposable copy (textOf modifies it). */
export function extractFromDoc(doc, url) {
  const hrefs = [...doc.querySelectorAll('a[href]')].map((a) => a.getAttribute('href') || '');
  const abs = hrefs.map((h) => { try { return new URL(h, url).href; } catch { return ''; } });
  const org = findOrganization(doc);
  const meta = pageMeta(doc, url);
  const links = findPageLinks(doc, url);
  const addresses = [...doc.querySelectorAll('address, [itemprop="address"]')].map((e) => (e.textContent || '').replace(/\s+/g, ' ').trim()).filter((t) => t.length > 8 && t.length < 200);
  const text = textOf(doc);
  return {
    meta,
    org,
    links,
    text,
    emails: findEmails(text, hrefs),
    phones: findPhones(text, hrefs),
    socials: findSocials([...abs, ...((org && org.sameAs) || [])]),
    addresses: dedupeAddresses([...(org && org.address ? [org.address] : []), ...addresses]),
  };
}

/** Removes addresses already contained in another (same text, with or without the country). */
export function dedupeAddresses(list) {
  const norm = (a) => a.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
  const items = [...new Set(list)].map((a) => ({ a, n: norm(a) }));
  return items.filter((x, i) => !items.some((y, j) => j !== i && (y.n.includes(x.n) && (y.n.length > x.n.length || j < i)))).map((x) => x.a);
}
