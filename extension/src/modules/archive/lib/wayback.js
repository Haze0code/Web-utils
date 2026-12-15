// Archives : appels à la Wayback Machine (archive.org) et mise en forme des résultats. Fonctions pures hors fetch.

export const cdxUrl = (url, limit = 1000) => 'https://web.archive.org/cdx/search/cdx?' + new URLSearchParams({ url, output: 'json', fl: 'timestamp,original,statuscode,mimetype,digest,length', collapse: 'digest', limit: String(-limit) });
export const snapshotUrl = (ts, url) => `https://web.archive.org/web/${ts}/${url}`;
export const rawUrl = (ts, url) => `https://web.archive.org/web/${ts}id_/${url}`;
export const saveUrl = (url) => 'https://web.archive.org/save/' + url;

/** Réponse JSON de l'API CDX -> [{ ts, date, url, status, mime, digest, length }]. */
export function parseCdx(json) {
  if (!Array.isArray(json) || json.length < 2) return [];
  const [head, ...rows] = json;
  const idx = Object.fromEntries(head.map((k, i) => [k, i]));
  return rows.map((r) => ({ ts: r[idx.timestamp], date: tsToDate(r[idx.timestamp]), url: r[idx.original], status: r[idx.statuscode], mime: r[idx.mimetype], digest: r[idx.digest], length: +r[idx.length] || 0 })).sort((a, b) => (a.ts < b.ts ? 1 : -1));
}

export function tsToDate(ts) {
  const s = String(ts).padEnd(14, '0');
  return new Date(Date.UTC(+s.slice(0, 4), +s.slice(4, 6) - 1, +s.slice(6, 8), +s.slice(8, 10), +s.slice(10, 12), +s.slice(12, 14)));
}

/** Regroupe les captures par année : [{ year, items }]. */
export function byYear(snaps) {
  const m = new Map();
  for (const s of snaps) { const y = s.date.getUTCFullYear(); if (!m.has(y)) m.set(y, []); m.get(y).push(s); }
  return [...m.entries()].sort((a, b) => b[0] - a[0]).map(([year, items]) => ({ year, items }));
}

/** Texte lisible d'un document HTML (lignes non vides, espaces normalisés). */
export function docText(doc) {
  doc.querySelectorAll('script,style,noscript,template,svg').forEach((e) => e.remove());
  const blocks = [];
  const walk = (el) => {
    for (const n of el.childNodes) {
      if (n.nodeType === 3) { const t = n.textContent.replace(/\s+/g, ' ').trim(); if (t) blocks.push(t); }
      else if (n.nodeType === 1) walk(n);
    }
  };
  if (doc.body) walk(doc.body);
  return blocks.join('\n');
}

export async function fetchSnapshots(url, { fetchImpl = globalThis.fetch, limit = 1000 } = {}) {
  const r = await fetchImpl(cdxUrl(url, limit), { credentials: 'omit' });
  if (!r.ok) throw new Error('archive.org a répondu ' + r.status);
  return parseCdx(await r.json());
}
