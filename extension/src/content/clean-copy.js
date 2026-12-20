// Copy events are synchronous. Load the rules only when the user opts in.
(() => {
  const key = 'url-cleaner:settings';
  let settings, rules, updated = false;
  function configure(value) {
    settings = value;
    if (settings?.copy && !rules) {
      import(chrome.runtime.getURL('src/modules/url-cleaner/rules.js')).then((module) => { rules = module; });
    }
  }
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes[key]) {
      updated = true;
      configure(changes[key].newValue);
    }
  });
  chrome.storage.local.get(key).then((values) => { if (!updated) configure(values[key]); });

  document.addEventListener('copy', (event) => {
    if (window.__wuCopyingLink || !settings?.copy || (settings.excluded?.includes(location.hostname) || settings.pausedPages?.includes(location.hostname)) || !rules || !chrome.runtime?.id ||
        !event.isTrusted || event.defaultPrevented || !event.clipboardData) return;
    const field = event.composedPath()[0];
    if (field.type === 'password') return;
    const text = field.selectionStart != null
      ? field.value.slice(field.selectionStart, field.selectionEnd)
      : window.getSelection()?.toString();
    if (!text || !/https?:\/\//i.test(text)) return;
    const result = rules.cleanText(text, settings);
    if (result.text === text) return;
    event.clipboardData.setData('text/plain', result.text);
    event.preventDefault();
    const entries = rules.historyEntries(result.links);
    if (entries.length && !chrome.extension.inIncognitoContext) {
      chrome.runtime.sendMessage({ type: 'url-cleaner:copy', entries }).catch(() => {});
    }
  });
})();
