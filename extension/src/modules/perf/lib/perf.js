// Performance : mesures dans la page (fonction autonome) et analyse (fonctions pures).

export async function collectPerf() {
  const path = (el) => {
    if (!el || el.nodeType !== 1) return '';
    if (el.id && /^[A-Za-z][\w-]*$/.test(el.id) && document.querySelectorAll('#' + el.id).length === 1) return '#' + el.id;
    const p = [];
    for (let e = el; e && e.nodeType === 1 && e !== document.documentElement && p.length < 7; e = e.parentElement) {
      let s = e.tagName.toLowerCase();
      if (e.id && /^[A-Za-z][\w-]*$/.test(e.id)) { p.unshift('#' + e.id); break; }
      const par = e.parentElement;
      if (par) { const same = [...par.children].filter((c) => c.tagName === e.tagName); if (same.length > 1) s += `:nth-of-type(${same.indexOf(e) + 1})`; }
      p.unshift(s);
    }
    return p.join(' > ');
  };
  const observe = (type, opts = {}) => new Promise((ok) => {
    const out = [];
    try {
      const po = new PerformanceObserver((l) => out.push(...l.getEntries()));
      po.observe({ type, buffered: true, ...opts });
      setTimeout(() => { po.disconnect(); ok(out); }, 250);
    } catch { ok(out); }
  });
  const [lcpE, clsE, evE, ltE] = await Promise.all([observe('largest-contentful-paint'), observe('layout-shift'), observe('event', { durationThreshold: 16 }), observe('longtask')]);
  // CLS : plus grande fenêtre de session (écart < 1 s, durée < 5 s).
  let cls = 0, win = 0, first = 0, last = 0;
  for (const e of clsE) {
    if (e.hadRecentInput) continue;
    if (win && e.startTime - last < 1000 && e.startTime - first < 5000) win += e.value;
    else { win = e.value; first = e.startTime; }
    last = e.startTime;
    cls = Math.max(cls, win);
  }
  const lcp = lcpE.length ? lcpE[lcpE.length - 1] : null;
  const lcpSel = lcp && lcp.element && lcp.element.isConnected ? path(lcp.element) : '';
  const lcpEl = lcp && lcp.element ? (lcp.element.tagName.toLowerCase() + (lcp.element.id ? '#' + lcp.element.id : '') + (lcp.url ? ' ' + lcp.url : '')) : '';
  const byInteraction = new Map();
  for (const e of evE) if (e.interactionId) byInteraction.set(e.interactionId, Math.max(byInteraction.get(e.interactionId) || 0, e.duration));
  const inters = [...byInteraction.values()].sort((a, b) => b - a);
  const inp = inters.length ? inters[Math.min(inters.length - 1, Math.floor(inters.length / 50))] : null;
  const nav = performance.getEntriesByType('navigation')[0];
  const paint = Object.fromEntries(performance.getEntriesByType('paint').map((p) => [p.name, p.startTime]));
  const resources = performance.getEntriesByType('resource').map((r) => ({ url: r.name, type: r.initiatorType, start: r.startTime, duration: r.duration, transfer: r.transferSize, encoded: r.encodedBodySize, decoded: r.decodedBodySize, blocking: r.renderBlockingStatus || '', protocol: r.nextHopProtocol || '', cached: r.transferSize === 0 && r.decodedBodySize > 0 }));
  const images = [...document.images].filter((i) => i.naturalWidth).map((i) => { const r = i.getBoundingClientRect(); return { sel: path(i), src: i.currentSrc || i.src, natural: [i.naturalWidth, i.naturalHeight], shown: [Math.round(r.width), Math.round(r.height)], lazy: i.loading === 'lazy', aboveFold: r.top < innerHeight, noSize: !i.getAttribute('width') && !i.getAttribute('height') }; });
  return {
    url: location.href,
    nav: nav ? { ttfb: nav.responseStart - nav.startTime, dns: nav.domainLookupEnd - nav.domainLookupStart, connect: nav.connectEnd - nav.connectStart, tls: nav.secureConnectionStart ? nav.connectEnd - nav.secureConnectionStart : 0, domInteractive: nav.domInteractive, dcl: nav.domContentLoadedEventEnd, load: nav.loadEventEnd, transfer: nav.transferSize, decoded: nav.decodedBodySize, protocol: nav.nextHopProtocol, type: nav.type, redirect: nav.redirectEnd - nav.redirectStart } : null,
    fcp: paint['first-contentful-paint'] ?? null, fp: paint['first-paint'] ?? null, lcp: lcp ? lcp.startTime : null, lcpEl, lcpSel, cls, inp, interactions: inters.length,
    longTasks: ltE.map((t) => ({ start: t.startTime, duration: t.duration })), resources, images, dom: document.getElementsByTagName('*').length, dpr: devicePixelRatio, viewport: [innerWidth, innerHeight],
    memory: performance.memory ? performance.memory.usedJSHeapSize : null,
  };
}

