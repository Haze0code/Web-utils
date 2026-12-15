// Allègement d'un SVG sans changer son dessin : métadonnées d'éditeurs, commentaires, décimales inutiles.
const ARGS = { m: 2, l: 2, h: 1, v: 1, c: 6, s: 4, q: 4, t: 2, a: 7, z: 0 };
const NUM = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?/i;

/** « 0.500 » -> « .5 », « -0.2 » -> « -.2 ». */
export function shortNum(n, digits) {
  let s = String(+(+n).toFixed(digits));
  if (s === '-0') s = '0';
  return s.includes('e') ? s : s.replace(/^(-?)0\./, '$1.');
}

/**
 * Raccourcit l'attribut d. Analyse la grammaire réelle : dans un arc, les deux drapeaux peuvent être collés
 * au nombre suivant (« a1 1 0 01.5.5 »). En cas de doute, renvoie le tracé d'origine.
 */
export function shortPath(d, digits = 2) {
  let s = d.trim(), out = '', cmd = '';
  const skip = () => (s = s.replace(/^[\s,]+/, ''));
  while (s) {
    const c = /^[a-z]/i.exec(s);
    if (c) { cmd = c[0]; s = s.slice(1); out += cmd; } else if (!cmd || /z/i.test(cmd)) return d;
    const n = ARGS[cmd.toLowerCase()];
    if (n == null) return d;
    skip();
    if (!n) continue;
    let first = !!c;
    do {
      for (let i = 0; i < n; i++) {
        skip();
        let v;
        if (cmd.toLowerCase() === 'a' && (i === 3 || i === 4)) {
          if (!/^[01]/.test(s)) return d;
          v = s[0]; s = s.slice(1);
        } else {
          const m = NUM.exec(s);
          if (!m) return d;
          // Rayons et angle d'un arc : trop arrondis, la courbe se décale.
          v = shortNum(m[0], digits); s = s.slice(m[0].length);
        }
        out += first || v[0] === '-' ? v : ' ' + v;
        first = false;
      }
      skip();
    } while (s && !/^[a-z]/i.test(s));
  }
  return out;
}

const EDITOR_NS = /inkscape|sodipodi|sketch|adobe|figma|serif|bohemian|corel|purl\.org|creativecommons|rdf-syntax/i;
const DEFAULTS = { 'fill-opacity': '1', 'stroke-opacity': '1', opacity: '1', 'stroke-dasharray': 'none', 'stroke-dashoffset': '0', 'stroke-miterlimit': '4', 'fill-rule': 'nonzero', 'clip-rule': 'nonzero' };
const INHERITED = new Set(['fill-opacity', 'stroke-opacity', 'stroke-dasharray', 'stroke-dashoffset', 'stroke-miterlimit', 'fill-rule', 'clip-rule']);

