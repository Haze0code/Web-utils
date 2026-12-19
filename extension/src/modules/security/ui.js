import { french as uiFrench, trUi } from '../../core/locale.js';
// Security module: headers, CSP, mixed content, forms, exposed secrets, vulnerable libraries.
import { h } from '../../core/dom.js';
import { parseHtml } from '../../core/parse.js';
import { downloadJson, fileStem } from '../../core/export.js';
import { hostOf } from '../../core/page.js';
import { add, card, stat, statsRow, notice, kv, small, btn, seg, findings, sevOrder, scoreOf, runInPage, pageTool, trunc } from '../../core/ui.js';
import { recordScore } from '../../core/history.js';
import { collectInPage, fetchHeaders } from '../tech/lib/collect.js';
import { detect, globalPaths } from '../tech/lib/detect.js';
import { collectSecurity } from './lib/inpage.js';
import { analyzeHeaders, analyzePage, parseCsp, scanSecrets, vulnerableLibs } from './lib/analyze.js';

const MAX_SCRIPTS = 15;
const MAX_SCRIPT_BYTES = 3_000_000;

export async function peek() { return null; }

/** Full analysis (reused by the global report). */
export async function analyseSecurity(tab) {
  const [page, resp, techSig] = await Promise.all([
    runInPage(tab.id, collectSecurity, [500_000]),
    fetchHeaders(tab.url),
    runInPage(tab.id, collectInPage, [globalPaths(), 1_500_000], 'MAIN').catch(() => null),
  ]);
  let techs = [];
  if (techSig) try { techs = detect({ ...techSig, doc: parseHtml(techSig.html), headers: resp.headers }); } catch { /* optional detection */ }
  const secrets = [];
  page.inlineScripts.forEach((s, i) => secrets.push(...scanSecrets(s.text, trUi('inline page script no. ', "script écrit dans la page n° ") + (i + 1), { sel: s.sel })));
  secrets.push(...scanSecrets(page.comments.join('\n'), trUi('HTML comments', "commentaires HTML")));
  const scanned = [];
  for (const src of page.sameSiteScripts.slice(0, MAX_SCRIPTS)) {
    try {
      const r = await fetch(src, { credentials: 'omit' });
      const t = (await r.text()).slice(0, MAX_SCRIPT_BYTES);
      secrets.push(...scanSecrets(t, src));
      scanned.push(src);
    } catch { /* script unreachable */ }
  }
  let securityTxt = null;
  try {
    const r = await fetch(new URL('/.well-known/security.txt', tab.url), { credentials: 'omit' });
    const t = r.ok ? await r.text() : '';
    securityTxt = /contact:/i.test(t) ? t.slice(0, 2000) : null;
  } catch { /* missing */ }
  const headerF = Object.keys(resp.headers).length ? analyzeHeaders(resp.headers, page.https) : [];
  const metaCsp = page.metaCsp.length ? page.metaCsp[0] : '';
  const pageF = analyzePage(page);
  const libF = vulnerableLibs(techs.filter((t) => !t.implied)).map((f) => { const tech = techs.find((x) => f.title.startsWith(x.name)); return { ...f, where: tech ? tech.evidence.slice(0, 5).map((ev) => ({ label: ev })) : [], goto: { id: 'tech', label: trUi('See in Technologies', "Voir dans Technologies") } }; });
  // One finding per type of secret, each occurrence as a location (file, line, masked excerpt).
  const groups = new Map();
  for (const x of secrets) { const k = x.sev + '|' + x.label; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(x); }
  const secretF = [...groups.values()].map((xs) => {
    const x = xs[0];
    return { sev: x.sev, title: x.label + (xs.length > 1 ? ' (' + xs.length + ')' : ''), detail: x.why || '', secret: true,
      fix: x.sev === 'danger' ? trUi('Revoke this secret with the provider, then remove it from the code sent to the browser.', "Révoquer ce secret chez le fournisseur, puis le retirer du code envoyé au navigateur.") : x.sev === 'warn' ? trUi('Check what this value allows; remove it from the code if it grants access.', "Vérifier ce que permet cette valeur ; la retirer du code si elle donne un accès.") : trUi('Nothing urgent: just check that it is limited to this site.', "Rien d'urgent : vérifier seulement qu'elle est limitée à ce site."),
      where: xs.map((y) => ({ url: /^https?:/.test(y.source) ? y.source : '', sel: y.sel || '', label: /^https?:/.test(y.source) ? '' : y.source, line: y.line, code: y.snippet })),
      goto: { id: 'jscode', label: trUi('See the scripts in JS code', "Voir les scripts dans Code JS") } };
  });
  const all = [...headerF, ...pageF, ...libF, ...secretF].filter((f) => f.sev !== 'ok');
  return { url: tab.url, host: hostOf(tab.url), headers: resp.headers, headersError: resp.error, page, headerF, pageF, libF, secretF, scanned, securityTxt, metaCsp, techs, score: scoreOf(all), all: all.sort(sevOrder) };
}

