// Générateurs CSS (fonctions pures) : dégradés, ombres, tailles fluides, échelles, nuances.
const r2 = (n, d = 2) => +(+n).toFixed(d);

export function hexToRgb(hex) {
  let s = hex.replace('#', '');
  if (s.length < 6) s = [...s].map((c) => c + c).join('');
  return [0, 2, 4].map((i) => parseInt(s.slice(i, i + 2), 16));
}
export const rgba = (hex, a) => { const [r, g, b] = hexToRgb(hex); return a >= 1 ? hex : `rgb(${r} ${g} ${b} / ${r2(a * 100, 1)}%)`; };

/** stops : [{ color, at }] ; type : linear, radial, conic. */
export function gradientCss({ type = 'linear', angle = 135, stops, smooth = false }) {
  const list = [...stops].sort((a, b) => a.at - b.at).map((s) => `${s.color} ${r2(s.at)}%`).join(', ');
  // « in oklch » évite le gris terne au milieu de deux couleurs vives.
  const via = smooth ? ' in oklch' : '';
  if (type === 'radial') return `radial-gradient(circle${via}, ${list})`;
  if (type === 'conic') return `conic-gradient(from ${angle}deg${via}, ${list})`;
  return `linear-gradient(${angle}deg${via}, ${list})`;
}

/** Ombre en plusieurs couches : plus proche d'une vraie ombre qu'un seul flou. */
export function shadowCss({ y = 8, blur = 24, spread = 0, x = 0, color = '#000000', alpha = 0.2, layers = 3, inset = false }) {
  const n = Math.max(1, layers);
  return Array.from({ length: n }, (_, i) => { const k = ((i + 1) / n) ** 2; return `${inset ? 'inset ' : ''}${r2(x * k, 1)}px ${r2(y * k, 1)}px ${r2(blur * k, 1)}px ${r2(spread * k, 1)}px ${rgba(color, alpha / n)}`.replace(/(^|\s)-?0px/g, '$10'); }).join(', ');
}

/** Taille qui grandit avec l'écran entre deux largeurs. Exprimée en rem : respecte la taille de texte choisie par l'utilisateur. */
export function clampCss({ min, max, minVw = 360, maxVw = 1280, root = 16 }) {
  if (maxVw === minVw) return r2(max / root, 4) + 'rem';
  const slope = (max - min) / (maxVw - minVw), start = (min - slope * minVw) / root;
  const [lo, hi] = min < max ? [min, max] : [max, min];
  return `clamp(${r2(lo / root, 4)}rem, ${r2(start, 4)}rem ${slope < 0 ? '-' : '+'} ${r2(Math.abs(slope) * 100, 4)}vw, ${r2(hi / root, 4)}rem)`;
}

export const RATIOS = [[1.067, 'Discret (1,067)'], [1.125, 'Serré (1,125)'], [1.2, 'Équilibré (1,2)'], [1.25, 'Marqué (1,25)'], [1.333, 'Contrasté (1,333)'], [1.5, 'Fort (1,5)'], [1.618, 'Nombre d\'or (1,618)']];
const NAMES = ['xs', 'sm', 'base', 'lg', 'xl', '2xl', '3xl', '4xl', '5xl', '6xl'];
/** Huit tailles autour du texte courant : [{ name, px }]. */
export const typeScale = (base = 16, ratio = 1.2) => [-2, -1, 0, 1, 2, 3, 4, 5].map((i) => ({ name: NAMES[i + 2], px: r2(base * ratio ** i) }));
export const scaleCss = (list, fluid = null) => ':root {\n' + list.map((s) => `  --text-${s.name}: ${fluid ? clampCss({ min: s.px, max: s.px * fluid, minVw: 360, maxVw: 1280 }) : r2(s.px / 16, 4) + 'rem'};`).join('\n') + '\n}';

// ---------- Nuances en OKLCH ----------
const lin = (v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
const gam = (v) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);
export function hexToOklch(hex) {
  const [r, g, b] = hexToRgb(hex).map(lin);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b), m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b), s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return [L, Math.hypot(A, B), ((Math.atan2(B, A) * 180) / Math.PI + 360) % 360];
}
export function oklchToHex(L, C, H) {
  // Hors de ce qu'un écran sait afficher : on réduit la saturation, pas la clarté ni la teinte.
  for (let c = C; ; c = c > 0.004 ? c - 0.004 : 0) {
    const a = c * Math.cos((H * Math.PI) / 180), b = c * Math.sin((H * Math.PI) / 180);
    const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3, m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3, s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
    const rgb = [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s];
    if (c === 0 || rgb.every((v) => v >= -0.0005 && v <= 1.0005)) return '#' + rgb.map((v) => Math.round(Math.min(1, Math.max(0, gam(Math.max(0, v)))) * 255).toString(16).padStart(2, '0')).join('');
  }
}
const STEPS = [[50, 0.975], [100, 0.94], [200, 0.88], [300, 0.8], [400, 0.71], [500, 0.62], [600, 0.53], [700, 0.45], [800, 0.37], [900, 0.3], [950, 0.22]];
/** Onze nuances ; la plus proche de la couleur de départ est remplacée par cette couleur exacte. */
export function shades(hex) {
  const [L, C, H] = hexToOklch(hex);
  const near = STEPS.reduce((b, s, i) => (Math.abs(s[1] - L) < Math.abs(STEPS[b][1] - L) ? i : b), 0);
  return STEPS.map(([name, l], i) => ({ name, hex: i === near ? hex.toLowerCase().slice(0, 7) : oklchToHex(l, C * Math.min(1, 1.15 - Math.abs(l - 0.6) * 1.6), H), base: i === near }));
}
export function contrast(a, b) {
  const lum = (h) => { const [r, g, v] = hexToRgb(h).map(lin); return 0.2126 * r + 0.7152 * g + 0.0722 * v; };
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}