// Seuils Core Web Vitals (Google) : bon / à améliorer / mauvais.
export const THRESHOLDS = { lcp: [2500, 4000], cls: [0.1, 0.25], inp: [200, 500], fcp: [1800, 3000], ttfb: [800, 1800] };
export function rate(metric, v) {
  if (v == null) return 'na';
  const [good, poor] = THRESHOLDS[metric];
  return v <= good ? 'good' : v <= poor ? 'mid' : 'poor';
}
export const RATE_LABEL = { good: 'Bon', mid: 'À améliorer', poor: 'Mauvais', na: 'Non mesuré' };

const TYPE_OF = (r) => {
  const u = r.url.split('?')[0].toLowerCase();
  if (r.type === 'script' || /\.m?js$/.test(u)) return 'script';
  if (r.type === 'css' || /\.css$/.test(u) || (r.type === 'link' && /\.css/.test(u))) return 'css';
  if (r.type === 'img' || /\.(png|jpe?g|gif|webp|avif|svg|ico)$/.test(u)) return 'image';
  if (/\.(woff2?|ttf|otf|eot)$/.test(u)) return 'font';
  if (r.type === 'fetch' || r.type === 'xmlhttprequest' || r.type === 'beacon') return 'xhr';
  if (/\.(mp4|webm|m3u8|mp3|ogg)$/.test(u) || r.type === 'video' || r.type === 'audio') return 'media';
  if (r.type === 'iframe') return 'iframe';
  return 'other';
};
export const TYPE_LABELS = { script: 'JavaScript', css: 'CSS', image: 'Images', font: 'Polices', xhr: 'Requêtes (fetch/XHR)', media: 'Médias', iframe: 'Iframes', other: 'Autres' };

export function breakdown(resources, pageHost) {
  const by = {};
  let third = 0, total = 0;
  const site = (h) => h.split('.').slice(-2).join('.');
  for (const r of resources) {
    const t = TYPE_OF(r);
    const b = by[t] || (by[t] = { count: 0, bytes: 0 });
    const size = r.transfer || r.encoded || 0;
    b.count++;
    b.bytes += size;
    total += size;
    try { if (site(new URL(r.url).hostname) !== site(pageHost)) third += size; } catch { /* URL invalide */ }
  }
  return { by, total, third };
}

