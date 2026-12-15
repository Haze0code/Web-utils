// SEO : collecte dans la page (fonction autonome) et analyse (fonctions pures).

export function collectSeo() {
  const path = (el) => {
    if (el.id && /^[A-Za-z][\w-]*$/.test(el.id) && document.querySelectorAll('#' + el.id).length === 1) return '#' + el.id;
    const p = [];
    for (let e = el; e && e.nodeType === 1 && e !== document.documentElement && p.length < 7; e = e.parentElement) {
      let s = e.tagName.toLowerCase();
      if (e.id && /^[A-Za-z][\w-]*$/.test(e.id)) { p.unshift('#' + e.id); break; }
      const par = e.parentElement;
      if (par) { const same = [...par.children].filter((c) => c.tagName === e.tagName); if (same.length > 1) s += `:nth-of-type(${same.indexOf(e) + 1})`; }
      p.unshift(s);
    }
    return p.join(' > ');
  };
  const meta = (sel) => { const m = document.querySelector(sel); return m ? (m.getAttribute('content') || '').trim() : ''; };
  const og = {}, tw = {};
  for (const m of document.querySelectorAll('meta[property^="og:"],meta[name^="og:"]')) og[(m.getAttribute('property') || m.getAttribute('name')).slice(3)] = m.content;
  for (const m of document.querySelectorAll('meta[name^="twitter:"],meta[property^="twitter:"]')) tw[(m.getAttribute('name') || m.getAttribute('property')).slice(8)] = m.content;
  const jsonld = [];
  for (const s of document.querySelectorAll('script[type="application/ld+json"]')) { try { jsonld.push(JSON.parse(s.textContent)); } catch (e) { jsonld.push({ __invalid: String(e.message) }); } }
  const headings = [...document.querySelectorAll('h1,h2,h3,h4,h5,h6')].map((x) => ({ level: +x.tagName[1], text: x.textContent.replace(/\s+/g, ' ').trim().slice(0, 150), sel: path(x) }));
  const imgs = [...document.images];
  const host = location.hostname;
  let internal = 0, external = 0, nofollow = 0;
  for (const a of document.querySelectorAll('a[href]')) { try { const u = new URL(a.href); if (!/^https?:/.test(u.protocol)) continue; u.hostname === host ? internal++ : external++; if (/nofollow|sponsored|ugc/i.test(a.rel)) nofollow++; } catch { /* lien invalide */ } }
  const text = (document.body ? document.body.innerText ?? document.body.textContent : '').replace(/\s+/g, ' ').trim();
  return {
    url: location.href, title: document.title, description: meta('meta[name="description" i]'), robots: meta('meta[name="robots" i]'), googlebot: meta('meta[name="googlebot" i]'),
    canonical: (document.querySelector('link[rel="canonical" i]') || {}).href || '', lang: document.documentElement.lang || '', viewport: meta('meta[name="viewport" i]'),
    charset: document.characterSet, hreflang: [...document.querySelectorAll('link[rel="alternate" i][hreflang]')].map((l) => ({ lang: l.hreflang, href: l.href })),
    favicon: (document.querySelector('link[rel~="icon" i]') || {}).href || '', og, tw, jsonld, microdata: [...new Set([...document.querySelectorAll('[itemtype]')].map((x) => x.getAttribute('itemtype')))],
    headings, images: imgs.length, imagesNoAlt: imgs.filter((i) => !i.hasAttribute('alt')).length, noAltSels: imgs.filter((i) => !i.hasAttribute('alt')).slice(0, 60).map((i) => ({ sel: path(i), url: i.currentSrc || i.src })), imagesEmptyAlt: imgs.filter((i) => i.getAttribute('alt') === '').length,
    links: { internal, external, nofollow }, words: text ? text.split(' ').length : 0, amp: (document.querySelector('link[rel="amphtml" i]') || {}).href || '', manifest: !!document.querySelector('link[rel="manifest" i]'),
  };
}

const SCHEMA_REQUIRED = {
  Product: ['name', ['offers', 'review', 'aggregateRating']], Article: ['headline', 'image', 'datePublished'], NewsArticle: ['headline', 'image', 'datePublished'], BlogPosting: ['headline', 'datePublished'],
  Event: ['name', 'startDate', 'location'], Organization: ['name', 'url'], LocalBusiness: ['name', 'address'], Recipe: ['name', 'image'], FAQPage: ['mainEntity'], BreadcrumbList: ['itemListElement'], JobPosting: ['title', 'datePosted', 'description', 'hiringOrganization'], WebSite: ['name'],
};

