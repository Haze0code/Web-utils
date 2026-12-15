// Crawler module: walks the site (links and sitemap), record per page and global report.
import { h, clear } from '../../core/dom.js';
import { getActiveTab, hostOf } from '../../core/page.js';
import { parseHtml } from '../../core/parse.js';
import { downloadCsv, download, fileStem } from '../../core/export.js';
import { add, card, stat, statsRow, notice, small, btn, seg, findings, fmtMs, trunc } from '../../core/ui.js';
import { parseRobots, parseSitemap } from '../seo/lib/seo.js';
import { reportHtml } from '../report/lib/html.js';
import { crawl, siteIssues, summary, toRows } from './lib/crawl.js';

export async function peek() { return null; }

export function mount(root, ctx) {
  const st = { start: '', max: 50, concurrency: 3, delay: 300, sitemap: true, cookies: false, running: null, progress: null, result: null, view: 'issues', filter: '' };
  const el = h('div', { class: 'crawl stack' });
  add(root, el);
  getActiveTab().then((t) => { if (t && /^https?:/.test(t.url || '')) { st.start = new URL(t.url).origin + '/'; render(); } });

  async function sitemapUrls(origin) {
    const get = async (u) => { try { const r = await fetch(u, { credentials: 'omit' }); return r.ok ? await r.text() : ''; } catch { return ''; } };
    const robots = await get(origin + '/robots.txt');
    const maps = robots && !/<html/i.test(robots) ? parseRobots(robots).sitemaps : [];
    const urls = [];
    for (const u of (maps.length ? maps : [origin + '/sitemap.xml']).slice(0, 3)) {
      const x = await get(u);
      const sm = parseSitemap(x);
      if (sm.index) for (const child of [...x.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/gi)].slice(0, 3)) urls.push(...[...(await get(child[1])).matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/gi)].map((m) => m[1]));
      else urls.push(...[...x.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/gi)].map((m) => m[1]));
    }
    return urls.filter((u) => { try { return new URL(u).origin === origin; } catch { return false; } });
  }

  async function run() {
    let start;
    try { start = new URL(st.start).href; } catch { return ctx.toast('Invalid start address', 'error'); }
    st.running = new AbortController();
    st.result = null;
    st.progress = { done: 0, queued: 0, max: st.max, last: '' };
    render();
    const seeds = st.sitemap ? await sitemapUrls(new URL(start).origin).catch(() => []) : [];
    let last = 0;
    const res = await crawl(start, { max: Math.min(500, Math.max(1, +st.max || 50)), concurrency: Math.min(6, Math.max(1, +st.concurrency || 3)), delay: Math.max(0, +st.delay || 0), parse: parseHtml, signal: st.running.signal, seeds, credentials: st.cookies ? 'include' : 'omit',
      onPage: (p, s) => { st.progress = { ...s, last: p.url }; if (Date.now() - last > 400) { last = Date.now(); render(); } } });
    st.result = { ...res, seeds: seeds.length, issues: siteIssues(res.pages), sum: summary(res.pages), at: new Date() };
    st.running = null;
    render();
  }

  function render() {
    clear(el);
    const field = (l, n) => h('label', null, l, n);
    add(el, card('Crawler', null,
      field('Start page', h('input', { type: 'text', class: 'mono', value: st.start, placeholder: 'https://example.com/', oninput: (e) => (st.start = e.target.value) })),
      h('div', { class: 'opts' }, field('Maximum pages', h('input', { type: 'number', min: 1, max: 500, value: st.max, oninput: (e) => (st.max = +e.target.value) })), field('In parallel', h('input', { type: 'number', min: 1, max: 6, value: st.concurrency, oninput: (e) => (st.concurrency = +e.target.value) })), field('Pause (ms)', h('input', { type: 'number', min: 0, step: 100, value: st.delay, oninput: (e) => (st.delay = +e.target.value) }))),
      h('div', { class: 'row wrap' }, h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: st.sitemap, onchange: (e) => (st.sitemap = e.target.checked) }), 'Also start from the sitemap'), h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: st.cookies, onchange: (e) => (st.cookies = e.target.checked) }), 'With my cookies (logged-in pages)')),
      h('div', { class: 'row' }, st.running ? btn('Stop', () => st.running.abort(), { kind: 'danger solid', ic: 'stop' }) : btn('Crawl the site', run, { kind: 'primary', ic: 'play' })),
      st.progress && st.running ? h('div', { class: 'stack' }, h('div', { class: 'progress-bar' }, h('i', null, h('b', { style: `width:${Math.min(100, (st.progress.done / st.progress.max) * 100)}%` }))), small(`${st.progress.done} / ${st.progress.max} pages · ${st.progress.queued} waiting · ${trunc(st.progress.last, 70)}`)) : null,
      small('One request per page, on this site only, at your own pace. Only crawl sites you are allowed to analyze; some block visits that are too fast.')));
    const r = st.result;
    if (!r) return;
    add(el, statsRow(stat(r.sum.total, 'pages'), stat(r.sum.errors, 'errors'), stat(fmtMs(r.sum.median), 'median'), stat(r.sum.maxDepth, 'depth')));
    if (r.pending) add(el, small(`${r.pending} page(s) found but not crawled (limit reached).` + (r.seeds ? ` ${r.seeds} address(es) read from the sitemap.` : '')));
    add(el, seg([['issues', 'Findings', r.issues.length], ['pages', 'Pages', r.pages.length]], st.view, (v) => ((st.view = v), render())));
    if (st.view === 'issues') add(el, card('Site-wide findings', r.issues.length, findings(r.issues, { ctx, empty: 'No issues found on the crawled pages.' })));
    else {
      const rows = h('div', { class: 'reqs' });
      add(el, h('input', { type: 'search', placeholder: 'Filter pages…', value: st.filter, oninput: (e) => { st.filter = e.target.value.toLowerCase(); draw(); } }), card('Pages', r.pages.length, rows));
      const draw = () => {
        clear(rows);
        for (const p of r.pages.filter((x) => !st.filter || (x.url + ' ' + x.title).toLowerCase().includes(st.filter)).slice(0, 500)) add(rows, h('a', { class: 'req', href: p.url, target: '_blank', rel: 'noopener noreferrer' },
          h('span', { class: 'req-top' }, h('span', { class: 'status' + (p.status >= 400 || !p.status ? ' s-4xx' : '') }, p.status || 'ERR'), h('b', { class: 'grow' }, p.title || '(untitled)'), h('span', { class: 'stats' }, fmtMs(p.ms))),
          h('span', { class: 'req-sub' }, h('span', { class: 'mono' }, trunc(p.url.replace(r.origin, '') || '/', 90)), h('span', null, 'niveau ' + p.depth), h('span', null, (p.inbound || 0) + ' incoming link(s)'))));
      };
      draw();
    }
    const stem = fileStem(hostOf(r.origin), 'crawl');
    add(el, h('div', { class: 'row wrap' }, btn('Export pages (CSV)', () => downloadCsv(stem, toRows(r.pages)), { ic: 'download' }),
      btn('HTML report', () => download(stem + '.html', reportHtml({ url: r.origin, title: 'Crawl of ' + hostOf(r.origin) + ' (' + r.pages.length + ' pages)', at: r.at, sections: [{ title: 'Site-wide findings', facts: [['Crawled pages', String(r.sum.total)], ['Errors', String(r.sum.errors)], ['Median time', fmtMs(r.sum.median)], ['Maximum depth', String(r.sum.maxDepth)]], findings: r.issues }] }), 'text/html'), { ic: 'download' })));
  }

  render();
  return { unmount() { if (st.running) st.running.abort(); } };
}
