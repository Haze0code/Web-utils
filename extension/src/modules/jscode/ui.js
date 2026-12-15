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
    onStep(`Reading scripts ${++i} / ${Math.min(ext.length, MAX_SCRIPTS)}`);
    const first = site(s.src) === me;
    let text = '', headers = {}, error = '';
    try {
      const r = await fetch(s.src, { credentials: 'omit' });
      headers = Object.fromEntries([...r.headers.entries()].map(([k, v]) => [k.toLowerCase(), v]));
      text = (await r.text()).slice(0, MAX_BYTES);
    } catch (e) { error = 'unreadable'; }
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
          if (raw) { const m = readMap(raw); const f = mapFiles(m); b.map = { url: where.inline ? '(in the script)' : where.url, guessed: !!where.guessed, ...f }; maps.push({ script: s.src, ...b.map }); }
        } catch { /* no readable source map */ }
      }
    }
    bundles.push(b);
  }
  const libs = new Map();
  for (const b of bundles) for (const l of b.libs) { const k = l.name; const cur = libs.get(k) || { name: k, versions: new Set(), files: 0 }; if (l.version) cur.versions.add(l.version); cur.files++; libs.set(k, cur); }
  const f = [];
  const exposed = maps.filter((m) => m.withContent);
  if (exposed.length) f.push({ sev: 'warn', title: `${exposed.length} public source map(s) with the original code`, where: exposed.map((m) => ({ url: m.url, label: m.own.length + ' project file(s)' })), fix: 'Do not publish .map files in production (or restrict them to your error tracking tool).' });
  else if (maps.length) f.push({ sev: 'info', title: `${maps.length} public source map(s) (without file contents)`, where: maps.map((m) => ({ url: m.url })) });
  const groups = new Map();
  for (const s of secrets) { const k = s.sev + '|' + s.label; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(s); }
  for (const xs of groups.values()) f.push({ sev: xs[0].sev, title: xs[0].label + (xs.length > 1 ? ' (' + xs.length + ')' : ''), detail: xs[0].why || '', where: xs.map((s) => ({ url: s.source, line: s.line, code: s.snippet })) });
  const big = bundles.filter((b) => (b.decoded || b.size) > 1_000_000);
  if (big.length) f.push({ sev: 'info', title: `${big.length} JavaScript file(s) over 1 MB`, where: big.map((b) => ({ url: b.src, label: fmtBytes(b.decoded || b.size) })), fix: 'Split the code (load on demand).' });
  const total = bundles.reduce((n, b) => n + (b.decoded || b.size || 0), 0);
  return { url: tab.url, host: hostOf(tab.url), page, bundles, endpoints: [...endpoints.values()], maps, libs: [...libs.values()].map((l) => ({ ...l, versions: [...l.versions] })).sort((a, b) => b.files - a.files), findings: f.sort(sevOrder), total, skipped: Math.max(0, ext.length - MAX_SCRIPTS), inline: page.scripts.filter((s) => s.inline) };
}

