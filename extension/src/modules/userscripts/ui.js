import { trUi } from '../../core/locale.js';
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
    add(el, h('div', { class: 'row' }, h('span', { class: 'stats grow' }, h0 ? here.length + trUi(' rule(s) for ', " règle(s) pour ") + h0 : ''), btn(trUi('New rule for this site', "Nouvelle règle pour ce site"), () => ((st.edit = newSite(h0)), render()), { kind: 'primary', disabled: !h0 })));
    if (st.status && !st.status.userScripts) add(el, notice(trUi('Custom JavaScript requires turning on "Allow User Scripts": chrome://extensions → Web-utils → Details. CSS works without it.', "Le JavaScript personnel exige d'activer « Autoriser les scripts utilisateur » : chrome://extensions → Web-utils → Détails. Le CSS fonctionne sans.")));
    if (st.status && st.status.sync && st.status.sync.error) add(el, notice(trUi('Scripts not registered: ', "Scripts non enregistrés : ") + st.status.sync.error, 'error'));
    if (st.edit) add(el, editor());
    add(el, card(trUi('Rules', "Règles"), st.list.length, st.list.length ? h('div', { class: 'reqs' }, st.list.map((s) => h('div', { class: 'req mock-rule' + (s.enabled === false ? ' off' : '') },
      h('span', { class: 'req-top' }, h('input', { type: 'checkbox', checked: s.enabled !== false, title: trUi('Enable', "Activer"), onchange: (e) => save(st.list.map((x) => (x.id === s.id ? { ...x, enabled: e.target.checked } : x))) }), h('b', { class: 'grow' }, s.name || s.pattern), s.css && s.css.trim() ? h('span', { class: 'kind' }, 'CSS') : null, s.js && s.js.trim() ? h('span', { class: 'kind' }, 'JS') : null, matchesHost(s.pattern, h0) ? h('span', { class: 'kind' }, trUi('this site', "ce site")) : null),
      h('span', { class: 'req-sub' }, h('span', { class: 'mono' }, s.pattern), s.css ? ' · ' + trunc(s.css.replace(/\s+/g, ' '), 60) : ''),
      h('span', { class: 'row' }, h('button', { class: 'link-btn', onclick: () => ((st.edit = { ...s }), render()) }, trUi('Edit', "Modifier")), h('button', { class: 'link-btn danger-text', onclick: () => save(st.list.filter((x) => x.id !== s.id)) }, trUi('Delete', "Supprimer")))))) : notice(trUi('No rules. Example: hide a banner, enlarge text, add a shortcut.', "Aucune règle. Exemple : masquer un bandeau, agrandir le texte, ajouter un raccourci.")),
      st.list.length ? h('div', { class: 'row' }, btn(trUi('Export', "Exporter"), () => download('web-utils_site-scripts.json', JSON.stringify(st.list, null, 2), 'application/json'), { ic: 'download' })) : null));
    add(el, small(trUi('The CSS is added every time the site\'s pages (and its subdomains) load. The JavaScript runs in the page, with its rights: only paste code you understand.', "Le CSS est ajouté à chaque chargement des pages du site (et de ses sous-domaines). Le JavaScript s'exécute dans la page, avec ses droits : n'y colle que du code que tu comprends.")));
  }

  function editor() {
    const r = st.edit;
    const css = h('textarea', { rows: 8, class: 'mono', placeholder: '.bandeau-pub { display: none !important; }', oninput: (e) => (r.css = e.target.value) }, r.css);
    const js = h('textarea', { rows: 6, class: 'mono', placeholder: trUi('// runs once the page has loaded\ndocument.title = "★ " + document.title;', "// exécuté une fois la page chargée\ndocument.title = \"★ \" + document.title;"), oninput: (e) => (r.js = e.target.value) }, r.js);
    return card(st.list.some((x) => x.id === r.id) ? trUi('Edit rule', "Modifier la règle") : trUi('New rule', "Nouvelle règle"), null,
      h('div', { class: 'opts' }, h('label', null, 'Site', h('input', { type: 'text', value: r.pattern, placeholder: trUi('example.com, *.example.com or *', "exemple.fr, *.exemple.fr ou *"), oninput: (e) => (r.pattern = e.target.value) })), h('label', null, trUi('Name', "Nom"), h('input', { type: 'text', value: r.name, placeholder: trUi('optional', "facultatif"), oninput: (e) => (r.name = e.target.value) }))),
      h('label', { class: 'wide' }, 'CSS', css),
      h('div', { class: 'row wrap' }, h('span', { class: 'stats' }, trUi('Examples:', "Exemples :")), EXAMPLES.map(([l, c]) => h('button', { class: 'chip-btn', onclick: () => { r.css = (r.css ? r.css + '\n' : '') + c; css.value = r.css; } }, l))),
      h('label', { class: 'wide' }, trUi('JavaScript (optional)', "JavaScript (facultatif)"), js),
      h('div', { class: 'row' }, btn(trUi('Save', "Enregistrer"), async () => { const err = validatePattern(r.pattern); if (err) return ctx.toast(err, 'error'); const exists = st.list.some((x) => x.id === r.id); st.edit = null; await save(exists ? st.list.map((x) => (x.id === r.id ? r : x)) : [...st.list, r]); if (matchesHost(r.pattern, host())) { await applyNow(); ctx.toast(trUi('Saved: reload the page to see every effect', "Enregistré : recharge la page pour voir tous les effets")); } }, { kind: 'primary', ic: 'check' }),
        btn(trUi('Try the CSS now', "Essayer le CSS maintenant"), async () => { try { await chrome.scripting.insertCSS({ target: { tabId: st.tab.id }, css: r.css || '' }); ctx.toast(trUi('CSS added to the page (temporary)', "CSS ajouté à la page (temporaire)")); } catch (e) { ctx.toast(e.message, 'error'); } }),
        btn(trUi('Cancel', "Annuler"), () => ((st.edit = null), render()))));
  }

  const off = ctx.onTabChange(load);
  load();
  return { unmount: off };
}
