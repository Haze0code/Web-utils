// Security: headers, CSP, page content, exposed secrets and vulnerable libraries. Pure functions.

const hv = (headers, name) => {
  const k = Object.keys(headers || {}).find((x) => x.toLowerCase() === name);
  return k ? String(headers[k]) : null;
};

/** Parses the directives of a CSP. */
export function parseCsp(text) {
  const out = {};
  for (const part of String(text || '').split(';')) {
    const [name, ...vals] = part.trim().split(/\s+/);
    if (name && !out[name.toLowerCase()]) out[name.toLowerCase()] = vals;
  }
  return out;
}

export function evaluateCsp(text) {
  const f = [];
  const d = parseCsp(text);
  const script = d['script-src'] || d['default-src'];
  if (!script) f.push({ sev: 'warn', title: 'CSP without "script-src" or "default-src"', detail: 'Scripts are not restricted.' });
  else {
    const hasNonce = script.some((s) => /^'(nonce|sha(256|384|512))-/.test(s));
    const strict = script.includes("'strict-dynamic'");
    if (script.includes("'unsafe-inline'") && !hasNonce) f.push({ sev: 'warn', title: "\"'unsafe-inline'\" in script-src", detail: 'Scripts injected into the page will run: the CSP no longer protects against XSS.', fix: 'Use nonces or hashes.' });
    if (script.includes("'unsafe-eval'")) f.push({ sev: 'warn', title: "\"'unsafe-eval'\" in script-src", detail: 'eval() and new Function() are still allowed.' });
    if (!strict && script.some((s) => s === '*' || s === 'https:' || s === 'http:' || s === 'data:')) f.push({ sev: 'warn', title: 'Script source too broad', detail: 'script-src allows ' + script.filter((s) => ['*', 'https:', 'http:', 'data:'].includes(s)).join(', ') + '.' });
  }
  if (!d['object-src'] && !(d['default-src'] || []).includes("'none'")) f.push({ sev: 'info', title: 'No "object-src \'none\'"', detail: 'Plugins (object, embed) are not blocked.' });
  if (!d['base-uri']) f.push({ sev: 'info', title: 'No "base-uri"', detail: 'An injected <base> tag could hijack relative URLs.' });
  if (!d['frame-ancestors']) f.push({ sev: 'info', title: 'No "frame-ancestors"', detail: 'Protection against framing relies on X-Frame-Options.' });
  return f;
}

/** Findings about the main response headers. */
export function analyzeHeaders(headers, https = true) {
  const f = [];
  const csp = hv(headers, 'content-security-policy');
  const hsts = hv(headers, 'strict-transport-security');
  if (!https) f.push({ sev: 'danger', title: 'Site served over HTTP', detail: 'Everything travels in clear: passwords, cookies, content.', fix: 'Switch to HTTPS and redirect HTTP to HTTPS.' });
  if (https) {
    if (!hsts) f.push({ sev: 'warn', title: 'No HSTS', detail: 'The first visit can be intercepted and downgraded to HTTP.', fix: 'Strict-Transport-Security: max-age=31536000; includeSubDomains' });
    else {
      const age = Number((/max-age=(\d+)/i.exec(hsts) || [])[1] || 0);
      if (age < 15552000) f.push({ sev: 'info', title: 'Short HSTS', detail: `max-age of ${Math.round(age / 86400)} days (at least 6 months recommended).` });
      else f.push({ sev: 'ok', title: 'HSTS on', detail: hsts });
    }
  }
  if (!csp) f.push({ sev: 'warn', title: 'No Content-Security-Policy', detail: 'Nothing stops injected scripts (XSS) from running.', fix: "Start with Content-Security-Policy-Report-Only and script-src 'self'." });
  else f.push(...evaluateCsp(csp));
  const xfo = hv(headers, 'x-frame-options');
  if (!xfo && !(csp && /frame-ancestors/i.test(csp))) f.push({ sev: 'warn', title: 'Framing not blocked', detail: 'The page can be shown in another site\'s iframe (clickjacking).', fix: "X-Frame-Options: DENY or CSP frame-ancestors 'self'" });
  if (!/nosniff/i.test(hv(headers, 'x-content-type-options') || '')) f.push({ sev: 'info', title: 'No "X-Content-Type-Options: nosniff"' });
  if (!hv(headers, 'referrer-policy')) f.push({ sev: 'info', title: 'No Referrer-Policy', detail: 'The browser applies strict-origin-when-cross-origin by default.' });
  if (!hv(headers, 'permissions-policy')) f.push({ sev: 'info', title: 'No Permissions-Policy', detail: 'Camera, microphone, geolocation… are not explicitly restricted.' });
  const server = hv(headers, 'server');
  if (server && /\d/.test(server)) f.push({ sev: 'info', title: 'Server version exposed', detail: 'Server: ' + server });
  const xp = hv(headers, 'x-powered-by');
  if (xp) f.push({ sev: 'info', title: 'Technology exposed', detail: 'X-Powered-By: ' + xp });
  const acao = hv(headers, 'access-control-allow-origin');
  if (acao === '*' && /true/i.test(hv(headers, 'access-control-allow-credentials') || '')) f.push({ sev: 'danger', title: 'CORS: "*" with credentials', detail: 'Invalid and dangerous configuration.' });
  else if (acao === '*') f.push({ sev: 'info', title: 'CORS open to everyone ("*")', detail: 'Harmless for a public page, to check for an API.' });
  return f;
}

/** Findings about the page content (collected by collectSecurity). */
export function analyzePage(p) {
  const f = [];
  // Location: page element (sel) and/or address (url).
  const at = (x, label) => ({ sel: x.sel || '', url: x.url || x.src || x.action || x.href || '', label: label || '' });
  if (p.https) {
    const mixed = p.mixed || [];
    const active = mixed.filter((m) => /script|iframe|link|fetch|xmlhttprequest/.test(m.type));
    if (active.length) f.push({ sev: 'danger', title: `${active.length} active resource(s) over HTTP`, detail: 'Scripts, styles or frames loaded without encryption: they can be altered on the way.', fix: 'Load these resources over HTTPS.', where: active.map((m) => at(m)) });
    const passive = mixed.filter((m) => !active.includes(m));
    if (passive.length) f.push({ sev: 'warn', title: `${passive.length} passive resource(s) over HTTP (images, media)`, where: passive.map((m) => at(m)) });
  }
  // One finding per problem (not one per form), with each form as a location.
  const forms = p.forms || [];
  const plain = forms.filter((x) => /^http:/i.test(x.action));
  const pwPlain = plain.filter((x) => x.password);
  if (pwPlain.length) f.push({ sev: 'danger', title: `${pwPlain.length} password form(s) sent over HTTP`, fix: 'Serve the page and the submit address over HTTPS.', where: pwPlain.map((x) => at(x, 'Form to ' + x.action)) });
  if (p.https && plain.length > pwPlain.length) f.push({ sev: 'danger', title: `${plain.length - pwPlain.length} form(s) on an HTTPS page sent over HTTP`, where: plain.filter((x) => !x.password).map((x) => at(x, 'Form to ' + x.action)) });
  const pwGet = forms.filter((x) => x.password && x.method === 'get');
  if (pwGet.length) f.push({ sev: 'warn', title: 'Password sent with GET', detail: 'It will show up in the URL, the history and the server logs.', where: pwGet.map((x) => at(x, 'Login form')) });
  const acOff = forms.filter((x) => x.password && x.autocompleteOff);
  if (acOff.length) f.push({ sev: 'info', title: 'Autocomplete disabled on a password', detail: 'Gets in the way of password managers with no security gain.', where: acOff.map((x) => at(x, 'Form')) });
  const noSri = (p.scripts || []).filter((s) => s.external && s.crossSite && !s.integrity);
  if (noSri.length) f.push({ sev: 'info', title: `${noSri.length} third-party script(s) without SRI`, fix: 'Add integrity="sha384-…" and crossorigin="anonymous" to pinned CDN scripts.', where: noSri.map((s) => at(s)), goto: { id: 'jscode', label: 'Analyze these scripts in JS code' } });
  const blank = p.blankLinks || 0;
  if (blank) f.push({ sev: 'info', title: `${blank} target="_blank" link(s) without rel="noopener"`, detail: 'Recent browsers apply it automatically; older ones allow tabnabbing.', where: (p.blankSels || []).map((x) => ({ sel: x.sel, url: x.href })) });
  const iframes = (p.iframes || []).filter((i) => i.crossSite && !i.sandbox);
  if (iframes.length) f.push({ sev: 'info', title: `${iframes.length} third-party iframe(s) without sandbox`, where: iframes.map((i) => at(i)) });
  if (p.inlineHandlers) f.push({ sev: 'info', title: `${p.inlineHandlers} inline event handler(s) (onclick=…)`, detail: 'They prevent a strict CSP.', where: (p.handlers || []).map((x) => ({ sel: x.sel, label: x.attr, code: x.code })) });
  return f;
}

// Secret patterns, from the most precise to the most general. Three levels:
//   danger: real server secret (grants access: AWS, Stripe sk_, GitHub, private key…) -> to revoke;
//   warn  : probably sensitive, to check;
//   info  : public key, made to be in the browser (Google AIza, Stripe pk_, Supabase anon…).
const SECRETS = [
  [/AKIA[0-9A-Z]{16}/g, 'AWS access key', 'danger', 'Gives access to the AWS account.'],
  [/sk_live_[0-9a-zA-Z]{20,}/g, 'Stripe secret key (live)', 'danger', 'Allows charging and refunding.'],
  [/rk_live_[0-9a-zA-Z]{20,}/g, 'Stripe restricted key (live)', 'danger', 'Stripe server key.'],
  [/sk_test_[0-9a-zA-Z]{20,}/g, 'Stripe secret key (test)', 'warn', 'Test mode only, but should not be public.'],
  [/gh[pousr]_[0-9A-Za-z]{36,}/g, 'GitHub token', 'danger', 'Access to the account\'s repositories.'],
  [/github_pat_[0-9A-Za-z_]{40,}/g, 'GitHub token (fine-grained)', 'danger', 'Access to the account\'s repositories.'],
  [/xox[baprs]-[0-9A-Za-z-]{10,}/g, 'Slack token', 'danger', 'Access to the Slack workspace.'],
  [/https:\/\/hooks\.slack\.com\/services\/[A-Z0-9/]+/gi, 'Slack webhook', 'warn', 'Allows posting to a channel.'],
  [/https:\/\/discord(?:app)?\.com\/api\/webhooks\/\d+\/[\w-]+/gi, 'Discord webhook', 'warn', 'Allows posting to a channel.'],
  [/-----BEGIN (?:RSA |EC |OPENSSH |DSA |ENCRYPTED )?PRIVATE KEY-----/g, 'Private key', 'danger', 'Private key (certificate, SSH, signature).'],
  [/sk-ant-[A-Za-z0-9_-]{32,}/g, 'Anthropic API key', 'danger', 'Billed to its owner.'],
  [/sk-(?:proj-|svcacct-)?[A-Za-z0-9_-]{32,}/g, 'OpenAI API key', 'danger', 'Billed to its owner.'],
  [/SG\.[\w-]{22}\.[\w-]{43}/g, 'SendGrid key', 'danger', 'Allows sending email on behalf of the site.'],
  [/key-[0-9a-f]{32}/g, 'Mailgun key', 'warn', 'Allows sending email.'],
  [/(?:mongodb(?:\+srv)?|postgres(?:ql)?|mysql|redis|amqp):\/\/[^\s'"<>:]+:[^\s'"<>@]+@[^\s'"<>]+/g, 'Database connection string', 'danger', 'Contains a username and a password.'],
  [/AIza[0-9A-Za-z_-]{35}/g, 'Google API key (public)', 'info', 'Normal in the browser (Maps, YouTube, Firebase…): it only needs to be restricted by site and by API in the Google console.'],
  [/pk_(?:live|test)_[0-9a-zA-Z]{20,}/g, 'Stripe publishable key', 'info', 'Made for the browser.'],
  [/pk\.eyJ[\w-]{20,}\.[\w-]{10,}/g, 'Mapbox public token', 'info', 'Made for the browser; restrict it by address.'],
  [/https:\/\/[0-9a-f]{32}@[\w.-]*sentry\.io\/\d+/g, 'Sentry DSN', 'info', 'Public identifier for error reporting.'],
  [/eyJ[\w-]{10,}\.eyJ[\w-]{10,}\.[\w-]{10,}/g, 'JWT', 'jwt', ''],
];
// Generic assignments `name = "value"`: only names of real secrets count.
const GENERIC = /["']?([\w.-]*(?:password|passwd|pwd|secret|client_secret|private_key|privatekey|api_?key|apikey|access_?token|auth_?token)[\w.-]*)["']?\s*[:=]\s*["']([^"'\s]{8,})["']/gi;
const PLACEHOLDER = /x{5,}|0{8,}|\*{4,}|your|votre|example|exemple|placeholder|dummy|changeme|change_me|test1234|<[^>]+>|\$\{|\{\{|process\.env|undefined|null|true|false/i;
const WORD_ONLY = /^[a-z]+$/i; // "motdepasse", "secret": a single word is not a real value

export const maskSecret = (s) => (s.length <= 10 ? s.slice(0, 2) + '…' : s.slice(0, 6) + '…' + s.slice(-4));

/** Classifies a JWT found in the code from its content (without checking the signature). */
export function classifyJwt(token) {
  let p = null;
  try { p = JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))); } catch { return { sev: 'warn', label: 'JWT in the code', why: 'Unreadable token: check what it allows.' }; }
  const role = String(p.role || (p.app_metadata && p.app_metadata.role) || '').toLowerCase();
  if (role === 'service_role') return { sev: 'danger', label: 'Supabase "service_role" key', why: 'Bypasses every database access rule: must never be in the browser.' };
  if (role === 'anon' || /supabase/.test(String(p.iss || ''))) return { sev: 'info', label: 'Supabase public key (anon)', why: 'Made for the browser; security relies on the database\'s RLS rules.' };
  if (p.exp && p.exp * 1000 < Date.now()) return { sev: 'info', label: 'Expired JWT in the code', why: 'Expired on ' + new Date(p.exp * 1000).toLocaleDateString('en-GB') + ': harmless, unless it can be reused.' };
  if (p.sub || p.email || p.user_id) return { sev: 'warn', label: 'User token in the code', why: 'Seems tied to a person (sub, email): it should not be hard-coded.' };
  return { sev: 'info', label: 'JWT in the code', why: 'No identity or sensitive role: probably a public token.' };
}

/** Line (starting at 1) and masked excerpt around a position. */
function locate(text, index, value) {
  const line = text.slice(0, index).split('\n').length;
  const start = text.lastIndexOf('\n', index) + 1;
  const end = text.indexOf('\n', index);
  let snippet = text.slice(Math.max(start, index - 60), Math.min(end < 0 ? text.length : end, index + value.length + 60));
  snippet = snippet.split(value).join(maskSecret(value)).replace(/[A-Za-z0-9_\-+\/=]{16,}/g, maskSecret).replace(/\s+/g, ' ').trim();
  snippet = snippet.replace(/([\w.-]*(?:key|token|secret|pass|pwd|auth)[\w.-]*["']?\s*[:=]\s*["'])([^"'…]{4,})(["'])/gi, (_, a, v, b) => a + maskSecret(v) + b);
  return { line, snippet };
}

/** Looks for secrets in a text. Returns the masked matches (never the full value), with the line. */
export function scanSecrets(text, source, { sel = '' } = {}) {
  const out = [];
  const seen = new Set();
  const push = (value, index, label, sev, why) => {
    if (seen.has(value) || PLACEHOLDER.test(value)) return;
    seen.add(value);
    out.push({ label, sev, why, source, sel, preview: maskSecret(value), ...locate(text, index, value) });
  };
  for (const [re, label, sev, why] of SECRETS) {
    re.lastIndex = 0;
    let m;
    while ((m = re.exec(text)) && out.length < 50) {
      if (sev === 'jwt') { const c = classifyJwt(m[0]); push(m[0], m.index, c.label, c.sev, c.why); }
      else push(m[0], m.index, label, sev, why);
    }
  }
  GENERIC.lastIndex = 0;
  let m;
  while ((m = GENERIC.exec(text)) && out.length < 50) {
    const name = m[1], value = m[2];
    if (seen.has(value) || [...seen].some((v) => v.includes(value) || value.includes(v))) continue;
    // An "API key" in client code is usually public; a password or a secret never is.
    const strong = /pass|pwd|secret|private/i.test(name);
    if (WORD_ONLY.test(value) || (!strong && !/[A-Za-z]/.test(value))) continue;
    push(value, m.index + m[0].indexOf(value), strong ? `Hard-coded password or secret ("${name}")` : `API key in the code ("${name}")`, strong ? 'warn' : 'info', strong ? 'To check: a secret must not be sent to the browser.' : 'Often a public key meant for the browser; check that it is limited to this site.');
  }
  return out;
}

// Known vulnerable versions (public CVEs, fixed versions).
const VULNS = [
  { name: 'jQuery', below: '3.5.0', cve: 'CVE-2020-11022 / 11023', what: 'XSS via .html() and related methods' },
  { name: 'jQuery', below: '1.9.0', cve: 'CVE-2012-6708', what: 'XSS via the $() selector' },
  { name: 'jQuery UI', below: '1.13.0', cve: 'CVE-2021-41182 / 41183 / 41184', what: 'XSS in several options' },
  { name: 'Lodash', below: '4.17.21', cve: 'CVE-2021-23337 / CVE-2020-8203', what: 'Command injection and prototype pollution' },
  { name: 'Moment.js', below: '2.29.4', cve: 'CVE-2022-31129', what: 'Denial of service through a regular expression' },
  { name: 'Bootstrap', below: '3.4.1', cve: 'CVE-2019-8331', what: 'XSS via tooltip / popover' },
  { name: 'Bootstrap', below: '4.3.1', min: '4.0.0', cve: 'CVE-2019-8331', what: 'XSS via tooltip / popover' },
  { name: 'AngularJS', below: '9999', cve: 'End of support (2022)', what: 'No more security fixes' },
  { name: 'Vue.js', below: '3.0.0', min: '2.0.0', cve: 'End of support (2023)', what: 'Vue 2 no longer receives fixes' },
  { name: 'Handlebars', below: '4.7.7', cve: 'CVE-2021-23369', what: 'Remote code execution' },
  { name: 'DOMPurify', below: '2.4.2', cve: 'CVE-2022-25887 and later', what: 'Sanitizer bypass' },
];

export function cmpVersion(a, b) {
  const pa = String(a).split('.').map((x) => parseInt(x, 10) || 0);
  const pb = String(b).split('.').map((x) => parseInt(x, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) - (pb[i] || 0);
  return 0;
}

/** techs: [{ name, version }] (results of the Technologies module). */
export function vulnerableLibs(techs) {
  const f = [];
  for (const t of techs) {
    const hits = VULNS.filter((v) => v.name === t.name && (v.below === '9999' || (t.version && cmpVersion(t.version, v.below) < 0 && (!v.min || cmpVersion(t.version, v.min) >= 0))));
    if (!hits.length) continue;
    const v = hits[0];
    f.push({ sev: v.below === '9999' || v.cve.startsWith('End') ? 'warn' : 'danger', title: `${t.name} ${t.version || ''}`.trim() + ': ' + v.what, detail: v.cve + (v.below !== '9999' ? ' · fixed in ' + v.below : ''), fix: 'Update the library.' });
  }
  return f;
}
