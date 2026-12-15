// Collecte injectée dans la page (fonction autonome). Chaque élément en cause est accompagné d'un sélecteur
// CSS, pour pouvoir le montrer ensuite dans la page.
export function collectSecurity(maxInline) {
  const path = (el) => {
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
  const https = location.protocol === 'https:';
  const site = (h) => h.split('.').slice(-2).join('.');
  const me = site(location.hostname);
  const abs = (u) => { try { return new URL(u, location.href); } catch { return null; } };
  const scripts = [...document.scripts].map((s) => {
    const u = s.src ? abs(s.src) : null;
    return { src: u ? u.href : '', external: !!u, crossSite: !!u && site(u.hostname) !== me, integrity: s.integrity || '', type: s.type || '', sel: path(s) };
  });
  // Scripts écrits dans la page : gardés séparément pour situer un secret (script n°, ligne).
  const inlineScripts = [];
  let budget = maxInline;
  for (const s of document.scripts) if (!s.src && budget > 0 && s.textContent.trim()) { const text = s.textContent.slice(0, budget); budget -= text.length; inlineScripts.push({ sel: path(s), text }); }
  const mixed = [];
  if (https) {
    const addMixed = (url, type, el) => { if (!mixed.some((m) => m.url === url)) mixed.push({ url, type, sel: el ? path(el) : '' }); };
    for (const el of document.querySelectorAll('[src^="http:"],link[rel=stylesheet][href^="http:"]')) addMixed(el.src || el.href, el.tagName.toLowerCase(), el);
    for (const e of performance.getEntriesByType('resource')) if (e.name.startsWith('http:')) addMixed(e.name, e.initiatorType, null);
  }
  const forms = [...document.forms].map((f) => ({ action: abs(f.getAttribute('action') || location.href)?.href || '', method: (f.method || 'get').toLowerCase(), password: !!f.querySelector('input[type=password]'), autocompleteOff: !!f.querySelector('input[type=password][autocomplete=off]'), sel: path(f) }));
  const iframes = [...document.querySelectorAll('iframe[src]')].map((i) => { const u = abs(i.src); return { src: i.src, crossSite: !!u && /^https?:/.test(u.protocol) && site(u.hostname) !== me, sandbox: i.hasAttribute('sandbox'), sel: path(i) }; });
  const blank = [...document.querySelectorAll('a[target=_blank]')].filter((a) => !/noopener|noreferrer/i.test(a.rel));
  const handlers = [];
  let inlineHandlers = 0;
  for (const el of document.querySelectorAll('*')) for (const a of el.attributes) if (/^on[a-z]+$/.test(a.name)) { inlineHandlers++; if (handlers.length < 30) handlers.push({ sel: path(el), attr: a.name, code: a.value.slice(0, 80) }); }
  const metaCsp = [...document.querySelectorAll('meta[http-equiv="Content-Security-Policy" i]')].map((m) => m.content);
  const comments = [];
  const walker = document.createTreeWalker(document.documentElement, NodeFilter.SHOW_COMMENT);
  while (walker.nextNode() && comments.length < 200) { const t = walker.currentNode.textContent.trim(); if (t.length > 3) comments.push(t.slice(0, 300)); }
  return {
    url: location.href, https, scripts, inlineScripts, inline: inlineScripts.map((s) => s.text).join('\n'), mixed, forms, iframes,
    blankLinks: blank.length, blankSels: blank.slice(0, 30).map((a) => ({ sel: path(a), href: a.href })), inlineHandlers, handlers, metaCsp, comments,
    sameSiteScripts: scripts.filter((s) => s.external && !s.crossSite).map((s) => s.src),
  };
}
