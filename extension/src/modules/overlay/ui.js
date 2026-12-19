import { trUi } from '../../core/locale.js';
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
    if (!tab || !isInjectable(tab.url)) throw new Error(trUi('Open an ordinary web page.', "Ouvre une page web ordinaire."));
    return runInPage(tab.id, func, args);
  };
  const pushOverlay = () => run(setOverlay, [st.ov.src ? st.ov : null]).catch((e) => ctx.toast(e.message, 'error'));
  const pushGrid = () => run(setGrid, [st.grid.on ? st.grid : null]).catch((e) => ctx.toast(e.message, 'error'));

  function render() {
    clear(el);
    const o = st.ov;
    const range = (k, min, max, step, obj, push) => h('input', { type: 'range', min, max, step, value: obj[k], oninput: (e) => { obj[k] = +e.target.value; push(); const lab = e.target.closest('label'); if (lab && lab.firstChild.nodeType === 3) lab.firstChild.textContent = trUi('Opacity ', "Opacité ") + Math.round(obj[k] * 100) + trUi('%', " %"); } });
    const num = (k, obj, push) => h('input', { type: 'number', value: obj[k], oninput: (e) => { obj[k] = +e.target.value; push(); } });
    const file = h('input', { type: 'file', accept: 'image/*', onchange: (e) => {
      const f = e.target.files[0];
      if (!f) return;
      if (f.size > MAX_IMAGE) return ctx.toast(trUi('Image too large (15 MB at most)', "Image trop lourde (15 Mo au plus)"), 'error');
      const r = new FileReader();
      r.onload = () => { o.src = r.result; o.name = f.name; o.hidden = false; pushOverlay(); render(); };
      r.readAsDataURL(f);
    } });
    add(el, card(trUi('See-through mockup', "Maquette en transparence"), o.name || null, file,
      o.src ? h('div', { class: 'stack' },
        h('label', null, trUi('Opacity ', "Opacité ") + Math.round(o.opacity * 100) + trUi('%', " %"), range('opacity', 0, 1, 0.05, o, pushOverlay)),
        h('div', { class: 'opts' }, h('label', null, trUi('X offset', "Décalage X"), num('x', o, pushOverlay)), h('label', null, trUi('Y offset', "Décalage Y"), num('y', o, pushOverlay)), h('label', null, trUi('Width (0 = actual)', "Largeur (0 = réelle)"), num('width', o, pushOverlay))),
        h('div', { class: 'row wrap' },
          h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: o.difference, onchange: (e) => { o.difference = e.target.checked; pushOverlay(); } }), trUi('Difference mode (differences stand out)', "Mode différence (les écarts ressortent)")),
          h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: o.fixed, onchange: (e) => { o.fixed = e.target.checked; pushOverlay(); } }), trUi('Fixed on screen', "Fixe à l'écran"))),
        h('div', { class: 'row' }, btn(o.hidden ? trUi('Show', "Afficher") : trUi('Hide', "Masquer"), () => { o.hidden = !o.hidden; pushOverlay(); render(); }), btn(trUi('Remove', "Retirer"), () => { o.src = ''; o.name = ''; pushOverlay(); render(); }, { kind: 'danger' }))) : small(trUi('Pick an image exported from Figma, Sketch… It sits on top of the page, without touching the site.', "Choisis une image exportée de Figma, Sketch… Elle se pose sur la page, sans toucher au site."))));
    const g = st.grid;
    add(el, card(trUi('Column grid', "Grille de colonnes"), g.on ? trUi('shown', "affichée") : null,
      h('div', { class: 'opts' }, h('label', null, trUi('Columns', "Colonnes"), num('columns', g, pushGrid)), h('label', null, trUi('Gutter', "Gouttière"), num('gutter', g, pushGrid)), h('label', null, trUi('Margin', "Marge"), num('margin', g, pushGrid)), h('label', null, trUi('Max width', "Largeur max"), num('maxWidth', g, pushGrid)), h('label', null, trUi('Baseline (0 = none)', "Ligne de base (0 = sans)"), num('baseline', g, pushGrid))),
      btn(g.on ? trUi('Hide grid', "Masquer la grille") : trUi('Show grid', "Afficher la grille"), () => { g.on = !g.on; pushGrid(); render(); }, { kind: g.on ? 'danger' : 'primary' })));
    add(el, card(trUi('Ruler', "Règle"), null, h('p', null, trUi('Hover an element to see its size, margins and padding; drag to measure a distance.', "Survole un élément pour voir sa taille, ses marges et ses espacements ; glisse pour mesurer une distance.")),
      btn(st.measuring ? trUi('Measuring (Esc on the page)', "Mesure en cours (Échap dans la page)") : trUi('Measure on the page', "Mesurer dans la page"), async () => { st.measuring = true; render(); try { await run(startRuler, []); } catch (e) { ctx.toast(e.message, 'error'); } st.measuring = false; render(); }, { ic: 'target', disabled: st.measuring })));
    const eyedrop = typeof window.EyeDropper === 'function';
    add(el, card(trUi('Color picker', "Pipette"), null,
      eyedrop ? btn(trUi('Pick a color on screen', "Prendre une couleur à l'écran"), async () => { try { const r = await new window.EyeDropper().open(); st.colors.unshift(r.sRGBHex); st.colors = [...new Set(st.colors)].slice(0, 12); render(); } catch { /* canceled */ } }, { kind: 'primary' }) : small(trUi('The color picker is not available in this browser.', "La pipette n'est pas disponible dans ce navigateur.")),
      st.colors.length ? h('div', { class: 'stack' }, kv(colorFormats(st.colors[0]).map(([k, v]) => [k, h('button', { class: 'link-btn mono', onclick: () => copy(ctx, v, v + trUi(' copied', " copié")) }, v)])),
        h('div', { class: 'swatches' }, st.colors.map((c) => h('button', { class: 'swatch', title: trUi('Copy ', "Copier ") + c, onclick: () => copy(ctx, c, c + trUi(' copied', " copié")) }, h('i', { style: 'background:' + c }), h('span', { class: 'mono' }, c))))) : null));
  }

  render();
  return { unmount() { run(setGrid, [null]).catch(() => {}); } };
}
