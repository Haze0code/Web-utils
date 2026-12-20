(() => {
  const key = 'consent:settings';
  const frame = window !== top;
  if (frame && !/(^|\.)(?:consensu\.org|quantcast\.com|cookiebot\.com|didomi\.io|onetrust\.com|privacy-mgmt\.com)$/.test(location.hostname)) return;
  let generation = 0, timer, wake, rules, site, enabled = false, attempts = 0;
  let acted = new WeakSet();
  let finished = false;
  const observer = new MutationObserver(schedule);
  function schedule() {
    if (!enabled || timer) return;
    timer = setTimeout(scan, 180);
  }

  function scan() {
    timer = null;
    if (!enabled || !chrome.runtime?.id || document.visibilityState !== 'visible' ||
        document.prerendering || attempts >= 45) return;
    const roots = document.querySelectorAll(rules.containers);
    for (const root of roots) {
      if (root.shadowRoot) observe(root.shadowRoot);
      const step = rules.decide(root);
      if (!step || acted.has(step.el)) continue;
      acted.add(step.el);
      attempts++;
      step.el.click();
      if (step.action === 'manage' || step.action === 'adjust') {
        schedule();
      } else {
        if (!chrome.extension.inIncognitoContext) {
          // A click is observable, the site's actual decision is not.
          setTimeout(() => {
            if (!chrome.runtime?.id) return;
            const pending = root.isConnected && root.getClientRects().length > 0 &&
              getComputedStyle(root).visibility !== 'hidden';
            chrome.runtime.sendMessage({ type: 'consent:decision', action: step.action, pending }).catch(() => {});
          }, 900);
        }
        // Never repeat a decision if the site ignores an untrusted click.
        finished = true;
        stop();
      }
      break;
    }
  }

  function observe(target) {
    observer.observe(target, { childList: true, subtree: true, attributes: true,
      attributeFilter: ['hidden', 'open', 'aria-hidden', 'aria-checked', 'aria-expanded', 'disabled', 'class', 'style'] });
  }
  function stop() {
    observer.disconnect();
    clearTimeout(timer);
    clearTimeout(wake);
    timer = null;
    enabled = false;
  }
  async function configure(value = {}) {
    const current = ++generation;
    stop();
    if (finished || value.enabled === false || !chrome.runtime?.id) return;
    if (value.until > Date.now()) {
      wake = setTimeout(() => configure(value), Math.min(value.until - Date.now() + 50, 3600000));
      return;
    }
    site = (await chrome.runtime.sendMessage({ type: 'consent:site' }))?.site;
    if (!site || value.excluded?.includes(site) || current !== generation) return;
    rules = await import(chrome.runtime.getURL('src/modules/gdpr/lib/minimum.js'));
    if (current !== generation) return;
    enabled = true;
    acted = new WeakSet();
    attempts = 0;
    observe(document);
    schedule();
  }

  document.addEventListener('visibilitychange', schedule);
  document.addEventListener('click', (e) => {
    if (e.isTrusted && enabled && e.composedPath().some((el) => el.matches?.(rules.containers))) {
      finished = true;
      stop();
    }
  }, true);
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local' || !changes[key]) return;
    const { oldValue, newValue } = changes[key];
    if (newValue?.enabled === oldValue?.enabled && newValue?.until === oldValue?.until &&
        JSON.stringify(newValue?.excluded) === JSON.stringify(oldValue?.excluded)) return;
    configure(newValue).catch(() => {});
  });
  chrome.storage.local.get(key).then((values) => {
    if (!generation) return configure(values[key]);
  }).catch(() => {});
})();
