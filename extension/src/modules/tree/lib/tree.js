// Site tree: full reading of the sitemaps, grouping of addresses, tree by address or by clicks. No interface.
import { parseRobots } from '../../seo/lib/seo.js';
import { cleanLink } from '../../toolbox/lib/text.js';

export const FILE = /\.(pdf|zip|rar|7z|gz|jpe?g|png|gif|webp|avif|svg|ico|mp4|webm|mp3|wav|docx?|xlsx?|pptx?|odt|ods|csv|exe|dmg|apk|css|js|json|xml|txt|woff2?|ttf)$/i;
const bare = (h) => h.replace(/^www\./, '');
export const sameSite = (a, b) => { try { return bare(new URL(a).hostname) === bare(new URL(b).hostname); } catch { return false; } };

/** Key of a page: without domain, anchor, trailing slash or tracking parameter. "/a" and "/a/" are the same page. */
export function keyOf(url) {
  const u = new URL(cleanLink(url).url);
  return (u.pathname.replace(/\/{2,}/g, '/').replace(/\/+$/, '') || '/') + u.search;
}

// ---------- Sitemaps ----------
const unescapeXml = (s) => s.replace(/^<!\[CDATA\[|\]\]>$/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&(?:apos|#0?39);/g, "'").replace(/&amp;/g, '&').trim();
export const locs = (xml) => [...String(xml).matchAll(/<loc>\s*([\s\S]*?)\s*<\/loc>/gi)].map((m) => unescapeXml(m[1])).filter((u) => /^https?:\/\//i.test(u));

const pause = (ms, signal) => new Promise((ok) => { const t = setTimeout(ok, ms); if (signal) signal.addEventListener('abort', () => { clearTimeout(t); ok(); }, { once: true }); });
/** patient fetch: when the site answers "too many requests" (429) or "busy" (503), waits and retries, for all calls in progress. */
export function politeFetch(fetchImpl = globalThis.fetch, { tries = 3, base = 2000, max = 15000, onWait = () => {} } = {}) {
  let until = 0;
  return async (url, opts = {}) => {
    for (let i = 0; ; i++) {
      while (until > Date.now() && !(opts.signal && opts.signal.aborted)) await pause(until - Date.now(), opts.signal);
      const r = await fetchImpl(url, opts);
      if ((r.status !== 429 && r.status !== 503) || i >= tries || (opts.signal && opts.signal.aborted)) return r;
      const asked = +(r.headers && r.headers.get('retry-after')) * 1000;
      const ms = Math.min(max, asked > 0 ? asked : base * 2 ** i);
      until = Math.max(until, Date.now() + ms);
      onWait(ms);
    }
  };
}

async function readXml(url, fetchImpl, signal) {
  const r = await fetchImpl(url, { credentials: 'omit', signal });
  if (!r.ok) return '';
  const b = new Uint8Array(await r.arrayBuffer());
  // sitemap.xml.gz: compressed in the file itself, the browser does not open it on its own.
  if (b[0] === 0x1f && b[1] === 0x8b) return new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('gzip'))).text();
  return new TextDecoder().decode(b);
}

/** All the addresses of the site's sitemaps (nested indexes included). Returns { urls, maps, robots, truncated }. */
export async function readSitemaps(origin, { fetchImpl = globalThis.fetch, signal, maxMaps = 60, maxUrls = 50000, onProgress = () => {} } = {}) {
  const missed = new Set();
  const get = (u) => readXml(u, fetchImpl, signal).catch(() => '');
  const txt = await get(origin + '/robots.txt');
  const robots = txt && !/<html/i.test(txt) ? parseRobots(txt) : null;
  const declared = robots ? robots.sitemaps.map((s) => { try { return new URL(s, origin).href; } catch { return ''; } }).filter(Boolean) : [];
  const urls = new Set(), maps = [], seen = new Set();
  let truncated = false;
  async function walk(queue) {
    while (queue.length && !(signal && signal.aborted)) {
      if (maps.length >= maxMaps || urls.size >= maxUrls) { truncated = true; return; }
      const batch = queue.splice(0, 4).filter((u) => !seen.has(u) && seen.add(u));
      await Promise.all(batch.map(async (u) => {
        const x = await get(u), l = locs(x);
        if (!/<(urlset|sitemapindex)/i.test(x)) return void missed.add(u);
        maps.push(u);
        if (/<sitemapindex/i.test(x)) queue.push(...l);
        else for (const a of l) { if (urls.size >= maxUrls) { truncated = true; break; } if (sameSite(a, origin)) urls.add(a); }
        onProgress(urls.size, maps.length);
      }));
    }
  }
  await walk([...declared]);
  // Nothing announced in robots.txt: usual locations, stopping at the first that answers.
  if (!maps.length) for (const p of ['/sitemap.xml', '/sitemap_index.xml', '/wp-sitemap.xml', '/sitemap.xml.gz']) { await walk([origin + p]); if (maps.length) break; }
  // Locations tried at random: their absence is not a flaw.
  return { urls: [...urls], maps, robots, truncated, missed: declared.length || maps.length > 1 ? [...missed].filter((u) => maps.length || declared.includes(u)) : [] };
}

// ---------- Grouping ----------
/** Joins the sitemap and the visited pages: { pages: Map(key -> record), subs: Map(domain -> count), start }. */
export function gather({ start, sitemap = [], crawled = [], accept = () => true }) {
  const pages = new Map(), subs = new Map();
  const put = (url, extra) => {
    let k;
    try { k = keyOf(url); } catch { return null; }
    if (!accept(url)) return null;
    let p = pages.get(k);
    if (!p) pages.set(k, (p = { key: k, url: cleanLink(url).url.replace(/#.*$/, ''), title: '', status: null, visited: false, inSitemap: false, linked: false, noindex: false, redirect: '', file: FILE.test(k.split('?')[0]), links: [] }));
    return Object.assign(p, extra);
  };
  const root = bare(new URL(start).hostname);
  for (const u of sitemap) if (sameSite(u, start)) put(u, { inSitemap: true });
  for (const c of crawled) {
    const p = put(c.url, { visited: true });
    if (!p) continue;
    const moved = c.redirected && c.finalUrl && (!sameSite(c.finalUrl, start) || keyOf(c.finalUrl) !== p.key);
    Object.assign(p, { status: c.status, error: c.error || '', noindex: !!c.noindex });
    if (moved) {
      p.redirect = c.finalUrl;
      if (sameSite(c.finalUrl, start)) { const t = put(c.finalUrl, { linked: true, visited: true, status: c.status, noindex: !!c.noindex }); if (t) t.title ||= c.title || ''; }
    } else p.title = c.title || (c.h1 || [])[0] || p.title;
    for (const l of c.links || []) {
      if (sameSite(l.url, start)) { const t = put(l.url, { linked: true }); if (t && t !== p) p.links.push(t.key); continue; }
      let h;
      try { h = bare(new URL(l.url).hostname); } catch { continue; }
      if (h.endsWith('.' + root) || root.endsWith('.' + h)) subs.set(h, (subs.get(h) || 0) + 1);
    }
  }
  return { pages, subs, start };
}

// ---------- Trees ----------
const node = (name, page = null) => ({ name, page, children: [], count: page ? 1 : 0 });
const decode = (s) => { try { return decodeURIComponent(s); } catch { return s; } };
const byName = (a, b) => a.name.localeCompare(b.name, 'en', { numeric: true, sensitivity: 'base' });

/** Total pages under each node, then sorting: big folders first, pages in natural order. */
function finish(root, sort) {
  const go = (n) => { n.count = n.page ? 1 : 0; for (const c of n.children) { go(c); n.count += c.count; } if (sort) n.children.sort((a, b) => !!b.children.length - !!a.children.length || (a.children.length ? b.count - a.count : 0) || byName(a, b)); return n; };
  return go(root);
}

/** Tree by address: each "/" is a level. A folder without a page of its own has page = null. */
export function pathTree(pages, host) {
  const root = node(host);
  const index = new Map([['/', root]]);
  for (const p of pages.values()) {
    const [path, query] = [p.key.split('?')[0], p.key.includes('?') ? p.key.slice(p.key.indexOf('?')) : ''];
    let cur = root, at = '';
    for (const s of path.split('/').filter(Boolean)) {
      at += '/' + s;
      let next = index.get(at);
      if (!next) { next = node(decode(s)); index.set(at, next); cur.children.push(next); }
      cur = next;
    }
    if (query) { const q = node(decode(query.replace(/\+/g, ' ')), p); cur.children.push(q); } else cur.page = p;
  }
  return finish(root, true);
}

/** Tree by clicks: each page is placed under the first one that leads to it from the start. The others go into "No link found". */
export function clickTree(pages, start, host) {
  let first;
  try { first = pages.get(keyOf(start)); } catch { /* unreadable address */ }
  if (first && first.redirect && sameSite(first.redirect, start)) first = pages.get(keyOf(first.redirect)) || first;
  first ||= pages.get('/') || pages.values().next().value;
  if (!first) return node(host);
  const label = (p) => decode(p.key);
  const root = node(host, first), done = new Set([first.key]), queue = [root];
  for (let i = 0; i < queue.length; i++) for (const k of queue[i].page.links) {
    if (done.has(k) || !pages.has(k)) continue;
    done.add(k);
    const c = node(label(pages.get(k)), pages.get(k));
    queue[i].children.push(c);
    queue.push(c);
  }
  const alone = [...pages.values()].filter((p) => !done.has(p.key));
  if (alone.length) { const g = node('No link found'); g.group = true; g.children = alone.map((p) => node(label(p), p)).sort(byName); root.children.push(g); }
  return finish(root, false);
}

export const depthOf = (n) => { let max = 0; const s = [[n, 0]]; while (s.length) { const [x, d] = s.pop(); max = Math.max(max, d); for (const c of x.children) s.push([c, d + 1]); } return max; };
export const labelOf = (n, titles) => (titles && n.page && n.page.title ? n.page.title : n.name);

/** Light copy: limited depth and long lists summarized ("480 more"). cap / depth at 0 = everything. */
export function prune(n, { cap = 15, depth = 0, titles = false } = {}, level = 0) {
  const out = { label: labelOf(n, titles), name: n.name, page: n.page, group: !!n.group, count: n.count, more: 0, children: [] };
  if (depth && level >= depth) { out.more = n.count - (n.page ? 1 : 0); return out; }
  // No "1 more": might as well show the last one.
  const keep = cap && n.children.length > cap + 1 ? cap : n.children.length;
  out.children = n.children.slice(0, keep).map((c) => prune(c, { cap, depth, titles }, level + 1));
  out.more = n.children.slice(keep).reduce((s, c) => s + c.count, 0);
  return out;
}

/** Filter: keeps the matching nodes, with their parents. */
export function filterTree(n, test) {
  const kids = n.children.map((c) => filterTree(c, test)).filter(Boolean);
  if (!kids.length && !test(n)) return null;
  return { ...n, children: kids, count: kids.reduce((s, c) => s + c.count, n.page && test(n) ? 1 : 0) };
}

/** Temporary refusal: the page is not broken, it simply could not be read. */
export const refused = (p) => p.status === 429 || p.status === 503;

/** What the tree reveals. full: all linked pages were visited. */
export function insights(g, { full = false, hasSitemap = false, robots = null, blocks = null } = {}) {
  const all = [...g.pages.values()], out = [];
  const add = (sev, title, list, fix, label = () => '') => list.length && out.push({ sev, title: `${title} (${list.length})`, fix, where: list.map((p) => ({ url: p.url, label: label(p) })) });
  add('danger', 'Pages with errors', all.filter((p) => p.status >= 400 && !refused(p)), 'Fix the link or redirect the address.', (p) => 'Error ' + p.status);
  add('warn', 'Unreachable pages', all.filter((p) => p.visited && p.status === 0), 'Check that the server responds.');
  add('info', 'Pages the site refused to serve (too many requests)', all.filter(refused), 'Their state is unknown. Run again with a longer pause between pages.');
  if (hasSitemap) {
    add('warn', 'In the sitemap, but redirected', all.filter((p) => p.inSitemap && p.redirect), 'Put the final address in the sitemap.', (p) => '→ ' + p.redirect);
    add('warn', 'In the sitemap, but excluded from search engines (noindex)', all.filter((p) => p.inSitemap && p.noindex), 'Remove them from the sitemap, or drop the noindex.');
    if (robots && blocks) add('warn', 'In the sitemap, but blocked by robots.txt', all.filter((p) => p.inSitemap && blocks(robots, p.key)), 'The two instructions contradict each other: choose one.');
    if (full) add('warn', 'Orphan pages: in the sitemap, with no link to them', all.filter((p) => p.inSitemap && !p.linked && p.key !== '/'), 'Add a link to them from a page on the site.');
    add('info', 'Linked pages missing from the sitemap', all.filter((p) => p.visited && !p.inSitemap && !p.noindex && !p.redirect && !p.file && !p.key.includes('?') && p.status >= 200 && p.status < 300), 'Add them if they should appear in Google.');
  }
  return out;
}
