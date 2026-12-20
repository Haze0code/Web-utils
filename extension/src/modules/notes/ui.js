import { dataLock } from '../../core/data-lock.js';
import { combineNote } from './lib/merge.js';
import { trUi } from '../../core/locale.js';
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
  let generation = 0, base = {}, lastWrite = Promise.resolve(), closed = false;
  const save = () => {
    const host = st.host;
    const previous = base;
    const edit = base = structuredClone(cur());
    const version = ++generation;
    lastWrite = dataLock(async () => {
      const all = (await chrome.storage.local.get(NOTES_KEY))[NOTES_KEY] || {};
      const result = combineNote(Object.hasOwn(all, host) ? all[host] : {}, edit, previous);
      await chrome.storage.local.set({ [NOTES_KEY]: { ...all, [host]: result } });
      if (!closed && generation === version) {
        const previousVersions = st.all[host].versions || [];
        st.all[host] = result;
        base = structuredClone(result);
        if (result.versions?.length && result.versions.some(v => !previousVersions.includes(v))) {
          const area = el.querySelector('textarea');
          const caret = area?.selectionStart;
          render();
          if (caret != null) {
            const next = el.querySelector('textarea');
            next.focus();
            next.setSelectionRange(caret, caret);
          }
        }
      }
    }).catch(() => ctx.toast(trUi('Note not saved. Copy the text before leaving.', "Note non enregistrée. Copie le texte avant de quitter."), 'error'));
  };
  const cur = () => st.all[st.host];

  async function load() {
    const version = ++generation;
    await lastWrite;
    const [data, tab] = await Promise.all([chrome.storage.local.get(NOTES_KEY), getActiveTab()]);
    if (closed || generation !== version) return;
    st.tab = tab;
    st.host = hostKey(tab?.url);
    st.all = Object.assign(Object.create(null), data[NOTES_KEY]);
    if (st.host) base = structuredClone(st.all[st.host] ||= { text: '', links: [] });
    render();
  }

  const refocus = () => { const s = el.querySelector('input[type=search]'); if (s) { s.focus(); s.setSelectionRange(s.value.length, s.value.length); } };

  function render() {
    clear(el);
    if (st.host) {
      const n = st.all[st.host] || { text: '', links: [] };
      const ta = h('textarea', { rows: 8, 'aria-label': trUi('Site note', 'Note du site'), placeholder: trUi('Notes on ', "Notes sur ") + st.host + trUi(': access, contacts, ideas, things to check… (Markdown accepted)', " : accès, contacts, idées, choses à vérifier… (Markdown accepté)"), oninput: (e) => { cur().text = e.target.value; cur().updated = Date.now(); save(); } }, n.text || '');
      add(el, card(st.host, n.updated ? trUi('changed on ', "modifié le ") + new Date(n.updated).toLocaleDateString(trUi('en-GB', "fr-FR")) : null,
        h('label', { class: 'field' }, trUi('Site note', 'Note du site'), ta),
        n.versions?.length ? h('details', { class: 'foot' },
          h('summary', null, trUi('Other saved versions', 'Autres versions conservées') + ' (' + n.versions.length + ')'),
          n.versions.map((value) => h('div', { class: 'stack tight' },
            h('pre', { class: 'mono', style: 'white-space:pre-wrap;overflow-wrap:anywhere' }, value),
            btn(trUi('Copy version', 'Copier cette version'), () => copy(ctx, value, trUi('Copied', 'Copié'))),
            btn(trUi('Restore this version', 'Restaurer cette version'), () => {
              const note = cur();
              note.versions = [...note.versions.filter((v) => v !== value), note.text].filter(Boolean);
              note.text = value;
              save(); render();
            })))) : null,
        h('div', { class: 'row wrap' }, btn(trUi('Add this page to bookmarks', "Ajouter cette page aux repères"), () => {
          const c = cur();
          if (c.links.some((l) => l.url === st.tab.url)) return ctx.toast(trUi('Already bookmarked', "Déjà dans les repères"));
          c.links.unshift({ url: st.tab.url, title: st.tab.title || st.tab.url, at: Date.now() });
          c.updated = Date.now(); save(); render();
        }, { kind: 'primary' }), btn(trUi('Copy as Markdown', "Copier en Markdown"), () => copy(ctx, toMarkdown({ [st.host]: cur() }), trUi('Notes copied', "Notes copiées")), { ic: 'copy' })),
        n.links && n.links.length ? h('ul', { class: 'plain bookmarks' }, n.links.map((l) => h('li', null, h('a', { href: l.url, target: '_blank', rel: 'noopener noreferrer' }, trunc(l.title, 80)), h('small', { class: 'stats' }, ' · ' + new Date(l.at).toLocaleDateString(trUi('en-GB', "fr-FR")) + ' '), h('button', { class: 'link-btn', onclick: () => { cur().links = cur().links.filter((x) => x.url !== l.url); save(); render(); } }, trUi('remove', "retirer"))))) : null));
    } else add(el, notice(trUi('Open a site to attach notes to it.', "Ouvre un site pour y attacher des notes.")));
    const others = searchNotes(st.all, st.q).filter((x) => x.host !== st.host);
    add(el, card(trUi('All sites', "Tous les sites"), Object.values(st.all).filter((n) => n.text || n.links?.length || n.versions?.length).length,
      h('label', { class: 'field' }, trUi('Search notes', 'Rechercher dans les notes'), h('input', { type: 'search', placeholder: trUi('Search all notes…', "Chercher dans toutes les notes…"), value: st.q, oninput: (e) => { st.q = e.target.value; render(); refocus(); } })),
      others.length ? h('div', { class: 'reqs' }, others.slice(0, 100).map((x) => h('div', { class: 'req' }, h('span', { class: 'req-top' }, h('b', null, x.host), h('span', { class: 'stats grow-right' }, (x.note.links || []).length + trUi(' bookmark(s)', " repère(s)"))), x.excerpt ? h('span', { class: 'req-sub' }, x.excerpt) : null))) : small(st.q ? trUi('No results.', "Aucun résultat.") : trUi('No other notes.', "Pas d'autres notes.")),
      Object.keys(st.all).length ? btn(trUi('Export all (Markdown)', "Tout exporter (Markdown)"), () => download('web-utils_notes.md', toMarkdown(st.all), 'text/markdown'), { ic: 'download' }) : null));
  }

  const off = ctx.onTabChange(load);
  load();
  return { unmount() { closed = true; off(); } };
}
