// Signal collection: a function injected into the page's "MAIN" world (to read its global variables),
// and fetching the document's response headers.

/**
 * WARNING: runs in the page through chrome.scripting.executeScript({ func, world: 'MAIN' }).
 * It must be self-contained (no reference to the module's variables).
 */
export function collectInPage(paths, htmlLimit) {
  const out = { assets: [], metas: {}, globals: {}, cookies: [], html: '', title: document.title || '', url: location.href, truncated: false };
  const abs = (u) => {
    try {
      return new URL(u, location.href).href;
    } catch {
      return '';
    }
  };
  document.querySelectorAll('script[src]').forEach((e) => out.assets.push(abs(e.getAttribute('src'))));
  document.querySelectorAll('link[href]').forEach((e) => {
    const rel = (e.getAttribute('rel') || '').toLowerCase();
    if (/stylesheet|preload|modulepreload|prefetch/.test(rel)) out.assets.push(abs(e.getAttribute('href')));
  });
  document.querySelectorAll('iframe[src]').forEach((e) => out.assets.push(abs(e.getAttribute('src'))));
  out.assets = [...new Set(out.assets.filter(Boolean))].slice(0, 600);
  document.querySelectorAll('meta[name], meta[property]').forEach((e) => {
    const k = (e.getAttribute('name') || e.getAttribute('property') || '').toLowerCase();
    if (k && !(k in out.metas)) out.metas[k] = (e.getAttribute('content') || '').slice(0, 300);
  });
  for (const path of paths) {
    try {
      let v = window;
      for (const part of path.split('.')) {
        if (v == null) break;
        v = v[part];
      }
      if (v == null) continue;
      out.globals[path] = typeof v === 'string' || typeof v === 'number' ? String(v).slice(0, 80) : true;
    } catch {
      /* access denied or faulty getter: variable ignored */
    }
  }
  try {
    out.cookies = document.cookie.split(';').map((c) => c.split('=')[0].trim()).filter(Boolean);
  } catch {
    /* cookies not accessible */
  }
  let html = document.documentElement ? document.documentElement.outerHTML : '';
  if (html.length > htmlLimit) {
    html = html.slice(0, htmlLimit);
    out.truncated = true;
  }
  out.html = html;
  return out;
}

/** Headers of the document's response (no cookies, body not downloaded). Returns {} on failure. */
export async function fetchHeaders(url, { fetchImpl = globalThis.fetch, timeoutMs = 8000 } = {}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetchImpl(url, { credentials: 'omit', cache: 'no-store', redirect: 'follow', signal: ctrl.signal });
    const headers = {};
    res.headers.forEach((v, k) => (headers[k.toLowerCase()] = v));
    ctrl.abort(); // no need to download the page: only the headers matter
    return { headers, status: res.status, finalUrl: res.url || url };
  } catch (e) {
    return { headers: {}, error: (e && e.message) || String(e) };
  } finally {
    clearTimeout(timer);
  }
}
