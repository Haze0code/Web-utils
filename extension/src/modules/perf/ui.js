import { trUi } from '../../core/locale.js';
// Performance module: Core Web Vitals, weight by type, blocking resources, images, waterfall.
import { h } from '../../core/dom.js';
import { hostOf } from '../../core/page.js';
import { downloadJson, fileStem, downloadCsv } from '../../core/export.js';
import { add, card, stat, statsRow, notice, kv, small, btn, seg, findings, sevOrder, scoreOf, runInPage, pageTool, trunc, fmtBytes, fmtMs } from '../../core/ui.js';
import { recordScore } from '../../core/history.js';
import { RATE_LABEL, TYPE_LABELS, analyzePerf, breakdown, collectPerf, rate } from './lib/perf.js';
import { GRIDS, carbon, equivalents, visitBytes } from './lib/carbon.js';

export async function peek() { return null; }

export async function analysePerf(tab) {
  const p = await runInPage(tab.id, collectPerf, [], 'MAIN');
  const list = analyzePerf(p).sort(sevOrder);
  return { p, list, score: scoreOf(list), host: hostOf(tab.url) };
}

export function mount(root, ctx) {
  const ui = { view: 'vitals', sort: 'start' };
  const tool = pageTool(root, ctx, {
    cls: 'perf',
    label: trUi('Measure performance', "Mesurer les performances"),
    collect: async (tab) => { const r = await analysePerf(tab); recordScore(tab.url, 'perf', r.score).catch(() => {}); return r; },
    render(body, r) {
      const p = r.p;
      const b = breakdown(p.resources, new URL(p.url).hostname);
      add(body, statsRow(stat(r.score + '/100', 'score'), stat(fmtMs(p.nav && p.nav.load), trUi('loading', "chargement")), stat(fmtBytes(b.total + (p.nav ? p.nav.transfer : 0)), trUi('transferred', "transférés")), stat(p.resources.length + 1, trUi('requests', "requêtes"))));
      add(body, seg([['vitals', trUi('Web vitals', "Signaux web")], ['weight', trUi('Weight', "Poids")], ['waterfall', trUi('Waterfall', "Cascade")], ['issues', trUi('Advice', "Conseils"), r.list.length], ['carbon', trUi('Carbon', "Carbone")]], ui.view, (v) => ((ui.view = v), tool.api.redraw())));
      if (ui.view === 'vitals') {
        const metric = (k, label, v, fmt) => { const rt = rate(k, v); return h('div', { class: 'vital v-' + rt }, h('span', null, label), h('b', null, v == null ? '—' : fmt(v)), h('small', null, RATE_LABEL[rt])); };
        add(body, card('Core Web Vitals', trUi('this visit', "cette visite"), h('div', { class: 'vitals' }, metric('lcp', 'LCP', p.lcp, fmtMs), metric('cls', 'CLS', p.cls, (v) => v.toFixed(3)), metric('inp', 'INP', p.inp, fmtMs), metric('fcp', 'FCP', p.fcp, fmtMs), metric('ttfb', 'TTFB', p.nav && p.nav.ttfb, fmtMs)),
          p.lcpEl ? small(trUi('LCP element: ', "Élément LCP : ") + trunc(p.lcpEl, 140)) : null,
          p.inp == null ? small(trUi('INP: click or type on the page, then run the analysis again.', "INP : clique ou tape dans la page, puis relance l'analyse.")) : small(p.interactions + trUi(' interaction(s) measured.', " interaction(s) mesurée(s)."))));
        if (p.nav) add(body, card(trUi('Page load', "Chargement de la page"), null, kv([['DNS', fmtMs(p.nav.dns)], [trUi('Connection', "Connexion"), fmtMs(p.nav.connect)], ['TLS', fmtMs(p.nav.tls)], [trUi('First byte (TTFB)', "Premier octet (TTFB)"), fmtMs(p.nav.ttfb)], [trUi('DOM interactive', "DOM interactif"), fmtMs(p.nav.domInteractive)], ['DOMContentLoaded', fmtMs(p.nav.dcl)], [trUi('Full load', "Chargement complet"), fmtMs(p.nav.load)], [trUi('Protocol', "Protocole"), p.nav.protocol], [trUi('HTML document', "Document HTML"), fmtBytes(p.nav.transfer) + ' (' + fmtBytes(p.nav.decoded) + trUi(' uncompressed)', " décompressé)")], [trUi('DOM elements', "Éléments DOM"), String(p.dom)], p.memory ? [trUi('JS memory', "Mémoire JS"), fmtBytes(p.memory)] : null])));
        add(body, small(trUi('Lab measurements from your visit: real visitor data (CrUX) may differ.', "Mesures de laboratoire sur ta visite : les données réelles des visiteurs (CrUX) peuvent différer.")));
      } else if (ui.view === 'weight') {
        const rows = Object.entries(b.by).sort((x, y) => y[1].bytes - x[1].bytes);
        const max = Math.max(1, ...rows.map(([, v]) => v.bytes));
        add(body, card(trUi('Weight by type', "Poids par type"), fmtBytes(b.total), h('div', { class: 'bars' }, rows.map(([k, v]) => h('div', { class: 'bar-row' }, h('span', null, TYPE_LABELS[k] + ' (' + v.count + ')'), h('i', null, h('b', { style: `width:${Math.max(2, (v.bytes / max) * 100)}%` })), h('span', { class: 'mono' }, fmtBytes(v.bytes))))), small(trUi('Third parties: ', "Tiers : ") + fmtBytes(b.third) + trUi(' · Cached resources or those without a declared size (Timing-Allow-Origin) count as 0.', " · Ressources en cache ou sans taille déclarée (Timing-Allow-Origin) comptent 0."))));
        const top = [...p.resources].sort((x, y) => (y.transfer || y.encoded) - (x.transfer || x.encoded)).slice(0, 15);
        add(body, card(trUi('Heaviest resources', "Ressources les plus lourdes"), null, h('ul', { class: 'plain' }, top.map((x) => h('li', null, h('b', { class: 'mono' }, fmtBytes(x.transfer || x.encoded) + ' '), h('span', { class: 'mono' }, trunc(x.url, 110)))))));
      } else if (ui.view === 'waterfall') {
        const list = [...p.resources].sort((a, c) => (ui.sort === 'start' ? a.start - c.start : c.duration - a.duration)).slice(0, 150);
        const end = Math.max(1, ...p.resources.map((x) => x.start + x.duration));
        add(body, h('div', { class: 'row' }, seg([['start', trUi('Loading order', "Ordre de chargement")], ['duration', trUi('Longest', "Plus longues")]], ui.sort, (v) => ((ui.sort = v), tool.api.redraw()))));
        add(body, card(trUi('Waterfall', "Cascade"), p.resources.length + ' ressources', h('div', { class: 'waterfall' }, list.map((x) => h('div', { class: 'wf-row', title: x.url + '\n' + fmtMs(x.duration) + ' · ' + fmtBytes(x.transfer) },
          h('span', { class: 'wf-name mono' }, trunc(x.url.replace(/^https?:\/\/(www\.)?/, ''), 46)),
          h('span', { class: 'wf-track' }, h('i', { class: x.blocking === 'blocking' ? 'blocking' : '', style: `left:${(x.start / end) * 100}%;width:${Math.max(0.5, (x.duration / end) * 100)}%` })))))),
          small(trUi('Solid red bars: resources that block rendering. Limited to the first 150.', "Barres pleines en rouge : ressources qui bloquent l'affichage. Limité aux 150 premières.")));
        add(body, btn(trUi('Export resources (CSV)', "Exporter les ressources (CSV)"), () => downloadCsv(fileStem(r.host, 'resources'), p.resources.map((x) => ({ URL: x.url, Type: x.type, Start_ms: Math.round(x.start), Duration_ms: Math.round(x.duration), Transferred: x.transfer, Size: x.decoded, Blocking: x.blocking, Protocol: x.protocol }))), { ic: 'download' }));
      } else if (ui.view === 'carbon') {
        const bytes = visitBytes(p);
        const w = carbon(bytes, GRIDS.world), fr = carbon(bytes, GRIDS.france);
        add(body, card(trUi('Carbon footprint of one visit', "Empreinte carbone d'une visite"), 'note ' + w.rating, h('div', { class: 'vitals' }, h('div', { class: 'vital' }, h('span', null, trUi('World', "Monde")), h('b', null, w.grams.toFixed(3) + ' g'), h('small', null, trUi('CO₂e per visit', "CO₂e par visite"))), h('div', { class: 'vital' }, h('span', null, 'France'), h('b', null, fr.grams.toFixed(3) + ' g'), h('small', null, trUi('low-carbon electricity', "électricité bas carbone"))), h('div', { class: 'vital' }, h('span', null, trUi('Transferred', "Transféré")), h('b', null, fmtBytes(bytes)), h('small', null, trUi('this visit', "cette visite")))),
          h('p', { class: 'stats' }, trUi('For 10,000 visits (world average), that is ', "Pour 10 000 visites (moyenne mondiale), soit ") + ((w.grams * 10000) / 1000).toFixed(1) + trUi(' kg CO₂e:', " kg CO₂e :")), kv(equivalents(w.grams)),
          small(trUi('Sustainable Web Design model v4 (0.30 kWh per GB, manufacturing included); grade from A+ to F. An estimate: cached resources or those without a declared size are undercounted. Reload the page without cache for a full measurement.', "Modèle Sustainable Web Design v4 (0,30 kWh par Go, fabrication comprise) ; note de A+ à F. Estimation : les ressources en cache ou sans taille déclarée sont sous-comptées. Recharge la page sans cache pour une mesure complète."))));
      } else add(body, card(trUi('Advice', "Conseils"), r.list.length, findings(r.list, { ctx, empty: trUi('Nothing notable: the page is fast.', "Rien de notable : la page est rapide.") })));
      add(body, h('div', { class: 'row' }, btn(trUi('Export (JSON)', "Exporter (JSON)"), () => downloadJson(fileStem(r.host, 'performance'), { url: p.url, score: r.score, metrics: { lcp: p.lcp, cls: p.cls, inp: p.inp, fcp: p.fcp, nav: p.nav }, findings: r.list }), { ic: 'download' })));
    },
    foot: trUi('Reads measurements the browser already took while loading. Reload the page for a cold measurement.', "Lit les mesures que le navigateur a déjà prises pendant le chargement. Recharge la page pour une mesure à froid."),
  });
  return { unmount: tool.unmount };
}
