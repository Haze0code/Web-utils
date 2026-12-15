// Historique des scores par site (SEO, Sécurité, Performance, Accessibilité, RGPD), gardé localement.
export const HISTORY_KEY = 'history:scores';
const MAX_PER_SITE = 200;
export const KINDS = { seo: 'SEO', security: 'Sécurité', perf: 'Performance', a11y: 'Accessibilité', gdpr: 'RGPD' };

export function addEntry(all, host, entry, max = MAX_PER_SITE) {
  const list = (all[host] || []).concat(entry);
  // Deux analyses du même type à moins d'une minute : on garde la dernière.
  const prev = list[list.length - 2];
  if (prev && prev.kind === entry.kind && entry.at - prev.at < 60000) list.splice(list.length - 2, 1);
  all[host] = list.slice(-max);
  return all;
}

export async function recordScore(url, kind, score, extra = {}) {
  let host = '';
  try { host = new URL(url).hostname.replace(/^www\./, ''); } catch { return; }
  if (!host || score == null) return;
  const all = (await chrome.storage.local.get(HISTORY_KEY))[HISTORY_KEY] || {};
  await chrome.storage.local.set({ [HISTORY_KEY]: addEntry(all, host, { kind, score, at: Date.now(), path: new URL(url).pathname, ...extra }) });
}

/** Dernier score de chaque type, et l'évolution par rapport au précédent. */
export function latest(list) {
  const out = {};
  for (const k of Object.keys(KINDS)) {
    const xs = list.filter((e) => e.kind === k);
    if (!xs.length) continue;
    const last = xs[xs.length - 1], prev = xs[xs.length - 2];
    out[k] = { score: last.score, at: last.at, delta: prev ? last.score - prev.score : null, count: xs.length, series: xs.map((e) => e.score) };
  }
  return out;
}
