// Module Sécurité : en-têtes, CSP, contenu mixte, formulaires, secrets exposés, bibliothèques vulnérables.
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

/** Analyse complète (réutilisée par le rapport global). */
export async function analyseSecurity(tab) {
  const [page, resp, techSig] = await Promise.all([
    runInPage(tab.id, collectSecurity, [500_000]),
    fetchHeaders(tab.url),
    runInPage(tab.id, collectInPage, [globalPaths(), 1_500_000], 'MAIN').catch(() => null),
  ]);
  let techs = [];
  if (techSig) try { techs = detect({ ...techSig, doc: parseHtml(techSig.html), headers: resp.headers }); } catch { /* détection facultative */ }
  const secrets = [];
  page.inlineScripts.forEach((s, i) => secrets.push(...scanSecrets(s.text, 'script écrit dans la page n° ' + (i + 1), { sel: s.sel })));
  secrets.push(...scanSecrets(page.comments.join('\n'), 'commentaires HTML'));
  const scanned = [];
  for (const src of page.sameSiteScripts.slice(0, MAX_SCRIPTS)) {
    try {
      const r = await fetch(src, { credentials: 'omit' });
      const t = (await r.text()).slice(0, MAX_SCRIPT_BYTES);
      secrets.push(...scanSecrets(t, src));
      scanned.push(src);
    } catch { /* script inaccessible */ }
  }
  let securityTxt = null;
  try {
    const r = await fetch(new URL('/.well-known/security.txt', tab.url), { credentials: 'omit' });
    const t = r.ok ? await r.text() : '';
    securityTxt = /contact:/i.test(t) ? t.slice(0, 2000) : null;
  } catch { /* absent */ }
  const headerF = Object.keys(resp.headers).length ? analyzeHeaders(resp.headers, page.https) : [];
  const metaCsp = page.metaCsp.length ? page.metaCsp[0] : '';
  const pageF = analyzePage(page);
  const libF = vulnerableLibs(techs.filter((t) => !t.implied)).map((f) => { const tech = techs.find((x) => f.title.startsWith(x.name)); return { ...f, where: tech ? tech.evidence.slice(0, 5).map((ev) => ({ label: ev })) : [], goto: { id: 'tech', label: 'Voir dans Technologies' } }; });
  // Un constat par type de secret, chaque occurrence en emplacement (fichier, ligne, extrait masqué).
  const groups = new Map();
  for (const x of secrets) { const k = x.sev + '|' + x.label; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(x); }
  const secretF = [...groups.values()].map((xs) => {
    const x = xs[0];
    return { sev: x.sev, title: x.label + (xs.length > 1 ? ' (' + xs.length + ')' : ''), detail: x.why || '', secret: true,
      fix: x.sev === 'danger' ? 'Révoquer ce secret chez le fournisseur, puis le retirer du code envoyé au navigateur.' : x.sev === 'warn' ? 'Vérifier ce que permet cette valeur ; la retirer du code si elle donne un accès.' : 'Rien d\'urgent : vérifier seulement qu\'elle est limitée à ce site.',
      where: xs.map((y) => ({ url: /^https?:/.test(y.source) ? y.source : '', sel: y.sel || '', label: /^https?:/.test(y.source) ? '' : y.source, line: y.line, code: y.snippet })),
      goto: { id: 'jscode', label: 'Voir les scripts dans Code JS' } };
  });
  const all = [...headerF, ...pageF, ...libF, ...secretF].filter((f) => f.sev !== 'ok');
  return { url: tab.url, host: hostOf(tab.url), headers: resp.headers, headersError: resp.error, page, headerF, pageF, libF, secretF, scanned, securityTxt, metaCsp, techs, score: scoreOf(all), all: all.sort(sevOrder) };
}

