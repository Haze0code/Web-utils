// Détecteur de données déjà structurées : JSON-LD, microdata, métadonnées, JSON embarqué, flux.
(function () {
  const WU = globalThis.__WU;
  const LOW_VALUE = new Set(['WebSite', 'WebPage', 'BreadcrumbList', 'SearchAction', 'SiteNavigationElement', 'ImageObject', 'WPHeader', 'WPFooter', 'WPSideBar', 'ListItem']);

  function parseJson(text) {
    try {
      return JSON.parse(text);
    } catch (e) {
      try {
        return JSON.parse(text.replace(/[\u0000-\u001f]+/g, ' '));
      } catch (e2) {
        return null;
      }
    }
  }

  function collectEntities(node, out) {
    if (Array.isArray(node)) node.forEach((n) => collectEntities(n, out));
    else if (node && typeof node === 'object') {
      if (node['@graph']) collectEntities(node['@graph'], out);
      else out.push(node);
    }
  }

  const typeName = (e) => [].concat(e['@type'] || 'Thing').join(',');

  // --- JSON-LD ---
  function jsonLd() {
    const groups = new Map();
    for (const s of document.querySelectorAll('script[type="application/ld+json"]')) {
      const data = parseJson(s.textContent || '');
      if (!data) continue;
      const entities = [];
      collectEntities(data, entities);
      for (const e of entities) {
        const t = typeName(e);
        if (t === 'ItemList' && Array.isArray(e.itemListElement)) {
          const inner = e.itemListElement.map((x) => (x && x.item && typeof x.item === 'object' ? { position: x.position, ...x.item } : x));
          if (!groups.has('ItemList')) groups.set('ItemList', []);
          groups.get('ItemList').push(...inner);
        } else {
          if (!groups.has(t)) groups.set(t, []);
          groups.get(t).push(e);
        }
      }
    }
    return [...groups].map(([type, ents]) => {
      const rows = ents.map((e) => WU.flatten(e, 2));
      const low = type.split(',').every((t) => LOW_VALUE.has(t));
      const conf = low ? 38 : Math.min(92, 78 + Math.min(ents.length, 10));
      return WU.makeSource({
        kind: 'json-ld',
        label: 'JSON-LD · ' + type + ' · ' + ents.length + (ents.length > 1 ? ' éléments' : ' élément'),
        confidence: conf,
        hint: 'script[type="application/ld+json"]',
        signature: 'json-ld:' + type,
        rows,
        getRows: () => rows,
      });
    });
  }

  // --- Microdata ---
  function microdata() {
    const scopes = [...document.querySelectorAll('[itemscope]')].filter((el) => !el.parentElement || !el.parentElement.closest('[itemscope]'));
    const groups = new Map();
    for (const sc of scopes) {
      const type = (sc.getAttribute('itemtype') || 'Item').split('/').pop();
      const row = {};
      for (const p of sc.querySelectorAll('[itemprop]')) {
        if (p.closest('[itemscope]') !== sc && p !== sc) continue;
        const name = p.getAttribute('itemprop');
        const v = p.getAttribute('content') || (p.matches('a,link') ? p.getAttribute('href') : '') || (p.matches('img,source') ? p.getAttribute('src') : '') || p.getAttribute('datetime') || WU.fullText(p);
        if (v && !(name in row)) row[name] = v;
      }
      if (Object.keys(row).length) {
        if (!groups.has(type)) groups.set(type, []);
        groups.get(type).push({ row, el: sc });
      }
    }
    return [...groups].map(([type, items]) =>
      WU.makeSource({
        kind: 'microdata',
        label: 'Microdata · ' + type + ' · ' + items.length + (items.length > 1 ? ' éléments' : ' élément'),
        confidence: Math.min(88, 70 + items.length),
        hint: '[itemtype$="' + type + '"]',
        signature: 'microdata:' + type,
        rows: items.map((i) => i.row),
        elements: () => items.map((i) => i.el),
      }),
    );
  }

  // --- Métadonnées de la page ---
  function metadata() {
    const row = {};
    const add = (k, v) => {
      if (v && !(k in row)) row[k] = WU.clean(v);
    };
    add('titre', document.title);
    add('langue', document.documentElement.lang);
    const canon = document.querySelector('link[rel=canonical]');
    add('canonical', canon && canon.href);
    for (const m of document.querySelectorAll('meta[name],meta[property]')) {
      const k = m.getAttribute('property') || m.getAttribute('name');
      if (/^(description|keywords|author|robots|og:.+|twitter:.+|article:.+|product:.+)$/i.test(k)) add(k, m.getAttribute('content'));
    }
    if (Object.keys(row).length < 3) return [];
    return [WU.makeSource({ kind: 'meta', label: 'Métadonnées de la page · ' + Object.keys(row).length + ' champs', confidence: 40, hint: 'meta, link[rel=canonical]', signature: 'meta', rows: [row] })];
  }

  // --- JSON embarqué (Next.js, état initial, etc.) : plus grands tableaux d'objets homogènes ---
  function findArrays(root) {
    const found = [];
    let budget = 60000;
    (function walk(node, path, depth) {
      if (budget-- <= 0 || depth > 9 || node == null || typeof node !== 'object') return;
      if (Array.isArray(node)) {
        const objs = node.filter((x) => x && typeof x === 'object' && !Array.isArray(x));
        if (node.length >= 3 && objs.length / node.length >= 0.8) {
          const freq = new Map();
          for (const o of objs.slice(0, 50)) for (const k of Object.keys(o)) freq.set(k, (freq.get(k) || 0) + 1);
          const common = [...freq].filter(([, n]) => n >= objs.slice(0, 50).length * 0.6).length;
          if (common >= 2) found.push({ path, arr: objs, common });
        }
        for (let i = 0; i < Math.min(node.length, 3); i++) walk(node[i], path + '[' + i + ']', depth + 1);
        return;
      }
      for (const [k, v] of Object.entries(node)) walk(v, path ? path + '.' + k : k, depth + 1);
    })(root, '', 0);
    return found.sort((a, b) => b.arr.length * b.common - a.arr.length * a.common);
  }

  function embeddedJson() {
    const out = [];
    const scripts = [...document.querySelectorAll('script#__NEXT_DATA__, script[type="application/json"]')].filter((s) => (s.textContent || '').length > 200 && (s.textContent || '').length < 4e6);
    for (const s of scripts.slice(0, 6)) {
      const data = parseJson(s.textContent);
      if (!data) continue;
      const origin = s.id === '__NEXT_DATA__' ? 'Next.js' : s.id ? '#' + s.id : 'JSON embarqué';
      for (const f of findArrays(data).slice(0, 2)) {
        const rows = f.arr.map((o) => WU.flatten(o, 2));
        out.push(
          WU.makeSource({
            kind: 'embedded-json',
            label: origin + ' · ' + (f.path || 'racine') + ' · ' + f.arr.length + ' éléments',
            confidence: Math.min(90, 62 + Math.min(f.arr.length, 15) + Math.min(f.common, 8)),
            hint: s.id ? 'script#' + s.id : 'script[type="application/json"]',
            signature: 'embedded-json:' + f.path,
            rows,
            getRows: () => rows,
          }),
        );
      }
    }
    return out;
  }

  // --- Flux RSS / Atom ---
  function feeds() {
    const links = [...document.querySelectorAll('link[rel=alternate][type*="rss"],link[rel=alternate][type*="atom"]')];
    if (!links.length) return [];
    const rows = links.map((l) => ({ titre: l.getAttribute('title') || '', url: l.href, type: l.getAttribute('type') }));
    return [WU.makeSource({ kind: 'feeds', label: 'Flux RSS / Atom · ' + rows.length, confidence: 45, hint: 'link[rel=alternate]', signature: 'feeds', rows })];
  }

  WU.detectStructured = () => {
    const out = [];
    for (const fn of [jsonLd, microdata, embeddedJson, metadata, feeds]) {
      try {
        out.push(...fn());
      } catch (e) {
        WU.fail('structured', e);
      }
    }
    return out;
  };
  return true;
})();
