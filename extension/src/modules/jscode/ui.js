import { french as uiFrench, trUi } from '../../core/locale.js';
// JS code module: bundles (size, build tool, libraries), API addresses and secrets in the code,
// exposed source maps (original files, npm packages, download).
import { h, clear } from '../../core/dom.js';
import { hostOf } from '../../core/page.js';
import { download, fileStem } from '../../core/export.js';
import { makeZip } from '../../core/zip.js';
import { add, card, stat, statsRow, notice, kv, small, btn, seg, findings, sevOrder, copy, fmtBytes, runInPage, pageTool, trunc } from '../../core/ui.js';
import { scanSource } from '../api/lib/discover.js';
import { scanSecrets } from '../security/lib/analyze.js';
import { analyzeBundle, collectScripts, fileTree, mapFiles, mapUrlFor, readMap } from './lib/jscode.js';

const MAX_SCRIPTS = 40;
const MAX_BYTES = 6_000_000;
const MAX_MAP = 40_000_000;
const site = (u) => { try { return new URL(u).hostname.split('.').slice(-2).join('.'); } catch { return ''; } };

export async function peek() { return null; }

async function analyse(tab, onStep) {
  const page = await runInPage(tab.id, collectScripts, [], 'MAIN');
  const me = site(tab.url);
  const ext = page.scripts.filter((s) => s.src && /^https?:/.test(s.src));
  const bundles = [], endpoints = new Map(), secrets = [], maps = [];
  let i = 0;
  for (const s of ext.slice(0, MAX_SCRIPTS)) {
    onStep((uiFrench ? `Lecture des scripts ${++i} / ${Math.min(ext.length, MAX_SCRIPTS)}` : `Reading scripts ${++i} / ${Math.min(ext.length, MAX_SCRIPTS)}`));
    const first = site(s.src) === me;
    let text = '', headers = {}, error = '';
    try {
      const r = await fetch(s.src, { credentials: 'omit' });
      headers = Object.fromEntries([...r.headers.entries()].map(([k, v]) => [k.toLowerCase(), v]));
      text = (await r.text()).slice(0, MAX_BYTES);
    } catch (e) { error = trUi('unreadable', "illisible"); }
    const info = analyzeBundle(text, s.src);
    const b = { ...s, ...info, firstParty: first, error, map: null };
    if (text) {
      for (const ep of scanSource(text, tab.url)) if (!endpoints.has(ep.url)) endpoints.set(ep.url, { ...ep, from: s.src });
      for (const x of scanSecrets(text, s.src)) secrets.push(x);
      // Source map: declared (all scripts) or guessed (the site's scripts only).
      const where = mapUrlFor(s.src, info, headers);
      if (where.declared || where.inline || first) {
        try {
          let raw = '';
          if (where.inline) raw = where.url;
          else { const r = await fetch(where.url, { credentials: 'omit' }); if (r.ok && !/html/.test(r.headers.get('content-type') || '')) raw = (await r.text()).slice(0, MAX_MAP); }
          if (raw) { const m = readMap(raw); const f = mapFiles(m); b.map = { url: where.inline ? trUi('(in the script)', "(dans le script)") : where.url, guessed: !!where.guessed, ...f }; maps.push({ script: s.src, ...b.map }); }
        } catch { /* no readable source map */ }
      }
    }
    bundles.push(b);
  }
  const libs = new Map();
  for (const b of bundles) for (const l of b.libs) { const k = l.name; const cur = libs.get(k) || { name: k, versions: new Set(), files: 0 }; if (l.version) cur.versions.add(l.version); cur.files++; libs.set(k, cur); }
  const f = [];
  const exposed = maps.filter((m) => m.withContent);
  if (exposed.length) f.push({ sev: 'warn', title: (uiFrench ? `${exposed.length} source map(s) publique(s) avec le code d'origine` : `${exposed.length} public source map(s) with the original code`), where: exposed.map((m) => ({ url: m.url, label: m.own.length + trUi(' project file(s)', " fichier(s) du projet") })), fix: trUi('Do not publish .map files in production (or restrict them to your error tracking tool).', "Ne pas publier les fichiers .map en production (ou les réserver à l'outil de suivi d'erreurs).") });
  else if (maps.length) f.push({ sev: 'info', title: (uiFrench ? `${maps.length} source map(s) publique(s) (sans le contenu des fichiers)` : `${maps.length} public source map(s) (without file contents)`), where: maps.map((m) => ({ url: m.url })) });
  const groups = new Map();
  for (const s of secrets) { const k = s.sev + '|' + s.label; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(s); }
  for (const xs of groups.values()) f.push({ sev: xs[0].sev, title: xs[0].label + (xs.length > 1 ? ' (' + xs.length + ')' : ''), detail: xs[0].why || '', where: xs.map((s) => ({ url: s.source, line: s.line, code: s.snippet })) });
  const big = bundles.filter((b) => (b.decoded || b.size) > 1_000_000);
  if (big.length) f.push({ sev: 'info', title: (uiFrench ? `${big.length} fichier(s) JavaScript de plus de 1 Mo` : `${big.length} JavaScript file(s) over 1 MB`), where: big.map((b) => ({ url: b.src, label: fmtBytes(b.decoded || b.size) })), fix: trUi('Split the code (load on demand).', "Découper le code (chargement à la demande).") });
  const total = bundles.reduce((n, b) => n + (b.decoded || b.size || 0), 0);
  return { url: tab.url, host: hostOf(tab.url), page, bundles, endpoints: [...endpoints.values()], maps, libs: [...libs.values()].map((l) => ({ ...l, versions: [...l.versions] })).sort((a, b) => b.files - a.files), findings: f.sort(sevOrder), total, skipped: Math.max(0, ext.length - MAX_SCRIPTS), inline: page.scripts.filter((s) => s.inline) };
}

