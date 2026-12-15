// SEO module: tags, headings, structured data, robots.txt, sitemap and Google / social network previews.
import { h } from '../../core/dom.js';
import { hostOf } from '../../core/page.js';
import { downloadJson, fileStem } from '../../core/export.js';
import { add, card, stat, statsRow, notice, kv, small, btn, seg, findings, sevOrder, scoreOf, runInPage, pageTool, trunc } from '../../core/ui.js';
import { sendTo } from '../../core/handoff.js';
import { recordScore } from '../../core/history.js';
import { fetchHeaders } from '../tech/lib/collect.js';
import { analyzeSeo, checkSchema, collectSeo, parseRobots, parseSitemap, robotsBlocks, schemaItems, serpCut } from './lib/seo.js';

export async function peek() { return null; }

async function getText(url) {
  try { const r = await fetch(url, { credentials: 'omit' }); return r.ok ? await r.text() : null; } catch { return null; }
}

export async function analyseSeo(tab) {
  const d = await runInPage(tab.id, collectSeo);
  const origin = new URL(tab.url).origin;
  const [resp, robotsTxt] = await Promise.all([fetchHeaders(tab.url), getText(origin + '/robots.txt')]);
  const robots = robotsTxt != null && !/<html/i.test(robotsTxt) ? parseRobots(robotsTxt) : null;
  const path = new URL(tab.url).pathname + new URL(tab.url).search;
  const blocked = robots ? robotsBlocks(robots, path) : '';
  const candidates = robots && robots.sitemaps.length ? robots.sitemaps.slice(0, 3) : [origin + '/sitemap.xml'];
  const sitemaps = [];
  for (const u of candidates) { const x = await getText(u); if (x && /<(urlset|sitemapindex)/i.test(x)) sitemaps.push({ url: u, ...parseSitemap(x) }); }
  const xRobots = (resp.headers || {})['x-robots-tag'] || '';
  const extra = { robotsTxt: robots ? robotsTxt : null, blocked, sitemaps, xRobots };
  const list = analyzeSeo(d, extra).sort(sevOrder);
  return { d, extra, robots, list, score: scoreOf(list), host: hostOf(tab.url) };
}

