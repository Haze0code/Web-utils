// Overlay module: transparent mockup image, column grid, ruler and color picker.
import { h, clear } from '../../core/dom.js';
import { getActiveTab, isInjectable } from '../../core/page.js';
import { add, card, kv, small, btn, copy, runInPage } from '../../core/ui.js';
import { colorFormats, setGrid, setOverlay, startRuler } from './lib/overlay.js';

const MAX_IMAGE = 15 * 1024 * 1024;

export async function peek() { return null; }

export function mount(root, ctx) {
  const st = {
    ov: { src: '', opacity: 0.5, x: 0, y: 0, width: 0, fixed: false, difference: false, hidden: false, name: '' },
    grid: { on: false, columns: 12, gutter: 24, margin: 16, maxWidth: 1200, baseline: 0 },
    colors: [], measuring: false,
  };
  const el = h('div', { class: 'overlay stack' });
  add(root, el);
  const run = async (func, args) => {
    const tab = await getActiveTab();
    if (!tab || !isInjectable(tab.url)) throw new Error('Open an ordinary web page.');
    return runInPage(tab.id, func, args);
  };
  const pushOverlay = () => run(setOverlay, [st.ov.src ? st.ov : null]).catch((e) => ctx.toast(e.message, 'error'));
  const pushGrid = () => run(setGrid, [st.grid.on ? st.grid : null]).catch((e) => ctx.toast(e.message, 'error'));

  function render() {
    clear(el);
    const o = st.ov;
    const range = (k, min, max, step, obj, push) => h('input', { type: 'range', min, max, step, value: obj[k], oninput: (e) => { obj[k] = +e.target.value; push(); const lab = e.target.closest('label'); if (lab && lab.firstChild.nodeType === 3) lab.firstChild.textContent = 'Opacity ' + Math.round(obj[k] * 100) + '%'; } });
    const num = (k, obj, push) => h('input', { type: 'number', value: obj[k], oninput: (e) => { obj[k] = +e.target.value; push(); } });
    const file = h('input', { type: 'file', accept: 'image/*', onchange: (e) => {
      const f = e.target.files[0];
      if (!f) return;
      if (f.size > MAX_IMAGE) return ctx.toast('Image too large (15 MB at most)', 'error');
      const r = new FileReader();
      r.onload = () => { o.src = r.result; o.name = f.name; o.hidden = false; pushOverlay(); render(); };
      r.readAsDataURL(f);
    } });
    add(el, card('See-through mockup', o.name || null, file,
      o.src ? h('div', { class: 'stack' },
        h('label', null, 'Opacity ' + Math.round(o.opacity * 100) + '%', range('opacity', 0, 1, 0.05, o, pushOverlay)),
        h('div', { class: 'opts' }, h('label', null, 'X offset', num('x', o, pushOverlay)), h('label', null, 'Y offset', num('y', o, pushOverlay)), h('label', null, 'Width (0 = actual)', num('width', o, pushOverlay))),
        h('div', { class: 'row wrap' },
          h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: o.difference, onchange: (e) => { o.difference = e.target.checked; pushOverlay(); } }), 'Difference mode (differences stand out)'),
          h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: o.fixed, onchange: (e) => { o.fixed = e.target.checked; pushOverlay(); } }), 'Fixed on screen')),
        h('div', { class: 'row' }, btn(o.hidden ? 'Show' : 'Hide', () => { o.hidden = !o.hidden; pushOverlay(); render(); }), btn('Remove', () => { o.src = ''; o.name = ''; pushOverlay(); render(); }, { kind: 'danger' }))) : small('Pick an image exported from Figma, Sketch… It sits on top of the page, without touching the site.')));
    const g = st.grid;
    add(el, card('Column grid', g.on ? 'shown' : null,
      h('div', { class: 'opts' }, h('label', null, 'Columns', num('columns', g, pushGrid)), h('label', null, 'Gutter', num('gutter', g, pushGrid)), h('label', null, 'Margin', num('margin', g, pushGrid)), h('label', null, 'Max width', num('maxWidth', g, pushGrid)), h('label', null, 'Baseline (0 = none)', num('baseline', g, pushGrid))),
      btn(g.on ? 'Hide grid' : 'Show grid', () => { g.on = !g.on; pushGrid(); render(); }, { kind: g.on ? 'danger' : 'primary' })));
    add(el, card('Ruler', null, h('p', null, 'Hover an element to see its size, margins and padding; drag to measure a distance.'),
      btn(st.measuring ? 'Measuring (Esc on the page)' : 'Measure on the page', async () => { st.measuring = true; render(); try { await run(startRuler, []); } catch (e) { ctx.toast(e.message, 'error'); } st.measuring = false; render(); }, { ic: 'target', disabled: st.measuring })));
    const eyedrop = typeof window.EyeDropper === 'function';
    add(el, card('Color picker', null,
      eyedrop ? btn('Pick a color on screen', async () => { try { const r = await new window.EyeDropper().open(); st.colors.unshift(r.sRGBHex); st.colors = [...new Set(st.colors)].slice(0, 12); render(); } catch { /* canceled */ } }, { kind: 'primary' }) : small('The color picker is not available in this browser.'),
      st.colors.length ? h('div', { class: 'stack' }, kv(colorFormats(st.colors[0]).map(([k, v]) => [k, h('button', { class: 'link-btn mono', onclick: () => copy(ctx, v, v + ' copied') }, v)])),
        h('div', { class: 'swatches' }, st.colors.map((c) => h('button', { class: 'swatch', title: 'Copy ' + c, onclick: () => copy(ctx, c, c + ' copied') }, h('i', { style: 'background:' + c }), h('span', { class: 'mono' }, c))))) : null));
  }

  render();
  return { unmount() { run(setGrid, [null]).catch(() => {}); } };
}
