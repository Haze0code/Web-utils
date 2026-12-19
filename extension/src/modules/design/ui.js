import { french as uiFrench, trUi } from '../../core/locale.js';
// Design module: palette, typography, spacing, radii, shadows and CSS variables of the page, exportable as tokens.
import { h } from '../../core/dom.js';
import { hostOf } from '../../core/page.js';
import { download, fileStem } from '../../core/export.js';
import { add, card, stat, statsRow, notice, kv, small, btn, seg, copy, runInPage, pageTool, trunc } from '../../core/ui.js';
import { creator } from './create.js';
import { buildTokens, collectDesign, palette, ranked, tokensToCss, tokensToTailwind } from './lib/design.js';

export async function peek() { return null; }

export function mount(root, ctx) {
  const ui = { view: 'colors' };
  const swatches = (groups) => h('div', { class: 'swatches' }, groups.map((g) => h('button', { class: 'swatch', title: g.variants.join(', ') + ' · ' + g.count + ' usages', onclick: () => copy(ctx, g.hex, g.hex + trUi(' copied', " copié")) }, h('i', { style: 'background:' + g.hex }), h('span', { class: 'mono' }, g.hex), h('small', null, String(g.count)))));
  let lab = null;
  const top = h('div'), seen = h('div'), made = h('div', { class: 'design' });
  add(root, top, seen, made);
  const tokens = () => (tool.api.st.data ? tool.api.st.data.t : null);
  function show(v) {
    top.replaceChildren(seg([['read', trUi('Read', "Relever")], ['make', trUi('Create', "Créer")]], v, show));
    seen.hidden = v !== 'read';
    made.hidden = v !== 'make';
    if (v === 'make') { if (!lab) { lab = creator(ctx, tokens); made.append(lab.el); } } else if (lab) { lab.stop(); lab.el.remove(); lab = null; }
  }
  const tool = pageTool(seen, ctx, {
    cls: 'design',
    label: trUi('Read the design', "Relever le design"),
    collect: async (tab) => { const d = await runInPage(tab.id, collectDesign, [4000]); return { d, t: buildTokens(d), host: hostOf(tab.url) }; },
    render(body, { d, t, host }) {
      add(body, statsRow(stat(palette(d.colors).length + palette(d.bgs).length, trUi('colors', "couleurs")), stat(Object.keys(d.fonts).length, trUi('fonts', "polices")), stat(Object.keys(d.sizes).length, trUi('sizes', "tailles")), stat(Object.keys(d.vars).length, 'variables')));
      add(body, seg([['colors', trUi('Colors', "Couleurs")], ['type', trUi('Typography', "Typographie")], ['space', trUi('Spacing and shapes', "Espaces et formes")], ['vars', trUi('CSS variables', "Variables CSS")], ['export', trUi('Export', "Exporter")]], ui.view, (v) => ((ui.view = v), tool.api.redraw())));
      if (ui.view === 'colors') {
        add(body, card(trUi('Text', "Texte"), null, swatches(palette(d.colors).slice(0, 16))), card(trUi('Backgrounds', "Fonds"), trUi('by area', "par surface"), swatches(palette(d.bgs).slice(0, 16))), card(trUi('Borders', "Bordures"), null, swatches(palette(d.borders).slice(0, 10))), small(trUi('Click a color to copy it. Very close shades are grouped.', "Clique sur une couleur pour la copier. Les teintes très proches sont regroupées.")));
      } else if (ui.view === 'type') {
        add(body, card(trUi('Families', "Familles"), null, h('div', { class: 'stack' }, ranked(d.fonts, 8).map(([f, n]) => h('div', { class: 'font-row' }, h('span', { style: `font-family:"${f}",sans-serif;font-size:20px` }, 'Aa Bb 123'), h('b', null, f), h('small', { class: 'stats' }, n + ' usages'))))));
        add(body, card(trUi('Sizes', "Tailles"), null, h('div', { class: 'stack' }, ranked(d.sizes, 14).sort((a, b) => parseFloat(b[0]) - parseFloat(a[0])).map(([s, n]) => h('div', { class: 'size-row' }, h('span', { style: `font-size:${Math.min(parseFloat(s), 48)}px;line-height:1.1` }, trUi('Text', "Texte")), h('span', { class: 'mono' }, s + ' · ' + n))))));
        add(body, card(trUi('Weights and line heights', "Graisses et interlignes"), null, kv([[trUi('Weights', "Graisses"), ranked(d.weights).map(([k, n]) => k + ' (' + n + ')').join(', ')], [trUi('Line heights', "Interlignes"), ranked(d.lines, 6).map(([k, n]) => k + ' (' + n + ')').join(', ')]])));
        if (d.faces.length) add(body, card(trUi('Loaded fonts', "Polices chargées"), d.faces.length, h('ul', { class: 'plain' }, d.faces.slice(0, 30).map((f) => h('li', null, `${f.family} ${f.weight} ${f.style} · ${f.status === 'loaded' ? trUi('loaded', "chargée") : f.status}`)))));
      } else if (ui.view === 'space') {
        add(body, card(trUi('Spacing', "Espacements"), null, h('div', { class: 'stack' }, ranked(d.spaces, 14).sort((a, b) => parseFloat(a[0]) - parseFloat(b[0])).map(([s, n]) => h('div', { class: 'space-row' }, h('i', { style: `width:${Math.min(parseFloat(s), 200)}px` }), h('span', { class: 'mono' }, s + ' · ' + n))))));
        add(body, card(trUi('Radii', "Rayons"), null, h('div', { class: 'radii' }, ranked(d.radii, 8).map(([r, n]) => h('div', { class: 'radius', style: `border-radius:${r}` }, h('span', { class: 'mono' }, r), h('small', null, String(n)))))));
        add(body, card(trUi('Shadows', "Ombres"), null, ranked(d.shadows, 6).length ? h('div', { class: 'stack' }, ranked(d.shadows, 6).map(([s, n]) => h('div', { class: 'shadow-row' }, h('i', { style: 'box-shadow:' + s }), h('span', { class: 'mono' }, trunc(s, 80) + ' · ' + n)))) : notice(trUi('No shadows.', "Aucune ombre."))));
      } else if (ui.view === 'vars') {
        const entries = Object.entries(d.vars);
        add(body, card(trUi('Variables on :root', "Variables sur :root"), entries.length, entries.length ? kv(entries.slice(0, 300).map(([k, v]) => [h('span', { class: 'mono' }, k), h('span', { class: 'mono var-val' }, /^#|rgb|hsl/.test(v) ? h('i', { class: 'mini-swatch', style: 'background:' + v }) : null, v)])) : notice(trUi('No readable variables.', "Aucune variable lisible."))), d.blocked ? small(d.blocked + trUi(' stylesheet(s) from another domain unreadable (CORS rule).', " feuille(s) d'un autre domaine illisible(s) (règle CORS).")) : null);
      } else {
        const css = tokensToCss(t), tw = tokensToTailwind(t), json = JSON.stringify(t, null, 2);
        add(body, card(trUi('Design tokens', "Jetons de design"), null, h('pre', { class: 'code' }, css.slice(0, 4000)), h('div', { class: 'row wrap' },
          btn('CSS', () => download(fileStem(host, 'tokens') + '.css', css, 'text/css'), { ic: 'download' }), btn('JSON', () => download(fileStem(host, 'tokens') + '.json', json, 'application/json'), { ic: 'download' }),
          btn('Tailwind', () => download(fileStem(host, 'tailwind') + '.config.js', tw, 'text/javascript'), { ic: 'download' }), btn(trUi('Copy CSS', "Copier le CSS"), () => copy(ctx, css), { ic: 'copy' }))));
      }
    },
    foot: (uiFrench ? `Relevé des styles réellement appliqués aux éléments visibles (4 000 au plus).` : `Reads the styles actually applied to visible elements (4,000 at most).`),
  });
  show('read');
  return { unmount() { if (lab) lab.stop(); tool.unmount(); } };
}
