// Module SEO : balises, titres, données structurées, robots.txt, sitemap et aperçus Google / réseaux sociaux.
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
    label: 'Analyser le référencement',
    collect: async (tab) => { const r = await analyseSeo(tab); recordScore(tab.url, 'seo', r.score).catch(() => {}); return r; },
    render(body, r) {
      const { d, extra } = r;
      const items = schemaItems(d.jsonld);
      add(body, statsRow(stat(r.score + '/100', 'score'), stat(d.words, 'mots'), stat(d.headings.length, 'titres'), stat(items.length, 'schémas')));
      add(body, seg([['summary', 'Synthèse'], ['preview', 'Aperçus'], ['tags', 'Balises'], ['headings', 'Titres'], ['schema', 'Données structurées', items.length], ['crawl', 'Robots et sitemap']], ui.view, (v) => ((ui.view = v), tool.api.redraw())));
      if (ui.view === 'summary') add(body, card('Constats', r.list.length, findings(r.list, { ctx })));
      else if (ui.view === 'preview') {
        const url = new URL(d.url);
        add(body, card('Résultat Google (approximatif)', null, h('div', { class: 'serp' }, h('div', { class: 'serp-site' }, d.favicon ? h('img', { src: d.favicon, alt: '', width: 16, height: 16 }) : null, h('span', null, url.hostname + url.pathname.replace(/\/$/, '').replace(/\//g, ' › '))), h('div', { class: 'serp-title' }, serpCut(d.title || url.hostname, 60)), h('div', { class: 'serp-desc' }, serpCut(d.description || 'Google choisira un extrait du texte de la page.', 155)))));
        const img = d.og.image || d.tw.image;
        add(body, card('Partage sur les réseaux', null, h('div', { class: 'social' }, img ? h('img', { src: img, alt: '' }) : h('div', { class: 'social-noimg' }, 'Pas d\'image (og:image)'), h('div', { class: 'social-text' }, h('small', null, (d.og.site_name || url.hostname).toUpperCase()), h('b', null, trunc(d.og.title || d.title, 90)), h('span', null, trunc(d.og.description || d.description, 160)))),
          h('div', { class: 'row wrap' }, btn(img ? 'Refaire l\'image' : 'Créer l\'image', () => sendTo(ctx, 'studio', { view: 'share' }), { ic: 'studio' }), btn('Créer les favicons', () => sendTo(ctx, 'studio', { view: 'favicon' }), { ic: 'studio' }))));
      } else if (ui.view === 'tags') {
        add(body, card('Essentiel', null, kv([['Titre', d.title + ' (' + (d.title || '').length + ')'], ['Description', d.description ? d.description + ' (' + d.description.length + ')' : ''], ['Canonique', d.canonical], ['Robots', d.robots || 'index, follow (par défaut)'], ['X-Robots-Tag', extra.xRobots], ['Langue', d.lang], ['Viewport', d.viewport], ['Encodage', d.charset], ['AMP', d.amp], ['Manifeste PWA', d.manifest ? 'Oui' : 'Non']])));
        add(body, card('Open Graph', Object.keys(d.og).length, Object.keys(d.og).length ? kv(Object.entries(d.og).map(([k, v]) => ['og:' + k, v])) : notice('Aucune balise.')));
        add(body, card('Twitter / X', Object.keys(d.tw).length, Object.keys(d.tw).length ? kv(Object.entries(d.tw).map(([k, v]) => ['twitter:' + k, v])) : notice('Aucune balise.')));
        if (d.hreflang.length) add(body, card('Versions linguistiques (hreflang)', d.hreflang.length, kv(d.hreflang.map((x) => [x.lang, x.href]))));
        add(body, card('Liens et images', null, kv([['Liens internes', String(d.links.internal)], ['Liens externes', String(d.links.external)], ['Liens nofollow / sponsored', String(d.links.nofollow)], ['Images', String(d.images)], ['Sans alt', String(d.imagesNoAlt)], ['Alt vide (décoratives)', String(d.imagesEmptyAlt)]])));
      } else if (ui.view === 'headings') {
        add(body, card('Plan de la page', d.headings.length, d.headings.length ? h('ul', { class: 'plain outline' }, d.headings.map((x) => h('li', { style: `padding-left:${(x.level - 1) * 14}px` }, h('span', { class: 'kind' }, 'H' + x.level), ' ', x.text || '(vide)'))) : notice('Aucun titre.')));
      } else if (ui.view === 'schema') {
        if (!items.length && !d.microdata.length) add(body, notice('Aucune donnée structurée JSON-LD ni microdonnée.'));
        for (const it of items) { const c = checkSchema(it); add(body, card(c.type, c.missing.length ? 'incomplet' : 'complet', c.missing.length ? small('Champs attendus manquants : ' + c.missing.join(', ')) : null, h('pre', { class: 'code' }, JSON.stringify(it, null, 2).slice(0, 6000)))); }
        if (d.microdata.length) add(body, card('Microdonnées', d.microdata.length, h('ul', { class: 'plain' }, d.microdata.map((x) => h('li', { class: 'mono' }, x)))));
        add(body, small('Contrôle simplifié : le test des résultats enrichis de Google reste la référence.'));
      } else {
        add(body, card('robots.txt', extra.robotsTxt ? 'présent' : 'absent', extra.robotsTxt ? h('div', { class: 'stack' }, extra.blocked ? notice('Cette page est bloquée : ' + extra.blocked, 'error') : small('Cette page est autorisée pour Googlebot.'), h('pre', { class: 'code' }, extra.robotsTxt.slice(0, 5000))) : notice('Aucun fichier /robots.txt.')));
        add(body, card('Sitemaps', extra.sitemaps.length, extra.sitemaps.length ? extra.sitemaps.map((s) => h('div', { class: 'stack' }, kv([['URL', s.url], ['Type', s.index ? 'Index de sitemaps' : 'Liste d\'URL'], ['Entrées', String(s.count)]]), h('details', { class: 'foot' }, h('summary', null, 'Premières entrées'), h('ul', { class: 'plain' }, s.sample.map((u) => h('li', { class: 'mono' }, u)))))) : notice('Aucun sitemap trouvé.')));
      }
      add(body, h('div', { class: 'row' }, btn('Exporter (JSON)', () => downloadJson(fileStem(r.host, 'seo'), { url: d.url, score: r.score, constats: r.list, page: d }), { ic: 'download' })));
    },
    foot: 'Lit la page ouverte, puis /robots.txt et le sitemap du site (sans cookies).',
  });
  return { unmount: tool.unmount };
}