/** Aplati les blocs JSON-LD (tableaux, @graph) en objets typés. */
export function schemaItems(jsonld) {
  const out = [];
  const walk = (o) => { if (!o || typeof o !== 'object') return; if (Array.isArray(o)) return o.forEach(walk); if (o['@graph']) walk(o['@graph']); if (o['@type']) out.push(o); };
  jsonld.forEach(walk);
  return out;
}

export function checkSchema(item) {
  const types = [].concat(item['@type']);
  const missing = [];
  for (const t of types) for (const req of SCHEMA_REQUIRED[t] || []) { const alts = [].concat(req); if (!alts.some((k) => item[k] != null && item[k] !== '')) missing.push(alts.join(' ou ')); }
  return { type: types.join(', '), missing };
}

export function analyzeSeo(d, extra = {}) {
  const f = [];
  const tl = (d.title || '').length;
  if (!tl) f.push({ sev: 'danger', title: 'Pas de balise <title>' });
  else if (tl < 20) f.push({ sev: 'warn', title: `Titre trop court (${tl} caractères)`, detail: d.title, fix: 'Viser 30 à 60 caractères.', where: [{ label: 'Balise <title> dans le <head>', code: d.title }] });
  else if (tl > 65) f.push({ sev: 'warn', title: `Titre trop long (${tl} caractères)`, detail: 'Google le coupera vers 60 caractères.', where: [{ label: 'Balise <title> dans le <head>', code: d.title }] });
  const dl = (d.description || '').length;
  if (!dl) f.push({ sev: 'warn', title: 'Pas de meta description', fix: 'Rédiger 120 à 160 caractères qui donnent envie de cliquer.' });
  else if (dl < 70) f.push({ sev: 'info', title: `Description courte (${dl} caractères)` });
  else if (dl > 165) f.push({ sev: 'info', title: `Description longue (${dl} caractères)`, detail: 'Elle sera tronquée vers 155 caractères.' });
  const h1 = d.headings.filter((x) => x.level === 1);
  if (!h1.length) f.push({ sev: 'warn', title: 'Pas de titre H1' });
  else if (h1.length > 1) f.push({ sev: 'info', title: `${h1.length} titres H1`, detail: 'Un seul H1 par page est plus clair.', where: h1.map((x) => ({ sel: x.sel, label: 'H1 : ' + x.text })) });
  const jumps = [];
  for (let i = 1; i < d.headings.length; i++) if (d.headings[i].level > d.headings[i - 1].level + 1) jumps.push({ sel: d.headings[i].sel, label: `H${d.headings[i - 1].level} puis H${d.headings[i].level} : « ${d.headings[i].text} »` });
  if (jumps.length) f.push({ sev: 'info', title: `Niveau de titre sauté (${jumps.length})`, fix: 'Enchaîner H1, H2, H3 sans sauter de niveau.', where: jumps });
  if (/noindex/i.test(d.robots + ' ' + d.googlebot)) f.push({ sev: 'danger', title: 'Page exclue des moteurs (noindex)', detail: 'meta robots : ' + (d.robots || d.googlebot), where: [{ label: 'Balise <meta name="robots"> dans le <head>', code: d.robots || d.googlebot }] });
  if (extra.xRobots && /noindex/i.test(extra.xRobots)) f.push({ sev: 'danger', title: 'Page exclue par l\'en-tête X-Robots-Tag', detail: extra.xRobots });
  if (!d.canonical) f.push({ sev: 'info', title: 'Pas d\'URL canonique', fix: '<link rel="canonical" href="…"> évite les doublons.' });
  else if (stripHash(d.canonical) !== stripHash(d.url)) f.push({ sev: 'info', title: 'La canonique pointe ailleurs', where: [{ url: d.canonical, label: 'Balise <link rel="canonical">' }] });
  if (!d.lang) f.push({ sev: 'warn', title: 'Langue de la page non déclarée', fix: '<html lang="fr">' });
  if (!d.viewport) f.push({ sev: 'warn', title: 'Pas de meta viewport', detail: 'La page s\'affichera mal sur mobile.' });
  if (d.imagesNoAlt) f.push({ sev: 'warn', title: `${d.imagesNoAlt} image(s) sans attribut alt`, fix: 'alt="description" (ou alt="" pour une image décorative).', where: d.noAltSels || [], goto: { id: 'a11y', label: 'Contrôler dans Accessibilité' } });
  if (!d.og.title || !d.og.image) f.push({ sev: 'info', title: 'Open Graph incomplet', detail: 'Manque : ' + ['title', 'description', 'image', 'url'].filter((k) => !d.og[k]).join(', '), fix: 'Ces balises contrôlent l\'aperçu sur Facebook, LinkedIn, WhatsApp…' });
  if (!d.tw.card) f.push({ sev: 'info', title: 'Pas de twitter:card', detail: 'X utilisera les balises Open Graph si elles existent.' });
  if (d.words < 250) f.push({ sev: 'info', title: `Peu de texte (${d.words} mots)` });
  const items = schemaItems(d.jsonld);
  if (d.jsonld.some((j) => j.__invalid)) f.push({ sev: 'warn', title: 'JSON-LD invalide', detail: d.jsonld.filter((j) => j.__invalid).map((j) => j.__invalid).join('; ') });
  for (const it of items) { const c = checkSchema(it); if (c.missing.length) f.push({ sev: 'info', title: `Données structurées ${c.type} incomplètes`, detail: 'Champs attendus : ' + c.missing.join(', ') }); }
  if (!items.length && !d.microdata.length) f.push({ sev: 'info', title: 'Aucune donnée structurée', detail: 'Schema.org (JSON-LD) permet les résultats enrichis.' });
  if (extra.robotsTxt === null) f.push({ sev: 'info', title: 'Pas de robots.txt' });
  if (extra.robotsTxt && extra.blocked) f.push({ sev: 'danger', title: 'robots.txt bloque cette page', detail: 'Règle : ' + extra.blocked, where: [{ url: new URL('/robots.txt', d.url).href, code: extra.blocked }] });
  if (extra.sitemaps && !extra.sitemaps.length) f.push({ sev: 'info', title: 'Aucun sitemap trouvé', detail: 'Ni dans robots.txt ni à /sitemap.xml.' });
  return f;
}

