// Minimal content script: remembers the element under the last right click, for the actions of the
// Web-utils context menu. Reads nothing else and sends nothing.
(() => {
  if (window.__wuCtxListener) return;
  window.__wuCtxListener = true;
  document.addEventListener('contextmenu', (e) => { window.__wuCtx = e.target && e.target.nodeType === 1 ? e.target : e.target && e.target.parentElement; }, true);
})();
