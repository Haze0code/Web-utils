// Sondes simples sur le site audité : robots.txt, sitemap, security.txt, et téléchargement de quelques pages utiles.
async function get(url, { fetchImpl, timeoutMs = 7000 }) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetchImpl(url, { credentials: 'omit', cache: 'no-store', redirect: 'follow', signal: ctrl.signal });
    const type = res.headers.get('content-type') || '';
    const text = res.ok ? (await res.text()).slice(0, 2_000_000) : '';
    return { ok: res.ok, status: res.status, type, text, finalUrl: res.url || url };
  } catch (e) {
    return { ok: false, status: 0, type: '', text: '', error: (e && e.message) || String(e) };
  } finally {
    clearTimeout(timer);
  }
}

const looksHtml = (r) => /html/i.test(r.type) || /^\s*<(?:!doctype|html)/i.test(r.text);

export async function probeSite(origin, { fetchImpl = globalThis.fetch } = {}) {
  const o = { fetchImpl };
  const [robots, secTxt] = await Promise.all([get(origin + '/robots.txt', o), get(origin + '/.well-known/security.txt', o)]);
  const robotsOk = robots.ok && !looksHtml(robots) && /(?:user-agent|disallow|allow|sitemap)\s*:/i.test(robots.text);
  const sitemapUrls = robotsOk ? [...robots.text.matchAll(/^\s*sitemap\s*:\s*(\S+)/gim)].map((m) => m[1]) : [];
  let sitemap = { found: false, url: '', urls: 0, index: false };
  for (const u of sitemapUrls.length ? sitemapUrls.slice(0, 2) : [origin + '/sitemap.xml']) {
    const s = await get(u, o);
    if (s.ok && /<(?:urlset|sitemapindex)\b/i.test(s.text)) {
      sitemap = { found: true, url: u, urls: (s.text.match(/<loc>/gi) || []).length, index: /<sitemapindex\b/i.test(s.text) };
      break;
    }
  }
  return {
    robots: { found: robotsOk, disallowAll: robotsOk && /^\s*disallow\s*:\s*\/\s*$/im.test(robots.text) && /user-agent\s*:\s*\*/i.test(robots.text), sitemaps: sitemapUrls.length },
    sitemap,
    securityTxt: { found: secTxt.ok && !looksHtml(secTxt) && /^\s*contact\s*:/im.test(secTxt.text) },
  };
}

/** Télécharge des pages (HTML) et les renvoie sous forme de texte ; les échecs sont ignorés. */
export async function fetchPages(urls, { fetchImpl = globalThis.fetch, limit = 5 } = {}) {
  const picked = [...new Set(urls)].slice(0, limit);
  const res = await Promise.all(picked.map((u) => get(u, { fetchImpl, timeoutMs: 8000 })));
  return res.map((r, i) => ({ url: picked[i], ok: r.ok && /html|xml/i.test(r.type + ' ' + r.text.slice(0, 50)), html: r.text, finalUrl: r.finalUrl })).filter((p) => p.ok);
}
