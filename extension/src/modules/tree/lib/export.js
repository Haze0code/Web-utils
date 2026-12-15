// Arborescence : exports (texte, Markdown, schéma SVG, HTML, Mermaid, carte mentale, sitemap, tableau). Fonctions pures.
// Toutes reçoivent l'arbre allégé de prune(), sauf mention contraire.
const xml = (s) => String(s ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const others = (n) => `… ${n} autre${n > 1 ? 's' : ''}`;
const line = (s) => String(s).replace(/\s+/g, ' ').trim();
const cut = (s, n) => (s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s);
const kids = (n) => (n.more ? [...n.children, { label: others(n.more), page: null, children: [], more: 0, ghost: true }] : n.children);

export function toText(n) {
  const out = [line(n.label)];
  const go = (x, pad) => kids(x).forEach((c, i, l) => { const last = i === l.length - 1; out.push(pad + (last ? '└── ' : '├── ') + line(c.label) + (c.children.length && !c.page ? '/' : '')); go(c, pad + (last ? '    ' : '│   ')); });
  go(n, '');
  return out.join('\n');
}

const mdText = (s) => line(s).replace(/([\\[\]*_`<])/g, '\\$1');
export function toMarkdown(n, title = '') {
  const out = title ? ['# ' + mdText(title), ''] : [];
  const go = (x, d) => { out.push('  '.repeat(d) + '- ' + (x.page ? `[${mdText(x.label)}](<${x.page.url.replace(/[<>]/g, encodeURIComponent)}>)` : mdText(x.label))); kids(x).forEach((c) => go(c, d + 1)); };
  go(n, 0);
  return out.join('\n') + '\n';
}

export function toMermaid(n) {
  const out = ['flowchart LR'];
  let id = 0;
  const go = (x, parent) => { const me = 'n' + id++; out.push(`  ${me}["${cut(line(x.label), 60).replace(/"/g, '#quot;')}"]`); if (parent) out.push(`  ${parent} --> ${me}`); kids(x).forEach((c) => go(c, me)); };
  go(n, '');
  return out.join('\n') + '\n';
}

/** Carte mentale FreeMind (.mm) : lue par XMind, Freeplane, MindManager… */
export function toFreeMind(n) {
  const go = (x) => `<node TEXT="${xml(line(x.label))}"${x.page ? ` LINK="${xml(x.page.url)}"` : ''}>${kids(x).map(go).join('')}</node>`;
  return `<map version="1.0.1">${go(n)}</map>\n`;
}

/** Sitemap prêt à publier : pages visitées et valides, ou annoncées par le sitemap existant. pages : Map de gather(). */
export function toSitemap(pages) {
  const ok = [...pages.values()].filter((p) => !p.file && !p.noindex && !p.redirect && (p.visited && p.status !== 429 && p.status !== 503 ? p.status >= 200 && p.status < 300 : p.inSitemap));
  // Limite du format : 50 000 adresses par fichier.
  return { count: Math.min(ok.length, 50000), xml: `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${ok.slice(0, 50000).map((p) => `  <url><loc>${xml(p.url)}</loc></url>`).join('\n')}\n</urlset>\n` };
}

export const stateOf = (p) => (!p ? '' : p.status === 429 || p.status === 503 ? 'non lue' : p.status >= 400 ? 'erreur ' + p.status : p.visited && p.status === 0 ? 'injoignable' : p.redirect ? 'redirigée' : p.noindex ? 'noindex' : p.file ? 'fichier' : '');
export const toRows = (pages) => [...pages.values()].sort((a, b) => a.key.localeCompare(b.key, 'fr', { numeric: true })).map((p) => { const s = p.key.split('?')[0].split('/').filter(Boolean); return { URL: p.url, Niveau: s.length, Dossier: s.length > 1 ? '/' + s.slice(0, -1).join('/') : '/', Titre: p.title, Statut: p.status ?? '', Etat: stateOf(p), Dans_sitemap: p.inSitemap ? 'oui' : 'non', Redirection: p.redirect }; });
export const toJson = (n) => ({ nom: n.label, ...(n.page ? { url: n.page.url, titre: n.page.title || undefined, etat: stateOf(n.page) || undefined } : {}), pages: n.count, ...(n.children.length ? { enfants: n.children.map(toJson) } : {}) });

// ---------- Schéma ----------
const W = 190, H = 34, GX = 46, GY = 10;
/** Place les cases, de gauche à droite. Renvoie { boxes, links, width, height }. */
export function layout(n) {
  const boxes = [], links = [], wide = [];
  let y = 0;
  const go = (x, d) => {
    const k = kids(x), b = { x: d * (W + GX), y: 0, n: x, d };
    boxes.push(b);
    if (!k.length) { b.y = y; y += H + GY; } else { const c = k.map((z) => go(z, d + 1)); b.y = (c[0].y + c[c.length - 1].y) / 2; links.push(...c.map((z) => [b, z])); }
    wide[d] = true;
    return b;
  };
  go(n, 0);
  return { boxes, links, width: wide.length * (W + GX) - GX, height: Math.max(H, y - GY) };
}
export function toSvg(n, { title = '', interactive = false } = {}) {
  const L = layout(n), M = 24, top = title ? 44 : 0;
  const w = L.width + M * 2, h = L.height + M * 2 + top;
  // Trait coudé, arrondi aux angles.
  const path = ([a, b]) => { const x1 = a.x + W, y1 = a.y + H / 2, x2 = b.x, y2 = b.y + H / 2, m = x1 + GX / 2, r = Math.min(7, Math.abs(y2 - y1) / 2), s = y2 > y1 ? 1 : -1; return r < 0.5 ? `M${x1} ${y1}H${x2}` : `M${x1} ${y1}H${m - r}Q${m} ${y1} ${m} ${y1 + r * s}V${y2 - r * s}Q${m} ${y2} ${m + r} ${y2}H${x2}`; };
  const box = ({ x, y, n: z, d }) => {
    const bad = /erreur|injoignable/.test(stateOf(z.page)), full = d === 0;
    const label = cut(line(z.label), 27), num = z.children.length && z.count > 1 ? String(z.count) : '';
    const body = `<rect x="${x}" y="${y}" width="${W}" height="${H}" rx="6" fill="${full ? '#0a0a0a' : z.ghost ? 'none' : '#ffffff'}" stroke="${bad ? '#c4261d' : z.ghost ? '#b5b5b5' : '#0a0a0a'}"${z.ghost || (!z.page && !full) ? ' stroke-dasharray="4 3"' : ''}/><text x="${x + 11}" y="${y + H / 2 + 4}" fill="${full ? '#ffffff' : bad ? '#c4261d' : z.ghost ? '#6a6a6a' : '#0a0a0a'}"${full || z.children.length ? ' font-weight="600"' : ''}>${xml(num ? cut(label, 22) : label)}</text>${num ? `<text x="${x + W - 11}" y="${y + H / 2 + 4}" text-anchor="end" fill="${full ? '#cfcfcf' : '#6a6a6a'}" font-size="10">${num}</text>` : ''}`;
    const tip = `<title>${xml(z.page ? line(z.label) + '\n' + z.page.url + (bad ? '\n' + stateOf(z.page) : '') : line(z.label))}</title>`;
    return z.page && interactive ? `<a href="${xml(z.page.url)}" target="_blank" rel="noopener noreferrer">${tip}${body}</a>` : `<g>${tip}${body}</g>`;
  };
  return { width: w, height: h, svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" font-family="Inter, system-ui, -apple-system, 'Segoe UI', sans-serif" font-size="12"><rect width="${w}" height="${h}" fill="#ffffff"/>${title ? `<text x="${M}" y="${M + 14}" font-size="17" font-weight="700" fill="#0a0a0a">${xml(title)}</text>` : ''}<g transform="translate(${M} ${M + top})"><g fill="none" stroke="#a8a8a8">${L.links.map((l) => `<path d="${path(l)}"/>`).join('')}</g>${L.boxes.map(box).join('')}</g></svg>` };
}

/** Page autonome : arbre dépliable, sans script. Les pages portent leur état. */
export function toHtml(n, { title, date = '' }) {
  const go = (x, d) => {
    const st = stateOf(x.page), name = (x.page ? `<a href="${xml(x.page.url)}">${xml(line(x.label))}</a>` : `<span>${xml(line(x.label))}</span>`) + (st ? ` <em${/erreur|injoignable/.test(st) ? ' class="bad"' : ''}>${xml(st)}</em>` : '');
    const k = kids(x);
    return k.length ? `<li><details${d < 2 ? ' open' : ''}><summary>${name} <small>${x.count}</small></summary><ul>${k.map((c) => go(c, d + 1)).join('')}</ul></details></li>` : `<li class="leaf">${name}</li>`;
  };
  return `<!doctype html>
<html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${xml(title)}</title>
<style>:root{color-scheme:light dark;--t:#0a0a0a;--b:#fff;--m:#6a6a6a;--l:#e3e3e3;--d:#c4261d}@media(prefers-color-scheme:dark){:root{--t:#f5f5f5;--b:#000;--m:#9a9a9a;--l:#2a2a2a;--d:#ff6b5f}}
body{font:15px/1.5 Inter,system-ui,sans-serif;color:var(--t);background:var(--b);max-width:900px;margin:40px auto;padding:0 20px}h1{font-size:22px;margin:0}p{color:var(--m);margin:4px 0 24px}
ul{list-style:none;margin:0;padding-left:20px;border-left:1px solid var(--l)}body>ul{padding:0;border:0}li{padding:2px 0;overflow-wrap:anywhere}.leaf{padding-left:17px}summary{cursor:pointer;font-weight:600}a{color:inherit;text-underline-offset:3px;text-decoration-color:var(--l)}a:hover{text-decoration-color:currentColor}small,em{color:var(--m);font-weight:400;font-size:12px;font-style:normal}em.bad{color:var(--d)}</style></head>
<body><h1>${xml(title)}</h1><p>${n.count} pages${date ? ' · ' + xml(date) : ''}</p><ul>${go(n, 0)}</ul></body></html>
`;
}