export function analyzePerf(p) {
  const f = [];
  const host = new URL(p.url).hostname;
  for (const [k, label, unit] of [['lcp', 'Largest Contentful Paint', 'ms'], ['cls', 'Cumulative Layout Shift', ''], ['inp', 'Interaction to Next Paint', 'ms'], ['fcp', 'First Contentful Paint', 'ms']]) {
    const v = p[k];
    const r = rate(k, v);
    const where = k === 'lcp' && p.lcpSel ? [{ sel: p.lcpSel, label: 'Plus grand élément affiché : ' + p.lcpEl }] : [];
    if (r === 'poor') f.push({ sev: 'danger', title: `${label} mauvais : ${unit ? Math.round(v) + ' ms' : v.toFixed(3)}`, where });
    else if (r === 'mid') f.push({ sev: 'warn', title: `${label} à améliorer : ${unit ? Math.round(v) + ' ms' : v.toFixed(3)}`, where });
  }
  if (p.nav && rate('ttfb', p.nav.ttfb) !== 'good') f.push({ sev: rate('ttfb', p.nav.ttfb) === 'poor' ? 'danger' : 'warn', title: `Serveur lent : ${Math.round(p.nav.ttfb)} ms avant le premier octet`, fix: 'Cache côté serveur ou CDN.' });
  if (p.nav && p.nav.redirect > 0) f.push({ sev: 'info', title: `Redirection avant la page (${Math.round(p.nav.redirect)} ms)` });
  const blocking = p.resources.filter((r) => r.blocking === 'blocking');
  if (blocking.length) f.push({ sev: 'warn', title: `${blocking.length} ressource(s) bloquent l'affichage`, fix: 'Scripts en defer/async, CSS critique en ligne.', where: blocking.map((r) => ({ url: r.url, label: Math.round(r.duration) + ' ms' })) });
  const big = p.resources.filter((r) => TYPE_OF(r) === 'image' && (r.transfer || r.encoded) > 300_000);
  if (big.length) f.push({ sev: 'warn', title: `${big.length} image(s) de plus de 300 Ko`, fix: 'Compresser, passer en WebP/AVIF.', where: big.map((r) => ({ url: r.url, label: Math.round((r.transfer || r.encoded) / 1024) + ' Ko', sel: (p.images.find((i) => i.src === r.url) || {}).sel || '' })) });
  const oversized = p.images.filter((i) => i.shown[0] > 0 && i.natural[0] > i.shown[0] * p.dpr * 1.5 && i.natural[0] > 400);
  if (oversized.length) f.push({ sev: 'info', title: `${oversized.length} image(s) bien plus grandes que leur affichage`, fix: 'Utiliser srcset / sizes.', where: oversized.map((i) => ({ sel: i.sel, url: i.src, label: `${i.natural[0]} px affichée en ${i.shown[0]} px` })) });
  const noLazy = p.images.filter((i) => !i.aboveFold && !i.lazy).length;
  if (noLazy > 3) f.push({ sev: 'info', title: `${noLazy} images hors écran chargées immédiatement`, fix: 'loading="lazy" sur les images sous la ligne de flottaison.', where: p.images.filter((i) => !i.aboveFold && !i.lazy).map((i) => ({ sel: i.sel, url: i.src })) });
  const noSize = p.images.filter((i) => i.noSize).length;
  if (noSize && p.cls > 0.05) f.push({ sev: 'info', title: `${noSize} image(s) sans dimensions`, detail: 'Cause fréquente de décalage de mise en page.', where: p.images.filter((i) => i.noSize).map((i) => ({ sel: i.sel, url: i.src })) });
  const js = p.resources.filter((r) => TYPE_OF(r) === 'script').reduce((n, r) => n + (r.transfer || r.encoded || 0), 0);
  if (js > 1_000_000) f.push({ sev: 'warn', title: `${(js / 1048576).toFixed(1)} Mo de JavaScript`, fix: 'Découper le code et charger à la demande.', where: p.resources.filter((r) => TYPE_OF(r) === 'script').sort((a, b) => (b.transfer || b.encoded || 0) - (a.transfer || a.encoded || 0)).slice(0, 15).map((r) => ({ url: r.url, label: Math.round((r.transfer || r.encoded || 0) / 1024) + ' Ko' })), goto: { id: 'jscode', label: 'Détailler dans Code JS' } });
  const long = p.longTasks.filter((t) => t.duration > 50);
  if (long.length) f.push({ sev: long.reduce((n, t) => n + t.duration - 50, 0) > 600 ? 'warn' : 'info', title: `${long.length} tâche(s) longue(s) sur le fil principal`, detail: 'Temps bloquant estimé : ' + Math.round(long.reduce((n, t) => n + t.duration - 50, 0)) + ' ms' });
  if (p.dom > 1500) f.push({ sev: p.dom > 3000 ? 'warn' : 'info', title: `${p.dom} éléments dans la page`, detail: 'Un DOM lourd ralentit le rendu et les interactions.' });
  const h1 = p.resources.filter((r) => /^http\/1/.test(r.protocol));
  if (h1.length > 10) f.push({ sev: 'info', title: `${h1.length} ressources servies en HTTP/1.1`, fix: 'HTTP/2 ou HTTP/3 parallélise les téléchargements.', where: h1.map((r) => ({ url: r.url })) });
  const b = breakdown(p.resources, host);
  if (b.total && b.third / b.total > 0.5) f.push({ sev: 'info', title: `${Math.round((b.third / b.total) * 100)} % du poids vient de services tiers` });
  return f;
}