/** opts : { digits, dims (retirer width/height si viewBox), safe (retirer scripts et gestionnaires) }. Renvoie { svg, removed }. */
export function optimizeSvg(text, { digits = 2, dims = false, safe = true } = {}, Parser = globalThis.DOMParser, Serializer = globalThis.XMLSerializer) {
  const doc = new Parser().parseFromString(text.trim(), 'image/svg+xml');
  const root = doc.documentElement;
  if (doc.querySelector('parsererror') || !root || root.localName !== 'svg') throw new Error('Ce n\'est pas un SVG valide.');
  const removed = new Set();
  // Petit repère (viewBox de 1 ou 8 unités) : chaque décimale compte davantage.
  const span = Math.max(...(root.getAttribute('viewBox') || '0 0 100 100').split(/[\s,]+/).slice(2).map(Number).filter((n) => n > 0), 0.001);
  digits += span <= 2 ? 3 : span <= 12 ? 1 : 0;
  const kill = (n, why) => { n.remove(); removed.add(why); };
  const hasCss = !!doc.querySelector('style') || (!safe && !!doc.querySelector('script'));
  const walk = (el) => {
    for (const n of [...el.childNodes]) {
      if (n.nodeType === 8) { kill(n, 'commentaires'); continue; }
      if (n.nodeType === 3) { if (!n.textContent.trim() && !/^(text|tspan|style|title|desc|textPath)$/.test(el.localName)) n.remove(); continue; }
      if (n.nodeType !== 1) continue;
      if (n.localName === 'metadata' || EDITOR_NS.test(n.namespaceURI || '')) { kill(n, 'données d\'éditeur'); continue; }
      if (safe && n.localName === 'script') { kill(n, 'scripts'); continue; }
      walk(n);
      if (n.localName === 'g' && !n.attributes.length) { if (!n.childNodes.length) n.remove(); else n.replaceWith(...n.childNodes); }
      else if (n.localName === 'defs' && !n.childNodes.length) n.remove();
    }
    for (const a of [...el.attributes]) {
      if (EDITOR_NS.test(a.namespaceURI || '') || (a.prefix === 'xmlns' && EDITOR_NS.test(a.value))) { el.removeAttributeNode(a); removed.add('données d\'éditeur'); continue; }
      if (a.name === 'xml:space' || a.name === 'data-name' || (a.name === 'version' && el === root) || a.name === 'enable-background') { el.removeAttributeNode(a); continue; }
      if (safe && (/^on/i.test(a.name) || (/href$/i.test(a.name) && /^\s*javascript:/i.test(a.value)))) { el.removeAttributeNode(a); removed.add('scripts'); continue; }
      // Une valeur par défaut est utile si un parent (ou une règle CSS) en fixe une autre.
      if (!hasCss && DEFAULTS[a.name] === a.value && !(INHERITED.has(a.name) && el.parentElement && el.parentElement.closest('[' + a.name + ']'))) { el.removeAttributeNode(a); continue; }
      if (a.name === 'd') a.value = shortPath(a.value, digits);
      else if (a.name === 'points') a.value = a.value.replace(/[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?/gi, (m) => shortNum(m, digits)).replace(/[\s,]+/g, ' ').trim();
      else if (/^(x|y|x1|y1|x2|y2|cx|cy|r|rx|ry|width|height|stroke-width)$/.test(a.name) && /^[+-]?[\d.]+$/.test(a.value)) a.value = shortNum(a.value, Math.max(digits, 2));
      // Une matrice ou une échelle multiplie l'erreur : on garde plus de décimales.
      else if (a.name === 'transform') a.value = a.value.replace(/[+-]?\d*\.\d+/g, (m) => shortNum(m, digits + 3)).replace(/\s*,\s*/g, ',').replace(/\s+/g, ' ').trim();
      if (a.name === 'style' && !a.value.trim()) el.removeAttributeNode(a);
    }
  };
  walk(root);
  if (dims && root.getAttribute('viewBox')) { root.removeAttribute('width'); root.removeAttribute('height'); }
  const raw = new Serializer().serializeToString(root);
  const svg = (doc.querySelector('text') ? raw : raw.replace(/>\s*\n\s*</g, '><')).replace(/\s+\/>/g, '/>');
  return svg.length < text.length ? { svg, removed: [...removed] } : { svg: removed.size ? svg : text.trim(), removed: [...removed] };
}

/** Écriture compacte pour le CSS ou un attribut src. */
export const svgToDataUri = (svg) => 'data:image/svg+xml,' + svg.replace(/"/g, "'").replace(/[%#<>?[\\\]^`{|}\n\r]/g, (c) => encodeURIComponent(c));

/** Composant React : attributs en camelCase, propriétés transmises. */
export function svgToJsx(svg, name = 'Icone') {
  const keep = /^(aria|data)-/;
  const body = svg
    .replace(/<(\/?)([\w:-]+)([^>]*?)(\/?)>/g, (_, close, tag, attrs, self) => '<' + close + tag + attrs
      .replace(/\sstyle="([^"]*)"/g, (_m, css) => ' style={{ ' + css.split(';').filter((x) => x.includes(':')).map((x) => { const i = x.indexOf(':'); return x.slice(0, i).trim().replace(/-([a-z])/g, (_x, c) => c.toUpperCase()) + ': ' + JSON.stringify(x.slice(i + 1).trim()); }).join(', ') + ' }}')
      .replace(/\s([\w:-]+)=/g, (_m, a) => ' ' + (a === 'class' ? 'className' : keep.test(a) ? a : a.replace(/[-:]([a-z])/g, (_x, c) => c.toUpperCase())) + '=') + self + '>')
    .replace(/^<svg([^>]*)>/, '<svg$1 {...props}>');
  return `export function ${name}(props) {\n  return (\n    ${body}\n  );\n}\n`;
}
