// Cookies module: list, audit, editing, import and export of the open site's cookies (chrome.cookies API).
import { h, clear, icon } from '../../core/dom.js';
import { getActiveTab, hostOf } from '../../core/page.js';
import { download, fileStem } from '../../core/export.js';
import { idleCard } from '../../core/idle.js';
import { add, card, stat, statsRow, notice, kv, small, btn, seg, copy, trunc, runInPage } from '../../core/ui.js';
import { decodeJwt } from '../toolbox/lib/jwt.js';
import { CATEGORY_LABELS, SAMESITE_LABELS, auditCookie, classify, cookieSize, isJwt, isSession, isThirdParty, parseImport, siteOf, summarize, toCurl, toHeader, toJson, toNetscape, toSetDetails } from './lib/cookies.js';

const keyOf = (c) => [c.name, c.domain, c.path, c.storeId || '', c.partitionKey ? JSON.stringify(c.partitionKey) : ''].join('|');

export async function peek(ctx) {
  if (!(await ctx.auto())) return null;
  const tab = await getActiveTab();
  if (!tab || !/^https?:/.test(tab.url || '')) return null;
  const list = await chrome.cookies.getAll({ url: tab.url });
  return { badge: list.length };
}

export function mount(root, ctx) {
  const st = { idle: false, tab: null, scope: 'page', view: 'list', cookies: [], filter: '', cat: '', open: new Set(), reveal: new Set(), edit: null, confirmAll: false, error: '' };
  const headEl = h('div', { class: 'stack' });
  const bodyEl = h('div', { class: 'stack' });
  add(root, h('div', { class: 'cookies stack' }, headEl, bodyEl, small('Values stay in your browser. Editing or deleting a cookie may log you out of the site.')));

  async function load() {
    st.idle = false;
    st.error = '';
    const tab = (st.tab = await getActiveTab());
    if (!tab || !/^https?:/.test(tab.url || '')) {
      st.cookies = [];
      st.error = 'Open a website (http or https) to see its cookies.';
      return render();
    }
    try {
      const host = new URL(tab.url).hostname;
      let list;
      if (st.scope === 'page') list = await chrome.cookies.getAll({ url: tab.url });
      else if (st.scope === 'site') list = await chrome.cookies.getAll({ domain: siteOf(host) });
      else {
        // Third parties: domains of the resources loaded by the page.
        const hosts = await runInPage(tab.id, () => [...new Set(performance.getEntriesByType('resource').map((e) => { try { return new URL(e.name).hostname; } catch { return ''; } }).filter(Boolean))]).catch(() => []);
        const sites = [...new Set(hosts.map(siteOf))].filter((s) => s && s !== siteOf(host));
        const all = await Promise.all(sites.map((s) => chrome.cookies.getAll({ domain: s })));
        list = all.flat();
      }
      // Partitioned cookies (CHIPS) of this site, if the browser exposes them.
      if (st.scope !== 'third') {
        try {
          const part = await chrome.cookies.getAll({ url: tab.url, partitionKey: { topLevelSite: new URL(tab.url).origin } });
          for (const c of part) if (c.partitionKey && !list.some((x) => keyOf(x) === keyOf(c))) list.push(c);
        } catch { /* browser without support */ }
      }
      st.cookies = list.sort((a, b) => a.domain.localeCompare(b.domain) || a.name.localeCompare(b.name));
    } catch (e) {
      st.error = 'Could not read: ' + ((e && e.message) || e);
    }
    render();
  }

  const pageHost = () => (st.tab ? new URL(st.tab.url).hostname : '');
  const opts = () => ({ pageHttps: st.tab ? st.tab.url.startsWith('https:') : true });

  function render() {
    clear(headEl);
    clear(bodyEl);
    if (st.idle) return add(headEl, idleCard('Read cookies', load));
    add(headEl, h('div', { class: 'row' }, h('span', { class: 'stats grow' }, st.tab ? hostOf(st.tab.url) : ''), btn('Refresh', load, { ic: 'refresh' })));
    add(headEl, seg([['page', 'This page'], ['site', 'Whole site'], ['third', 'Third party']], st.scope, (v) => ((st.scope = v), load())));
    if (st.error) return add(headEl, notice(st.error, 'error'));
    const s = summarize(st.cookies, pageHost(), opts());
    add(headEl, statsRow(stat(s.total, 'cookies'), stat(s.issues, 'to review'), stat(s.httpOnly, 'HttpOnly'), stat(s.third, 'third party')));
    add(headEl, seg([['list', 'List'], ['audit', 'Audit'], ['tools', 'Add / export']], st.view, (v) => ((st.view = v), render())));
    if (st.view === 'list') renderList();
    else if (st.view === 'audit') renderAudit(s);
    else renderTools();
  }

  // ---------- List ----------
  function renderList() {
    const cats = [...new Set(st.cookies.map((c) => classify(c.name).category))];
    const search = h('input', { type: 'search', placeholder: 'Filter by name, domain or value…', value: st.filter, oninput: (e) => ((st.filter = e.target.value.toLowerCase()), drawRows()) });
    const sel = h('select', { onchange: (e) => ((st.cat = e.target.value), drawRows()) }, h('option', { value: '' }, 'All categories'), cats.map((c) => h('option', { value: c, selected: st.cat === c }, CATEGORY_LABELS[c])));
    const rows = h('div', { class: 'reqs' });
    add(bodyEl, h('div', { class: 'row filters' }, search, sel), st.edit ? editor() : null, card('Cookies', null, rows));
    function drawRows() {
      clear(rows);
      const f = st.filter;
      const list = st.cookies.filter((c) => (!f || (c.name + ' ' + c.domain + ' ' + c.value).toLowerCase().includes(f)) && (!st.cat || classify(c.name).category === st.cat));
      if (!list.length) return add(rows, notice(st.cookies.length ? 'No cookie matches the filter.' : 'No cookies for this selection.'));
      for (const c of list) add(rows, row(c));
    }
    drawRows();
  }

  function row(c) {
    const k = keyOf(c);
    const open = st.open.has(k);
    const cl = classify(c.name);
    const issues = auditCookie(c, opts());
    const bad = issues.some((i) => i.sev === 'danger');
    const head = h('button', { class: 'req', 'aria-expanded': String(open), onclick: () => (open ? st.open.delete(k) : st.open.add(k), render()) },
      h('span', { class: 'req-top' }, h('b', { class: 'mono' }, c.name), h('span', { class: 'kind' }, CATEGORY_LABELS[cl.category]), bad ? h('span', { class: 'kind danger' }, 'risk') : null, h('span', { class: 'status grow-right' }, c.httpOnly ? 'HttpOnly' : 'JS')),
      h('span', { class: 'req-sub' }, h('span', null, c.domain + c.path + ' · ' + (isSession(c) ? 'session' : 'expires on ' + new Date(c.expirationDate * 1000).toLocaleDateString('en-GB')))));
    if (!open) return h('div', { class: 'tech-row' }, head);
    const shown = st.reveal.has(k);
    const jwt = isJwt(c.value) ? decodeJwt(c.value) : null;
    return h('div', { class: 'tech-row' }, head, h('div', { class: 'tech-detail stack' },
      kv([
        ['Value', h('span', { class: 'mono' }, shown ? c.value || '(empty)' : '•'.repeat(Math.min(24, (c.value || '').length || 1)))],
        ['Domain', c.domain + (c.hostOnly ? ' (exact host)' : ' (and subdomains)')],
        ['Path', c.path],
        ['Expires', isSession(c) ? 'End of session' : new Date(c.expirationDate * 1000).toLocaleString('en-GB')],
        ['Secure', c.secure ? 'Yes' : 'No'],
        ['HttpOnly', c.httpOnly ? 'Yes' : 'No'],
        ['SameSite', SAMESITE_LABELS[c.sameSite] || c.sameSite],
        c.partitionKey ? ['Partitioned', c.partitionKey.topLevelSite || 'yes'] : null,
        ['Size', cookieSize(c) + ' octets'],
        cl.vendor ? ['Service', cl.vendor] : null,
        isThirdParty(c, pageHost()) ? ['Origin', 'Third-party cookie'] : null,
      ]),
      jwt && shown ? h('pre', { class: 'code' }, JSON.stringify(jwt.payload, null, 2)) : null,
      issues.length ? h('ul', { class: 'plain' }, issues.map((i) => h('li', { class: i.sev === 'danger' ? 'danger-text' : '' }, i.text))) : null,
      h('div', { class: 'row wrap' },
        btn(shown ? 'Hide' : 'Show value', () => (shown ? st.reveal.delete(k) : st.reveal.add(k), render())),
        btn('Copy value', () => copy(ctx, c.value, 'Value copied'), { ic: 'copy' }),
        btn('Edit', () => ((st.edit = { ...c, _orig: c }), render())),
        btn('Delete', () => remove(c), { kind: 'danger', ic: 'trash' }),
      ),
    ));
  }

  async function remove(c) {
    try {
      const d = { url: toSetDetails(c).url, name: c.name };
      if (c.storeId) d.storeId = c.storeId;
      if (c.partitionKey) d.partitionKey = c.partitionKey;
      await chrome.cookies.remove(d);
      ctx.toast('Cookie deleted');
    } catch (e) {
      ctx.toast('Could not delete: ' + e.message, 'error');
    }
    load();
  }

  // ---------- Editing / adding ----------
  function editor() {
    const e = st.edit;
    const f = (label, el) => h('label', null, label, el);
    const inp = (k, type = 'text') => h('input', { type, value: e[k] ?? '', oninput: (ev) => (e[k] = ev.target.value) });
    const chk = (k, label) => h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: !!e[k], onchange: (ev) => (e[k] = ev.target.checked) }), label);
    const exp = h('input', { type: 'datetime-local', value: isSession(e) ? '' : new Date(e.expirationDate * 1000 - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16), oninput: (ev) => {
      const v = ev.target.value;
      if (v) (e.expirationDate = new Date(v).getTime() / 1000), (e.session = false);
      else (e.expirationDate = undefined), (e.session = true);
    } });
    const value = h('textarea', { rows: 3, oninput: (ev) => (e.value = ev.target.value) }, e.value || '');
    return card(e._orig ? 'Edit cookie' : 'New cookie', null,
      h('div', { class: 'opts' }, f('Name', inp('name')), f('Domain', inp('domain')), f('Path', inp('path')), f('Expiry (empty = session)', exp),
        f('SameSite', h('select', { onchange: (ev) => (e.sameSite = ev.target.value) }, Object.entries(SAMESITE_LABELS).map(([v, l]) => h('option', { value: v, selected: (e.sameSite || 'unspecified') === v }, l))))),
      h('label', { class: 'wide' }, 'Value', value),
      h('div', { class: 'row wrap' }, chk('secure', 'Secure'), chk('httpOnly', 'HttpOnly'), chk('hostOnly', 'Exact host (no subdomains)')),
      h('div', { class: 'row' }, btn('Save', save, { kind: 'primary', ic: 'check' }), btn('Cancel', () => ((st.edit = null), render()))),
    );
  }

  async function save() {
    const e = st.edit;
    if (!e.name || !e.domain) return ctx.toast('Name and domain required', 'error');
    try {
      const o = e._orig;
      if (o && (o.name !== e.name || o.domain !== e.domain || o.path !== e.path)) await chrome.cookies.remove({ url: toSetDetails(o).url, name: o.name, ...(o.storeId ? { storeId: o.storeId } : {}) });
      const res = await chrome.cookies.set(toSetDetails(e));
      if (!res) throw new Error('refused by the browser (check Secure, SameSite and the domain)');
      ctx.toast('Cookie saved');
      st.edit = null;
    } catch (err) {
      return ctx.toast('Recording failed: ' + err.message, 'error');
    }
    load();
  }

  // ---------- Audit ----------
  function renderAudit(s) {
    const rows = st.cookies.map((c) => ({ c, issues: auditCookie(c, opts()) })).filter((x) => x.issues.length);
    add(bodyEl, card('By category', null, kv(Object.entries(s.byCat).sort((a, b) => b[1] - a[1]).map(([k, v]) => [CATEGORY_LABELS[k], String(v)]))));
    const trackers = (s.byCat.ads || 0) + (s.byCat.analytics || 0);
    if (trackers) add(bodyEl, notice(`${trackers} analytics or advertising cookie(s). In the EU, they generally require prior consent, with some exemptions for analytics.`));
    add(bodyEl, card('Attributes to review', rows.length, rows.length ? h('div', { class: 'stack' }, rows.map(({ c, issues }) => h('div', { class: 'audit-item' }, h('b', { class: 'mono' }, c.name + ' '), h('span', { class: 'stats' }, c.domain), h('ul', { class: 'plain' }, issues.map((i) => h('li', { class: i.sev === 'danger' ? 'danger-text' : '' }, i.text)))))) : notice('Nothing to report on attributes.')));
    add(bodyEl, small('Total size sent: ' + s.bytes + ' bytes. HttpOnly cookies are read by the extension, not by the page.'));
  }

  // ---------- Adding, import, export ----------
  function renderTools() {
    const list = st.cookies;
    const stem = () => fileStem(st.tab ? hostOf(st.tab.url) : 'site', 'cookies');
    const imp = h('textarea', { rows: 5, placeholder: 'Paste JSON (Web-utils, EditThisCookie, Cookie-Editor) or a cookies.txt file…' });
    const file = h('input', { type: 'file', accept: '.json,.txt', onchange: async (e) => (imp.value = await e.target.files[0].text()) });
    add(bodyEl,
      card('Add', null, h('div', { class: 'row' }, btn('New cookie', () => { st.edit = { name: '', value: '', domain: st.tab ? new URL(st.tab.url).hostname : '', path: '/', secure: true, httpOnly: false, sameSite: 'lax', hostOnly: true, session: true }; st.view = 'list'; render(); }, { kind: 'primary' }))),
      card('Export', list.length + ' cookies',
        h('div', { class: 'row wrap' },
          btn('JSON', () => download(stem() + '.json', toJson(list), 'application/json'), { ic: 'download' }),
          btn('cookies.txt', () => download(stem() + '.txt', toNetscape(list), 'text/plain'), { ic: 'download' }),
          btn('Cookie header', () => copy(ctx, toHeader(list), 'Header copied'), { ic: 'copy' }),
          btn('curl', () => copy(ctx, toCurl(st.tab.url, list), 'Command copied'), { ic: 'copy' })),
        small('Exports contain the real values (session tokens included): do not share them.')),
      card('Import', null, imp, h('div', { class: 'row' }, file, btn('Import', () => doImport(imp.value), { kind: 'primary' }))),
      card('Delete all', null, h('p', null, 'Deletes the ' + list.length + ' cookies shown (selection " ' + ({ page: 'This page', site: 'Whole site', third: 'Third party' })[st.scope] + '").'),
        btn(st.confirmAll ? 'Confirm deletion' : 'Delete all', deleteAll, { kind: 'danger' + (st.confirmAll ? ' solid' : ''), ic: 'trash', disabled: !list.length })),
    );
  }

  async function doImport(text) {
    let list;
    try { list = parseImport(text); } catch (e) { return ctx.toast('Unreadable format: ' + e.message, 'error'); }
    if (!list.length) return ctx.toast('No cookies found', 'error');
    let ok = 0;
    for (const c of list) { try { if (await chrome.cookies.set(toSetDetails(c))) ok++; } catch { /* cookie refused */ } }
    ctx.toast(`${ok} / ${list.length} cookies imported`, ok ? 'info' : 'error');
    load();
  }

  async function deleteAll() {
    if (!st.confirmAll) { st.confirmAll = true; setTimeout(() => ((st.confirmAll = false), st.view === 'tools' && render()), 4000); return render(); }
    st.confirmAll = false;
    let n = 0;
    for (const c of st.cookies) { try { await chrome.cookies.remove({ url: toSetDetails(c).url, name: c.name, ...(c.storeId ? { storeId: c.storeId } : {}), ...(c.partitionKey ? { partitionKey: c.partitionKey } : {}) }); n++; } catch { /* already deleted */ } }
    ctx.toast(n + ' cookies deleted');
    load();
  }

  // Live update when the site changes its cookies.
  let timer;
  const onChange = () => { if (!st.idle && !st.edit) { clearTimeout(timer); timer = setTimeout(load, 600); } };
  if (chrome.cookies && chrome.cookies.onChanged) chrome.cookies.onChanged.addListener(onChange);
  const start = async () => { if (await ctx.auto()) return load(); st.idle = true; render(); };
  const off = ctx.onTabChange(start);
  start();
  return { unmount() { off(); clearTimeout(timer); if (chrome.cookies && chrome.cookies.onChanged) chrome.cookies.onChanged.removeListener(onChange); } };
}
