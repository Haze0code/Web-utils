// Maquette, grille et règle : fonctions injectées dans la page (autonomes) et conversions de couleurs (pures).

/** Pose (ou met à jour) une image en transparence par-dessus la page. o = null pour la retirer. */
export function setOverlay(o) {
  let wrap = document.getElementById('__wu_overlay');
  if (!o) { if (wrap) wrap.remove(); return false; }
  if (!wrap) {
    wrap = document.createElement('div');
    wrap.id = '__wu_overlay';
    wrap.appendChild(document.createElement('img'));
    document.documentElement.appendChild(wrap);
  }
  const img = wrap.firstChild;
  if (o.src && img.src !== o.src) img.src = o.src;
  Object.assign(wrap.style, { position: o.fixed ? 'fixed' : 'absolute', left: (o.x || 0) + 'px', top: (o.y || 0) + 'px', zIndex: 2147483646, pointerEvents: 'none', opacity: String(o.opacity ?? 0.5), mixBlendMode: o.difference ? 'difference' : 'normal' });
  Object.assign(img.style, { display: 'block', width: o.width ? o.width + 'px' : 'auto', maxWidth: 'none', height: 'auto' });
  wrap.style.visibility = o.hidden ? 'hidden' : 'visible';
  return true;
}

/** Grille de colonnes (comme Bootstrap / Figma). g = null pour la retirer. */
export function setGrid(g) {
  let el = document.getElementById('__wu_grid');
  if (!g) { if (el) el.remove(); return false; }
  if (!el) { el = document.createElement('div'); el.id = '__wu_grid'; document.documentElement.appendChild(el); }
  el.replaceChildren();
  Object.assign(el.style, { position: 'fixed', inset: '0', zIndex: 2147483645, pointerEvents: 'none', display: 'grid', gridTemplateColumns: `repeat(${g.columns}, 1fr)`, columnGap: g.gutter + 'px', maxWidth: g.maxWidth ? g.maxWidth + 'px' : 'none', margin: '0 auto', padding: `0 ${g.margin}px`, boxSizing: 'border-box' });
  for (let i = 0; i < g.columns; i++) { const c = document.createElement('div'); c.style.background = 'rgba(229,72,77,.10)'; c.style.borderLeft = c.style.borderRight = '1px solid rgba(229,72,77,.25)'; el.appendChild(c); }
  if (g.baseline) el.style.backgroundImage = `repeating-linear-gradient(to bottom, rgba(0,120,255,.18) 0 1px, transparent 1px ${g.baseline}px)`;
  return true;
}

/** Règle : survol = dimensions, marges et espacements de l'élément ; glisser = distance ; Échap = terminer. */
export function startRuler() {
  return new Promise((resolve) => {
    const mk = (css) => { const d = document.createElement('div'); d.style.cssText = 'position:fixed;z-index:2147483647;pointer-events:none;' + css; document.documentElement.appendChild(d); return d; };
    const box = mk('border:1px solid #e5484d;background:rgba(229,72,77,.08)');
    const margin = mk('border:1px dashed rgba(255,165,0,.9)');
    const label = mk('background:#111;color:#fff;font:12px/1.4 ui-monospace,monospace;padding:3px 6px;border-radius:4px;white-space:pre');
    const line = mk('height:0;border-top:2px solid #e5484d;transform-origin:0 0;display:none');
    const help = mk('left:50%;bottom:16px;transform:translateX(-50%);background:#111;color:#fff;font:13px system-ui,sans-serif;padding:8px 12px;border-radius:6px');
    help.textContent = 'Survole pour mesurer un élément · glisse pour mesurer une distance · Échap pour terminer';
    let drag = null;
    const px = (v) => Math.round(parseFloat(v) || 0);
    const move = (e) => {
      if (drag) {
        const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
        const len = Math.hypot(dx, dy);
        Object.assign(line.style, { display: 'block', left: drag.x + 'px', top: drag.y + 'px', width: len + 'px', transform: `rotate(${Math.atan2(dy, dx)}rad)` });
        label.textContent = `${Math.round(len)} px  (Δx ${Math.round(dx)}, Δy ${Math.round(dy)})`;
        Object.assign(label.style, { left: e.clientX + 12 + 'px', top: e.clientY + 12 + 'px' });
        return;
      }
      const el = document.elementFromPoint(e.clientX, e.clientY);
      if (!el || [box, margin, label, line, help].includes(el)) return;
      const r = el.getBoundingClientRect();
      const s = getComputedStyle(el);
      Object.assign(box.style, { left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px' });
      Object.assign(margin.style, { left: r.left - px(s.marginLeft) + 'px', top: r.top - px(s.marginTop) + 'px', width: r.width + px(s.marginLeft) + px(s.marginRight) + 'px', height: r.height + px(s.marginTop) + px(s.marginBottom) + 'px' });
      label.textContent = `${el.tagName.toLowerCase()}  ${Math.round(r.width)} × ${Math.round(r.height)}\nmarge ${px(s.marginTop)} ${px(s.marginRight)} ${px(s.marginBottom)} ${px(s.marginLeft)}\nespacement ${px(s.paddingTop)} ${px(s.paddingRight)} ${px(s.paddingBottom)} ${px(s.paddingLeft)}\n${s.fontSize} ${s.fontFamily.split(',')[0]}`;
      Object.assign(label.style, { left: Math.min(innerWidth - 220, r.left) + 'px', top: (r.bottom + 6 > innerHeight - 70 ? r.top - 70 : r.bottom + 6) + 'px' });
    };
    const down = (e) => { e.preventDefault(); drag = { x: e.clientX, y: e.clientY }; };
    const up = () => { drag = null; };
    const block = (e) => { e.preventDefault(); e.stopPropagation(); };
    const key = (e) => { if (e.key === 'Escape') { e.preventDefault(); done(); } };
    function done() {
      document.removeEventListener('mousemove', move, true);
      document.removeEventListener('mousedown', down, true);
      document.removeEventListener('mouseup', up, true);
      document.removeEventListener('click', block, true);
      document.removeEventListener('keydown', key, true);
      [box, margin, label, line, help].forEach((d) => d.remove());
      resolve(true);
    }
    document.addEventListener('mousemove', move, true);
    document.addEventListener('mousedown', down, true);
    document.addEventListener('mouseup', up, true);
    document.addEventListener('click', block, true);
    document.addEventListener('keydown', key, true);
  });
}

// ---------- Couleurs ----------
export function hexToRgb(hex) {
  const x = hex.replace('#', '');
  const v = x.length === 3 ? x.split('').map((c) => c + c).join('') : x.slice(0, 6);
  return [0, 2, 4].map((i) => parseInt(v.slice(i, i + 2), 16));
}

export function rgbToHsl([r, g, b]) {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  let hh = 0, s = 0;
  const l = (max + min) / 2;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    hh = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    hh *= 60;
  }
  return [Math.round(hh), Math.round(s * 100), Math.round(l * 100)];
}

export function colorFormats(hex) {
  const rgb = hexToRgb(hex);
  const [hh, s, l] = rgbToHsl(rgb);
  return [['HEX', hex.toLowerCase()], ['RGB', `rgb(${rgb.join(', ')})`], ['HSL', `hsl(${hh}, ${s}%, ${l}%)`], ['Variable CSS', `--couleur: ${hex.toLowerCase()};`]];
}