const stripHash = (u) => String(u).replace(/#.*$/, '').replace(/\/$/, '');

/** Analyse minimale de robots.txt : règles du groupe « * » (ou Googlebot) et sitemaps. */
export function parseRobots(text) {
  const groups = [];
  let cur = null;
  const sitemaps = [];
  for (const raw of String(text).split(/\r?\n/)) {
    const line = raw.replace(/#.*/, '').trim();
    const m = /^([a-z-]+)\s*:\s*(.*)$/i.exec(line);
    if (!m) continue;
    const k = m[1].toLowerCase(), v = m[2].trim();
    if (k === 'sitemap') sitemaps.push(v);
    else if (k === 'user-agent') { if (!cur || cur.rules.length) groups.push((cur = { agents: [], rules: [] })); cur.agents.push(v.toLowerCase()); }
    else if ((k === 'allow' || k === 'disallow') && cur) cur.rules.push({ allow: k === 'allow', path: v });
  }
  return { groups, sitemaps };
}

/** Le chemin est-il bloqué pour l'agent donné ? Renvoie la règle bloquante ou ''. Règle la plus longue gagnante. */
export function robotsBlocks(parsed, path, agent = 'googlebot') {
  const g = parsed.groups.find((x) => x.agents.includes(agent)) || parsed.groups.find((x) => x.agents.includes('*'));
  if (!g) return '';
  let best = null;
  for (const r of g.rules) {
    if (!r.path) continue;
    const re = new RegExp('^' + r.path.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\\\$$/, '$'));
    if (re.test(path) && (!best || r.path.length > best.path.length || (r.path.length === best.path.length && r.allow))) best = r;
  }
  return best && !best.allow ? 'Disallow: ' + best.path : '';
}

/** Compte les URL d'un sitemap XML (urlset ou sitemapindex). */
export function parseSitemap(xml) {
  const locs = [...String(xml).matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/gi)].map((m) => m[1]);
  return { index: /<sitemapindex/i.test(xml), count: locs.length, sample: locs.slice(0, 20) };
}

/** Texte tronqué à la façon de Google (largeur approximée en caractères). */
export const serpCut = (s, n) => (s && s.length > n ? s.slice(0, n - 1).replace(/\s+\S*$/, '') + ' …' : s || '');
