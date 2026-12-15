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
  const swatches = (groups) => h('div', { class: 'swatches' }, groups.map((g) => h('button', { class: 'swatch', title: g.variants.join(', ') + ' · ' + g.count + ' usages', onclick: () => copy(ctx, g.hex, g.hex + ' copied') }, h('i', { style: 'background:' + g.hex }), h('span', { class: 'mono' }, g.hex), h('small', null, String(g.count)))));
  let lab = null;
  const top = h('div'), seen = h('div'), made = h('div', { class: 'design' });
  add(root, top, seen, made);
  const tokens = () => (tool.api.st.data ? tool.api.st.data.t : null);
  function show(v) {
    top.replaceChildren(seg([['read', 'Read'], ['make', 'Create']], v, show));
    seen.hidden = v !== 'read';
    made.hidden = v !== 'make';
    if (v === 'make') { if (!lab) { lab = creator(ctx, tokens); made.append(lab.el); } } else if (lab) { lab.stop(); lab.el.remove(); lab = null; }
  }
  const tool = pageTool(seen, ctx, {
    cls: 'design',
    label: 'Read the design',
    collect: async (tab) => { const d = await runInPage(tab.id, collectDesign, [4000]); return { d, t: buildTokens(d), host: hostOf(tab.url) }; },
    render(body, { d, t, host }) {
      add(body, statsRow(stat(palette(d.colors).length + palette(d.bgs).length, 'colors'), stat(Object.keys(d.fonts).length, 'fonts'), stat(Object.keys(d.sizes).length, 'sizes'), stat(Object.keys(d.vars).length, 'variables')));
      add(body, seg([['colors', 'Colors'], ['type', 'Typography'], ['space', 'Spacing and shapes'], ['vars', 'CSS variables'], ['export', 'Export']], ui.view, (v) => ((ui.view = v), tool.api.redraw())));
      if (ui.view === 'colors') {
        add(body, card('Text', null, swatches(palette(d.colors).slice(0, 16))), card('Backgrounds', 'by area', swatches(palette(d.bgs).slice(0, 16))), card('Borders', null, swatches(palette(d.borders).slice(0, 10))), small('Click a color to copy it. Very close shades are grouped.'));
      } else if (ui.view === 'type') {
        add(body, card('Families', null, h('div', { class: 'stack' }, ranked(d.fonts, 8).map(([f, n]) => h('div', { class: 'font-row' }, h('span', { style: `font-family:"${f}",sans-serif;font-size:20px` }, 'Aa Bb 123'), h('b', null, f), h('small', { class: 'stats' }, n + ' usages'))))));
        add(body, card('Sizes', null, h('div', { class: 'stack' }, ranked(d.sizes, 14).sort((a, b) => parseFloat(b[0]) - parseFloat(a[0])).map(([s, n]) => h('div', { class: 'size-row' }, h('span', { style: `font-size:${Math.min(parseFloat(s), 48)}px;line-height:1.1` }, 'Text'), h('span', { class: 'mono' }, s + ' · ' + n))))));
        add(body, card('Weights and line heights', null, kv([['Weights', ranked(d.weights).map(([k, n]) => k + ' (' + n + ')').join(', ')], ['Line heights', ranked(d.lines, 6).map(([k, n]) => k + ' (' + n + ')').join(', ')]])));
        if (d.faces.length) add(body, card('Loaded fonts', d.faces.length, h('ul', { class: 'plain' }, d.faces.slice(0, 30).map((f) => h('li', null, `${f.family} ${f.weight} ${f.style} · ${f.status === 'loaded' ? 'loaded' : f.status}`)))));
      } else if (ui.view === 'space') {
        add(body, card('Spacing', null, h('div', { class: 'stack' }, ranked(d.spaces, 14).sort((a, b) => parseFloat(a[0]) - parseFloat(b[0])).map(([s, n]) => h('div', { class: 'space-row' }, h('i', { style: `width:${Math.min(parseFloat(s), 200)}px` }), h('span', { class: 'mono' }, s + ' · ' + n))))));
        add(body, card('Radii', null, h('div', { class: 'radii' }, ranked(d.radii, 8).map(([r, n]) => h('div', { class: 'radius', style: `border-radius:${r}` }, h('span', { class: 'mono' }, r), h('small', null, String(n)))))));
        add(body, card('Shadows', null, ranked(d.shadows, 6).length ? h('div', { class: 'stack' }, ranked(d.shadows, 6).map(([s, n]) => h('div', { class: 'shadow-row' }, h('i', { style: 'box-shadow:' + s }), h('span', { class: 'mono' }, trunc(s, 80) + ' · ' + n)))) : notice('No shadows.')));
      } else if (ui.view === 'vars') {
        const entries = Object.entries(d.vars);
        add(body, card('Variables on :root', entries.length, entries.length ? kv(entries.slice(0, 300).map(([k, v]) => [h('span', { class: 'mono' }, k), h('span', { class: 'mono var-val' }, /^#|rgb|hsl/.test(v) ? h('i', { class: 'mini-swatch', style: 'background:' + v }) : null, v)])) : notice('No readable variables.')), d.blocked ? small(d.blocked + ' stylesheet(s) from another domain unreadable (CORS rule).') : null);
      } else {
        const css = tokensToCss(t), tw = tokensToTailwind(t), json = JSON.stringify(t, null, 2);
        add(body, card('Design tokens', null, h('pre', { class: 'code' }, css.slice(0, 4000)), h('div', { class: 'row wrap' },
          btn('CSS', () => download(fileStem(host, 'tokens') + '.css', css, 'text/css'), { ic: 'download' }), btn('JSON', () => download(fileStem(host, 'tokens') + '.json', json, 'application/json'), { ic: 'download' }),
          btn('Tailwind', () => download(fileStem(host, 'tailwind') + '.config.js', tw, 'text/javascript'), { ic: 'download' }), btn('Copy CSS', () => copy(ctx, css), { ic: 'copy' }))));
      }
    },
    foot: `Reads the styles actually applied to visible elements (4,000 at most).`,
  });
  show('read');
  return { unmount() { if (lab) lab.stop(); tool.unmount(); } };
}
