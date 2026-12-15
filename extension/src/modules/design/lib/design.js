// Design : relevé des styles calculés de la page (fonction autonome) et construction des jetons (fonctions pures).

export function collectDesign(maxEl) {
  const tally = (m, k, n = 1) => { if (k) m[k] = (m[k] || 0) + n; };
  const colors = {}, bgs = {}, borders = {}, fonts = {}, sizes = {}, weights = {}, lines = {}, spaces = {}, radii = {}, shadows = {}, gaps = {};
  const els = [...document.querySelectorAll('body *')].slice(0, maxEl);
  let used = 0;
  for (const el of els) {
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height) continue;
    const s = getComputedStyle(el);
    if (s.display === 'none' || s.visibility === 'hidden') continue;
    used++;
    const hasText = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
    if (hasText) {
      tally(colors, s.color);
      tally(fonts, s.fontFamily.split(',')[0].replace(/["']/g, '').trim());
      tally(sizes, s.fontSize);
      tally(weights, s.fontWeight);
      if (s.lineHeight !== 'normal') tally(lines, (parseFloat(s.lineHeight) / parseFloat(s.fontSize)).toFixed(2));
    }
    if (!/rgba\(0, 0, 0, 0\)|transparent/.test(s.backgroundColor)) tally(bgs, s.backgroundColor, Math.round(r.width * r.height / 1000) || 1);
    if (parseFloat(s.borderTopWidth) > 0 && s.borderTopStyle !== 'none') tally(borders, s.borderTopColor);
    for (const p of ['marginTop', 'marginBottom', 'paddingTop', 'paddingLeft']) { const v = parseFloat(s[p]); if (v > 0) tally(spaces, Math.round(v) + 'px'); }
    if (s.gap && s.gap !== 'normal') tally(gaps, s.gap);
    if (s.borderTopLeftRadius !== '0px') tally(radii, s.borderTopLeftRadius);
    if (s.boxShadow !== 'none') tally(shadows, s.boxShadow);
  }
  // Variables CSS déclarées sur :root (feuilles lisibles uniquement).
  const vars = {};
  const rootStyle = getComputedStyle(document.documentElement);
  const visit = (rules) => { for (const rule of rules) { try { if (rule.style && /(^|,)\s*(:root|html)\s*($|,)/.test(rule.selectorText || '')) for (const p of rule.style) if (p.startsWith('--')) vars[p] = rootStyle.getPropertyValue(p).trim(); if (rule.cssRules) visit(rule.cssRules); } catch { /* règle illisible */ } } };
  let blocked = 0;
  for (const sh of document.styleSheets) { try { visit(sh.cssRules); } catch { blocked++; } }
  const faces = [];
  try { for (const f of document.fonts) faces.push({ family: f.family.replace(/["']/g, ''), weight: f.weight, style: f.style, status: f.status }); } catch { /* indisponible */ }
  return { url: location.href, used, colors, bgs, borders, fonts, sizes, weights, lines, spaces, radii, shadows, gaps, vars, blocked, faces };
}

export function toHex(c) {
  const m = /rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:[,\s/]+([\d.]+%?))?/.exec(c || '');
  if (!m) return /^#[0-9a-f]{3,8}$/i.test(c || '') ? c.toLowerCase() : null;
  const hex = [m[1], m[2], m[3]].map((v) => Math.round(+v).toString(16).padStart(2, '0')).join('');
  let a = m[4] == null ? 1 : m[4].endsWith('%') ? parseFloat(m[4]) / 100 : +m[4];
  return '#' + hex + (a < 1 ? Math.round(a * 255).toString(16).padStart(2, '0') : '');
}

const rgbOf = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const dist = (a, b) => { const x = rgbOf(a), y = rgbOf(b); return Math.sqrt((x[0] - y[0]) ** 2 + (x[1] - y[1]) ** 2 + (x[2] - y[2]) ** 2); };

/** Regroupe des couleurs proches (distance RVB < seuil), triées par usage. */
export function palette(map, threshold = 12) {
  const items = Object.entries(map).map(([c, n]) => [toHex(c), n]).filter(([c]) => c);
  const merged = {};
  for (const [c, n] of items) merged[c] = (merged[c] || 0) + n;
  const groups = [];
  for (const [c, n] of Object.entries(merged).sort((a, b) => b[1] - a[1])) {
    const g = groups.find((x) => x.hex.length === c.length && dist(x.hex.slice(0, 7), c.slice(0, 7)) < threshold);
    if (g) (g.count += n), g.variants.push(c);
    else groups.push({ hex: c, count: n, variants: [c] });
  }
  return groups;
}

export const ranked = (map, n = 12) => Object.entries(map).sort((a, b) => b[1] - a[1]).slice(0, n);

/** Échelle de tailles en pixels, triée. */
export const scale = (map) => Object.keys(map).map((v) => parseFloat(v)).filter((v) => !isNaN(v)).sort((a, b) => a - b);

export function buildTokens(d) {
  const text = palette(d.colors).slice(0, 10);
  const bg = palette(d.bgs).slice(0, 10);
  const border = palette(d.borders).slice(0, 6);
  return {
    color: { text: text.map((c) => c.hex), background: bg.map((c) => c.hex), border: border.map((c) => c.hex) },
    font: { family: ranked(d.fonts, 5).map(([k]) => k), size: scale(d.sizes).map((v) => v + 'px'), weight: Object.keys(d.weights).sort(), lineHeight: ranked(d.lines, 5).map(([k]) => k) },
    space: ranked(d.spaces, 12).map(([k]) => parseFloat(k)).sort((a, b) => a - b).map((v) => v + 'px'),
    radius: ranked(d.radii, 6).map(([k]) => k),
    shadow: ranked(d.shadows, 5).map(([k]) => k),
    vars: d.vars,
  };
}

export function tokensToCss(t) {
  const lines = [':root {'];
  t.color.text.forEach((c, i) => lines.push(`  --color-text-${i + 1}: ${c};`));
  t.color.background.forEach((c, i) => lines.push(`  --color-bg-${i + 1}: ${c};`));
  t.color.border.forEach((c, i) => lines.push(`  --color-border-${i + 1}: ${c};`));
  t.font.family.forEach((f, i) => lines.push(`  --font-${i + 1}: "${f}";`));
  t.font.size.forEach((s, i) => lines.push(`  --text-${i + 1}: ${s};`));
  t.space.forEach((s, i) => lines.push(`  --space-${i + 1}: ${s};`));
  t.radius.forEach((s, i) => lines.push(`  --radius-${i + 1}: ${s};`));
  t.shadow.forEach((s, i) => lines.push(`  --shadow-${i + 1}: ${s};`));
  lines.push('}');
  return lines.join('\n');
}

export function tokensToTailwind(t) {
  const obj = (arr, p) => Object.fromEntries(arr.map((v, i) => [p + (i + 1), v]));
  return 'module.exports = {\n  theme: {\n    extend: ' + JSON.stringify({ colors: { ...obj(t.color.text, 'text-'), ...obj(t.color.background, 'bg-'), ...obj(t.color.border, 'border-') }, fontFamily: Object.fromEntries(t.font.family.map((f, i) => ['f' + (i + 1), [f]])), fontSize: obj(t.font.size, 's'), spacing: obj(t.space, 'sp'), borderRadius: obj(t.radius, 'r'), boxShadow: obj(t.shadow, 'sh') }, null, 2).replace(/\n/g, '\n    ') + ',\n  },\n};\n';
}
