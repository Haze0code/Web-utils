// Notes module: notes and bookmarks attached to each site, with search and Markdown export.
import { h, clear } from '../../core/dom.js';
import { getActiveTab } from '../../core/page.js';
import { download } from '../../core/export.js';
import { add, card, notice, small, btn, copy, trunc } from '../../core/ui.js';
import { NOTES_KEY, hostKey, searchNotes, toMarkdown } from './lib/notes.js';

export async function peek() {
  const all = (await chrome.storage.local.get(NOTES_KEY))[NOTES_KEY] || {};
  const tab = await getActiveTab();
  const n = all[hostKey(tab && tab.url)];
  return n && (n.text || (n.links || []).length) ? { badge: '•' } : null;
}

export function mount(root, ctx) {
  const st = { all: {}, tab: null, host: '', q: '' };
  const el = h('div', { class: 'notes stack' });
  add(root, el);
  let timer;
  const save = () => { clearTimeout(timer); timer = setTimeout(() => chrome.storage.local.set({ [NOTES_KEY]: st.all }), 400); };
  const cur = () => (st.all[st.host] ||= { text: '', links: [], updated: Date.now() });

  async function load() {
    st.all = (await chrome.storage.local.get(NOTES_KEY))[NOTES_KEY] || {};
    st.tab = await getActiveTab();
    st.host = hostKey(st.tab && st.tab.url);
    render();
  }

  const refocus = () => { const s = el.querySelector('input[type=search]'); if (s) { s.focus(); s.setSelectionRange(s.value.length, s.value.length); } };

  function render() {
    clear(el);
    if (st.host) {
      const n = st.all[st.host] || { text: '', links: [] };
      const ta = h('textarea', { rows: 8, placeholder: 'Notes on ' + st.host + ': access, contacts, ideas, things to check… (Markdown accepted)', oninput: (e) => { cur().text = e.target.value; cur().updated = Date.now(); save(); } }, n.text || '');
      add(el, card(st.host, n.updated ? 'changed on ' + new Date(n.updated).toLocaleDateString('en-GB') : null, ta,
        h('div', { class: 'row wrap' }, btn('Add this page to bookmarks', () => {
          const c = cur();
          if (c.links.some((l) => l.url === st.tab.url)) return ctx.toast('Already bookmarked');
          c.links.unshift({ url: st.tab.url, title: st.tab.title || st.tab.url, at: Date.now() });
          c.updated = Date.now(); save(); render();
        }, { kind: 'primary' }), btn('Copy as Markdown', () => copy(ctx, toMarkdown({ [st.host]: cur() }), 'Notes copied'), { ic: 'copy' })),
        n.links && n.links.length ? h('ul', { class: 'plain bookmarks' }, n.links.map((l) => h('li', null, h('a', { href: l.url, target: '_blank', rel: 'noopener noreferrer' }, trunc(l.title, 80)), h('small', { class: 'stats' }, ' · ' + new Date(l.at).toLocaleDateString('en-GB') + ' '), h('button', { class: 'link-btn', onclick: () => { cur().links = cur().links.filter((x) => x.url !== l.url); save(); render(); } }, 'remove')))) : null));
    } else add(el, notice('Open a site to attach notes to it.'));
    const others = searchNotes(st.all, st.q).filter((x) => x.host !== st.host);
    add(el, card('All sites', Object.keys(st.all).length, h('input', { type: 'search', placeholder: 'Search all notes…', value: st.q, oninput: (e) => { st.q = e.target.value; render(); refocus(); } }),
      others.length ? h('div', { class: 'reqs' }, others.slice(0, 100).map((x) => h('div', { class: 'req' }, h('span', { class: 'req-top' }, h('b', null, x.host), h('span', { class: 'stats grow-right' }, (x.note.links || []).length + ' bookmark(s)')), x.excerpt ? h('span', { class: 'req-sub' }, x.excerpt) : null))) : small(st.q ? 'No results.' : 'No other notes.'),
      Object.keys(st.all).length ? btn('Export all (Markdown)', () => download('web-utils_notes.md', toMarkdown(st.all), 'text/markdown'), { ic: 'download' }) : null));
  }

  const off = ctx.onTabChange(load);
  load();
  return { unmount() { off(); clearTimeout(timer); chrome.storage.local.set({ [NOTES_KEY]: st.all }); } };
}
