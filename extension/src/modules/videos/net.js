// Accès réseau du module Vidéos : lecture directe, puis par la page elle-même quand le site refuse les demandes venues d'ailleurs.
import { politeFetch } from '../tree/lib/tree.js';

/** Début d'une réponse : s'arrête à n octets même si le serveur envoie tout. */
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

/** Lecture depuis le cadre qui contient le lecteur (fonction autonome). */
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
    return { b64: btoa(s), range: r.headers.get('content-range') || '', type: r.headers.get('content-type') || '' };
  } catch (e) { return { error: String((e && e.message) || e) }; }
}

export function makeNet({ tabId, frameId, signal = null, onWait = () => {}, tries = 3 }) {
  const polite = politeFetch(fetch.bind(globalThis), { onWait, tries });
  const refusal = (r) => Object.assign(new Error('Le serveur refuse ce fichier (erreur ' + r.status + ').'), { status: r.status, retryAfter: +r.headers.get('retry-after') || 0 });
  let viaPage = false;
  const size = (h) => +(/\/(\d+)$/.exec(h || '') || [])[1] || 0;
  // peek : seulement les en-têtes. Un serveur qui ignore « Range » enverrait sinon toute la vidéo.
  async function direct(url, range, peek = false) {
    const s = signal ? AbortSignal.any([signal, AbortSignal.timeout(60000)]) : AbortSignal.timeout(60000);
    const r = await polite(url, { credentials: 'include', signal: s, headers: range ? { Range: `bytes=${range[0]}-${range[1]}` } : {} });
    if (!r.ok) throw refusal(r);
    if (peek) { const o = { total: size(r.headers.get('content-range')) || (r.status === 206 ? 0 : +r.headers.get('content-length') || 0), type: r.headers.get('content-type') || '' }; if (r.body) r.body.cancel().catch(() => {}); return o; }
    return { bytes: new Uint8Array(await r.arrayBuffer()), total: size(r.headers.get('content-range')), type: r.headers.get('content-type') || '' };
  }
  async function inPage(url, range, peek = false) {
    const [res] = await chrome.scripting.executeScript({ target: { tabId, frameIds: [frameId || 0] }, func: readInFrame, args: [url, range || null, peek] });
    const r = res && res.result;
    if (!r || r.error) throw new Error('La page n\'arrive pas à lire ce fichier' + (r ? ' (' + r.error + ')' : '') + '.');
    return { bytes: Uint8Array.from(atob(r.b64), (c) => c.charCodeAt(0)), total: size(r.range) || r.len || 0, type: r.type };
  }
  async function get(url, range = null, peek = false) {
    if (viaPage) { try { return await inPage(url, range, peek); } catch { viaPage = false; } }
    try { return await direct(url, range, peek); } catch (e) {
      if (signal && signal.aborted) throw Object.assign(new Error('Arrêté'), { name: 'AbortError' });
      // 404, 410 : la page n'y arriverait pas mieux.
      if (tabId == null || e.status === 404 || e.status === 410) throw e;
      try { const r = await inPage(url, range, peek); viaPage = true; return r; } catch { throw e.status ? e : new Error('Fichier illisible : ' + e.message); }
    }
  }
  /** Début d'un fichier, pour le diagnostic : { bytes, type, status, via }. L'erreur porte status et retryAfter. */
  async function sample(url, n) {
    let first;
    try {
      const r = await polite(url, { credentials: 'include', signal: AbortSignal.timeout(20000), headers: { Range: `bytes=0-${n - 1}` } });
      // 416 : fichier plus court que la plage, ou serveur qui refuse les plages.
      const ok = r.status === 416 ? await polite(url, { credentials: 'include', signal: AbortSignal.timeout(20000) }) : r;
      if (!ok.ok) throw refusal(ok);
      return { bytes: await firstBytes(ok, n), type: ok.headers.get('content-type') || '', status: ok.status, via: 'direct' };
    } catch (e) { first = e; }
    if (tabId != null && ![404, 410, 429].includes(first.status)) {
      const res = await chrome.scripting.executeScript({ target: { tabId, frameIds: [frameId || 0] }, func: readInFrame, args: [url, [0, n - 1], false, n] }).catch(() => null);
      const r = res && res[0] && res[0].result;
      if (r && !r.error) return { bytes: Uint8Array.from(atob(r.b64), (c) => c.charCodeAt(0)), type: r.type, status: 200, via: 'page' };
      if (!first.status && r && r.status) first = Object.assign(new Error('refus'), { status: r.status });
    }
    if (!first.status) first = new Error(first.name === 'TimeoutError' ? 'Le serveur n\'a pas répondu en 20 secondes.' : '');
    throw first;
  }
  return {
    get, sample,
    text: async (u) => new TextDecoder().decode((await get(u)).bytes),
    /** Type et taille d'un fichier, sans lire le contenu. direct : Chrome peut le télécharger sans aide. */
    async head(u) { const r = await get(u, [0, 1], true); return { size: r.total, type: r.type, direct: !viaPage }; },
  };
}
