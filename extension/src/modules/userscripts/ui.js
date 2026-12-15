// Site scripts module: personal CSS and JavaScript applied automatically to a site.
import { h, clear } from '../../core/dom.js';
import { getActiveTab, hostOf } from '../../core/page.js';
import { bgCommand } from '../../core/bg.js';
import { download } from '../../core/export.js';
import { add, card, notice, small, btn, trunc } from '../../core/ui.js';
import { EXAMPLES, KEY, matchesHost, newSite, validatePattern } from './lib/sites.js';

export async function peek() {
  const list = (await chrome.storage.local.get(KEY))[KEY] || [];
  const tab = await getActiveTab();
  let host = '';
  try { host = new URL(tab.url).hostname; } catch { return null; }
  const n = list.filter((s) => s.enabled !== false && matchesHost(s.pattern, host)).length;
  return n ? { badge: n } : null;
}

export function mount(root, ctx) {
  const st = { list: [], tab: null, edit: null, status: null };
  const el = h('div', { class: 'userscripts stack' });
  add(root, el);
  const host = () => { try { return new URL(st.tab.url).hostname.replace(/^www\./, ''); } catch { return ''; } };

  async function load() {
    st.tab = await getActiveTab();
    st.list = (await chrome.storage.local.get(KEY))[KEY] || [];
    try { st.status = await bgCommand('sites:status'); } catch { st.status = null; }
    render();
  }
  const save = async (list) => { st.list = list; await chrome.storage.local.set({ [KEY]: list }); try { st.status = await bgCommand('sites:status'); } catch { /* service missing */ } render(); };
  const applyNow = async () => { try { await bgCommand('sites:applyNow', { tabId: st.tab.id, url: st.tab.url }); } catch { /* service missing */ } };

  function render() {
    clear(el);
    const h0 = host();
    const here = st.list.filter((s) => matchesHost(s.pattern, h0));
    add(el, h('div', { class: 'row' }, h('span', { class: 'stats grow' }, h0 ? here.length + ' rule(s) for ' + h0 : ''), btn('New rule for this site', () => ((st.edit = newSite(h0)), render()), { kind: 'primary', disabled: !h0 })));
    if (st.status && !st.status.userScripts) add(el, notice('Custom JavaScript requires turning on "Allow User Scripts": chrome://extensions → Web-utils → Details. CSS works without it.'));
    if (st.status && st.status.sync && st.status.sync.error) add(el, notice('Scripts not registered: ' + st.status.sync.error, 'error'));
    if (st.edit) add(el, editor());
    add(el, card('Rules', st.list.length, st.list.length ? h('div', { class: 'reqs' }, st.list.map((s) => h('div', { class: 'req mock-rule' + (s.enabled === false ? ' off' : '') },
      h('span', { class: 'req-top' }, h('input', { type: 'checkbox', checked: s.enabled !== false, title: 'Enable', onchange: (e) => save(st.list.map((x) => (x.id === s.id ? { ...x, enabled: e.target.checked } : x))) }), h('b', { class: 'grow' }, s.name || s.pattern), s.css && s.css.trim() ? h('span', { class: 'kind' }, 'CSS') : null, s.js && s.js.trim() ? h('span', { class: 'kind' }, 'JS') : null, matchesHost(s.pattern, h0) ? h('span', { class: 'kind' }, 'this site') : null),
      h('span', { class: 'req-sub' }, h('span', { class: 'mono' }, s.pattern), s.css ? ' · ' + trunc(s.css.replace(/\s+/g, ' '), 60) : ''),
      h('span', { class: 'row' }, h('button', { class: 'link-btn', onclick: () => ((st.edit = { ...s }), render()) }, 'Edit'), h('button', { class: 'link-btn danger-text', onclick: () => save(st.list.filter((x) => x.id !== s.id)) }, 'Delete'))))) : notice('No rules. Example: hide a banner, enlarge text, add a shortcut.'),
      st.list.length ? h('div', { class: 'row' }, btn('Export', () => download('web-utils_site-scripts.json', JSON.stringify(st.list, null, 2), 'application/json'), { ic: 'download' })) : null));
    add(el, small('The CSS is added every time the site\'s pages (and its subdomains) load. The JavaScript runs in the page, with its rights: only paste code you understand.'));
  }

  function editor() {
    const r = st.edit;
    const css = h('textarea', { rows: 8, class: 'mono', placeholder: '.bandeau-pub { display: none !important; }', oninput: (e) => (r.css = e.target.value) }, r.css);
    const js = h('textarea', { rows: 6, class: 'mono', placeholder: '// runs once the page has loaded\ndocument.title = "★ " + document.title;', oninput: (e) => (r.js = e.target.value) }, r.js);
    return card(st.list.some((x) => x.id === r.id) ? 'Edit rule' : 'New rule', null,
      h('div', { class: 'opts' }, h('label', null, 'Site', h('input', { type: 'text', value: r.pattern, placeholder: 'example.com, *.example.com or *', oninput: (e) => (r.pattern = e.target.value) })), h('label', null, 'Name', h('input', { type: 'text', value: r.name, placeholder: 'optional', oninput: (e) => (r.name = e.target.value) }))),
      h('label', { class: 'wide' }, 'CSS', css),
      h('div', { class: 'row wrap' }, h('span', { class: 'stats' }, 'Examples:'), EXAMPLES.map(([l, c]) => h('button', { class: 'chip-btn', onclick: () => { r.css = (r.css ? r.css + '\n' : '') + c; css.value = r.css; } }, l))),
      h('label', { class: 'wide' }, 'JavaScript (optional)', js),
      h('div', { class: 'row' }, btn('Save', async () => { const err = validatePattern(r.pattern); if (err) return ctx.toast(err, 'error'); const exists = st.list.some((x) => x.id === r.id); st.edit = null; await save(exists ? st.list.map((x) => (x.id === r.id ? r : x)) : [...st.list, r]); if (matchesHost(r.pattern, host())) { await applyNow(); ctx.toast('Saved: reload the page to see every effect'); } }, { kind: 'primary', ic: 'check' }),
        btn('Try the CSS now', async () => { try { await chrome.scripting.insertCSS({ target: { tabId: st.tab.id }, css: r.css || '' }); ctx.toast('CSS added to the page (temporary)'); } catch (e) { ctx.toast(e.message, 'error'); } }),
        btn('Cancel', () => ((st.edit = null), render()))));
  }

  const off = ctx.onTabChange(load);
  load();
  return { unmount: off };
}
