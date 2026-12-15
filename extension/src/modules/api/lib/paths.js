// Chemins paramétrés : /users/42/orders/9f1c… -> /users/{userId}/orders/{uuid}, en apprenant les segments variables.
import { normalizePath } from '../../traffic/lib/analysis.js';

const singular = (w) => w.replace(/ies$/i, 'y').replace(/(ss|us)$/i, '$1').replace(/s$/i, '');
const camel = (w) => w.replace(/[^A-Za-z0-9]+(.)?/g, (_, c) => (c ? c.toUpperCase() : ''));

const looksLikeData = (seg) => /\d/.test(seg) || (seg.length >= 14 && seg.includes('-')) || /[^\x00-\x7f]/.test(seg) || /%[0-9a-f]{2}/i.test(seg);

/** Donne un nom parlant aux paramètres génériques : /users/{id} -> /users/{userId}. */
function nameParams(path) {
  const segs = path.split('/');
  const used = new Map();
  return segs
    .map((seg, i) => {
      if (!/^\{(id|uuid|hash|token|param)\}$/.test(seg)) return seg;
      const prev = segs[i - 1] && !segs[i - 1].startsWith('{') ? singular(camel(segs[i - 1])) : '';
      const kind = seg.slice(1, -1);
      let name = prev ? (kind === 'id' || kind === 'param' ? prev + 'Id' : prev + kind[0].toUpperCase() + kind.slice(1)) : kind;
      const k = (used.get(name) || 0) + 1;
      used.set(name, k);
      if (k > 1) name += k;
      return `{${name}}`;
    })
    .join('/');
}

/**
 * Normalise une liste de chemins en apprenant les segments variables :
 * un même emplacement qui prend ≥ 4 valeurs « données » (chiffres, slugs longs…) devient un paramètre.
 * Renvoie une Map chemin brut -> chemin paramétré.
 */
export function templatePaths(pathnames) {
  const raw = [...new Set(pathnames)];
  const base = new Map(raw.map((p) => [p, normalizePath(p)]));

  // Arbre des segments déjà normalisés
  const root = { kids: new Map() };
  for (const p of new Set(base.values())) {
    let node = root;
    for (const seg of p.split('/').filter(Boolean)) {
      if (!node.kids.has(seg)) node.kids.set(seg, { kids: new Map() });
      node = node.kids.get(seg);
    }
  }
  const collapsed = new Map(); // « chemin parent » -> true
  (function walk(node, prefix) {
    const literal = [...node.kids.keys()].filter((k) => !k.startsWith('{'));
    if (literal.length >= 4 && literal.filter(looksLikeData).length / literal.length >= 0.6) collapsed.set(prefix, true);
    for (const [k, child] of node.kids) walk(child, prefix + '/' + k);
  })(root, '');

  const out = new Map();
  for (const [p, norm] of base) {
    const segs = norm.split('/');
    let prefix = '';
    const mapped = segs.map((seg, i) => {
      if (!seg) return seg;
      const here = prefix;
      prefix += '/' + seg;
      if (collapsed.has(here) && !seg.startsWith('{') && looksLikeData(seg)) return '{param}';
      return seg;
    });
    out.set(p, nameParams(mapped.join('/') || '/'));
  }
  return out;
}

/** Valeurs des paramètres de chemin : { userId: '42' } d'après le chemin brut et le modèle. */
export function pathParams(rawPath, template) {
  const a = rawPath.split('/');
  const b = template.split('/');
  const out = {};
  b.forEach((seg, i) => {
    const m = /^\{(\w+)\}$/.exec(seg);
    if (m && a[i] != null) out[m[1]] = decodeURIComponent(a[i]);
  });
  return out;
}
