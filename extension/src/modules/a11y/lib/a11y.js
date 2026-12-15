// Accessibility: automatic checks injected into the page (self-contained function) and pure helpers.

export function auditA11y(maxPerRule) {
  const out = {};
  const push = (rule, el, extra) => { const r = out[rule] || (out[rule] = []); if (r.length < maxPerRule) r.push({ sel: path(el), html: el.outerHTML.slice(0, 200), extra: extra || '' }); else r.more = (r.more || 0) + 1; };
  function path(el) {
    if (el.id && document.querySelectorAll('#' + CSS.escape(el.id)).length === 1) return '#' + CSS.escape(el.id);
    const parts = [];
    while (el && el.nodeType === 1 && el !== document.documentElement && parts.length < 6) {
      let p = el.tagName.toLowerCase();
      const par = el.parentElement;
      if (par) { const same = [...par.children].filter((c) => c.tagName === el.tagName); if (same.length > 1) p += `:nth-of-type(${same.indexOf(el) + 1})`; }
      parts.unshift(p);
      if (el.id) { parts[0] = '#' + CSS.escape(el.id); break; }
      el = par;
    }
    return parts.join(' > ');
  }
  const visible = (el) => { const s = getComputedStyle(el); if (s.display === 'none' || s.visibility === 'hidden' || (s.opacity !== '' && +s.opacity === 0)) return false; const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
  const name = (el) => {
    const lb = el.getAttribute('aria-labelledby');
    if (lb) { const t = lb.split(/\s+/).map((id) => (document.getElementById(id) || {}).textContent || '').join(' ').trim(); if (t) return t; }
    return (el.getAttribute('aria-label') || el.getAttribute('title') || el.innerText || el.textContent || '').trim() || [...el.querySelectorAll('img[alt]')].map((i) => i.alt).join(' ').trim() || ([...el.querySelectorAll('svg title')].map((t) => t.textContent).join(' ').trim());
  };
  // Images
  for (const img of document.querySelectorAll('img')) if (!img.hasAttribute('alt') && img.getAttribute('role') !== 'presentation' && img.getAttribute('aria-hidden') !== 'true') push('img-alt', img, img.currentSrc || img.src);
  for (const el of document.querySelectorAll('input[type=image]:not([alt]),area:not([alt])')) push('img-alt', el);
  // Links and buttons without a name
  for (const a of document.querySelectorAll('a[href]')) if (visible(a) && !name(a)) push('link-name', a, a.getAttribute('href'));
  for (const b of document.querySelectorAll('button,[role=button],input[type=submit],input[type=button]')) if (visible(b) && !name(b) && !b.value) push('button-name', b);
  // Fields without a label
  for (const i of document.querySelectorAll('input:not([type=hidden]):not([type=submit]):not([type=button]):not([type=image]):not([type=reset]),select,textarea')) {
    if (!visible(i)) continue;
    const labelled = (i.id && document.querySelector(`label[for="${CSS.escape(i.id)}"]`)) || i.closest('label') || i.getAttribute('aria-label') || i.getAttribute('aria-labelledby') || i.getAttribute('title');
    if (!labelled) push('label', i, i.getAttribute('placeholder') ? 'placeholder only: "' + i.getAttribute('placeholder') + '"' : '');
  }
  // Language, title, zoom
  const doc = { lang: document.documentElement.lang, title: document.title, viewport: (document.querySelector('meta[name=viewport]') || {}).content || '' };
  if (/user-scalable\s*=\s*(no|0)|maximum-scale\s*=\s*1(\.0)?\b/i.test(doc.viewport)) push('zoom', document.querySelector('meta[name=viewport]'), doc.viewport);
  // Headings
  const hs = [...document.querySelectorAll('h1,h2,h3,h4,h5,h6')].filter(visible);
  for (let i = 1; i < hs.length; i++) if (+hs[i].tagName[1] > +hs[i - 1].tagName[1] + 1) push('heading-order', hs[i], hs[i - 1].tagName + ' → ' + hs[i].tagName);
  for (const hd of hs) if (!hd.textContent.trim()) push('empty-heading', hd);
  // Referenced duplicate IDs
  const ids = new Map();
  for (const el of document.querySelectorAll('[id]')) ids.set(el.id, (ids.get(el.id) || 0) + 1);
  for (const [id, n] of ids) if (n > 1 && document.querySelector(`[for="${CSS.escape(id)}"],[aria-labelledby~="${CSS.escape(id)}"],[aria-describedby~="${CSS.escape(id)}"],[aria-controls~="${CSS.escape(id)}"]`)) push('duplicate-id', document.getElementById(id), id + ' ×' + n);
  // positive tabindex, ARIA
  for (const el of document.querySelectorAll('[tabindex]')) if (+el.getAttribute('tabindex') > 0) push('tabindex', el, 'tabindex=' + el.getAttribute('tabindex'));
  const ROLES = 'alert alertdialog application article banner blockquote button caption cell checkbox code columnheader combobox complementary contentinfo definition deletion dialog directory document emphasis feed figure form generic grid gridcell group heading img insertion link list listbox listitem log main marquee math menu menubar menuitem menuitemcheckbox menuitemradio meter navigation none note option paragraph presentation progressbar radio radiogroup region row rowgroup rowheader scrollbar search searchbox separator slider spinbutton status strong subscript superscript switch tab table tablist tabpanel term textbox time timer toolbar tooltip tree treegrid treeitem doc-subtitle'.split(' ');
  for (const el of document.querySelectorAll('[role]')) { const bad = el.getAttribute('role').split(/\s+/).filter((r) => r && !ROLES.includes(r)); if (bad.length) push('aria-role', el, bad.join(' ')); }
  for (const el of document.querySelectorAll('[aria-hidden=true]')) if (el.matches('a[href],button,input,select,textarea,[tabindex]:not([tabindex="-1"])') || el.querySelector('a[href],button,input,select,textarea')) push('aria-hidden-focus', el);
  // Clickable elements that cannot receive focus
  for (const el of document.querySelectorAll('div[onclick],span[onclick]')) if (!el.hasAttribute('tabindex') && !el.getAttribute('role')) push('click-div', el);
  // Iframes, tables, media
  for (const f of document.querySelectorAll('iframe')) if (visible(f) && !f.title && !f.getAttribute('aria-label')) push('frame-title', f, f.src);
  for (const v of document.querySelectorAll('video')) if (!v.querySelector('track[kind=captions],track[kind=subtitles]')) push('video-captions', v, v.currentSrc);
  for (const t of document.querySelectorAll('table')) if (t.rows.length > 2 && !t.querySelector('th') && t.getAttribute('role') !== 'presentation') push('table-header', t);
  // Contrast (visible text, approximated solid background)
  const parse = (c) => { const m = /rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)(?:,\s*([\d.]+))?/.exec(c); return m ? [+m[1], +m[2], +m[3], m[4] == null ? 1 : +m[4]] : null; };
  const lum = ([r, g, b]) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
  const bgOf = (el) => { let e = el; while (e) { const s = getComputedStyle(e); if (s.backgroundImage !== 'none') return null; const c = parse(s.backgroundColor); if (c && c[3] > 0.9) return c; e = e.parentElement; } return [255, 255, 255, 1]; };
  let checked = 0;
  const walker = document.createTreeWalker(document.body || document.documentElement, NodeFilter.SHOW_TEXT);
  const seen = new Set();
  while (walker.nextNode() && checked < 1500) {
    const t = walker.currentNode;
    if (!t.textContent.trim()) continue;
    const el = t.parentElement;
    if (!el || seen.has(el) || !visible(el)) continue;
    seen.add(el);
    checked++;
    const s = getComputedStyle(el);
    const fg = parse(s.color), bg = bgOf(el);
    if (!fg || !bg) continue;
    const a = fg[3];
    const mix = [0, 1, 2].map((i) => fg[i] * a + bg[i] * (1 - a));
    const L1 = lum(mix), L2 = lum(bg);
    const ratio = (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05);
    const size = parseFloat(s.fontSize), bold = +s.fontWeight >= 700;
    const large = size >= 24 || (bold && size >= 18.66);
    if (ratio < (large ? 3 : 4.5)) push('contrast', el, ratio.toFixed(2) + ':1 (minimum ' + (large ? '3' : '4.5') + ':1) "' + t.textContent.trim().slice(0, 40) + '"');
  }
  const landmarks = { main: !!document.querySelector('main,[role=main]'), nav: !!document.querySelector('nav,[role=navigation]'), skip: [...document.querySelectorAll('a[href^="#"]')].slice(0, 5).some((a) => /contenu|content|skip|aller/i.test(a.textContent)) };
  return { url: location.href, doc, landmarks, rules: Object.fromEntries(Object.entries(out).map(([k, v]) => [k, { items: v, more: v.more || 0 }])), checkedText: checked, elements: document.getElementsByTagName('*').length };
}

