// Sélection visuelle d'un élément dans la page (fonction autonome, injectée).
// Survol = cadre, clic = choix, Échap = annuler. Renvoie { css, xpath, text, rect, count } ou null.
export function pickElement(hint) {
  return new Promise((resolve) => {
    const box = document.createElement('div');
    const tip = document.createElement('div');
    Object.assign(box.style, { position: 'fixed', zIndex: 2147483647, pointerEvents: 'none', border: '2px solid #e5484d', background: 'rgba(229,72,77,.08)', borderRadius: '2px', transition: 'all .05s' });
    Object.assign(tip.style, { position: 'fixed', zIndex: 2147483647, pointerEvents: 'none', background: '#111', color: '#fff', font: '12px/1.4 system-ui,sans-serif', padding: '4px 8px', borderRadius: '4px', maxWidth: '60vw', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' });
    tip.textContent = hint || 'Clique sur un élément · Échap pour annuler';
    document.documentElement.append(box, tip);
    let cur = null;
    const cssPath = (el) => {
      if (el.id && /^[A-Za-z][\w-]*$/.test(el.id) && document.querySelectorAll('#' + el.id).length === 1) return '#' + el.id;
      const parts = [];
      while (el && el.nodeType === 1 && el !== document.body && el !== document.documentElement) {
        let p = el.tagName.toLowerCase();
        const cls = [...el.classList].filter((c) => /^[A-Za-z_][\w-]*$/.test(c) && !/^(is-|has-|active|hover|focus|open|selected)/.test(c)).slice(0, 2);
        if (cls.length) p += '.' + cls.join('.');
        const par = el.parentElement;
        if (par && par.querySelectorAll(':scope > ' + p).length > 1) p += `:nth-child(${[...par.children].indexOf(el) + 1})`;
        parts.unshift(p);
        if (el.id && /^[A-Za-z][\w-]*$/.test(el.id)) { parts[0] = '#' + el.id; break; }
        if (document.querySelectorAll(parts.join(' > ')).length === 1) break;
        el = par;
      }
      return parts.join(' > ');
    };
    const xPath = (el) => {
      const parts = [];
      while (el && el.nodeType === 1) {
        let i = 1;
        for (let s = el.previousElementSibling; s; s = s.previousElementSibling) if (s.tagName === el.tagName) i++;
        parts.unshift(el.tagName.toLowerCase() + '[' + i + ']');
        el = el.parentElement;
      }
      return '/' + parts.join('/');
    };
    const move = (e) => {
      const el = document.elementFromPoint(e.clientX, e.clientY);
      if (!el || el === box || el === tip) return;
      cur = el;
      const r = el.getBoundingClientRect();
      Object.assign(box.style, { left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px' });
      tip.textContent = cssPath(el) + '  ' + Math.round(r.width) + '×' + Math.round(r.height);
      Object.assign(tip.style, { left: Math.max(4, r.left) + 'px', top: (r.top > 30 ? r.top - 26 : r.bottom + 4) + 'px' });
    };
    const done = (val) => {
      document.removeEventListener('mousemove', move, true);
      document.removeEventListener('click', click, true);
      document.removeEventListener('keydown', key, true);
      box.remove();
      tip.remove();
      resolve(val);
    };
    const click = (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (!cur) return done(null);
      const r = cur.getBoundingClientRect();
      const css = cssPath(cur);
      done({ css, xpath: xPath(cur), text: (cur.innerText || cur.textContent || '').trim().slice(0, 300), rect: { x: r.left + scrollX, y: r.top + scrollY, width: r.width, height: r.height }, count: document.querySelectorAll(css).length });
    };
    const key = (e) => { if (e.key === 'Escape') { e.preventDefault(); done(null); } };
    document.addEventListener('mousemove', move, true);
    document.addEventListener('click', click, true);
    document.addEventListener('keydown', key, true);
  });
}

/** Rectangle (coordonnées du document) d'un élément désigné par un sélecteur CSS. */
export function rectOf(selector) {
  const el = document.querySelector(selector);
  if (!el) return null;
  const r = el.getBoundingClientRect();
  return { x: r.left + scrollX, y: r.top + scrollY, width: r.width, height: r.height };
}

/** Aperçu d'un sélecteur CSS / XPath dans la page : nombre de correspondances et textes. */
export function previewSelector(selector) {
  let els = [];
  try {
    if (/^[/(]/.test(selector.trim())) { const r = document.evaluate(selector, document, null, 7, null); for (let i = 0; i < r.snapshotLength; i++) els.push(r.snapshotItem(i)); }
    else els = [...document.querySelectorAll(selector)];
  } catch (e) { return { error: String(e.message || e) }; }
  return { count: els.length, texts: els.slice(0, 20).map((e) => (e.innerText || e.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 200)) };
}

/**
 * Met en évidence un élément (sélecteur CSS) : défilement, cadre rouge et étiquette pendant 4 s.
 * Renvoie le nombre d'éléments trouvés (0 si absent ou masqué).
 */
export function flashElement(selector, label) {
  let els = [];
  try { els = [...document.querySelectorAll(selector)]; } catch { return 0; }
  if (!els.length) return 0;
  document.querySelectorAll('[data-wu-flash]').forEach((x) => x.remove());
  const el = els.find((e) => { const r = e.getBoundingClientRect(); return r.width || r.height; }) || els[0];
  el.scrollIntoView({ block: 'center', behavior: 'smooth' });
  setTimeout(() => {
    const r = el.getBoundingClientRect();
    const box = document.createElement('div');
    box.dataset.wuFlash = '1';
    box.style.cssText = `position:fixed;z-index:2147483647;pointer-events:none;left:${r.left - 4}px;top:${r.top - 4}px;width:${Math.max(r.width, 8) + 8}px;height:${Math.max(r.height, 8) + 8}px;border:3px solid #e5484d;border-radius:4px;box-shadow:0 0 0 9999px rgba(0,0,0,.18);transition:opacity .4s`;
    const tag = document.createElement('div');
    tag.dataset.wuFlash = '1';
    tag.textContent = (label || 'Web-utils') + (els.length > 1 ? ` (1 sur ${els.length})` : '');
    tag.style.cssText = `position:fixed;z-index:2147483647;pointer-events:none;left:${Math.max(4, r.left - 4)}px;top:${r.top > 34 ? r.top - 32 : r.bottom + 8}px;background:#e5484d;color:#fff;font:600 12px/1.3 system-ui,sans-serif;padding:5px 8px;border-radius:4px;max-width:70vw;white-space:nowrap;overflow:hidden;text-overflow:ellipsis`;
    document.documentElement.append(box, tag);
    setTimeout(() => { box.style.opacity = tag.style.opacity = '0'; setTimeout(() => { box.remove(); tag.remove(); }, 450); }, 4000);
  }, 350);
  return els.length;
}

/** Sélecteur CSS court et unique d'un élément (fonction autonome, à recopier dans les collectes injectées). */
export function cssPathOf(el) {
  if (el.id && /^[A-Za-z][\w-]*$/.test(el.id) && document.querySelectorAll('#' + el.id).length === 1) return '#' + el.id;
  const p = [];
  for (let e = el; e && e.nodeType === 1 && e !== document.documentElement && p.length < 7; e = e.parentElement) {
    let s = e.tagName.toLowerCase();
    if (e.id && /^[A-Za-z][\w-]*$/.test(e.id)) { p.unshift('#' + e.id); break; }
    const par = e.parentElement;
    if (par) { const same = [...par.children].filter((c) => c.tagName === e.tagName); if (same.length > 1) s += `:nth-of-type(${same.indexOf(e) + 1})`; }
    p.unshift(s);
  }
  return p.join(' > ');
}
