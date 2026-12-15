// Comparaison de deux sessions de capture : endpoints apparus, disparus, statuts et durées qui changent.
import { endpointKey } from './analysis.js';

function index(recs) {
  const m = new Map();
  for (const r of recs) {
    if (r.resourceType === 'WebSocket') continue;
    const k = endpointKey(r);
    const e = m.get(k) || { key: k, count: 0, statuses: new Set(), ms: [], bytes: 0 };
    e.count++;
    if (r.status) e.statuses.add(r.status);
    if (r.durationMs != null) e.ms.push(r.durationMs);
    e.bytes += r.encodedLength || 0;
    m.set(k, e);
  }
  return m;
}

const median = (a) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };

/** a = session de référence (ancienne), b = nouvelle. */
export function compareSessions(a, b) {
  const A = index(a), B = index(b);
  const added = [], removed = [], changed = [];
  for (const [k, e] of B) if (!A.has(k)) added.push({ key: k, count: e.count, statuses: [...e.statuses] });
  for (const [k, e] of A) if (!B.has(k)) removed.push({ key: k, count: e.count, statuses: [...e.statuses] });
  for (const [k, eb] of B) {
    const ea = A.get(k);
    if (!ea) continue;
    const sa = [...ea.statuses].sort().join(','), sb = [...eb.statuses].sort().join(',');
    const ma = median(ea.ms), mb = median(eb.ms);
    const slower = ma != null && mb != null && mb > ma * 1.5 && mb - ma > 100;
    const faster = ma != null && mb != null && mb < ma / 1.5 && ma - mb > 100;
    if (sa !== sb || slower || faster || ea.count !== eb.count) changed.push({ key: k, before: { count: ea.count, statuses: sa, ms: ma }, after: { count: eb.count, statuses: sb, ms: mb }, statusChanged: sa !== sb, slower, faster });
  }
  const rank = (x) => (x.statusChanged ? 0 : x.slower ? 1 : x.faster ? 2 : 3);
  changed.sort((x, y) => rank(x) - rank(y));
  return { added, removed, changed, totals: { before: a.length, after: b.length } };
}
