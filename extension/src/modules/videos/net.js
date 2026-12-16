// Network access of the Videos module: direct reading, then through the page itself when the site refuses outside requests.
import { politeFetch } from '../tree/lib/tree.js';

/** Start of a response: stops at n bytes even if the server sends everything. */
async function firstBytes(r, n) {
  const rd = r.body.getReader(), parts = [];
  let size = 0;
  while (size < n) { const { done, value } = await rd.read(); if (done) break; parts.push(value); size += value.length; }
  rd.cancel().catch(() => {});
  const o = new Uint8Array(size);
  let p = 0;
  for (const x of parts) { o.set(x, p); p += x.length; }
  return o.subarray(0, n);
}

/** Reading from the frame that contains the player (self-contained function). */
async function readInFrame(url, range, peek, max) {
  try {
    const r = await fetch(url, range ? { headers: { Range: 'bytes=' + range[0] + '-' + range[1] } } : {});
    if (!r.ok) return { error: 'HTTP ' + r.status, status: r.status };
    if (peek) { const o = { b64: '', range: r.headers.get('content-range') || '', len: r.status === 206 ? 0 : +r.headers.get('content-length') || 0, type: r.headers.get('content-type') || '' }; r.body && r.body.cancel(); return o; }
    let b;
    if (max) {
      const rd = r.body.getReader(), got = [];
      while (got.length < max) { const { done, value } = await rd.read(); if (done) break; for (let i = 0; i < value.length && got.length < max; i++) got.push(value[i]); }
      rd.cancel().catch(() => {});
      b = Uint8Array.from(got);
    } else b = new Uint8Array(await r.arrayBuffer());
    let s = '';
    for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000));
    return { b64: btoa(s), range: r.headers.get('content-range') || '', type: r.headers.get('content-type') || '', url: r.url };
  } catch (e) { return { error: String((e && e.message) || e) }; }
}

export function makeNet({ tabId, frameId, signal = null, onWait = () => {}, tries = 3 }) {
  const polite = politeFetch(fetch.bind(globalThis), { onWait, tries });
  const refusal = (r) => Object.assign(new Error('The server refuses this file (error ' + r.status + ').'), { status: r.status, retryAfter: +r.headers.get('retry-after') || 0 });
  let viaPage = false;
  const size = (h) => +(/\/(\d+)$/.exec(h || '') || [])[1] || 0;
  // peek: headers only. Otherwise a server that ignores "Range" would send the whole video.
  async function direct(url, range, peek = false) {
    const s = signal ? AbortSignal.any([signal, AbortSignal.timeout(60000)]) : AbortSignal.timeout(60000);
    const r = await polite(url, { credentials: 'include', signal: s, headers: range ? { Range: `bytes=${range[0]}-${range[1]}` } : {} });
    if (!r.ok) throw refusal(r);
    if (peek) { const o = { total: size(r.headers.get('content-range')) || (r.status === 206 ? 0 : +r.headers.get('content-length') || 0), type: r.headers.get('content-type') || '' }; if (r.body) r.body.cancel().catch(() => {}); return o; }
    return { bytes: new Uint8Array(await r.arrayBuffer()), total: size(r.headers.get('content-range')), type: r.headers.get('content-type') || '', url: r.url };
  }
  async function inPage(url, range, peek = false) {
    const [res] = await chrome.scripting.executeScript({ target: { tabId, frameIds: [frameId || 0] }, func: readInFrame, args: [url, range || null, peek] });
    const r = res && res.result;
    if (!r || r.error) throw new Error('The page cannot read this file' + (r ? ' (' + r.error + ')' : '') + '.');
    return { bytes: Uint8Array.from(atob(r.b64), (c) => c.charCodeAt(0)), total: size(r.range) || r.len || 0, type: r.type, url: r.url };
  }
  async function get(url, range = null, peek = false) {
    if (viaPage) { try { return await inPage(url, range, peek); } catch { viaPage = false; } }
    try { return await direct(url, range, peek); } catch (e) {
      if (signal && signal.aborted) throw Object.assign(new Error('Stopped'), { name: 'AbortError' });
      // 404, 410: the page would not do any better.
      if (tabId == null || e.status === 404 || e.status === 410) throw e;
      try { const r = await inPage(url, range, peek); viaPage = true; return r; } catch { throw e.status ? e : new Error('Unreadable file: ' + e.message); }
    }
  }
  /** Start of a file, for the diagnosis: { bytes, type, status, via }. The error carries status and retryAfter. */
  async function sample(url, n) {
    let first;
    try {
      const r = await polite(url, { credentials: 'include', signal: AbortSignal.timeout(20000), headers: { Range: `bytes=0-${n - 1}` } });
      // 416: file shorter than the range, or server that refuses ranges.
      const ok = r.status === 416 ? await polite(url, { credentials: 'include', signal: AbortSignal.timeout(20000) }) : r;
      if (!ok.ok) throw refusal(ok);
      return { bytes: await firstBytes(ok, n), type: ok.headers.get('content-type') || '', status: ok.status, via: 'direct' };
    } catch (e) { first = e; }
    if (tabId != null && ![404, 410, 429].includes(first.status)) {
      const res = await chrome.scripting.executeScript({ target: { tabId, frameIds: [frameId || 0] }, func: readInFrame, args: [url, [0, n - 1], false, n] }).catch(() => null);
      const r = res && res[0] && res[0].result;
      if (r && !r.error) return { bytes: Uint8Array.from(atob(r.b64), (c) => c.charCodeAt(0)), type: r.type, status: 200, via: 'page' };
      if (!first.status && r && r.status) first = Object.assign(new Error('refused'), { status: r.status });
    }
    if (!first.status) first = new Error(first.name === 'TimeoutError' ? 'The server did not respond within 20 seconds.' : '');
    throw first;
  }
  return {
    get, sample,
    async manifest(url) {
      const response = await get(url);
      return { text: new TextDecoder().decode(response.bytes), url: response.url || url };
    },
    /** File type and size from headers. A direct file can be downloaded by Chrome. */
    async head(u) { const r = await get(u, [0, 1], true); return { size: r.total, type: r.type, direct: !viaPage }; },
  };
}
