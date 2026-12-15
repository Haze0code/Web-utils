// Accès à l'onglet actif et exécution de code dans la page.
export async function getActiveTab() {
  const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  return tab || null;
}

export function isInjectable(url) {
  if (!url) return false;
  if (!/^(https?|file|ftp):/i.test(url)) return false;
  return !/^https:\/\/(chromewebstore\.google\.com|chrome\.google\.com\/webstore)/i.test(url);
}

export function hostOf(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
}

/** Injecte une liste de fichiers (scripts classiques) dans l'onglet. */
export async function inject(tabId, files) {
  await chrome.scripting.executeScript({ target: { tabId }, files });
}

/** Appelle globalThis.__WU[method](...args) dans la page et renvoie le résultat. */
export async function callPage(tabId, method, ...args) {
  const [res] = await chrome.scripting.executeScript({
    target: { tabId },
    func: (m, a) => {
      const api = globalThis.__WU;
      if (!api || typeof api[m] !== 'function') return { __error: 'non-injecte' };
      try {
        return api[m](...a);
      } catch (e) {
        return { __error: String((e && e.message) || e) };
      }
    },
    args: [method, args],
  });
  const value = res ? res.result : undefined;
  if (value && value.__error) throw new Error(value.__error);
  return value;
}

/** Attend la fin du chargement d'un onglet après une navigation demandée. */
export function waitForLoad(tabId, timeoutMs = 20000) {
  return new Promise((resolve) => {
    let seenLoading = false;
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      chrome.tabs.onUpdated.removeListener(listener);
      resolve();
    };
    const listener = (id, info) => {
      if (id !== tabId) return;
      if (info.status === 'loading') seenLoading = true;
      if (info.status === 'complete' && seenLoading) finish();
    };
    const timer = setTimeout(finish, timeoutMs);
    chrome.tabs.onUpdated.addListener(listener);
  });
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
