// Site tree module: map of a site from its sitemap and its links. Expandable tree, diagram, findings, exports.
import { h, clear, icon } from '../../core/dom.js';
import { getActiveTab, hostOf, isInjectable } from '../../core/page.js';
import { parseHtml } from '../../core/parse.js';
import { download, downloadCsv, fileStem } from '../../core/export.js';
import { encodeCanvas } from '../../core/images.js';
import { add, btn, card, copy, findings, notice, seg, small, stat, statsRow, trunc } from '../../core/ui.js';
import { robotsBlocks } from '../seo/lib/seo.js';
import { crawl } from '../crawl/lib/crawl.js';
import { clickTree, depthOf, filterTree, gather, insights, labelOf, politeFetch, pathTree, prune, readSitemaps, sameSite } from './lib/tree.js';
import { layout, stateOf, toFreeMind, toHtml, toJson, toMarkdown, toMermaid, toRows, toSitemap, toSvg, toText } from './lib/export.js';

export async function peek() { return null; }

// Last map drawn: kept while the panel is open, so as not to read everything again when changing tools.
let last = null;
const STEP = 60;

export function mount(root, ctx) {
  const st = { start: '', mode: 'quick', max: 200, delay: 200, cookies: false, folder: false, running: null, progress: '', error: '', res: last, view: 'tree', by: 'path', titles: false, q: '', cap: 12, depth: 3, open: new Set(), shown: new Map(), format: 'html' };
  const el = h('div', { class: 'sitetree stack' });
  const form = h('div'), out = h('div', { class: 'stack' });
  add(root, add(el, form, out));

  getActiveTab().then((t) => {
    if (t && isInjectable(t.url) && /^https?:/.test(t.url)) st.start = new URL(t.url).origin + '/';
    // Map of another site: not shown, start again from the open page.
    if (st.res && st.start && !sameSite(st.res.start, st.start)) st.res = null; else if (st.res) st.start = st.res.start;
    drawForm(); drawOut();
  });

  async function run() {
    let start;
    try { start = new URL(/^https?:\/\//i.test(st.start) ? st.start : 'https://' + st.start.trim()); } catch { return ctx.toast('Invalid start address', 'error'); }
    const ctrl = (st.running = new AbortController());
    Object.assign(st, { error: '', res: null, progress: 'Reading the sitemap…' });
    drawForm(); drawOut();
    let tick = 0;
    const say = (t) => { st.progress = t; if (Date.now() - tick > 250) { tick = Date.now(); const p = form.querySelector('.tree-progress'); if (p) p.textContent = t; } };
    try {
      // The site may redirect to www or to another language: follow it, to explore the right domain.
      try { const r = await fetch(start.href, { credentials: st.cookies ? 'include' : 'omit', signal: ctrl.signal }); if (r.url && sameSite(r.url, start.href)) start = new URL(new URL(r.url).origin + start.pathname + start.search); } catch (e) { if (e.name === 'AbortError') throw e; }
      const dir = start.pathname.replace(/[^/]*$/, '');
      const accept = st.folder && dir !== '/' ? (u) => { try { const p = new URL(u).pathname; return p.startsWith(dir) || p + '/' === dir; } catch { return false; } } : () => true;
      const fetchImpl = politeFetch(fetch.bind(globalThis), { onWait: (ms) => say(`The site asks to slow down: pausing ${Math.round(ms / 1000)} s…`) });
      const sm = await readSitemaps(start.origin, { fetchImpl, signal: ctrl.signal, onProgress: (n, m) => say(`Sitemap: ${n} addresses (${m} file${m > 1 ? 's' : ''})…`) });
      const seeds = sm.urls.filter(accept);
      // Quick: the sitemap is enough. If there is none, the links of the first pages are followed.
      const max = st.mode === 'full' ? Math.min(2000, Math.max(1, st.max || 200)) : seeds.length ? 1 : 40;
      const c = ctrl.signal.aborted ? { pages: [], pending: 0 } : await crawl(start.href, { max, fetchImpl, concurrency: 4, delay: Math.max(0, st.delay), parse: parseHtml, signal: ctrl.signal, credentials: st.cookies ? 'include' : 'omit', accept, lateSeeds: st.mode === 'full' ? seeds.map((u) => u.replace(/^https?:\/\/[^/]+/, start.origin)) : [], onPage: (p, s) => say(`${s.done} page${s.done > 1 ? 's' : ''} read · ${s.queued} waiting · ${trunc(new URL(p.url).pathname, 40)}`) });
      const g = gather({ start: start.href, sitemap: seeds, crawled: c.pages.filter((p) => p.error !== 'stopped'), accept });
      const ok = c.pages.some((p) => p.status > 0);
      if (!ok && !seeds.length) throw new Error(ctrl.signal.aborted ? 'Stopped before any page was found.' : 'The site did not respond, or blocks automated reading.');
      const full = st.mode === 'full' && !c.pending && !ctrl.signal.aborted;
      const host = hostOf(start.href);
      last = st.res = { ...g, host, at: new Date(), mode: st.mode, sitemap: seeds.length, maps: sm.maps.length, missed: sm.missed.length, truncated: sm.truncated, visited: c.pages.length, pending: c.pending, stopped: ctrl.signal.aborted, trees: { path: pathTree(g.pages, host), click: clickTree(g.pages, start.href, host) } };
      st.res.issues = insights(g, { full, hasSitemap: seeds.length > 0, robots: sm.robots, blocks: robotsBlocks });
      Object.assign(st, { by: 'path', q: '', view: 'tree', open: new Set(), shown: new Map(), titles: false });
    } catch (e) { st.error = e.name === 'AbortError' ? 'Stopped.' : e.message; }
    st.running = null;
    drawForm(); drawOut();
  }

  function drawForm() {
    clear(form);
    const go = h('input', { type: 'text', class: 'mono', value: st.start, placeholder: 'https://example.com/', 'aria-label': 'Site', disabled: !!st.running, oninput: (e) => (st.start = e.target.value), onkeydown: (e) => e.key === 'Enter' && run() });
    add(form, card('Site', null, go,
      seg([['quick', 'Quick'], ['full', 'Full']], st.mode, (v) => { if (!st.running) { st.mode = v; drawForm(); } }),
      small(st.mode === 'quick' ? 'Reads the site\'s sitemap: a few seconds, even for thousands of pages. Without a sitemap, follows the links of 40 pages.' : 'Also visits the pages one by one: adds titles, errors, forgotten pages and the map by clicks.'),
      st.running ? h('div', { class: 'row' }, btn('Stop', () => st.running.abort(), { kind: 'danger solid', ic: 'stop' }), h('span', { class: 'stats tree-progress', role: 'status' }, st.progress)) : btn(st.res ? 'Rebuild the tree' : 'Build the tree', run, { kind: 'primary', ic: 'tree' }),
      st.running ? null : h('details', { class: 'foot' }, h('summary', null, 'More options'), h('div', { class: 'opts' },
        st.mode === 'full' ? h('label', null, 'Maximum pages to visit', h('input', { type: 'number', min: 1, max: 2000, value: st.max, oninput: (e) => (st.max = +e.target.value) })) : null,
        h('label', null, 'Pause between pages (ms)', h('input', { type: 'number', min: 0, step: 100, value: st.delay, oninput: (e) => (st.delay = +e.target.value || 0) })),
        h('label', { class: 'check wide' }, h('input', { type: 'checkbox', checked: st.folder, onchange: (e) => (st.folder = e.target.checked) }), 'Only this address\'s folder (for example /blog/)'),
        h('label', { class: 'check wide' }, h('input', { type: 'checkbox', checked: st.cookies, onchange: (e) => (st.cookies = e.target.checked) }), 'With my session (members-only pages)')))));
  }

  // ---------- Result ----------
  const current = () => {
    const t = st.res.trees[st.by], q = st.q.trim().toLowerCase();
    return q ? filterTree(t, (n) => (n.name + ' ' + (n.page ? n.page.title + ' ' + n.page.key : '')).toLowerCase().includes(q)) : t;
  };
  const hasTitles = () => [...st.res.pages.values()].filter((p) => p.title).length > 1;

  function drawOut() {
    clear(out);
    if (st.error) return void add(out, notice(st.error, 'error'));
    const r = st.res;
    if (!r) return;
    const folders = r.trees.path.children.filter((n) => n.children.length).length;
    add(out, statsRow(stat(r.pages.size, 'pages'), stat(folders, 'sections'), stat(depthOf(r.trees.path), 'levels'), stat(r.sitemap, 'in sitemap')));
    const notes = [r.stopped ? 'Stopped along the way: the map is partial.' : '', r.missed ? `${r.missed} sitemap(s) announced but unreadable: some pages may be missing.` : !r.sitemap ? 'No sitemap found.' : '', r.truncated ? 'Very large sitemap: the first 50,000 addresses are kept.' : '', r.mode === 'full' && r.pending ? `${r.pending} page(s) found but not visited: they are on the map, without a title or status.` : '', r.mode === 'quick' && !r.sitemap ? 'Run the full version to go further.' : ''].filter(Boolean);
    if (notes.length) add(out, small(notes.join(' ')));
    add(out, seg([['tree', 'Tree'], ['map', 'Schema'], ['issues', 'Findings', r.issues.length]], st.view, (v) => { st.view = v; drawOut(); }));
    if (st.view === 'issues') add(out, card('What the map reveals', r.issues.length, findings(r.issues, { ctx, empty: r.mode === 'quick' ? 'Nothing to report. The full version also checks errors and orphan pages.' : 'Nothing to report.' })));
    else {
      const body = h('div');
      const draw = () => { clear(body); if (st.view === 'tree') drawTree(body); else drawMap(body); };
      add(out, h('div', { class: 'row wrap' },
        r.visited > 1 ? h('select', { class: 'fit', 'aria-label': 'Order', onchange: (e) => { st.by = e.target.value; st.open.clear(); draw(); } }, [['path', 'By address'], ['click', 'By clicks from the home page']].map(([v, l]) => h('option', { value: v, selected: st.by === v }, l))) : null,
        hasTitles() ? h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: st.titles, onchange: (e) => { st.titles = e.target.checked; draw(); } }), 'Page titles') : null),
      h('input', { type: 'search', placeholder: 'Find a page…', 'aria-label': 'Find a page', value: st.q, oninput: (e) => { st.q = e.target.value; draw(); } }), body);
      draw();
    }
    if (r.subs.size) add(out, card('Linked subdomains', r.subs.size, h('ul', { class: 'plain' }, [...r.subs].sort((a, b) => b[1] - a[1]).slice(0, 30).map(([d, n]) => h('li', null, h('a', { href: 'https://' + d, target: '_blank', rel: 'noopener noreferrer' }, d), ` · ${n} link(s)`)))));
    add(out, exportCard());
  }

  function drawTree(box) {
    const t = current();
    if (!t) return void add(box, notice('No matching page.'));
    const searching = !!st.q.trim();
    // auto: expanded by default (root, search, or folder alone in its parent).
    function row(n, id, d, auto) {
      const li = h('li'), p = n.page, kids = n.children.length;
      const sub = h('ul', { class: 'tree', role: 'group' });
      const dflt = auto || searching;
      let isOpen = kids > 0 && (st.open.has(id) ? false : dflt || st.open.has('+' + id));
      const fill = () => {
        clear(sub);
        const max = st.shown.get(id) || STEP;
        add(sub, n.children.slice(0, max).map((c) => row(c, id + '/' + c.name, d + 1, dflt && n.children.length === 1)));
        if (n.children.length > max) add(sub, h('li', null, h('button', { class: 'link-btn', onclick: () => { st.shown.set(id, max + STEP * 4); fill(); } }, `Show more (${n.children.length - max} left)`)));
      };
      const tog = kids ? h('button', { class: 'tree-tog', 'aria-expanded': String(isOpen), 'aria-label': 'Expand ' + n.name, onclick: () => { isOpen = !isOpen; st.open.delete(id); st.open.delete('+' + id); if (isOpen !== dflt) st.open.add(dflt ? id : '+' + id); tog.setAttribute('aria-expanded', String(isOpen)); sub.hidden = !isOpen; if (isOpen && !sub.childNodes.length) fill(); } }, icon('chevron', 12)) : h('span', { class: 'tree-tog' });
      const state = stateOf(p), label = labelOf(n, st.titles);
      add(li, h('div', { class: 'tree-row' }, tog, p ? h('a', { href: p.url, target: '_blank', rel: 'noopener noreferrer', title: (p.title ? p.title + '\n' : '') + p.url }, label) : h('span', { class: 'tree-dir', title: n.group ? null : 'Folder without a page of its own' }, label), kids ? h('small', null, String(n.count)) : null, state ? h('span', { class: 'kind' + (/error|unreachable/.test(state) ? ' danger' : '') }, state) : null), sub);
      sub.hidden = !isOpen;
      if (isOpen) fill();
      return li;
    }
    add(box, h('ul', { class: 'tree tree-root' }, row(t, '', 0, true)));
  }

  function sketch(title) {
    const t = current();
    if (!t) return null;
    let cap = st.cap, depth = st.depth, p = prune(t, { cap, depth, titles: st.titles });
    // Beyond this, the diagram becomes unreadable and too large for an image.
    while (layout(p).boxes.length > 1500 && cap > 3) { cap = Math.floor(cap / 2); p = prune(t, { cap, depth, titles: st.titles }); }
    return { ...toSvg(p, { title, interactive: !title }), n: p };
  }
  function drawMap(box) {
    const set = (k) => (e) => { st[k] = +e.target.value; clear(box); drawMap(box); };
    const s = sketch('');
    if (!s) return void add(box, notice('No matching page.'));
    // The SVG comes from our own functions, with escaped texts; it is still read as a document, never injected as HTML.
    const svg = document.importNode(new DOMParser().parseFromString(s.svg, 'image/svg+xml').documentElement, true);
    const map = h('div', { class: 'tree-map' + (st.fit ? ' fit' : ''), tabindex: '0', 'aria-label': 'Site diagram' }, svg);
    const big = () => { const g = toSvg(s.n, { title: 'Site tree of ' + st.res.host, interactive: true }); chrome.tabs.create({ url: URL.createObjectURL(new Blob([g.svg], { type: 'image/svg+xml' })), active: true }); };
    const pick = (label, k, list) => h('label', { class: 'field' }, label, h('select', { onchange: set(k) }, list.map(([v, l]) => h('option', { value: v, selected: st[k] === v }, l))));
    add(box, h('div', { class: 'stack' }, h('div', { class: 'opts' }, pick('Levels', 'depth', [[1, '1'], [2, '2'], [3, '3'], [4, '4'], [0, 'All']]), pick('Pages per section', 'cap', [[5, '5 then summary'], [12, '12 then summary'], [30, '30 then summary'], [0, 'All']])), h('div', { class: 'row wrap' }, btn('Open full size', big, { ic: 'external' }), btn(st.fit ? 'Actual size' : 'Overview', () => { st.fit = !st.fit; clear(box); drawMap(box); })), map, small('Scroll to look around, click a box to open the page.')));
    // The starting box is halfway down: bring it into view.
    requestAnimationFrame(() => (map.scrollTop = (s.height - map.clientHeight) / 2));
  }

  // ---------- Exports ----------
  const FORMATS = [['html', 'Expandable web page'], ['png', 'Diagram image (PNG)'], ['svg', 'Vector diagram (SVG, Figma)'], ['csv', 'Table (CSV)'], ['txt', 'Text'], ['md', 'Markdown'], ['mm', 'Mind map (XMind, Freeplane)'], ['mmd', 'Mermaid'], ['json', 'JSON'], ['xml', 'New sitemap.xml']];
  function exportCard() {
    const all = () => current() || st.res.trees[st.by];
    const whole = () => prune(all(), { cap: 0, titles: st.titles });
    // Formats made to be read: same limits as the diagram.
    const short = () => prune(all(), { cap: st.cap, depth: st.depth, titles: st.titles });
    const save = async () => {
      const r = st.res, stem = fileStem(r.host, 'site-tree'), title = 'Site tree of ' + r.host;
      try {
        if (st.format === 'html') return download(stem + '.html', toHtml(whole(), { title, date: r.at.toLocaleDateString('en-GB') }), 'text/html');
        if (st.format === 'csv') return downloadCsv(stem, toRows(r.pages));
        if (st.format === 'txt') return download(stem + '.txt', toText(whole()), 'text/plain');
        if (st.format === 'md') return download(stem + '.md', toMarkdown(whole(), title), 'text/markdown');
        if (st.format === 'mm') return download(stem + '.mm', toFreeMind(whole()), 'application/xml');
        if (st.format === 'mmd') return download(stem + '.mmd', toMermaid(short()), 'text/plain');
        if (st.format === 'json') return download(stem + '.json', JSON.stringify(toJson(whole()), null, 2), 'application/json');
        if (st.format === 'xml') { const s = toSitemap(r.pages); if (!s.count) throw new Error('no valid page to include.'); download('sitemap.xml', s.xml, 'application/xml'); return ctx.toast(s.count + ' addresses in the sitemap'); }
        const s = sketch(title);
        if (!s) throw new Error('nothing to draw.');
        if (st.format === 'svg') return download(stem + '.svg', s.svg, 'image/svg+xml');
        const img = new Image();
        img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(s.svg);
        await img.decode();
        // Sharp on a high-density screen, without exceeding what Chrome can draw.
        const k = Math.min(2, 16000 / s.width, 16000 / s.height, Math.sqrt(120e6 / (s.width * s.height)));
        const c = h('canvas');
        c.width = Math.round(s.width * k);
        c.height = Math.round(s.height * k);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        download(stem + '.png', await encodeCanvas(c), 'image/png');
        if (k < 0.8) ctx.toast('Very large diagram, image scaled down: the SVG stays sharp.');
      } catch (e) { ctx.toast('Export failed: ' + e.message, 'error'); }
    };
    return card('Export', null, h('div', { class: 'row wrap' }, h('select', { class: 'fit', 'aria-label': 'Format', onchange: (e) => (st.format = e.target.value) }, FORMATS.map(([v, l]) => h('option', { value: v, selected: st.format === v }, l))), btn('Download', save, { kind: 'primary', ic: 'download' }), btn('Copy as text', () => copy(ctx, toText(short()), 'Tree copied'), { ic: 'copy' })));
  }

  return { unmount() { if (st.running) st.running.abort(); } };
}
