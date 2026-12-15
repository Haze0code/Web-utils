// Detection engine: checks the collected signals (page + headers) against the fingerprint database.
import { CATEGORIES, CATEGORY_ORDER, TECHS, TRACKER_CATEGORIES } from './techs.js';

// Weight of a signal in the confidence (0-100). An exact signal (version read, dedicated header) weighs more than a hint.
const WEIGHT = { meta: 100, js: 100, headers: 100, src: 80, cookies: 60, dom: 60, html: 50 };

const version = (m) => (m && m[1] ? String(m[1]).replace(/[^\w.+-]/g, '').slice(0, 24) : '');

/** Paths of global variables to query in the page. */
export function globalPaths(techs = TECHS) {
  return [...new Set(techs.flatMap((t) => Object.keys(t.js || {})))];
}

function matchRegex(re, text) {
  const m = re.exec(text);
  return m ? { version: version(m) } : null;
}

/**
 * signals: { headers: {lowercase-name: value}, cookies: [names], metas: {name: content}, globals: {path: text|true},
 *             assets: [urls], html: string, doc?: Document }
 * Returns [{ name, category, version, confidence, evidence: [..], site, implied }] sorted by category then name.
 */
export function detect(signals, techs = TECHS) {
  const s = { headers: {}, cookies: [], metas: {}, globals: {}, assets: [], html: '', ...signals };
  const found = new Map();

  for (const t of techs) {
    const ev = [];
    let ver = '';
    let conf = 0;
    const hit = (kind, label, m) => {
      ev.push(label);
      conf += WEIGHT[kind];
      if (!ver && m && m.version) ver = m.version;
    };

    for (const [name, re] of Object.entries(t.meta || {})) {
      const content = s.metas[name.toLowerCase()];
      if (content != null) {
        const m = matchRegex(re, content);
        if (m) hit('meta', `"${name}" meta tag`, m);
      }
    }
    for (const [path, spec] of Object.entries(t.js || {})) {
      const v = s.globals[path];
      if (v === undefined) continue;
      if (spec === true) hit('js', `JS variable ${path}`, null);
      else if (typeof v === 'string') {
        const m = matchRegex(spec, v);
        if (m) hit('js', `JS variable ${path}`, m);
      } else hit('js', `JS variable ${path}`, null);
    }
    for (const [name, re] of Object.entries(t.headers || {})) {
      const v = s.headers[name.toLowerCase()];
      if (v != null) {
        const m = matchRegex(re, v);
        if (m) hit('headers', `${name} header`, m);
      }
    }
    for (const entry of t.dom || []) {
      if (!s.doc) break;
      const [sel, attr, re] = Array.isArray(entry) ? entry : [entry];
      let el = null;
      try {
        el = s.doc.querySelector(sel);
      } catch {
        /* invalid selector: ignored */
      }
      if (!el) continue;
      const m = attr && re && el.getAttribute(attr) ? matchRegex(re, el.getAttribute(attr)) : { version: '' };
      if (m) hit('dom', `${sel} element`, m);
    }
    for (const re of t.src || []) {
      const url = s.assets.find((a) => re.test(a));
      if (url) hit('src', `ressource ${shorten(url)}`, matchRegex(re, url));
    }
    for (const re of t.html || []) {
      const m = matchRegex(re, s.html);
      if (m) hit('html', 'page HTML code', m);
    }
    for (const name of Object.keys(t.cookies || {})) {
      // Exact name, or prefix followed by an identifier (e.g. incap_ses_123_456). Only names are readable, not values.
      if (s.cookies.some((x) => x === name || x.startsWith(name + '_'))) hit('cookies', `cookie ${name}`, null);
    }

    if (ev.length) found.set(t.n, { name: t.n, category: t.c, version: ver, confidence: Math.min(100, conf), evidence: dedupe(ev), site: t.site || '', implied: false });
  }

  // Implied technologies (e.g. WooCommerce -> WordPress -> PHP), looping until stable.
  const byName = new Map(techs.map((t) => [t.n, t]));
  for (let changed = true; changed; ) {
    changed = false;
    for (const f of [...found.values()]) {
      for (const name of byName.get(f.name).implies || []) {
        const def = byName.get(name);
        if (def && !found.has(name)) {
          found.set(name, { name, category: def.c, version: '', confidence: 50, evidence: [`implied (via ${f.name})`], site: def.site || '', implied: true });
          changed = true;
        }
      }
    }
  }

  return [...found.values()].sort((a, b) => CATEGORY_ORDER.indexOf(a.category) - CATEGORY_ORDER.indexOf(b.category) || a.name.localeCompare(b.name));
}

function shorten(url) {
  try {
    const u = new URL(url);
    return u.hostname + (u.pathname.length > 28 ? u.pathname.slice(0, 27) + '…' : u.pathname);
  } catch {
    return url.slice(0, 40);
  }
}
const dedupe = (a) => [...new Set(a)];

export function groupByCategory(results) {
  const groups = [];
  for (const id of CATEGORY_ORDER) {
    const items = results.filter((r) => r.category === id);
    if (items.length) groups.push({ id, label: CATEGORIES[id], items });
  }
  return groups;
}

export const countTrackers = (results) => results.filter((r) => TRACKER_CATEGORIES.has(r.category)).length;

// ---------- Security headers (overview; the full audit is in the Security module) ----------
const SECURITY = [
  ['strict-transport-security', 'HSTS', 'Forces HTTPS for later visits'],
  ['content-security-policy', 'Content-Security-Policy', 'Limits the sources of scripts and content'],
  ['x-frame-options', 'X-Frame-Options', 'Prevents the page from being shown in a third-party iframe'],
  ['x-content-type-options', 'X-Content-Type-Options', 'Disables MIME type sniffing'],
  ['referrer-policy', 'Referrer-Policy', 'Limits the referrer URL sent to other sites'],
  ['permissions-policy', 'Permissions-Policy', 'Restricts browser APIs (camera, geolocation…)'],
];

export function securityHeaders(headers) {
  const csp = headers['content-security-policy'] || '';
  return SECURITY.map(([key, label, help]) => {
    let present = headers[key] != null;
    if (key === 'x-frame-options' && !present && /frame-ancestors/i.test(csp)) present = true;
    return { key, label, help, present, value: headers[key] || '' };
  });
}
