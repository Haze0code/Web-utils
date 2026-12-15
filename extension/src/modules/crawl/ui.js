// Module Exploration : parcourt le site (liens et sitemap), fiche par page et rapport global.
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
    try { start = new URL(st.start).href; } catch { return ctx.toast('Adresse de départ invalide', 'error'); }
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
    add(el, card('Exploration', null,
      field('Page de départ', h('input', { type: 'text', class: 'mono', value: st.start, placeholder: 'https://exemple.fr/', oninput: (e) => (st.start = e.target.value) })),
      h('div', { class: 'opts' }, field('Pages au plus', h('input', { type: 'number', min: 1, max: 500, value: st.max, oninput: (e) => (st.max = +e.target.value) })), field('En parallèle', h('input', { type: 'number', min: 1, max: 6, value: st.concurrency, oninput: (e) => (st.concurrency = +e.target.value) })), field('Pause (ms)', h('input', { type: 'number', min: 0, step: 100, value: st.delay, oninput: (e) => (st.delay = +e.target.value) }))),
      h('div', { class: 'row wrap' }, h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: st.sitemap, onchange: (e) => (st.sitemap = e.target.checked) }), 'Partir aussi du sitemap'), h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: st.cookies, onchange: (e) => (st.cookies = e.target.checked) }), 'Avec mes cookies (pages connectées)')),
      h('div', { class: 'row' }, st.running ? btn('Arrêter', () => st.running.abort(), { kind: 'danger solid', ic: 'stop' }) : btn('Explorer le site', run, { kind: 'primary', ic: 'play' })),
      st.progress && st.running ? h('div', { class: 'stack' }, h('div', { class: 'progress-bar' }, h('i', null, h('b', { style: `width:${Math.min(100, (st.progress.done / st.progress.max) * 100)}%` }))), small(`${st.progress.done} / ${st.progress.max} pages · ${st.progress.queued} en attente · ${trunc(st.progress.last, 70)}`)) : null,
      small('Une requête par page, sur ce site uniquement, à ton rythme. N\'explore que des sites que tu as le droit d\'analyser ; certains bloquent les visites trop rapides.')));
    const r = st.result;
    if (!r) return;
    add(el, statsRow(stat(r.sum.total, 'pages'), stat(r.sum.errors, 'erreurs'), stat(fmtMs(r.sum.median), 'médiane'), stat(r.sum.maxDepth, 'profondeur')));
    if (r.pending) add(el, small(`${r.pending} page(s) trouvée(s) mais non explorée(s) (limite atteinte).` + (r.seeds ? ` ${r.seeds} adresse(s) lue(s) dans le sitemap.` : '')));
    add(el, seg([['issues', 'Constats', r.issues.length], ['pages', 'Pages', r.pages.length]], st.view, (v) => ((st.view = v), render())));
    if (st.view === 'issues') add(el, card('Constats sur le site', r.issues.length, findings(r.issues, { ctx, empty: 'Aucun problème relevé sur les pages explorées.' })));
    else {
      const rows = h('div', { class: 'reqs' });
      add(el, h('input', { type: 'search', placeholder: 'Filtrer les pages…', value: st.filter, oninput: (e) => { st.filter = e.target.value.toLowerCase(); draw(); } }), card('Pages', r.pages.length, rows));
      const draw = () => {
        clear(rows);
        for (const p of r.pages.filter((x) => !st.filter || (x.url + ' ' + x.title).toLowerCase().includes(st.filter)).slice(0, 500)) add(rows, h('a', { class: 'req', href: p.url, target: '_blank', rel: 'noopener noreferrer' },
          h('span', { class: 'req-top' }, h('span', { class: 'status' + (p.status >= 400 || !p.status ? ' s-4xx' : '') }, p.status || 'ERR'), h('b', { class: 'grow' }, p.title || '(sans titre)'), h('span', { class: 'stats' }, fmtMs(p.ms))),
          h('span', { class: 'req-sub' }, h('span', { class: 'mono' }, trunc(p.url.replace(r.origin, '') || '/', 90)), h('span', null, 'niveau ' + p.depth), h('span', null, (p.inbound || 0) + ' lien(s) entrant(s)'))));
      };
      draw();
    }
    const stem = fileStem(hostOf(r.origin), 'exploration');
    add(el, h('div', { class: 'row wrap' }, btn('Exporter les pages (CSV)', () => downloadCsv(stem, toRows(r.pages)), { ic: 'download' }),
      btn('Rapport HTML', () => download(stem + '.html', reportHtml({ url: r.origin, title: 'Exploration de ' + hostOf(r.origin) + ' (' + r.pages.length + ' pages)', at: r.at, sections: [{ title: 'Constats sur le site', facts: [['Pages explorées', String(r.sum.total)], ['Erreurs', String(r.sum.errors)], ['Temps médian', fmtMs(r.sum.median)], ['Profondeur maximale', String(r.sum.maxDepth)]], findings: r.issues }] }), 'text/html'), { ic: 'download' })));
  }

  render();
  return { unmount() { if (st.running) st.running.abort(); } };
}
