// Script de contenu minimal : retient l'élément sous le dernier clic droit, pour les actions du menu
// contextuel de Web-utils. Ne lit rien d'autre et n'envoie rien.
(() => {
  if (window.__wuCtxListener) return;
  window.__wuCtxListener = true;
  document.addEventListener('contextmenu', (e) => { window.__wuCtx = e.target && e.target.nodeType === 1 ? e.target : e.target && e.target.parentElement; }, true);
})();
