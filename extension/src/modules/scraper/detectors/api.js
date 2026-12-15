// Point d'entrée côté page : appelé par le panneau via chrome.scripting.executeScript.
// Toutes les valeurs renvoyées doivent être sérialisables en JSON.
(function () {
  const WU = globalThis.__WU;
  const HL_ID = '__wu_highlight_layer__';

  WU.detect = () => {
    const t0 = Date.now();
    WU.sources.clear();
    WU.errors = [];
    const out = [];
    for (const fn of [WU.detectStructured, WU.detectLists, WU.detectTables, WU.detectElements]) {
      try {
        out.push(...fn());
      } catch (e) {
        WU.fail(fn.name || 'detector', e);
      }
    }
    out.sort((a, b) => b.confidence - a.confidence);
    return {
      url: location.href,
      title: document.title,
      suggestions: out.map(WU.publicView),
      pagination: WU.detectPagination(),
      errors: WU.errors.slice(0, 10),
      ms: Date.now() - t0,
    };
  };

  // Relit les données en direct (le DOM a pu changer depuis la détection).
  WU.extract = (id) => {
    const s = WU.sources.get(id);
    if (!s) return { error: 'source-inconnue' };
    try {
      return { rows: s.getRows() };
    } catch (e) {
      return { error: String(e && e.message ? e.message : e) };
    }
  };

  WU.clearHighlight = () => {
    const old = document.getElementById(HL_ID);
    if (old) old.remove();
    return true;
  };

  WU.highlight = (id) => {
    WU.clearHighlight();
    const s = WU.sources.get(id);
    if (!s || !s.elements) return { ok: false };
    const els = s.elements().filter(Boolean);
    if (!els.length) return { ok: false };
    const layer = document.createElement('div');
    layer.id = HL_ID;
    layer.setAttribute('style', 'position:absolute;top:0;left:0;width:0;height:0;z-index:2147483647;pointer-events:none;');
    const sx = window.scrollX;
    const sy = window.scrollY;
    for (const el of els.slice(0, 300)) {
      const r = el.getBoundingClientRect();
      if (!r.width && !r.height) continue;
      const box = document.createElement('div');
      box.setAttribute(
        'style',
        // Anneau blanc puis noir, tous deux à l'extérieur de l'élément : visible sur n'importe quel fond, sans masquer le texte.
        'position:absolute;box-sizing:border-box;box-shadow:0 0 0 2px #fff,0 0 0 4px #000;background:rgba(0,0,0,.05);border-radius:2px;' +
          'left:' + (r.left + sx) + 'px;top:' + (r.top + sy) + 'px;width:' + r.width + 'px;height:' + r.height + 'px;',
      );
      layer.appendChild(box);
    }
    document.documentElement.appendChild(layer);
    els[0].scrollIntoView({ block: 'center', behavior: 'smooth' });
    setTimeout(WU.clearHighlight, 8000);
    return { ok: true, count: els.length };
  };

  return true;
})();
