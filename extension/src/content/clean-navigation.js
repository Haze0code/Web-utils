// Isolated world. Keep the original attributes in memory so disabling cleanup is reversible.
(() => {
  const key = 'url-cleaner:settings';
  let version = 0, clean, excluded, last, pending = false;
  const originals = new WeakMap();
  const observer = new MutationObserver((changes) => {
    if (!chrome.runtime?.id) return observer.disconnect();
    for (const change of changes) {
      if (change.type === 'attributes') patch(change.target);
      else for (const node of change.addedNodes) if (node.nodeType === 1) scan(node);
    }
  });

  function result(url) {
    if (!clean || !/^https?:\/\//i.test(url) || url.length > 16384 || !/[?#]/.test(url)) return;
    let source;
    try { source = new URL(url); } catch { return; }
    if (excluded.has(source.hostname) || /[?&][^=&?#]*%[^=&?#]*[=&]/.test(url)) return;
    if (source.username || source.password) return;
    const next = clean(url);
    // Never switch origin or change the page route behind a site's back.
    if (next.signed || next.unwrapped || !next.removed.length || new URL(next.url).pathname !== source.pathname) return;
    return next;
  }

  function patch(a) {
    if (!(a instanceof HTMLAnchorElement)) return;
    const previous = originals.get(a);
    if (previous && a.getAttribute('href') === previous.cleaned) return;
    originals.delete(a);
    if (a.hasAttribute('download') || a.isContentEditable || !a.getAttribute('href') ||
        a.getAttribute('href').startsWith('#')) return;
    if (a.getAttribute('href').length > 16384) return;
    const next = result(a.href);
    if (!next) return;
    originals.set(a, { raw: a.getAttribute('href'), from: a.href, cleaned: next.url, removed: next.removed });
    a.href = next.url;
  }

  function scan(node) {
    patch(node);
    for (const a of node.querySelectorAll('a[href]')) patch(a);
  }

  function record(from, to, removed, mode) {
    if (chrome.runtime?.id && !chrome.extension.inIncognitoContext) {
      chrome.runtime.sendMessage({ type: 'url-cleaner:replaced', from, to, removed, mode }).catch(() => {});
    }
  }

  function address() {
    pending = false;
    if (!chrome.runtime?.id || !clean || window !== top || last === location.href) return;
    const from = last = location.href;
    const next = result(from);
    if (!next) return;
    try {
      history.replaceState(history.state, '', next.url);
      last = location.href;
      record(from, last, next.removed, 'dynamic');
    } catch { /* A sandboxed page or Chrome's navigation throttle may reject the change. */ }
  }

  function changed() {
    if (!pending && clean) {
      pending = true;
      queueMicrotask(address);
    }
  }
  window.navigation?.addEventListener('currententrychange', changed);
  for (const event of ['popstate', 'hashchange', 'pageshow']) addEventListener(event, changed);
  for (const event of ['click', 'auxclick', 'contextmenu']) {
    addEventListener(event, (e) => {
      if (!clean || !chrome.runtime?.id || !e.isTrusted) return;
      const a = e.composedPath().find((node) => node instanceof HTMLAnchorElement);
      if (!a) return;
      patch(a);
      const old = originals.get(a);
      if (old && event !== 'contextmenu') record(old.from, old.cleaned, old.removed, 'link');
    }, true);
  }

  async function configure(settings) {
    const current = ++version;
    observer.disconnect();
    if (clean) {
      for (const a of document.querySelectorAll('a[href]')) {
        const old = originals.get(a);
        if (old && old.cleaned === a.getAttribute('href')) a.setAttribute('href', old.raw);
        originals.delete(a);
      }
    }
    clean = last = null;
    excluded = new Set(settings?.excluded || []);
    if (!settings?.enabled || settings.dynamic === false || excluded.has(location.hostname) || settings.pausedPages?.includes(location.hostname)) return;
    const rules = await import(chrome.runtime.getURL('src/modules/url-cleaner/rules.js'));
    if (version !== current) return;
    const options = settings;
    clean = (url) => rules.cleanLink(url, options);
    address();
    scan(document);
    observer.observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ['href'] });
  }
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes[key]) configure(changes[key].newValue).catch(() => {});
  });
  chrome.storage.local.get(key).then((values) => {
    if (!version) return configure(values[key]);
  }).catch(() => {});
})();
