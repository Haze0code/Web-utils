import { trUi } from '../../core/locale.js';
// Report module: runs Technologies, Security, SEO, Performance and Accessibility, then produces an HTML report.
import { h, clear } from '../../core/dom.js';
import { getActiveTab, hostOf, isInjectable } from '../../core/page.js';
import { parseHtml } from '../../core/parse.js';
import { download, fileStem } from '../../core/export.js';
import { add, card, stat, statsRow, notice, small, btn, seg, findings, runInPage } from '../../core/ui.js';
import { collectInPage, fetchHeaders } from '../tech/lib/collect.js';
import { detect, globalPaths } from '../tech/lib/detect.js';
import { CATEGORIES } from '../tech/lib/techs.js';
import { analyseSecurity } from '../security/ui.js';
import { analyseSeo } from '../seo/ui.js';
import { analysePerf } from '../perf/ui.js';
import { analyseA11y } from '../a11y/ui.js';
import { reportHtml } from './lib/html.js';

export async function peek() { return null; }

const PARTS = [
  ['tech', 'Technologies'],
  ['security', trUi('Security', "Sécurité")],
  ['seo', trUi('Search engine optimization (SEO)', "Référencement (SEO)")],
  ['perf', 'Performance'],
  ['a11y', trUi('Accessibility', "Accessibilité")],
];

async function techSection(tab) {
  const [inj, resp] = await Promise.all([runInPage(tab.id, collectInPage, [globalPaths(), 1_500_000], 'MAIN'), fetchHeaders(tab.url)]);
  const res = detect({ ...inj, doc: parseHtml(inj.html), headers: resp.headers }).filter((r) => !r.implied);
  return { title: 'Technologies', facts: res.map((r) => [r.name + (r.version ? ' ' + r.version : ''), CATEGORIES[r.category] + ' · ' + r.confidence + trUi('%', " %")]), findings: [] };
}

const withGoto = (list, id, name) => list.map((f) => ({ ...f, goto: f.goto || { id, label: trUi('Open ', "Ouvrir ") + name } }));

const RUN = {
  tech: techSection,
  security: async (tab) => { const r = await analyseSecurity(tab); return { title: trUi('Security', "Sécurité"), score: r.score, findings: withGoto(r.all, 'security', trUi('Security', "Sécurité")) }; },
  seo: async (tab) => { const r = await analyseSeo(tab); return { title: trUi('Search engine optimization (SEO)', "Référencement (SEO)"), score: r.score, facts: [[trUi('Title', "Titre"), r.d.title], ['Description', r.d.description], [trUi('Canonical', "Canonique"), r.d.canonical], [trUi('Words', "Mots"), String(r.d.words)]], findings: withGoto(r.list, 'seo', 'SEO') }; },
  perf: async (tab) => { const r = await analysePerf(tab); const p = r.p; const f = (v) => (v == null ? '—' : Math.round(v) + ' ms'); return { title: 'Performance', score: r.score, facts: [['LCP', f(p.lcp)], ['CLS', p.cls.toFixed(3)], ['INP', f(p.inp)], ['TTFB', f(p.nav && p.nav.ttfb)], [trUi('Loading', "Chargement"), f(p.nav && p.nav.load)], [trUi('Requests', "Requêtes"), String(p.resources.length + 1)]], findings: withGoto(r.list, 'perf', 'Performance') }; },
  a11y: async (tab) => { const r = await analyseA11y(tab); return { title: trUi('Accessibility', "Accessibilité"), score: r.score, findings: r.list.map((f) => ({ sev: f.sev, title: f.title, fix: [f.ref, f.fix].filter(Boolean).join(' · '), where: f.items.map((i) => ({ sel: i.sel, label: i.extra || '' })), goto: { id: 'a11y', label: trUi('Open Accessibility', "Ouvrir Accessibilité") } })) }; },
};

export function mount(root, ctx) {
  const st = { on: new Set(PARTS.map(([id]) => id)), running: false, progress: {}, result: null };
  const el = h('div', { class: 'report stack' });
  add(root, el);

  function render() {
    clear(el);
    add(el, card(trUi('Report contents', "Contenu du rapport"), null, h('div', { class: 'stack' }, PARTS.map(([id, l]) => h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: st.on.has(id), disabled: st.running, onchange: (e) => (e.target.checked ? st.on.add(id) : st.on.delete(id)) }), l, st.progress[id] ? h('span', { class: 'stats' }, ' · ' + st.progress[id]) : null))),
      btn(st.running ? trUi('Analyzing…', "Analyse en cours…") : trUi('Generate report', "Générer le rapport"), run, { kind: 'primary', ic: 'play', disabled: st.running || !st.on.size }),
      small(trUi('Reads the open page, its headers, its scripts, /robots.txt and the sitemap (without cookies).', "Lit la page ouverte, ses en-têtes, ses scripts, /robots.txt et le sitemap (sans cookies)."))));
    const r = st.result;
    if (!r) return;
    const scored = r.sections.filter((s) => s.score != null);
    add(el, statsRow(...scored.map((s) => stat(s.score, s.title.replace(/ \(.*\)$/, '')))));
    r.sections.filter((s) => s.error).forEach((s) => add(el, notice(s.title + trUi(': ', " : ") + s.error, 'error')));
    add(el, card(trUi('Report ready', "Rapport prêt"), hostOf(r.url), h('div', { class: 'row wrap' },
      btn(trUi('Download (HTML)', "Télécharger (HTML)"), () => download(fileStem(hostOf(r.url), 'report') + '.html', r.html, 'text/html'), { kind: 'primary', ic: 'download' }),
      btn(trUi('Open to print as PDF', "Ouvrir pour imprimer en PDF"), () => { const u = URL.createObjectURL(new Blob([r.html], { type: 'text/html' })); window.open(u, '_blank'); setTimeout(() => URL.revokeObjectURL(u), 60000); })),
      small(trUi('In the new tab: Ctrl+P, then "Save as PDF".', "Dans l'onglet ouvert : Ctrl+P puis « Enregistrer au format PDF »."))));
    // Findings can be browsed here: "Where?" shows the element in the page, opens the file or leads to the right tool.
    const withF = r.sections.filter((s) => !s.error && s.findings && s.findings.length);
    if (!withF.length) return;
    if (!withF.some((s) => s.title === st.part)) st.part = withF[0].title;
    add(el, seg(withF.map((s) => [s.title, s.title.replace(/ \(.*\)$/, ''), s.findings.length]), st.part, (v) => ((st.part = v), render())));
    const sec = withF.find((s) => s.title === st.part);
    add(el, card(sec.title, sec.findings.length, findings(sec.findings, { ctx })));
  }

  async function run() {
    const tab = await getActiveTab();
    if (!tab || !isInjectable(tab.url)) return ctx.toast(trUi('Open an ordinary web page', "Ouvre une page web ordinaire"), 'error');
    st.running = true;
    st.result = null;
    st.progress = {};
    render();
    const sections = [];
    for (const [id, label] of PARTS) {
      if (!st.on.has(id)) continue;
      st.progress[id] = trUi('in progress…', "en cours…");
      render();
      try { sections.push(await RUN[id](tab)); st.progress[id] = trUi('done', "fait"); } catch (e) { sections.push({ title: label, error: (e && e.message) || String(e) }); st.progress[id] = trUi('error', "erreur"); }
      render();
    }
    const at = new Date();
    st.result = { url: tab.url, sections, html: reportHtml({ url: tab.url, title: tab.title, at, sections }) };
    st.running = false;
    render();
  }

  render();
  return {};
}
