// Live editing: functions injected into the page (self-contained).

export function setDesignMode(on) {
  document.designMode = on ? 'on' : 'off';
  return document.designMode === 'on';
}

/** "Delete" mode: hover = frame, click = hide the element, Escape = finish. Returns the number hidden. */
export function startZap(mode) {
  return new Promise((resolve) => {
    const removed = (window.__wuZapped ||= []);
    const box = document.createElement('div');
    Object.assign(box.style, { position: 'fixed', zIndex: 2147483647, pointerEvents: 'none', border: '2px solid #e5484d', background: 'rgba(229,72,77,.12)', borderRadius: '2px' });
    const tip = document.createElement('div');
    Object.assign(tip.style, { position: 'fixed', zIndex: 2147483647, left: '50%', bottom: '16px', transform: 'translateX(-50%)', background: '#111', color: '#fff', font: '13px system-ui,sans-serif', padding: '8px 12px', borderRadius: '6px', pointerEvents: 'none' });
    tip.textContent = (mode === 'isolate' ? 'Click the element to keep on its own' : 'Click to hide an element') + ' · Esc to finish';
    document.documentElement.append(box, tip);
    let cur = null;
    const move = (e) => {
      const el = document.elementFromPoint(e.clientX, e.clientY);
      if (!el || el === box || el === tip || el === document.documentElement || el === document.body) return;
      cur = el;
      const r = el.getBoundingClientRect();
      Object.assign(box.style, { left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px' });
    };
    const hide = (el) => { removed.push([el, el.style.getPropertyValue('display'), el.style.getPropertyPriority('display')]); el.style.setProperty('display', 'none', 'important'); };
    const click = (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (!cur) return;
      if (mode === 'isolate') {
        // Hides everything except the element and its ancestors.
        let el = cur;
        while (el && el !== document.body) {
          for (const sib of el.parentElement ? el.parentElement.children : []) if (sib !== el && sib !== box && sib !== tip && !/^(SCRIPT|STYLE|LINK|META)$/.test(sib.tagName)) hide(sib);
          el = el.parentElement;
        }
        return done();
      }
      hide(cur);
      cur = null;
      box.style.width = '0px';
    };
    const key = (e) => {
      if (e.key === 'Escape') { e.preventDefault(); done(); }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); const last = removed.pop(); if (last) last[0].style.setProperty('display', last[1], last[2]); }
    };
    function done() {
      document.removeEventListener('mousemove', move, true);
      document.removeEventListener('click', click, true);
      document.removeEventListener('keydown', key, true);
      box.remove();
      tip.remove();
      resolve(removed.length);
    }
    document.addEventListener('mousemove', move, true);
    document.addEventListener('click', click, true);
    document.addEventListener('keydown', key, true);
  });
}

export function undoZap(all) {
  const removed = window.__wuZapped || [];
  const n = all ? removed.length : Math.min(1, removed.length);
  for (let i = 0; i < n; i++) { const [el, d, p] = removed.pop(); el.style.setProperty('display', d, p); }
  return removed.length;
}

export const zapCount = () => (window.__wuZapped || []).length;

/** HTML of the page as modified (without the scripts, for a readable standalone file). */
export function pageHtml(stripScripts) {
  const doc = document.documentElement.cloneNode(true);
  if (stripScripts) doc.querySelectorAll('script').forEach((s) => s.remove());
  const base = document.createElement('base');
  base.href = location.href;
  const head = doc.querySelector('head');
  if (head && !head.querySelector('base')) head.prepend(base);
  return '<!doctype html>\n' + doc.outerHTML;
}

/** Replaces all texts matching `find` with `repl` (text nodes only). */
export function replaceText(find, repl, regex) {
  if (!find) return 0;
  let re;
  try { re = regex ? new RegExp(find, 'g') : new RegExp(find.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'); } catch { return -1; }
  let n = 0;
  const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  const nodes = [];
  while (w.nextNode()) nodes.push(w.currentNode);
  for (const t of nodes) {
    if (/^(SCRIPT|STYLE)$/.test(t.parentElement && t.parentElement.tagName)) continue;
    const v = t.textContent.replace(re, () => (n++, repl));
    if (v !== t.textContent) t.textContent = v;
  }
  return n;
}
