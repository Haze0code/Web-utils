// Cookies: classification, attribute audit and export formats. Pure functions (tested under Node).

// Known names -> category. Written for this project from the public names documented by each service.
const KNOWN = [
  [/^_ga($|_)|^_gid$|^_gat|^__utm[abcz]?$|^_gcl_|^_dc_gtm|^AMP_TOKEN$/, 'analytics', 'Google Analytics'],
  [/^_hj/, 'analytics', 'Hotjar'],
  [/^_clck$|^_clsk$|^CLID$|^MUID$|^_uetsid$|^_uetvid$/, 'analytics', 'Microsoft Clarity / Bing'],
  [/^amplitude_id|^AMP_/, 'analytics', 'Amplitude'],
  [/^mp_.*_mixpanel$/, 'analytics', 'Mixpanel'],
  [/^ajs_(user_id|anonymous_id)$/, 'analytics', 'Segment'],
  [/^_pk_(id|ses|ref)/, 'analytics', 'Matomo'],
  [/^_fbp$|^_fbc$|^fr$/, 'ads', 'Meta (Facebook)'],
  [/^IDE$|^test_cookie$|^DSID$|^__gads$|^__gpi$|^NID$|^_gcl_au$/, 'ads', 'Google Ads / DoubleClick'],
  [/^_tt_enable_cookie$|^_ttp$/, 'ads', 'TikTok'],
  [/^li_sugr$|^bcookie$|^lidc$|^UserMatchHistory$|^AnalyticsSyncHistory$/, 'ads', 'LinkedIn'],
  [/^_pin_unauth$|^_pinterest_/, 'ads', 'Pinterest'],
  [/^personalization_id$|^guest_id/, 'ads', 'X (Twitter)'],
  [/^criteo|^cto_/, 'ads', 'Criteo'],
  [/^OptanonConsent$|^OptanonAlertBoxClosed$|^eupubconsent|^euconsent|^CookieConsent$|^cookieyes-consent$|^didomi_token$|^axeptio_|^tarteaucitron$|^cmplz_|^borlabs-cookie$/, 'consent', 'Consent management'],
  [/^PHPSESSID$|^JSESSIONID$|^ASP\.NET_SessionId$|^connect\.sid$|^sessionid$|^session$|^_session_id$|^laravel_session$|^ci_session$|^SESS[0-9a-f]+$|^wordpress_logged_in_|^wordpress_sec_|^__Host-session|^sid$/i, 'session', 'Session'],
  [/csrf|xsrf|^_token$|^__RequestVerificationToken$/i, 'security', 'CSRF protection'],
  [/^__cf_bm$|^cf_clearance$|^__cfruid$|^_cfuvid$/, 'security', 'Cloudflare'],
  [/^AWSALB|^AWSELB/, 'functional', 'AWS load balancing'],
  [/lang|locale|^currency$|^country$|theme|^wp-settings/i, 'functional', 'Preferences'],
  [/cart|basket|panier/i, 'functional', 'Cart'],
  [/^_shopify_|^cart_sig$|^secure_customer_sig$/, 'functional', 'Shopify'],
  [/^__stripe_(mid|sid)$/, 'security', 'Stripe (fraud prevention)'],
  [/^intercom-/, 'functional', 'Intercom'],
  [/^hubspotutk$|^__hs/, 'analytics', 'HubSpot'],
  [/token|auth|jwt|access|refresh|remember/i, 'session', 'Authentication'],
];

export const CATEGORY_LABELS = { session: 'Session and login', security: 'Security', functional: 'Functional', consent: 'Consent', analytics: 'Analytics', ads: 'Advertising', unknown: 'Unknown' };

export function classify(name) {
  for (const [re, cat, vendor] of KNOWN) if (re.test(name)) return { category: cat, vendor };
  return { category: 'unknown', vendor: '' };
}

export const isJwt = (v) => /^eyJ[\w-]+\.eyJ[\w-]+\.[\w-]*$/.test(v || '');
export const cookieSize = (c) => (c.name || '').length + (c.value || '').length;
export const isSession = (c) => c.session || c.expirationDate == null;