export function mount(root, ctx) {
  const ui = { view: 'summary' };
  const tool = pageTool(root, ctx, {
    cls: 'security',
    label: trUi('Analyze security', "Analyser la sécurité"),
    collect: async (tab) => { const r = await analyseSecurity(tab); recordScore(tab.url, 'security', r.score).catch(() => {}); return r; },
    render(body, d) {
      const n = (s) => d.all.filter((f) => f.sev === s).length;
      add(body, statsRow(stat(d.score + '/100', 'score'), stat(n('danger'), trUi('critical', "critiques")), stat(n('warn'), trUi('to fix', "à corriger")), stat(d.secretF.filter((f) => f.sev !== 'info').reduce((n, f) => n + f.where.length, 0), trUi('secrets to review', "secrets à revoir"))));
      if (d.headersError) add(body, notice(trUi('Headers unavailable (', "En-têtes indisponibles (") + d.headersError + trUi('): the header analysis is incomplete.', ") : l'analyse des en-têtes est incomplète."), 'error'));
      add(body, seg([['summary', trUi('Summary', "Synthèse")], ['headers', trUi('Headers', "En-têtes")], ['page', 'Page'], ['secrets', 'Secrets', d.secretF.length], ['libs', trUi('Libraries', "Bibliothèques"), d.libF.length]], ui.view, (v) => ((ui.view = v), tool.api.redraw())));
      if (ui.view === 'summary') add(body, card(trUi('Findings', "Constats"), d.all.length, findings(d.all, { ctx, empty: trUi('No issues found. Good work!', "Aucun problème relevé. Bon travail !") })));
      else if (ui.view === 'headers') {
        add(body, card(trUi('Header analysis', "Analyse des en-têtes"), null, findings(d.headerF.sort(sevOrder), { ctx })));
        const csp = d.headers['content-security-policy'] || d.metaCsp;
        if (csp) add(body, card('Content-Security-Policy', d.metaCsp && !d.headers['content-security-policy'] ? trUi('meta tag', "balise meta") : trUi('header', "en-tête"), kv(Object.entries(parseCsp(csp)).map(([k, v]) => [k, v.join(' ') || trUi('(empty)', "(vide)")]))));
        add(body, card(trUi('Headers received', "En-têtes reçus"), Object.keys(d.headers).length, kv(Object.entries(d.headers).map(([k, v]) => [k, h('span', { class: 'mono' }, trunc(String(v), 300))]))), small(trUi('Read from a request without cookies: a logged-in page may return other headers.', "Lus sur une requête sans cookies : une page connectée peut renvoyer d'autres en-têtes.")));
      } else if (ui.view === 'page') {
        add(body, card(trUi('Page content', "Contenu de la page"), null, findings(d.pageF.sort(sevOrder), { ctx })));
        add(body, card(trUi('Inventory', "Inventaire"), null, kv([[trUi('External scripts', "Scripts externes"), String(d.page.scripts.filter((s) => s.external).length)], [trUi('Third-party scripts', "Scripts tiers"), String(d.page.scripts.filter((s) => s.crossSite).length)], [trUi('Forms', "Formulaires"), String(d.page.forms.length)], ['Iframes', String(d.page.iframes.length)], ['security.txt', d.securityTxt ? trUi('Present', "Présent") : trUi('Missing', "Absent")]])));
        if (d.securityTxt) add(body, h('details', { class: 'foot' }, h('summary', null, 'security.txt'), h('pre', { class: 'code' }, d.securityTxt)));
      } else if (ui.view === 'secrets') {
        add(body, card(trUi('Secrets found in the code sent to the browser', "Secrets trouvés dans le code envoyé au navigateur"), d.secretF.length, findings(d.secretF, { ctx, empty: trUi('No secret recognized.', "Aucun secret reconnu.") })), small((uiFrench ? `Critique : vrai secret serveur, à révoquer (AWS, Stripe sk_, GitHub, clé privée, base de données…). À corriger : mot de passe ou jeton probablement sensible. Conseil : clé publique faite pour le navigateur (Google AIza, Stripe pk_, Supabase anon…), à restreindre seulement. Analysés : scripts de la page, commentaires HTML et ${d.scanned.length} script(s) du site. Les valeurs sont masquées.` : `Critical: a real server secret, to revoke (AWS, Stripe sk_, GitHub, private key, database…). To fix: a password or token that is probably sensitive. Advice: a public key made for the browser (Google AIza, Stripe pk_, Supabase anon…), only to restrict. Analyzed: page scripts, HTML comments and ${d.scanned.length} site script(s). Values are redacted.`)));
      } else add(body, card(trUi('Vulnerable or outdated libraries', "Bibliothèques vulnérables ou obsolètes"), d.libF.length, findings(d.libF, { ctx, empty: trUi('No known vulnerable version among the detected libraries.', "Aucune version vulnérable connue parmi les bibliothèques détectées.") })), small(trUi('Versions read by the Technologies module. The list is limited to the most common libraries.', "Versions lues par le module Technologies. Liste limitée aux bibliothèques les plus courantes.")));
      add(body, h('div', { class: 'row' }, btn(trUi('Export the report (JSON)', "Exporter le rapport (JSON)"), () => downloadJson(fileStem(d.host, 'security'), { url: d.url, score: d.score, findings: d.all, headers: d.headers }), { ic: 'download' })));
    },
    foot: trUi('Passive analysis: nothing is attacked. The site\'s scripts are read again without cookies.', "Analyse passive : rien n'est attaqué. Les scripts du site sont relus sans cookies."),
  });
  return { unmount: tool.unmount };
}
