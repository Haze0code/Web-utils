// Exécution d'une extraction : page courante, ou plusieurs pages en suivant la pagination détectée.
import { callPage, inject, sleep, waitForLoad } from '../../core/page.js';
import { DETECTOR_FILES } from './inject.js';

/** Appelle la page ; si les détecteurs ont disparu (rechargement), on les réinjecte et on réessaie. */
export async function safeCall(tabId, method, ...args) {
  try {
    return await callPage(tabId, method, ...args);
  } catch (e) {
    if (!/non-injecte|Cannot access|No tab|Frame with ID/i.test(String(e && e.message))) throw e;
    await inject(tabId, DETECTOR_FILES);
    return callPage(tabId, method, ...args);
  }
}

export async function scanTab(tabId) {
  await inject(tabId, DETECTOR_FILES);
  return callPage(tabId, 'detect');
}

const jaccard = (a, b) => {
  const A = new Set(a);
  const B = new Set(b);
  let inter = 0;
  for (const x of A) if (B.has(x)) inter++;
  return A.size + B.size - inter ? inter / (A.size + B.size - inter) : 0;
};

/** Retrouve, sur une nouvelle page, la suggestion équivalente à celle que l'utilisateur a choisie. */
export function matchSource(suggestions, source) {
  const exact = suggestions.find((s) => s.signature === source.signature);
  if (exact) return exact;
  const keys = source.columns.map((c) => c.key);
  let best = null;
  let bestScore = 0;
  for (const s of suggestions) {
    if (s.kind !== source.kind) continue;
    const score = jaccard(keys, s.columns.map((c) => c.key));
    if (score > bestScore) (best = s), (bestScore = score);
  }
  return bestScore >= 0.6 ? best : null;
}

/**
 * opts : { multi: bool, maxPages, delay }
 * Renvoie { rows, pages, reason, restored }. Les lignes sont indexées par clé de colonne.
 */
export async function runExtraction({ tab, source, opts, onProgress, shouldStop }) {
  const tabId = tab.id;
  const startUrl = tab.url;
  const rows = [];
  const seen = new Set();
  const addRows = (list) => {
    let added = 0;
    for (const r of list) {
      const k = JSON.stringify(r);
      if (seen.has(k)) continue;
      seen.add(k);
      rows.push(r);
      added++;
    }
    return added;
  };

  let pages = 1;
  const scrollInfo = [];

  // Défilement : charge tout ce qui n'apparaît qu'en descendant (scroll infini, liste virtualisée, zone à défilement interne, « charger plus »).
  const harvest = async (sourceId) => {
    const poll = setInterval(async () => {
      try {
        const st = await callPage(tabId, 'harvestStatus');
        if (st) onProgress({ pages, rows: Math.max(rows.length, st.rows), phase: st.phase || 'défilement' });
        if (shouldStop()) await callPage(tabId, 'stopHarvest');
      } catch {
        /* page en cours de navigation : on réessaie au prochain tour */
      }
    }, 500);
    try {
      return await safeCall(tabId, 'harvest', sourceId, { maxMs: (opts.scrollSeconds || 60) * 1000, pause: 500 });
    } finally {
      clearInterval(poll);
    }
  };
  const read = async (sourceId) => {
    if (opts.scroll) {
      const h = await harvest(sourceId);
      if (h && !h.error) {
        scrollInfo.push(h);
        return h;
      }
    }
    return safeCall(tabId, 'extract', sourceId);
  };
  const scrollNote = () => {
    if (!scrollInfo.length) return '';
    const rounds = scrollInfo.reduce((n, h) => n + h.rounds, 0);
    const clicks = scrollInfo.reduce((n, h) => n + (h.clicks || 0), 0);
    const last = scrollInfo[scrollInfo.length - 1];
    return ` · défilement : ${rounds} étape${rounds > 1 ? 's' : ''}${clicks ? ', ' + clicks + ' clic' + (clicks > 1 ? 's' : '') + ' sur « charger plus »' : ''}, ${last.reason}${last.virtualized ? ' (liste virtualisée)' : ''}`;
  };

  const first = await read(source.id);
  if (!first || first.error) throw new Error(first && first.error ? first.error : 'extraction impossible');
  addRows(first.rows);
  onProgress({ pages, rows: rows.length });
  if (!opts.multi) return { rows, pages, reason: 'page courante' + scrollNote(), restored: false, scrolled: scrollInfo.length > 0 };

  let reason = 'limite de pages atteinte';
  let navigated = false;
  let restored = false;

  // On remet l'onglet là où l'utilisateur l'avait laissé, quoi qu'il arrive.
  const restore = async () => {
    if (!navigated) return false;
    try {
      const loaded = waitForLoad(tabId);
      await chrome.tabs.update(tabId, { url: startUrl });
      await loaded;
      return true;
    } catch {
      return false;
    }
  };

  try {
  while (pages < opts.maxPages) {
    if (shouldStop()) {
      reason = 'arrêté';
      break;
    }
    const pag = await safeCall(tabId, 'detectPagination');
    if (!pag || pag.type === 'none') {
      reason = 'plus de page suivante';
      break;
    }
    await sleep(opts.delay);
    if (shouldStop()) {
      reason = 'arrêté';
      break;
    }

    // Le défilement a déjà cliqué sur « charger plus » autant que possible.
    if (pag.type === 'load-more' && opts.scroll) {
      reason = 'tout chargé';
      break;
    }

    let result;
    if (pag.type === 'next-link') {
      const loaded = waitForLoad(tabId);
      await chrome.tabs.update(tabId, { url: pag.href });
      navigated = true;
      await loaded;
      await sleep(400);
      const scan = await scanTab(tabId);
      const match = matchSource(scan.suggestions, source);
      if (!match) {
        reason = 'liste introuvable sur la page suivante';
        break;
      }
      result = await read(match.id);
    } else {
      // Bouton « suivant » ou « charger plus » : on clique puis on relit la page.
      const clicked = await safeCall(tabId, 'click', pag.selector);
      if (!clicked) {
        reason = 'bouton suivant inactif';
        break;
      }
      await sleep(Math.max(1200, opts.delay));
      try {
        result = await callPage(tabId, 'extract', source.id);
        if (result && result.error) throw new Error(result.error);
      } catch {
        // La page a été rechargée : on redétecte.
        const scan = await scanTab(tabId);
        const match = matchSource(scan.suggestions, source);
        if (!match) {
          reason = 'liste introuvable après le clic';
          break;
        }
        result = await callPage(tabId, 'extract', match.id);
      }
    }

    if (!result || result.error) {
      reason = 'erreur : ' + (result && result.error);
      break;
    }
    const added = addRows(result.rows);
    if (added === 0) {
      reason = 'plus de nouvelles lignes';
      break;
    }
    pages++;
    onProgress({ pages, rows: rows.length });
  }
  } finally {
    restored = await restore();
  }
  return { rows, pages, reason: reason + scrollNote(), restored, scrolled: scrollInfo.length > 0 };
}