export function mount(root, ctx) {
  const ui = { view: 'summary' };
  const tool = pageTool(root, ctx, {
    cls: 'seo',
    label: 'Analyze SEO',
    collect: async (tab) => { const r = await analyseSeo(tab); recordScore(tab.url, 'seo', r.score).catch(() => {}); return r; },
    render(body, r) {
      const { d, extra } = r;
      const items = schemaItems(d.jsonld);
      add(body, statsRow(stat(r.score + '/100', 'score'), stat(d.words, 'words'), stat(d.headings.length, 'headings'), stat(items.length, 'schemas')));
      add(body, seg([['summary', 'Summary'], ['preview', 'Previews'], ['tags', 'Tags'], ['headings', 'Headings'], ['schema', 'Structured data', items.length], ['crawl', 'Robots and sitemap']], ui.view, (v) => ((ui.view = v), tool.api.redraw())));
      if (ui.view === 'summary') add(body, card('Findings', r.list.length, findings(r.list, { ctx })));
      else if (ui.view === 'preview') {
        const url = new URL(d.url);
        add(body, card('Google result (approximate)', null, h('div', { class: 'serp' }, h('div', { class: 'serp-site' }, d.favicon ? h('img', { src: d.favicon, alt: '', width: 16, height: 16 }) : null, h('span', null, url.hostname + url.pathname.replace(/\/$/, '').replace(/\//g, ' › '))), h('div', { class: 'serp-title' }, serpCut(d.title || url.hostname, 60)), h('div', { class: 'serp-desc' }, serpCut(d.description || 'Google will pick an excerpt from the page text.', 155)))));
        const img = d.og.image || d.tw.image;
        add(body, card('Social sharing', null, h('div', { class: 'social' }, img ? h('img', { src: img, alt: '' }) : h('div', { class: 'social-noimg' }, 'No image (og:image)'), h('div', { class: 'social-text' }, h('small', null, (d.og.site_name || url.hostname).toUpperCase()), h('b', null, trunc(d.og.title || d.title, 90)), h('span', null, trunc(d.og.description || d.description, 160)))),
          h('div', { class: 'row wrap' }, btn(img ? 'Redo the image' : 'Create the image', () => sendTo(ctx, 'studio', { view: 'share' }), { ic: 'studio' }), btn('Create favicons', () => sendTo(ctx, 'studio', { view: 'favicon' }), { ic: 'studio' }))));
      } else if (ui.view === 'tags') {
        add(body, card('Essentials', null, kv([['Title', d.title + ' (' + (d.title || '').length + ')'], ['Description', d.description ? d.description + ' (' + d.description.length + ')' : ''], ['Canonical', d.canonical], ['Robots', d.robots || 'index, follow (default)'], ['X-Robots-Tag', extra.xRobots], ['Language', d.lang], ['Viewport', d.viewport], ['Encoding', d.charset], ['AMP', d.amp], ['PWA manifest', d.manifest ? 'Yes' : 'No']])));
        add(body, card('Open Graph', Object.keys(d.og).length, Object.keys(d.og).length ? kv(Object.entries(d.og).map(([k, v]) => ['og:' + k, v])) : notice('No tags.')));
        add(body, card('Twitter / X', Object.keys(d.tw).length, Object.keys(d.tw).length ? kv(Object.entries(d.tw).map(([k, v]) => ['twitter:' + k, v])) : notice('No tags.')));
        if (d.hreflang.length) add(body, card('Language versions (hreflang)', d.hreflang.length, kv(d.hreflang.map((x) => [x.lang, x.href]))));
        add(body, card('Links and images', null, kv([['Internal links', String(d.links.internal)], ['External links', String(d.links.external)], ['Nofollow / sponsored links', String(d.links.nofollow)], ['Images', String(d.images)], ['Without alt', String(d.imagesNoAlt)], ['Empty alt (decorative)', String(d.imagesEmptyAlt)]])));
      } else if (ui.view === 'headings') {
        add(body, card('Page outline', d.headings.length, d.headings.length ? h('ul', { class: 'plain outline' }, d.headings.map((x) => h('li', { style: `padding-left:${(x.level - 1) * 14}px` }, h('span', { class: 'kind' }, 'H' + x.level), ' ', x.text || '(empty)'))) : notice('No headings.')));
      } else if (ui.view === 'schema') {
        if (!items.length && !d.microdata.length) add(body, notice('No JSON-LD structured data or microdata.'));
        for (const it of items) { const c = checkSchema(it); add(body, card(c.type, c.missing.length ? 'incomplete' : 'complete', c.missing.length ? small('Expected fields missing: ' + c.missing.join(', ')) : null, h('pre', { class: 'code' }, JSON.stringify(it, null, 2).slice(0, 6000)))); }
        if (d.microdata.length) add(body, card('Microdata', d.microdata.length, h('ul', { class: 'plain' }, d.microdata.map((x) => h('li', { class: 'mono' }, x)))));
        add(body, small('Simplified check: Google\'s Rich Results Test remains the reference.'));
      } else {
        add(body, card('robots.txt', extra.robotsTxt ? 'present' : 'missing', extra.robotsTxt ? h('div', { class: 'stack' }, extra.blocked ? notice('This page is blocked: ' + extra.blocked, 'error') : small('This page is allowed for Googlebot.'), h('pre', { class: 'code' }, extra.robotsTxt.slice(0, 5000))) : notice('No /robots.txt file.')));
        add(body, card('Sitemaps', extra.sitemaps.length, extra.sitemaps.length ? extra.sitemaps.map((s) => h('div', { class: 'stack' }, kv([['URL', s.url], ['Type', s.index ? 'Sitemap index' : 'URL list'], ['Entries', String(s.count)]]), h('details', { class: 'foot' }, h('summary', null, 'First entries'), h('ul', { class: 'plain' }, s.sample.map((u) => h('li', { class: 'mono' }, u)))))) : notice('No sitemap found.')));
      }
      add(body, h('div', { class: 'row' }, btn('Export (JSON)', () => downloadJson(fileStem(r.host, 'seo'), { url: d.url, score: r.score, findings: r.list, page: d }), { ic: 'download' })));
    },
    foot: 'Reads the open page, then the site\'s /robots.txt and sitemap (without cookies).',
  });
  return { unmount: tool.unmount };
}