/** Highlights an element in the page (self-contained function). */
export function highlight(sel) {
  document.querySelectorAll('[data-wu-hl]').forEach((e) => { e.style.outline = e.dataset.wuHl; delete e.dataset.wuHl; });
  if (!sel) return true;
  const el = document.querySelector(sel);
  if (!el) return false;
  el.dataset.wuHl = el.style.outline || '';
  el.style.outline = '3px solid #e5484d';
  el.scrollIntoView({ block: 'center', behavior: 'smooth' });
  return true;
}

export const RULES = {
  'img-alt': ['danger', 'Image without alt text', 'WCAG 1.1.1', 'Add alt="description" (or alt="" if decorative).'],
  'link-name': ['danger', 'Link without a name', 'WCAG 2.4.4', 'Visible text, aria-label, or alt on the link\'s image.'],
  'button-name': ['danger', 'Button without a name', 'WCAG 4.1.2', 'Text or aria-label.'],
  label: ['danger', 'Form field without a label', 'WCAG 1.3.1 / 3.3.2', '<label for="…">; a placeholder is not enough.'],
  contrast: ['warn', 'Insufficient text contrast', 'WCAG 1.4.3', 'Darken the text or lighten the background.'],
  zoom: ['danger', 'Zoom blocked on mobile', 'WCAG 1.4.4', 'Remove user-scalable=no and maximum-scale=1.'],
  'heading-order': ['info', 'Skipped heading level', 'WCAG 1.3.1', 'Go H1, H2, H3 without skipping a level.'],
  'empty-heading': ['warn', 'Empty heading', 'WCAG 1.3.1', ''],
  'duplicate-id': ['warn', 'Duplicate id referenced by ARIA or a label', 'WCAG 4.1.1', ''],
  tabindex: ['warn', 'Positive tabindex', 'WCAG 2.4.3', 'It breaks the natural tab order; use 0 or -1.'],
  'aria-role': ['warn', 'Unknown ARIA role', 'WCAG 4.1.2', ''],
  'aria-hidden-focus': ['danger', 'Focusable element hidden from screen readers', 'WCAG 4.1.2', 'Remove aria-hidden or make the element non-focusable.'],
  'click-div': ['warn', 'Clickable element unreachable by keyboard', 'WCAG 2.1.1', 'Use <button>, or add role, tabindex and keyboard handling.'],
  'frame-title': ['warn', 'Iframe without a title', 'WCAG 4.1.2', 'title="…" describing the content.'],
  'video-captions': ['info', 'Video without captions', 'WCAG 1.2.2', '<track kind="captions">.'],
  'table-header': ['info', 'Table without headers', 'WCAG 1.3.1', 'Use <th>.'],
};