export function mount(root, ctx) {
  const ui = { view: 'bundles', open: null, file: null };
  const tool = pageTool(root, ctx, {
    cls: 'jscode',
    label: 'Analyze the JavaScript code',
    collect: (tab) => analyse(tab, (msg) => { const n = root.querySelector('.notice'); if (n) n.lastChild.textContent = msg + '…'; }),
    render(body, d) {
      add(body, statsRow(stat(d.bundles.length, 'scripts'), stat(fmtBytes(d.total), 'in total'), stat(d.maps.length, 'source maps'), stat(d.endpoints.length, 'addresses')));
      if (d.skipped) add(body, small(`${d.skipped} script(s) beyond ${MAX_SCRIPTS} not analyzed.`));
      add(body, seg([['bundles', 'Scripts', d.bundles.length], ['libs', 'Libraries', d.libs.length], ['endpoints', 'Addresses', d.endpoints.length], ['maps', 'Source maps', d.maps.length], ['findings', 'Findings', d.findings.length]], ui.view, (v) => ((ui.view = v), tool.api.redraw())));
      if (ui.view === 'bundles') {
        const bundlers = [...new Set(d.bundles.flatMap((b) => b.bundlers))];
        if (bundlers.length) add(body, small('Built with: ' + bundlers.join(', ')));
        add(body, card('JavaScript files', d.bundles.length, h('div', { class: 'reqs' }, [...d.bundles].sort((a, b) => (b.decoded || b.size) - (a.decoded || a.size)).map((b) => h('div', { class: 'req' },
          h('span', { class: 'req-top' }, h('b', { class: 'mono grow' }, trunc(b.src.split('/').pop() || b.src, 60)), b.map ? h('span', { class: 'kind' }, 'source map') : null, b.firstParty ? null : h('span', { class: 'kind' }, 'third party'), h('span', { class: 'stats' }, fmtBytes(b.decoded || b.size))),
          h('span', { class: 'req-sub' }, h('span', { class: 'mono' }, trunc(b.src, 90))),
          b.libs.length || b.bundlers.length ? h('span', { class: 'req-sub' }, [...b.bundlers, ...b.libs.map((l) => l.name + (l.version ? ' ' + l.version : ''))].slice(0, 8).join(' · ')) : null)))),
          d.inline.length ? small(`${d.inline.length} inline script(s) in the page (${fmtBytes(d.inline.reduce((n, s) => n + s.length, 0))}).`) : null);
      } else if (ui.view === 'libs') {
        add(body, card('Libraries found in the code', d.libs.length, d.libs.length ? kv(d.libs.map((l) => [l.name, (l.versions.join(', ') || 'unknown version') + ' · ' + l.files + ' file(s)'])) : notice('No library recognized.')), small('Read from license comments and known patterns: a minified library without comments may be missed. Source maps give the exact list of npm packages.'));
      } else if (ui.view === 'endpoints') {
        add(body, card('API addresses found in the code', d.endpoints.length, d.endpoints.length ? h('ul', { class: 'plain' }, d.endpoints.slice(0, 300).map((e) => h('li', null, e.method ? h('b', null, e.method + ' ') : null, h('span', { class: 'mono' }, e.url), h('small', { class: 'stats' }, ' · ' + e.via)))) : notice('No API address recognized.'), d.endpoints.length ? btn('Copy list', () => copy(ctx, d.endpoints.map((e) => (e.method ? e.method + ' ' : '') + e.url).join('\n')), { ic: 'copy' }) : null));
      } else if (ui.view === 'maps') renderMaps(body, d);
      else add(body, card('Findings', d.findings.length, findings(d.findings, { ctx, empty: 'Nothing to report.' })));
    },
    foot: 'Scripts are read again without cookies. Source maps are looked up at the declared address, or guessed (.map) for the site\'s own scripts.',
  });

  function renderMaps(body, d) {
    if (!d.maps.length) return add(body, notice('No public source map found: that is good practice in production.'));
    for (const [i, m] of d.maps.entries()) {
      const open = ui.open === i;
      add(body, h('section', { class: 'card' },
        h('button', { class: 'ep-head', 'aria-expanded': String(open), onclick: () => ((ui.open = open ? null : i), (ui.file = null), tool.api.redraw()) }, h('b', { class: 'grow mono' }, trunc(m.script.split('/').pop(), 50)), h('span', { class: 'stats' }, m.files.length + ' files · ' + m.withContent + ' with code')),
        open ? h('div', { class: 'stack' },
          kv([['Source map', m.url + (m.guessed ? ' (guessed)' : '')], ['Project files', String(m.own.length)], ['npm packages', String(m.packages.length)]]),
          m.packages.length ? h('details', { class: 'foot' }, h('summary', null, 'npm packages (' + m.packages.length + ')'), h('ul', { class: 'plain' }, m.packages.slice(0, 200).map(([p, n]) => h('li', null, h('span', { class: 'mono' }, p), h('small', { class: 'stats' }, ' · ' + n + ' file(s)'))))) : null,
          h('details', { class: 'foot', open: true }, h('summary', null, 'Project files (' + m.own.length + ')'), tree(fileTree(m.own))),
          ui.file ? h('div', { class: 'stack' }, h('b', { class: 'mono' }, ui.file.path), h('pre', { class: 'code' }, (ui.file.content || '(content not included in the source map)').slice(0, 200000))) : null,
          m.withContent ? h('div', { class: 'row wrap' },
            btn('Download project code (ZIP)', () => zip(d, m, false), { kind: 'primary', ic: 'download' }),
            btn('Everything, with node_modules (ZIP)', () => zip(d, m, true), { ic: 'download' })) : small('The source map only contains paths, not the code.')) : null));
    }
  }

  function tree(node, depth = 0) {
    const kids = [...node.children.values()].sort((a, b) => (a.file ? 1 : 0) - (b.file ? 1 : 0) || a.name.localeCompare(b.name));
    return h('ul', { class: 'tree' }, kids.slice(0, 400).map((c) => h('li', null, c.file ? h('button', { class: 'link-btn mono', onclick: () => ((ui.file = c.file), tool.api.redraw()) }, c.name) : h('details', { open: depth < 1 }, h('summary', { class: 'mono' }, c.name + '/'), tree(c, depth + 1)))));
  }

  function zip(d, m, all) {
    const files = (all ? m.files : m.own).filter((f) => f.content != null).map((f) => ({ name: f.path, content: f.content }));
    if (!files.length) return ctx.toast('No file with code', 'error');
    download(fileStem(d.host, 'sources') + '.zip', makeZip(files), 'application/zip');
    ctx.toast(files.length + ' file(s) in the archive');
  }

  return { unmount: tool.unmount };
}
