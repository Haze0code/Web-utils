// Fonction injectée (autonome) : agit sur l'élément du dernier clic droit, retenu par src/content/ctx.js.
//   mode 'copy'  : copie un sélecteur CSS unique dans le presse-papiers
//   mode 'rect'  : rectangle de l'élément (coordonnées du document)
//   mode 'table' : description d'extraction (lignes répétées et colonnes) pour le sélecteur personnalisé du Scraper
export function ctxInfo(mode, el0) {
  const el = el0 || window.__wuCtx;
  if (!el || !el.isConnected) return { error: 'Élément introuvable : fais un clic droit directement sur l\'élément.' };
  const unique = (s) => { try { return document.querySelectorAll(s).length === 1; } catch { return false; } };
  const cssPath = (e) => {
    if (e.id && /^[A-Za-z][\w-]*$/.test(e.id) && unique('#' + e.id)) return '#' + e.id;
    const parts = [];
    while (e && e.nodeType === 1 && e !== document.documentElement) {
      let p = e.tagName.toLowerCase();
      if (e.id && /^[A-Za-z][\w-]*$/.test(e.id)) { parts.unshift('#' + e.id); break; }
      const cls = [...e.classList].filter((c) => /^[A-Za-z_][\w-]*$/.test(c)).slice(0, 2);
      if (cls.length) p += '.' + cls.join('.');
      const par = e.parentElement;
      if (par && par.querySelectorAll(':scope > ' + p).length > 1) p += `:nth-child(${[...par.children].indexOf(e) + 1})`;
      parts.unshift(p);
      if (unique(parts.join(' > '))) break;
      e = par;
    }
    return parts.join(' > ');
  };
  if (mode === 'copy') {
    const sel = cssPath(el);
    const ta = document.createElement('textarea');
    ta.value = sel;
    ta.style.cssText = 'position:fixed;top:-1000px;opacity:0';
    document.body.append(ta);
    ta.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch { ok = false; }
    ta.remove();
    if (!ok && navigator.clipboard) navigator.clipboard.writeText(sel).catch(() => {});
    const tip = document.createElement('div');
    tip.textContent = 'Sélecteur copié : ' + sel;
    tip.style.cssText = 'position:fixed;z-index:2147483647;bottom:16px;left:50%;transform:translateX(-50%);background:#111;color:#fff;font:13px system-ui,sans-serif;padding:8px 12px;border-radius:6px;max-width:80vw;overflow:hidden;text-overflow:ellipsis;white-space:nowrap';
    document.documentElement.append(tip);
    setTimeout(() => tip.remove(), 2200);
    return { selector: sel };
  }
  if (mode === 'rect') {
    el.scrollIntoView({ block: 'nearest' });
    const r = el.getBoundingClientRect();
    return { rect: { x: r.left + scrollX, y: r.top + scrollY, width: Math.max(1, r.width), height: Math.max(1, r.height) } };
  }
  // mode 'table' : tableau, liste ou bloc répété le plus proche.
  const table = el.closest('table');
  if (table) {
    const sel = cssPath(table);
    const head = [...(table.tHead ? table.tHead.rows[0].cells : (table.rows[0] ? table.rows[0].cells : []))].map((c) => c.textContent.replace(/\s+/g, ' ').trim());
    const width = Math.max(...[...table.rows].map((r) => r.cells.length), 0);
    const fields = Array.from({ length: width }, (_, i) => ({ name: head[i] || 'colonne ' + (i + 1), sel: `:scope > :nth-child(${i + 1})`, attr: 'text' }));
    return { spec: { item: sel + (table.tBodies.length ? ' > tbody > tr' : ' tr'), fields } };
  }
  // Remonte jusqu'à un élément dont le parent a plusieurs enfants semblables.
  let e = el;
  while (e && e.parentElement && e !== document.body) {
    const same = [...e.parentElement.children].filter((c) => c.tagName === e.tagName && c.className === e.className);
    if (same.length >= 3) {
      const parentSel = cssPath(e.parentElement);
      const cls = [...e.classList].filter((c) => /^[A-Za-z_][\w-]*$/.test(c)).slice(0, 2);
      const item = parentSel + ' > ' + e.tagName.toLowerCase() + (cls.length ? '.' + cls.join('.') : '');
      const fields = [{ name: 'texte', sel: '', attr: 'text' }];
      if (e.querySelector('a[href]') || e.matches('a[href]')) fields.push({ name: 'lien', sel: e.matches('a[href]') ? '' : 'a[href]', attr: 'href' });
      if (e.querySelector('img')) fields.push({ name: 'image', sel: 'img', attr: 'src' });
      return { spec: { item, fields } };
    }
    e = e.parentElement;
  }
  return { spec: { item: cssPath(el), fields: [{ name: 'texte', sel: '', attr: 'text' }] } };
}
