// SEO: collection in the page (self-contained function) and analysis (pure functions).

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
  for (const a of document.querySelectorAll('a[href]')) { try { const u = new URL(a.href); if (!/^https?:/.test(u.protocol)) continue; u.hostname === host ? internal++ : external++; if (/nofollow|sponsored|ugc/i.test(a.rel)) nofollow++; } catch { /* invalid link */ } }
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

/** Flattens the JSON-LD blocks (arrays, @graph) into typed objects. */
export function schemaItems(jsonld) {
  const out = [];
  const walk = (o) => { if (!o || typeof o !== 'object') return; if (Array.isArray(o)) return o.forEach(walk); if (o['@graph']) walk(o['@graph']); if (o['@type']) out.push(o); };
  jsonld.forEach(walk);
  return out;
}

export function checkSchema(item) {
  const types = [].concat(item['@type']);
  const missing = [];
  for (const t of types) for (const req of SCHEMA_REQUIRED[t] || []) { const alts = [].concat(req); if (!alts.some((k) => item[k] != null && item[k] !== '')) missing.push(alts.join(' or ')); }
  return { type: types.join(', '), missing };
}

export function analyzeSeo(d, extra = {}) {
  const f = [];
  const tl = (d.title || '').length;
  if (!tl) f.push({ sev: 'danger', title: 'No <title> tag' });
  else if (tl < 20) f.push({ sev: 'warn', title: `Title too short (${tl} characters)`, detail: d.title, fix: 'Aim for 30 to 60 characters.', where: [{ label: '<title> tag in the <head>', code: d.title }] });
  else if (tl > 65) f.push({ sev: 'warn', title: `Title too long (${tl} characters)`, detail: 'Google will cut it at around 60 characters.', where: [{ label: '<title> tag in the <head>', code: d.title }] });
  const dl = (d.description || '').length;
  if (!dl) f.push({ sev: 'warn', title: 'No meta description', fix: 'Write 120 to 160 characters that make people want to click.' });
  else if (dl < 70) f.push({ sev: 'info', title: `Short description (${dl} characters)` });
  else if (dl > 165) f.push({ sev: 'info', title: `Long description (${dl} characters)`, detail: 'It will be truncated at around 155 characters.' });
  const h1 = d.headings.filter((x) => x.level === 1);
  if (!h1.length) f.push({ sev: 'warn', title: 'No H1 heading' });
  else if (h1.length > 1) f.push({ sev: 'info', title: `${h1.length} H1 headings`, detail: 'A single H1 per page is clearer.', where: h1.map((x) => ({ sel: x.sel, label: 'H1: ' + x.text })) });
  const jumps = [];
  for (let i = 1; i < d.headings.length; i++) if (d.headings[i].level > d.headings[i - 1].level + 1) jumps.push({ sel: d.headings[i].sel, label: `H${d.headings[i - 1].level} then H${d.headings[i].level}: "${d.headings[i].text}"` });
  if (jumps.length) f.push({ sev: 'info', title: `Skipped heading level (${jumps.length})`, fix: 'Go H1, H2, H3 without skipping a level.', where: jumps });
  if (/noindex/i.test(d.robots + ' ' + d.googlebot)) f.push({ sev: 'danger', title: 'Page excluded from search engines (noindex)', detail: 'meta robots: ' + (d.robots || d.googlebot), where: [{ label: '<meta name="robots"> tag in the <head>', code: d.robots || d.googlebot }] });
  if (extra.xRobots && /noindex/i.test(extra.xRobots)) f.push({ sev: 'danger', title: 'Page excluded by the X-Robots-Tag header', detail: extra.xRobots });
  if (!d.canonical) f.push({ sev: 'info', title: 'No canonical URL', fix: '<link rel="canonical" href="…"> avoids duplicates.' });
  else if (stripHash(d.canonical) !== stripHash(d.url)) f.push({ sev: 'info', title: 'The canonical points elsewhere', where: [{ url: d.canonical, label: '<link rel="canonical"> tag' }] });
  if (!d.lang) f.push({ sev: 'warn', title: 'Page language not declared', fix: '<html lang="en">' });
  if (!d.viewport) f.push({ sev: 'warn', title: 'No meta viewport', detail: 'The page will display poorly on mobile.' });
  if (d.imagesNoAlt) f.push({ sev: 'warn', title: `${d.imagesNoAlt} image(s) without an alt attribute`, fix: 'alt="description" (or alt="" for a decorative image).', where: d.noAltSels || [], goto: { id: 'a11y', label: 'Check in Accessibility' } });
  if (!d.og.title || !d.og.image) f.push({ sev: 'info', title: 'Incomplete Open Graph', detail: 'Missing: ' + ['title', 'description', 'image', 'url'].filter((k) => !d.og[k]).join(', '), fix: 'These tags control the preview on Facebook, LinkedIn, WhatsApp…' });
  if (!d.tw.card) f.push({ sev: 'info', title: 'No twitter:card', detail: 'X will use the Open Graph tags if they exist.' });
  if (d.words < 250) f.push({ sev: 'info', title: `Little text (${d.words} words)` });
  const items = schemaItems(d.jsonld);
  if (d.jsonld.some((j) => j.__invalid)) f.push({ sev: 'warn', title: 'Invalid JSON-LD', detail: d.jsonld.filter((j) => j.__invalid).map((j) => j.__invalid).join('; ') });
  for (const it of items) { const c = checkSchema(it); if (c.missing.length) f.push({ sev: 'info', title: `Incomplete ${c.type} structured data`, detail: 'Expected fields: ' + c.missing.join(', ') }); }
  if (!items.length && !d.microdata.length) f.push({ sev: 'info', title: 'No structured data', detail: 'Schema.org (JSON-LD) enables rich results.' });
  if (extra.robotsTxt === null) f.push({ sev: 'info', title: 'No robots.txt' });
  if (extra.robotsTxt && extra.blocked) f.push({ sev: 'danger', title: 'robots.txt blocks this page', detail: 'Rule: ' + extra.blocked, where: [{ url: new URL('/robots.txt', d.url).href, code: extra.blocked }] });
  if (extra.sitemaps && !extra.sitemaps.length) f.push({ sev: 'info', title: 'No sitemap found', detail: 'Neither in robots.txt nor at /sitemap.xml.' });
  return f;
}

const stripHash = (u) => String(u).replace(/#.*$/, '').replace(/\/$/, '');

/** Minimal robots.txt parsing: rules of the "*" group (or Googlebot) and sitemaps. */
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

/** Is the path blocked for the given agent? Returns the blocking rule or ''. The longest rule wins. */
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

/** Counts the URLs of an XML sitemap (urlset or sitemapindex). */
export function parseSitemap(xml) {
  const locs = [...String(xml).matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/gi)].map((m) => m[1]);
  return { index: /<sitemapindex/i.test(xml), count: locs.length, sample: locs.slice(0, 20) };
}

/** Text truncated the way Google does (width approximated in characters). */
export const serpCut = (s, n) => (s && s.length > n ? s.slice(0, n - 1).replace(/\s+\S*$/, '') + ' …' : s || '');
