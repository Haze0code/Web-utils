// Running an extraction: current page, or several pages following the detected pagination.
import { callPage, inject, sleep, waitForLoad } from '../../core/page.js';
import { DETECTOR_FILES } from './inject.js';

/** Calls the page; if the detectors are gone (reload), reinjects them and retries. */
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

/** Finds, on a new page, the suggestion equivalent to the one the user chose. */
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
 * opts: { multi: bool, maxPages, delay }
 * Returns { rows, pages, reason, restored }. Rows are indexed by column key.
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

  // Scrolling: loads everything that only appears on the way down (infinite scroll, virtualized list, area with inner scrolling, "load more").
  const harvest = async (sourceId) => {
    const poll = setInterval(async () => {
      try {
        const st = await callPage(tabId, 'harvestStatus');
        if (st) onProgress({ pages, rows: Math.max(rows.length, st.rows), phase: st.phase || 'scroll' });
        if (shouldStop()) await callPage(tabId, 'stopHarvest');
      } catch {
        /* page navigating: retry on the next round */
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
    return ` · scrolling: ${rounds} step${rounds > 1 ? 's' : ''}${clicks ? ', ' + clicks + ' clic' + (clicks > 1 ? 's' : '') + ' on "load more"' : ''}, ${last.reason}${last.virtualized ? ' (virtualized list)' : ''}`;
  };

  const first = await read(source.id);
  if (!first || first.error) throw new Error(first && first.error ? first.error : 'extraction failed');
  addRows(first.rows);
  onProgress({ pages, rows: rows.length });
  if (!opts.multi) return { rows, pages, reason: 'current page' + scrollNote(), restored: false, scrolled: scrollInfo.length > 0 };

  let reason = 'page limit reached';
  let navigated = false;
  let restored = false;

  // Put the tab back where the user had left it, whatever happens.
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
      reason = 'stopped';
      break;
    }
    const pag = await safeCall(tabId, 'detectPagination');
    if (!pag || pag.type === 'none') {
      reason = 'no next page';
      break;
    }
    await sleep(opts.delay);
    if (shouldStop()) {
      reason = 'stopped';
      break;
    }

    // Scrolling has already clicked "load more" as many times as possible.
    if (pag.type === 'load-more' && opts.scroll) {
      reason = 'everything loaded';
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
        reason = 'list not found on the next page';
        break;
      }
      result = await read(match.id);
    } else {
      // "Next" or "load more" button: click, then read the page again.
      const clicked = await safeCall(tabId, 'click', pag.selector);
      if (!clicked) {
        reason = 'next button disabled';
        break;
      }
      await sleep(Math.max(1200, opts.delay));
      try {
        result = await callPage(tabId, 'extract', source.id);
        if (result && result.error) throw new Error(result.error);
      } catch {
        // The page was reloaded: detect again.
        const scan = await scanTab(tabId);
        const match = matchSource(scan.suggestions, source);
        if (!match) {
          reason = 'list not found after the click';
          break;
        }
        result = await callPage(tabId, 'extract', match.id);
      }
    }

    if (!result || result.error) {
      reason = 'error: ' + (result && result.error);
      break;
    }
    const added = addRows(result.rows);
    if (added === 0) {
      reason = 'no new rows';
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