/** Sorted list of findings, with the count per rule. */
export function toFindings(res) {
  const out = [];
  for (const [id, r] of Object.entries(res.rules)) {
    const [sev, title, ref, fix] = RULES[id] || ['info', id, '', ''];
    out.push({ id, sev, title: `${title} (${r.items.length + r.more})`, ref, fix, items: r.items });
  }
  if (!res.doc.lang) out.push({ id: 'lang', sev: 'danger', title: 'Page language not declared', ref: 'WCAG 3.1.1', fix: '<html lang="en">', items: [] });
  if (!res.doc.title) out.push({ id: 'title', sev: 'warn', title: 'Page without a title', ref: 'WCAG 2.4.2', fix: '', items: [] });
  if (!res.landmarks.main) out.push({ id: 'main', sev: 'info', title: 'No <main> region', ref: 'WCAG 1.3.1', fix: 'Wrap the main content in <main>.', items: [] });
  if (!res.landmarks.skip) out.push({ id: 'skip', sev: 'info', title: 'No skip link', ref: 'WCAG 2.4.1', fix: 'A "Skip to content" link at the very start of the page.', items: [] });
  const order = ['danger', 'warn', 'info'];
  return out.sort((a, b) => order.indexOf(a.sev) - order.indexOf(b.sev));
}

/** Contrast ratio between two hexadecimal colors. */
export function contrast(hex1, hex2) {
  const rgb = (h) => { const x = h.replace('#', ''); const v = x.length === 3 ? x.split('').map((c) => c + c).join('') : x; return [0, 2, 4].map((i) => parseInt(v.slice(i, i + 2), 16)); };
  const lum = (c) => { const [r, g, b] = c.map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const a = lum(rgb(hex1)), b = lum(rgb(hex2));
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}
