// Moteur de détection : confronte les signaux recueillis (page + en-têtes) à la base d'empreintes.
import { CATEGORIES, CATEGORY_ORDER, TECHS, TRACKER_CATEGORIES } from './techs.js';

// Poids d'un signal dans la confiance (0-100). Un signal exact (version lue, en-tête dédié) pèse plus qu'un indice.
const WEIGHT = { meta: 100, js: 100, headers: 100, src: 80, cookies: 60, dom: 60, html: 50 };

const version = (m) => (m && m[1] ? String(m[1]).replace(/[^\w.+-]/g, '').slice(0, 24) : '');

/** Chemins de variables globales à interroger dans la page. */
export function globalPaths(techs = TECHS) {
  return [...new Set(techs.flatMap((t) => Object.keys(t.js || {})))];
}

function matchRegex(re, text) {
  const m = re.exec(text);
  return m ? { version: version(m) } : null;
}

/**
 * signals : { headers: {nom-minuscule: valeur}, cookies: [noms], metas: {nom: contenu}, globals: {chemin: texte|true},
 *             assets: [urls], html: string, doc?: Document }
 * Renvoie [{ name, category, version, confidence, evidence: [..], site, implied }] trié par catégorie puis nom.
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
        if (m) hit('meta', `balise meta « ${name} »`, m);
      }
    }
    for (const [path, spec] of Object.entries(t.js || {})) {
      const v = s.globals[path];
      if (v === undefined) continue;
      if (spec === true) hit('js', `variable JS ${path}`, null);
      else if (typeof v === 'string') {
        const m = matchRegex(spec, v);
        if (m) hit('js', `variable JS ${path}`, m);
      } else hit('js', `variable JS ${path}`, null);
    }
    for (const [name, re] of Object.entries(t.headers || {})) {
      const v = s.headers[name.toLowerCase()];
      if (v != null) {
        const m = matchRegex(re, v);
        if (m) hit('headers', `en-tête ${name}`, m);
      }
    }
    for (const entry of t.dom || []) {
      if (!s.doc) break;
      const [sel, attr, re] = Array.isArray(entry) ? entry : [entry];
      let el = null;
      try {
        el = s.doc.querySelector(sel);
      } catch {
        /* sélecteur invalide : ignoré */
      }
      if (!el) continue;
      const m = attr && re && el.getAttribute(attr) ? matchRegex(re, el.getAttribute(attr)) : { version: '' };
      if (m) hit('dom', `élément ${sel}`, m);
    }
    for (const re of t.src || []) {
      const url = s.assets.find((a) => re.test(a));
      if (url) hit('src', `ressource ${shorten(url)}`, matchRegex(re, url));
    }
    for (const re of t.html || []) {
      const m = matchRegex(re, s.html);
      if (m) hit('html', 'code HTML de la page', m);
    }
    for (const name of Object.keys(t.cookies || {})) {
      // Nom exact, ou préfixe suivi d'un identifiant (ex. incap_ses_123_456). Seuls les noms sont lisibles, pas les valeurs.
      if (s.cookies.some((x) => x === name || x.startsWith(name + '_'))) hit('cookies', `cookie ${name}`, null);
    }

    if (ev.length) found.set(t.n, { name: t.n, category: t.c, version: ver, confidence: Math.min(100, conf), evidence: dedupe(ev), site: t.site || '', implied: false });
  }

  // Technologies impliquées (ex. WooCommerce -> WordPress -> PHP), en boucle jusqu'à stabilité.
  const byName = new Map(techs.map((t) => [t.n, t]));
  for (let changed = true; changed; ) {
    changed = false;
    for (const f of [...found.values()]) {
      for (const name of byName.get(f.name).implies || []) {
        const def = byName.get(name);
        if (def && !found.has(name)) {
          found.set(name, { name, category: def.c, version: '', confidence: 50, evidence: [`implicite (via ${f.name})`], site: def.site || '', implied: true });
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

// ---------- En-têtes de sécurité (aperçu, l'audit complet viendra avec le module Audit) ----------
const SECURITY = [
  ['strict-transport-security', 'HSTS', 'Force HTTPS pour les visites suivantes'],
  ['content-security-policy', 'Content-Security-Policy', 'Limite les sources de scripts et de contenus'],
  ['x-frame-options', 'X-Frame-Options', 'Empêche l\'affichage de la page dans une iframe tierce'],
  ['x-content-type-options', 'X-Content-Type-Options', 'Désactive la détection de type MIME'],
  ['referrer-policy', 'Referrer-Policy', 'Limite l\'URL d\'origine transmise aux autres sites'],
  ['permissions-policy', 'Permissions-Policy', 'Restreint les API du navigateur (caméra, géolocalisation…)'],
];

export function securityHeaders(headers) {
  const csp = headers['content-security-policy'] || '';
  return SECURITY.map(([key, label, help]) => {
    let present = headers[key] != null;
    if (key === 'x-frame-options' && !present && /frame-ancestors/i.test(csp)) present = true;
    return { key, label, help, present, value: headers[key] || '' };
  });
}
