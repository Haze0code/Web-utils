import { french as uiFrench, trUi } from '../../core/locale.js';
// Design, "Create" part: gradient, shadow, fluid size, type scale, shades. Reuses the colors and sizes
// found on the page, and lets you try the result on a real element.
import { h, clear, icon } from '../../core/dom.js';
import { getActiveTab, isInjectable } from '../../core/page.js';
import { pickElement } from '../../core/picker.js';
import { add, btn, card, copy, runInPage, seg, small } from '../../core/ui.js';
import { RATIOS, clampCss, contrast, gradientCss, scaleCss, shades, shadowCss, typeScale } from './lib/css.js';

/** Applies or removes a trial style (self-contained function). The original style attribute is kept for undoing. */
export function tryStyle(sel, css) {
  const kept = (window.__wuTry ||= new Map());
  if (!sel) { for (const [el, old] of kept) { if (old == null) el.removeAttribute('style'); else el.setAttribute('style', old); } kept.clear(); return true; }
  const el = document.querySelector(sel);
  if (!el) return false;
  if (!kept.has(el)) kept.set(el, el.getAttribute('style'));
  for (const [k, v] of Object.entries(css)) el.style.setProperty(k, v, 'important');
  return true;
}

export function creator(ctx, found) {
  const st = {
    view: 'gradient',
    grad: { type: 'linear', angle: 135, smooth: true, stops: [{ color: '#111111', at: 0 }, { color: '#8a8a8a', at: 100 }] },
    shadow: { x: 0, y: 12, blur: 32, spread: 0, color: '#000000', alpha: 0.22, layers: 3, inset: false },
    clamp: { min: 18, max: 32, minVw: 360, maxVw: 1280 },
    scale: { base: 16, ratio: 1.2, fluid: false },
    shade: '#4f6bed',
    target: null,
  };
  const el = h('div', { class: 'stack creator' });
  const colors = () => { const f = found(); return f ? [...new Set([...f.color.text, ...f.color.background, ...f.color.border])].map((c) => c.slice(0, 7)).slice(0, 14) : []; };
  if (colors().length > 1) { const c = colors(); st.grad.stops = [{ color: c[0], at: 0 }, { color: c.find((x) => contrast(x, c[0]) > 2) || c[1], at: 100 }]; st.shade = c.find((x) => { const n = parseInt(x.slice(1), 16), r = n >> 16, g = (n >> 8) & 255, b = n & 255; return Math.max(r, g, b) - Math.min(r, g, b) > 60; }) || st.shade; }

  const range = (label, value, min, max, on, unit = '', step = 1) => { const o = h('b', null, value + unit); return h('label', { class: 'field' }, h('span', { class: 'row' }, h('span', { class: 'grow' }, label), o), h('input', { type: 'range', min, max, step, value, oninput: (e) => { o.textContent = e.target.value + unit; on(+e.target.value); } })); };
  const num = (label, value, on) => h('label', { class: 'field' }, label, h('input', { type: 'number', value, min: 0, oninput: (e) => { if (e.target.value !== '') on(+e.target.value); } }));
  const swatches = (on) => (colors().length ? h('div', { class: 'row wrap' }, h('span', { class: 'stats' }, trUi('From the page:', "De la page :")), colors().map((c) => h('button', { class: 'color-btn', title: c, 'aria-label': trUi('Use ', "Utiliser ") + c, style: 'background:' + c, onclick: () => on(c) }))) : null);

  let css = null, text = '', live = null;
  const code = h('pre', { class: 'code' });
  const tryRow = h('div', { class: 'row wrap' });
  /** New result: code displayed, and immediate update of the trial element. */
  function result(decls, full) {
    css = decls;
    text = full || Object.entries(decls).map(([k, v]) => `${k}: ${v};`).join('\n');
    code.textContent = text;
    if (st.target && css) { clearTimeout(live); live = setTimeout(() => runInPage(st.target.tab, tryStyle, [st.target.sel, css]).catch(() => {}), 60); }
  }
  async function pick() {
    try {
      const t = await getActiveTab();
      if (!t || !isInjectable(t.url)) throw new Error(trUi('Open an ordinary web page.', "Ouvre une page web ordinaire."));
      ctx.toast(trUi('Click an element on the page', "Clique sur un élément de la page"));
      const p = await runInPage(t.id, pickElement, [trUi('Click the element to style · Esc to cancel', "Clique sur l'élément à habiller · Échap pour annuler")]);
      if (!p) return;
      if (st.target) await undo();
      st.target = { tab: t.id, sel: p.css };
      await runInPage(t.id, tryStyle, [p.css, css]);
      drawTry();
    } catch (e) { ctx.toast(e.message, 'error'); }
  }
  async function undo() { const t = st.target; st.target = null; drawTry(); if (t) await runInPage(t.tab, tryStyle, [null]).catch(() => {}); }
  function drawTry() {
    clear(tryRow);
    add(tryRow, btn(trUi('Copy CSS', "Copier le CSS"), () => copy(ctx, text, trUi('CSS copied', "CSS copié")), { kind: 'primary', ic: 'copy' }),
      css ? btn(st.target ? trUi('Another element', "Autre élément") : trUi('Try on the page', "Essayer sur la page"), pick, { ic: 'target' }) : null, st.target ? btn(trUi('Undo the trial', "Annuler l'essai"), undo) : null);
  }

  const VIEWS = {
    gradient(body) {
      const g = st.grad, box = h('div', { class: 'demo' }), stops = h('div', { class: 'stack tight' });
      const go = () => { const v = gradientCss(g); box.style.background = v; result({ background: v }); };
      const drawStops = () => { clear(stops); g.stops.forEach((s, i) => add(stops, h('div', { class: 'stop' }, h('input', { type: 'color', value: s.color, 'aria-label': trUi('Color ', "Couleur ") + (i + 1), oninput: (e) => { s.color = e.target.value; go(); } }), h('input', { type: 'range', min: 0, max: 100, value: s.at, 'aria-label': 'Position ' + (i + 1), oninput: (e) => { s.at = +e.target.value; go(); } }), g.stops.length > 2 ? h('button', { class: 'icon-btn', title: trUi('Remove', "Retirer"), 'aria-label': trUi('Remove color ', "Retirer la couleur ") + (i + 1), onclick: () => { g.stops.splice(i, 1); drawStops(); go(); } }, icon('close', 14)) : null))); };
      add(body, box, seg([['linear', trUi('Linear', "Droit")], ['radial', trUi('Radial', "Rond")], ['conic', trUi('Conic', "Tournant")]], g.type, (v) => { g.type = v; draw(); }), stops,
        h('div', { class: 'row wrap' }, btn(trUi('Add a color', "Ajouter une couleur"), () => { if (g.stops.length < 8) g.stops.push({ color: '#ffffff', at: 50 }); drawStops(); go(); }), btn(trUi('Reverse', "Inverser"), () => { g.stops.forEach((s) => (s.at = 100 - s.at)); g.stops.reverse(); drawStops(); go(); })),
        swatches((c) => { g.stops[g.stops.length - 1].color = c; drawStops(); go(); }),
        g.type !== 'radial' ? range('Angle', g.angle, 0, 360, (v) => { g.angle = v; go(); }, '°') : null,
        h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: g.smooth, onchange: (e) => { g.smooth = e.target.checked; go(); } }), trUi('More vivid blending (browsers since 2023)', "Mélange plus vif (navigateurs depuis 2023)")));
      drawStops(); go();
    },
    shadow(body) {
      const s = st.shadow, inner = h('div'), box = h('div', { class: 'demo light' }, inner);
      const go = () => { const v = shadowCss(s); inner.style.boxShadow = v; result({ 'box-shadow': v }); };
      const set = (k) => (v) => { s[k] = v; go(); };
      add(body, box, h('div', { class: 'row wrap' }, [[trUi('Light', "Légère"), { y: 2, blur: 6, alpha: 0.14 }], [trUi('Medium', "Moyenne"), { y: 12, blur: 32, alpha: 0.22 }], [trUi('High', "Haute"), { y: 32, blur: 80, alpha: 0.32 }]].map(([l, p]) => h('button', { class: 'chip-btn', onclick: () => { Object.assign(s, { x: 0, spread: 0, inset: false, layers: 3 }, p); draw(); } }, l))),
        range(trUi('Height', "Hauteur"), s.y, -40, 80, set('y'), ' px'), range(trUi('Blur', "Flou"), s.blur, 0, 160, set('blur'), ' px'), range(trUi('Opacity', "Opacité"), Math.round(s.alpha * 100), 0, 100, (v) => set('alpha')(v / 100), trUi('%', " %")),
        h('details', { class: 'foot' }, h('summary', null, trUi('More settings', "Plus de réglages")), range(trUi('Horizontal offset', "Décalage horizontal"), s.x, -60, 60, set('x'), ' px'), range(trUi('Spread', "Étalement"), s.spread, -40, 40, set('spread'), ' px'), range(trUi('Layers', "Couches"), s.layers, 1, 6, set('layers')),
          h('label', { class: 'field' }, trUi('Color', "Couleur"), h('input', { type: 'color', value: s.color, oninput: (e) => set('color')(e.target.value) })), h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: s.inset, onchange: (e) => set('inset')(e.target.checked) }), trUi('Inner shadow', "Ombre intérieure"))));
      go();
    },
    clamp(body) {
      const c = st.clamp, bar = h('div', { class: 'stack tight' });
      const go = () => {
        const v = clampCss(c);
        clear(bar);
        for (const w of [...new Set([c.minVw, Math.round((c.minVw + c.maxVw) / 2), c.maxVw])]) { const px = c.min + ((c.max - c.min) * (w - c.minVw)) / (c.maxVw - c.minVw || 1); add(bar, h('div', { class: 'size-row' }, h('span', { style: `font-size:${Math.min(60, px)}px;line-height:1.15` }, trUi('Text', "Texte")), h('span', { class: 'mono' }, (uiFrench ? `${w} px : ${+px.toFixed(1)} px` : `${w} px screen: ${+px.toFixed(1)} px`)))); }
        result({ 'font-size': v });
      };
      const set = (k) => (v) => { c[k] = v; go(); };
      add(body, bar, h('div', { class: 'opts' }, num(trUi('On mobile (px)', "Sur mobile (px)"), c.min, set('min')), num(trUi('On large screens (px)', "Sur grand écran (px)"), c.max, set('max')), num(trUi('Mobile width', "Largeur mobile"), c.minVw, set('minVw')), num(trUi('Large width', "Grande largeur"), c.maxVw, set('maxVw'))), small(trUi('A size that adapts smoothly to the screen, without media queries. Also works for padding, gap or margin.', "Une taille qui s'adapte en douceur à l'écran, sans media query. Marche aussi pour padding, gap ou margin.")));
      go();
    },
    scale(body) {
      const s = st.scale, box = h('div', { class: 'stack tight' });
      const go = () => { const l = typeScale(s.base, s.ratio); clear(box); add(box, [...l].reverse().map((x) => h('div', { class: 'size-row' }, h('span', { style: `font-size:${Math.min(48, x.px)}px;line-height:1.15` }, trUi('Text', "Texte")), h('span', { class: 'mono' }, `${x.name} · ${x.px} px`)))); result(null, scaleCss(l, s.fluid ? 1.15 : null)); drawTry(); };
      const f = found(), base = f && f.font.size.length ? f.font.size.map(parseFloat).filter((x) => x >= 13 && x <= 20)[0] : null;
      add(body, h('div', { class: 'opts' }, num(trUi('Body text (px)', "Texte courant (px)"), s.base, (v) => { if (v > 0) { s.base = v; go(); } }), h('label', { class: 'field' }, trUi('Ratio between sizes', "Écart entre les tailles"), h('select', { onchange: (e) => { s.ratio = +e.target.value; go(); } }, RATIOS.map(([v, l]) => h('option', { value: v, selected: v === s.ratio }, l))))),
        base && base !== s.base ? btn((uiFrench ? `Partir de la page (${base} px)` : `Start from the page (${base} px)`), () => { s.base = base; draw(); }) : null,
        h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: s.fluid, onchange: (e) => { s.fluid = e.target.checked; go(); } }), trUi('Slightly larger on large screens (clamp)', "Un peu plus grand sur grand écran (clamp)")), box);
      go();
    },
    shades(body) {
      const box = h('div', { class: 'swatches' });
      const inp = h('input', { type: 'color', value: st.shade, oninput: (e) => { st.shade = e.target.value; go(); } });
      const go = () => {
        const l = shades(st.shade);
        clear(box);
        add(box, l.map((s) => { const w = contrast(s.hex, '#ffffff'), k = contrast(s.hex, '#000000'); return h('button', { class: 'swatch', title: trUi('Copy ', "Copier ") + s.hex, onclick: () => copy(ctx, s.hex, s.hex + trUi(' copied', " copié")) }, h('i', { style: `background:${s.hex}` }), h('span', { class: 'mono' }, s.hex), h('small', null, s.name + (s.base ? trUi(' · start', " · départ") : '')), h('small', null, `${w > k ? trUi('white', "blanc") : trUi('black', "noir")} text: ${Math.max(w, k).toFixed(1).replace('.', ',')}`)); }));
        result(null, ':root {\n' + l.map((s) => `  --color-${s.name}: ${s.hex};`).join('\n') + '\n}');
        drawTry();
      };
      add(body, h('label', { class: 'field' }, trUi('Starting color', "Couleur de départ"), inp), swatches((c) => { st.shade = inp.value = c; go(); }), box, small(trUi('The number is the contrast with the recommended text color: at least 4.5 to be readable.', "Le chiffre est le contraste avec le texte conseillé : 4,5 au moins pour être lisible.")));
      go();
    },
  };
  const nav = h('div'), body = h('div', { class: 'stack' });
  function draw() {
    clear(nav); clear(body);
    css = null;
    add(nav, seg([['gradient', trUi('Gradient', "Dégradé")], ['shadow', trUi('Shadow', "Ombre")], ['clamp', trUi('Fluid size', "Taille fluide")], ['scale', trUi('Scale', "Échelle")], ['shades', trUi('Shades', "Nuances")]], st.view, (v) => { if (st.target) undo(); st.view = v; draw(); }));
    VIEWS[st.view](body);
    drawTry();
  }
  add(el, nav, card(trUi('Settings', "Réglages"), null, body), card('CSS', null, code, tryRow));
  draw();
  return { el, stop: undo };
}
