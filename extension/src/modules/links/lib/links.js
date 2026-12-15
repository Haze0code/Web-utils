// Liens : collecte (fonction autonome), vérification par lots et arborescence (fonctions pures).

export function collectLinks() {
  const host = location.hostname.replace(/^www\./, '');
  const map = new Map();
  const ids = new Set([...document.querySelectorAll('[id],[name]')].map((e) => e.id || e.getAttribute('name')));
  for (const a of document.querySelectorAll('a[href],area[href]')) {
    const raw = a.getAttribute('href').trim();
    let kind = 'web', url = raw;
    if (/^mailto:/i.test(raw)) kind = 'mailto';
    else if (/^tel:/i.test(raw)) kind = 'tel';
    else if (/^javascript:/i.test(raw)) kind = 'js';
    else if (raw.startsWith('#')) kind = 'anchor';
    else { try { url = new URL(raw, location.href).href; } catch { kind = 'invalid'; } }
    if (kind === 'web' && !/^https?:/i.test(url)) kind = 'other';
    let scope = '';
    if (kind === 'web') { const hh = new URL(url).hostname.replace(/^www\./, ''); scope = hh === host ? 'internal' : hh.endsWith('.' + host) ? 'subdomain' : 'external'; }
    if (kind === 'web' && new URL(url).pathname === location.pathname && new URL(url).hash && new URL(url).origin === location.origin) kind = 'anchor';
    const key = kind === 'web' ? url.replace(/#.*$/, '') : url;
    const cur = map.get(key);
    const text = (a.innerText || a.textContent || a.getAttribute('aria-label') || a.title || (a.querySelector('img') || {}).alt || '').replace(/\s+/g, ' ').trim().slice(0, 120);
    if (cur) { cur.count++; if (!cur.text && text) cur.text = text; continue; }
    const rel = (a.getAttribute('rel') || '').toLowerCase();
    const target = raw.startsWith('#') ? raw.slice(1) : (kind === 'anchor' ? new URL(url).hash.slice(1) : '');
    map.set(key, { url: key, kind, scope, text, rel, nofollow: /nofollow|sponsored|ugc/.test(rel), blank: a.target === '_blank', count: 1, brokenAnchor: kind === 'anchor' && target && target !== 'top' && !ids.has(decodeURIComponent(target)) });
  }
  return { url: location.href, links: [...map.values()] };
}

/** Vérifie des URL avec une concurrence limitée. onProgress(done, total, result). */
export async function checkLinks(urls, { fetchImpl = globalThis.fetch, concurrency = 6, timeoutMs = 10000, onProgress = () => {}, signal } = {}) {
  const results = new Map();
  let i = 0, done = 0;
  const one = async (url) => {
    const t0 = Date.now();
    const attempt = async (method) => {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), timeoutMs);
      if (signal) signal.addEventListener('abort', () => ctrl.abort(), { once: true });
      try { return await fetchImpl(url, { method, credentials: 'omit', redirect: 'follow', signal: ctrl.signal, cache: 'no-store' }); } finally { clearTimeout(timer); }
    };
    try {
      let r = await attempt('HEAD');
      if (r.status === 405 || r.status === 403 || r.status === 501 || r.status === 400) r = await attempt('GET');
      return { url, status: r.status, ok: r.ok, final: r.url && r.url !== url ? r.url : '', redirected: !!r.redirected, ms: Date.now() - t0 };
    } catch (e) {
      return { url, status: 0, ok: false, error: e && e.name === 'AbortError' ? 'délai dépassé' : 'inaccessible (réseau, DNS ou CORS)', ms: Date.now() - t0 };
    }
  };
  const worker = async () => {
    while (i < urls.length) {
      if (signal && signal.aborted) return;
      const url = urls[i++];
      const res = await one(url);
      results.set(url, res);
      onProgress(++done, urls.length, res);
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, urls.length) }, worker));
  return results;
}

export const statusClass = (r) => (!r ? 'pending' : r.status === 0 ? 'err' : r.status >= 400 ? 'bad' : r.redirected ? 'redir' : 'ok');

/** Arborescence des liens internes : { name, children: Map, count, url }. */
export function linkTree(urls) {
  const root = { name: '/', children: new Map(), count: 0 };
  for (const u of urls) {
    let p;
    try { p = new URL(u).pathname; } catch { continue; }
    let node = root;
    root.count++;
    for (const seg of p.split('/').filter(Boolean)) {
      if (!node.children.has(seg)) node.children.set(seg, { name: seg, children: new Map(), count: 0 });
      node = node.children.get(seg);
      node.count++;
    }
    node.url = u;
  }
  return root;
}

export function summarize(links) {
  const by = (f) => links.filter(f).length;
  return { total: links.length, internal: by((l) => l.scope === 'internal'), external: by((l) => l.scope === 'external' || l.scope === 'subdomain'), nofollow: by((l) => l.nofollow), mail: by((l) => l.kind === 'mailto' || l.kind === 'tel'), brokenAnchors: by((l) => l.brokenAnchor), empty: by((l) => !l.text && l.kind === 'web') };
}