/** Approximate registrable domain (last two labels, three for co.uk & co). */
export function siteOf(host) {
  const parts = String(host || '').replace(/^\./, '').split('.');
  if (parts.length <= 2) return parts.join('.');
  const two = parts.slice(-2).join('.');
  return /^(co|com|org|net|gov|ac|gouv)\.[a-z]{2}$/.test(two) ? parts.slice(-3).join('.') : two;
}

export const isThirdParty = (c, pageHost) => siteOf(c.domain) !== siteOf(pageHost);

/** Findings about a cookie: [{ sev, text }]. */
export function auditCookie(c, { pageHttps = true, now = Date.now() } = {}) {
  const out = [];
  const cat = classify(c.name).category;
  const sensitive = cat === 'session' || isJwt(c.value);
  if (!c.secure && pageHttps) out.push({ sev: sensitive ? 'danger' : 'warn', text: 'Without "Secure": can travel over plain HTTP.' });
  if (sensitive && !c.httpOnly) out.push({ sev: 'danger', text: 'Session cookie readable by JavaScript (no "HttpOnly"): exposed if there is an XSS flaw.' });
  const ss = (c.sameSite || 'unspecified').toLowerCase();
  if (ss === 'no_restriction' && !c.secure) out.push({ sev: 'danger', text: '"SameSite=None" without "Secure": refused by recent browsers.' });
  else if (ss === 'no_restriction' && sensitive) out.push({ sev: 'warn', text: 'Session cookie sent on cross-site requests (SameSite=None): CSRF risk.' });
  else if (ss === 'unspecified' && sensitive) out.push({ sev: 'info', text: 'SameSite not set: the browser applies "Lax" by default.' });
  if (!isSession(c)) {
    const days = (c.expirationDate * 1000 - now) / 86400000;
    if (days > 400) out.push({ sev: 'info', text: `Lifetime of ${Math.round(days)} days: Chrome caps it at 400 days.` });
    if (days > 395 && (cat === 'ads' || cat === 'analytics')) out.push({ sev: 'info', text: 'Tracker kept for more than 13 months: beyond the duration recommended by the CNIL (French data protection authority).' });
  }
  if (cookieSize(c) > 4096) out.push({ sev: 'warn', text: 'More than 4 KB: may be ignored by the browser.' });
  if (/^__Host-/.test(c.name) && (!c.secure || c.path !== '/' || !c.hostOnly)) out.push({ sev: 'warn', text: '"__Host-" prefix misused (requires Secure, Path=/ and no Domain).' });
  if (/^__Secure-/.test(c.name) && !c.secure) out.push({ sev: 'warn', text: '"__Secure-" prefix without "Secure".' });
  return out;
}

/** Summary for the whole list. */
export function summarize(cookies, pageHost, opts = {}) {
  const byCat = {};
  let issues = 0, third = 0, bytes = 0;
  for (const c of cookies) {
    const cat = classify(c.name).category;
    byCat[cat] = (byCat[cat] || 0) + 1;
    if (auditCookie(c, opts).some((f) => f.sev !== 'info')) issues++;
    if (isThirdParty(c, pageHost)) third++;
    bytes += cookieSize(c);
  }
  return { total: cookies.length, byCat, issues, third, bytes, session: cookies.filter(isSession).length, httpOnly: cookies.filter((c) => c.httpOnly).length };
}

/** URL used by chrome.cookies.set/remove for a cookie. */
export function cookieUrl(c) {
  const host = String(c.domain || '').replace(/^\./, '');
  return (c.secure ? 'https://' : 'http://') + host + (c.path || '/');
}