export function mount(root, ctx) {
  const ui = { view: 'summary' };
  const tool = pageTool(root, ctx, {
    cls: 'security',
    label: 'Analyser la sécurité',
    collect: async (tab) => { const r = await analyseSecurity(tab); recordScore(tab.url, 'security', r.score).catch(() => {}); return r; },
    render(body, d) {
      const n = (s) => d.all.filter((f) => f.sev === s).length;
      add(body, statsRow(stat(d.score + '/100', 'score'), stat(n('danger'), 'critiques'), stat(n('warn'), 'à corriger'), stat(d.secretF.filter((f) => f.sev !== 'info').reduce((n, f) => n + f.where.length, 0), 'secrets à revoir')));
      if (d.headersError) add(body, notice('En-têtes indisponibles (' + d.headersError + ') : l\'analyse des en-têtes est incomplète.', 'error'));
      add(body, seg([['summary', 'Synthèse'], ['headers', 'En-têtes'], ['page', 'Page'], ['secrets', 'Secrets', d.secretF.length], ['libs', 'Bibliothèques', d.libF.length]], ui.view, (v) => ((ui.view = v), tool.api.redraw())));
      if (ui.view === 'summary') add(body, card('Constats', d.all.length, findings(d.all, { ctx, empty: 'Aucun problème relevé. Bon travail !' })));
      else if (ui.view === 'headers') {
        add(body, card('Analyse des en-têtes', null, findings(d.headerF.sort(sevOrder), { ctx })));
        const csp = d.headers['content-security-policy'] || d.metaCsp;
        if (csp) add(body, card('Content-Security-Policy', d.metaCsp && !d.headers['content-security-policy'] ? 'balise meta' : 'en-tête', kv(Object.entries(parseCsp(csp)).map(([k, v]) => [k, v.join(' ') || '(vide)']))));
        add(body, card('En-têtes reçus', Object.keys(d.headers).length, kv(Object.entries(d.headers).map(([k, v]) => [k, h('span', { class: 'mono' }, trunc(String(v), 300))]))), small('Lus sur une requête sans cookies : une page connectée peut renvoyer d\'autres en-têtes.'));
      } else if (ui.view === 'page') {
        add(body, card('Contenu de la page', null, findings(d.pageF.sort(sevOrder), { ctx })));
        add(body, card('Inventaire', null, kv([['Scripts externes', String(d.page.scripts.filter((s) => s.external).length)], ['Scripts tiers', String(d.page.scripts.filter((s) => s.crossSite).length)], ['Formulaires', String(d.page.forms.length)], ['Iframes', String(d.page.iframes.length)], ['security.txt', d.securityTxt ? 'Présent' : 'Absent']])));
        if (d.securityTxt) add(body, h('details', { class: 'foot' }, h('summary', null, 'security.txt'), h('pre', { class: 'code' }, d.securityTxt)));
      } else if (ui.view === 'secrets') {
        add(body, card('Secrets trouvés dans le code envoyé au navigateur', d.secretF.length, findings(d.secretF, { ctx, empty: 'Aucun secret reconnu.' })), small(`Critique : vrai secret serveur, à révoquer (AWS, Stripe sk_, GitHub, clé privée, base de données…). À corriger : mot de passe ou jeton probablement sensible. Conseil : clé publique faite pour le navigateur (Google AIza, Stripe pk_, Supabase anon…), à restreindre seulement. Analysés : scripts de la page, commentaires HTML et ${d.scanned.length} script(s) du site. Les valeurs sont masquées.`));
      } else add(body, card('Bibliothèques vulnérables ou obsolètes', d.libF.length, findings(d.libF, { ctx, empty: 'Aucune version vulnérable connue parmi les bibliothèques détectées.' })), small('Versions lues par le module Technologies. Liste limitée aux bibliothèques les plus courantes.'));
      add(body, h('div', { class: 'row' }, btn('Exporter le rapport (JSON)', () => downloadJson(fileStem(d.host, 'securite'), { url: d.url, score: d.score, constats: d.all, entetes: d.headers }), { ic: 'download' })));
    },
    foot: 'Analyse passive : rien n\'est attaqué. Les scripts du site sont relus sans cookies.',
  });
  return { unmount: tool.unmount };
}