export function mount(root, ctx) {
  const ui = { view: 'bundles', open: null, file: null };
  const tool = pageTool(root, ctx, {
    cls: 'jscode',
    label: trUi('Analyze the JavaScript code', "Analyser le code JavaScript"),
    collect: (tab) => analyse(tab, (msg) => { const n = root.querySelector('.notice'); if (n) n.lastChild.textContent = msg + '…'; }),
    render(body, d) {
      add(body, statsRow(stat(d.bundles.length, 'scripts'), stat(fmtBytes(d.total), trUi('in total', "au total")), stat(d.maps.length, 'source maps'), stat(d.endpoints.length, trUi('addresses', "adresses"))));
      if (d.skipped) add(body, small((uiFrench ? `${d.skipped} script(s) au-delà de ${MAX_SCRIPTS} non analysés.` : `${d.skipped} script(s) beyond ${MAX_SCRIPTS} not analyzed.`)));
      add(body, seg([['bundles', 'Scripts', d.bundles.length], ['libs', trUi('Libraries', "Bibliothèques"), d.libs.length], ['endpoints', trUi('Addresses', "Adresses"), d.endpoints.length], ['maps', 'Source maps', d.maps.length], ['findings', trUi('Findings', "Constats"), d.findings.length]], ui.view, (v) => ((ui.view = v), tool.api.redraw())));
      if (ui.view === 'bundles') {
        const bundlers = [...new Set(d.bundles.flatMap((b) => b.bundlers))];
        if (bundlers.length) add(body, small(trUi('Built with: ', "Construit avec : ") + bundlers.join(', ')));
        add(body, card(trUi('JavaScript files', "Fichiers JavaScript"), d.bundles.length, h('div', { class: 'reqs' }, [...d.bundles].sort((a, b) => (b.decoded || b.size) - (a.decoded || a.size)).map((b) => h('div', { class: 'req' },
          h('span', { class: 'req-top' }, h('b', { class: 'mono grow' }, trunc(b.src.split('/').pop() || b.src, 60)), b.map ? h('span', { class: 'kind' }, 'source map') : null, b.firstParty ? null : h('span', { class: 'kind' }, trUi('third party', "tiers")), h('span', { class: 'stats' }, fmtBytes(b.decoded || b.size))),
          h('span', { class: 'req-sub' }, h('span', { class: 'mono' }, trunc(b.src, 90))),
          b.libs.length || b.bundlers.length ? h('span', { class: 'req-sub' }, [...b.bundlers, ...b.libs.map((l) => l.name + (l.version ? ' ' + l.version : ''))].slice(0, 8).join(' · ')) : null)))),
          d.inline.length ? small((uiFrench ? `${d.inline.length} script(s) écrit(s) dans la page (${fmtBytes(d.inline.reduce((n, s) => n + s.length, 0))}).` : `${d.inline.length} inline script(s) in the page (${fmtBytes(d.inline.reduce((n, s) => n + s.length, 0))}).`)) : null);
      } else if (ui.view === 'libs') {
        add(body, card(trUi('Libraries found in the code', "Bibliothèques repérées dans le code"), d.libs.length, d.libs.length ? kv(d.libs.map((l) => [l.name, (l.versions.join(', ') || trUi('unknown version', "version inconnue")) + ' · ' + l.files + trUi(' file(s)', " fichier(s)")])) : notice(trUi('No library recognized.', "Aucune bibliothèque reconnue."))), small(trUi('Read from license comments and known patterns: a minified library without comments may be missed. Source maps give the exact list of npm packages.', "Lu dans les commentaires de licence et des motifs connus : une bibliothèque minifiée sans commentaire peut manquer. Les source maps donnent la liste exacte des paquets npm.")));
      } else if (ui.view === 'endpoints') {
        add(body, card(trUi('API addresses found in the code', "Adresses d'API trouvées dans le code"), d.endpoints.length, d.endpoints.length ? h('ul', { class: 'plain' }, d.endpoints.slice(0, 300).map((e) => h('li', null, e.method ? h('b', null, e.method + ' ') : null, h('span', { class: 'mono' }, e.url), h('small', { class: 'stats' }, ' · ' + e.via)))) : notice(trUi('No API address recognized.', "Aucune adresse d'API reconnue.")), d.endpoints.length ? btn(trUi('Copy list', "Copier la liste"), () => copy(ctx, d.endpoints.map((e) => (e.method ? e.method + ' ' : '') + e.url).join('\n')), { ic: 'copy' }) : null));
      } else if (ui.view === 'maps') renderMaps(body, d);
      else add(body, card(trUi('Findings', "Constats"), d.findings.length, findings(d.findings, { ctx, empty: trUi('Nothing to report.', "Rien à signaler.") })));
    },
    foot: trUi('Scripts are read again without cookies. Source maps are looked up at the declared address, or guessed (.map) for the site\'s own scripts.', "Les scripts sont relus sans cookies. Les source maps sont cherchées à l'adresse déclarée, ou devinée (.map) pour les scripts du site."),
  });

  function renderMaps(body, d) {
    if (!d.maps.length) return add(body, notice(trUi('No public source map found: that is good practice in production.', "Aucune source map publique trouvée : c'est la bonne pratique en production.")));
    for (const [i, m] of d.maps.entries()) {
      const open = ui.open === i;
      add(body, h('section', { class: 'card' },
        h('button', { class: 'ep-head', 'aria-expanded': String(open), onclick: () => ((ui.open = open ? null : i), (ui.file = null), tool.api.redraw()) }, h('b', { class: 'grow mono' }, trunc(m.script.split('/').pop(), 50)), h('span', { class: 'stats' }, m.files.length + trUi(' files · ', " fichiers · ") + m.withContent + trUi(' with code', " avec code"))),
        open ? h('div', { class: 'stack' },
          kv([['Source map', m.url + (m.guessed ? trUi(' (guessed)', " (devinée)") : '')], [trUi('Project files', "Fichiers du projet"), String(m.own.length)], [trUi('npm packages', "Paquets npm"), String(m.packages.length)]]),
          m.packages.length ? h('details', { class: 'foot' }, h('summary', null, trUi('npm packages (', "Paquets npm (") + m.packages.length + ')'), h('ul', { class: 'plain' }, m.packages.slice(0, 200).map(([p, n]) => h('li', null, h('span', { class: 'mono' }, p), h('small', { class: 'stats' }, ' · ' + n + trUi(' file(s)', " fichier(s)")))))) : null,
          h('details', { class: 'foot', open: true }, h('summary', null, trUi('Project files (', "Fichiers du projet (") + m.own.length + ')'), tree(fileTree(m.own))),
          ui.file ? h('div', { class: 'stack' }, h('b', { class: 'mono' }, ui.file.path), h('pre', { class: 'code' }, (ui.file.content || trUi('(content not included in the source map)', "(contenu non inclus dans la source map)")).slice(0, 200000))) : null,
          m.withContent ? h('div', { class: 'row wrap' },
            btn(trUi('Download project code (ZIP)', "Télécharger le code du projet (ZIP)"), () => zip(d, m, false), { kind: 'primary', ic: 'download' }),
            btn(trUi('Everything, with node_modules (ZIP)', "Tout, avec node_modules (ZIP)"), () => zip(d, m, true), { ic: 'download' })) : small(trUi('The source map only contains paths, not the code.', "La source map ne contient que les chemins, pas le code."))) : null));
    }
  }

  function tree(node, depth = 0) {
    const kids = [...node.children.values()].sort((a, b) => (a.file ? 1 : 0) - (b.file ? 1 : 0) || a.name.localeCompare(b.name));
    return h('ul', { class: 'tree' }, kids.slice(0, 400).map((c) => h('li', null, c.file ? h('button', { class: 'link-btn mono', onclick: () => ((ui.file = c.file), tool.api.redraw()) }, c.name) : h('details', { open: depth < 1 }, h('summary', { class: 'mono' }, c.name + '/'), tree(c, depth + 1)))));
  }

  function zip(d, m, all) {
    const files = (all ? m.files : m.own).filter((f) => f.content != null).map((f) => ({ name: f.path, content: f.content }));
    if (!files.length) return ctx.toast(trUi('No file with code', "Aucun fichier avec du code"), 'error');
    download(fileStem(d.host, 'sources') + '.zip', makeZip(files), 'application/zip');
    ctx.toast(files.length + trUi(' file(s) in the archive', " fichier(s) dans l'archive"));
  }

  return { unmount: tool.unmount };
}