/** Details accepted by chrome.cookies.set from a cookie (read or edited). */
export function toSetDetails(c) {
  const d = { url: cookieUrl(c), name: c.name, value: c.value ?? '', path: c.path || '/', secure: !!c.secure, httpOnly: !!c.httpOnly };
  if (!c.hostOnly && c.domain) d.domain = c.domain;
  const ss = (c.sameSite || 'unspecified').toLowerCase();
  if (ss !== 'unspecified') d.sameSite = ss;
  if (!isSession(c)) d.expirationDate = c.expirationDate;
  if (c.storeId) d.storeId = c.storeId;
  if (c.partitionKey) d.partitionKey = c.partitionKey;
  return d;
}

export const toHeader = (cookies) => cookies.map((c) => `${c.name}=${c.value}`).join('; ');

/** Netscape format (cookies.txt), read by curl, wget, yt-dlp… */
export function toNetscape(cookies) {
  const lines = ['# Netscape HTTP Cookie File', '# Exported by Web-utils', ''];
  for (const c of cookies) {
    const domain = (c.httpOnly ? '#HttpOnly_' : '') + (c.hostOnly ? String(c.domain).replace(/^\./, '') : (c.domain.startsWith('.') ? c.domain : '.' + c.domain));
    lines.push([domain, c.hostOnly ? 'FALSE' : 'TRUE', c.path || '/', c.secure ? 'TRUE' : 'FALSE', isSession(c) ? 0 : Math.floor(c.expirationDate), c.name, c.value].join('\t'));
  }
  return lines.join('\n') + '\n';
}

export function parseNetscape(text) {
  const out = [];
  for (let line of String(text).split(/\r?\n/)) {
    let httpOnly = false;
    if (line.startsWith('#HttpOnly_')) (httpOnly = true), (line = line.slice(10));
    if (!line.trim() || line.startsWith('#')) continue;
    const p = line.split('\t');
    if (p.length < 7) continue;
    const exp = Number(p[4]);
    out.push({ domain: p[0], hostOnly: p[1] !== 'TRUE', path: p[2], secure: p[3] === 'TRUE', expirationDate: exp > 0 ? exp : undefined, session: !(exp > 0), name: p[5], value: p.slice(6).join('\t'), httpOnly, sameSite: 'unspecified' });
  }
  return out;
}

const CLEAN = ['name', 'value', 'domain', 'path', 'secure', 'httpOnly', 'sameSite', 'session', 'expirationDate', 'hostOnly'];
export const toJson = (cookies) => JSON.stringify(cookies.map((c) => Object.fromEntries(CLEAN.filter((k) => c[k] !== undefined).map((k) => [k, c[k]]))), null, 2);

/** Import: JSON (Web-utils, EditThisCookie, Cookie-Editor) or Netscape. */
export function parseImport(text) {
  const t = String(text).trim();
  if (!t) return [];
  if (t.startsWith('[') || t.startsWith('{')) {
    let arr = JSON.parse(t);
    if (!Array.isArray(arr)) arr = arr.cookies || [arr];
    return arr.filter((c) => c && c.name != null && c.domain).map((c) => ({
      name: String(c.name), value: String(c.value ?? ''), domain: String(c.domain), path: c.path || '/', secure: !!c.secure, httpOnly: !!c.httpOnly,
      sameSite: normSameSite(c.sameSite), hostOnly: c.hostOnly ?? !String(c.domain).startsWith('.'), session: c.session ?? c.expirationDate == null,
      expirationDate: c.expirationDate ?? (c.expires ? Number(c.expires) : undefined),
    }));
  }
  return parseNetscape(t);
}

function normSameSite(v) {
  const s = String(v || '').toLowerCase();
  if (s === 'none' || s === 'no_restriction') return 'no_restriction';
  if (s === 'lax' || s === 'strict') return s;
  return 'unspecified';
}

export const SAMESITE_LABELS = { no_restriction: 'None', lax: 'Lax', strict: 'Strict', unspecified: 'Not set' };

/** Ready-to-paste curl command. */
export const toCurl = (url, cookies) => `curl '${String(url).replace(/'/g, "'\\''")}' -H 'Cookie: ${toHeader(cookies).replace(/'/g, "'\\''")}'`;
