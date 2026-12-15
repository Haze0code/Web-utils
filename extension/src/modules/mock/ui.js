// Module Mock : règles qui simulent, bloquent, ralentissent ou modifient les requêtes de l'onglet.
import { h, clear } from '../../core/dom.js';
import { getActiveTab, hostOf } from '../../core/page.js';
import { download } from '../../core/export.js';
import { add, card, notice, small, btn, trunc } from '../../core/ui.js';
import { ACTIONS, ERRORS, MATCHES, TYPES, newRule, validateRule } from './lib/rules.js';
import { bgCommand } from '../../core/bg.js';

// État renvoyé par le service d'arrière-plan, complété si un champ manque.
const norm = (s) => ({ rules: Array.isArray(s && s.rules) ? s.rules : [], tabs: Array.isArray(s && s.tabs) ? s.tabs : [], hits: (s && s.hits) || {}, log: Array.isArray(s && s.log) ? s.log : [] });
const cmd = async (type, payload = {}) => norm(await bgCommand(type, payload));
const PENDING = 'mock:pendingRule';

export async function peek() {
  try { const s = await cmd('mock:state'); const tab = await getActiveTab(); return tab && s.tabs.includes(tab.id) ? { badge: 'actif' } : null; } catch { return null; }
}

export function mount(root, ctx) {
  const st = { state: { rules: [], tabs: [], hits: {}, log: [] }, tab: null, edit: null, err: '' };
  const el = h('div', { class: 'mock stack' });
  add(root, el);

  async function load() {
    st.tab = await getActiveTab();
    st.err = '';
    try { st.state = await cmd('mock:state'); } catch (e) { st.err = e.message; }
    const p = (await chrome.storage.local.get(PENDING))[PENDING];
    if (p) { await chrome.storage.local.remove(PENDING); st.edit = p; }
    render();
  }
  const saveRules = async (rules) => {
    try { st.state = await cmd('mock:setRules', { rules }); st.err = ''; } catch (e) { st.err = e.message; ctx.toast(e.message, 'error'); }
    render();
  };
  const active = () => st.tab && st.state.tabs.includes(st.tab.id);

  function render() {
    clear(el);
    const on = active();
    add(el, card('Interception', on ? 'active' : 'coupée',
      h('p', null, on ? `Les règles s'appliquent aux requêtes de ${hostOf(st.tab.url) || 'cet onglet'}.` : 'Active l\'interception sur l\'onglet ouvert pour appliquer les règles.'),
      h('div', { class: 'row' }, on ? btn('Arrêter l\'interception', toggle, { kind: 'danger', ic: 'stop' }) : btn('Activer sur cet onglet', toggle, { kind: 'primary', ic: 'play', disabled: !st.tab || !/^https?:/.test(st.tab.url || '') })),
      small('Utilise le débogueur de Chrome (bannière « débogage » affichée). Recharge la page pour que les règles s\'appliquent dès le chargement.')));
    if (st.err) add(el, notice(st.err, 'error'));
    if (st.edit) add(el, editor());
    const rules = st.state.rules;
    add(el, card('Règles', rules.length, h('div', { class: 'row wrap' }, btn('Nouvelle règle', () => ((st.edit = newRule()), render()), { kind: 'primary' }), btn('Exporter', () => download('web-utils_mock_regles.json', JSON.stringify(rules, null, 2), 'application/json'), { ic: 'download', disabled: !rules.length }), importBtn()),
      rules.length ? h('div', { class: 'reqs' }, rules.map((r, i) => h('div', { class: 'req mock-rule' + (r.enabled === false ? ' off' : '') },
        h('span', { class: 'req-top' }, h('input', { type: 'checkbox', checked: r.enabled !== false, title: 'Activer la règle', onchange: (e) => saveRules(rules.map((x) => (x.id === r.id ? { ...x, enabled: e.target.checked } : x))) }),
          h('b', { class: 'grow' }, r.name || trunc(r.pattern, 60)), h('span', { class: 'kind' }, ACTIONS.find(([a]) => a === r.action)[1]), +r.delay ? h('span', { class: 'kind' }, '+' + r.delay + ' ms') : null, h('span', { class: 'stats' }, (st.state.hits[r.id] || 0) + ' ×')),
        h('span', { class: 'req-sub' }, h('span', { class: 'mono' }, (r.method || 'tout') + ' · ' + trunc(r.pattern, 90))),
        h('span', { class: 'row' }, h('button', { class: 'link-btn', onclick: () => ((st.edit = { ...r }), render()) }, 'Modifier'), i > 0 ? h('button', { class: 'link-btn', onclick: () => { const a = [...rules]; [a[i - 1], a[i]] = [a[i], a[i - 1]]; saveRules(a); } }, 'Monter') : null, h('button', { class: 'link-btn danger-text', onclick: () => saveRules(rules.filter((x) => x.id !== r.id)) }, 'Supprimer'))))) : notice('Aucune règle. La première règle qui correspond à une requête s\'applique.')));
    add(el, card('Journal', st.state.log.length, st.state.log.length ? h('ul', { class: 'plain' }, st.state.log.slice(0, 60).map((l) => h('li', null, h('span', { class: 'stats' }, new Date(l.at).toLocaleTimeString('fr-FR') + ' '), h('b', null, l.method + ' '), h('span', { class: 'mono' }, trunc(l.url, 80)), ' → ' + (ACTIONS.find(([a]) => a === l.action) || [0, l.action])[1]))) : small('Les requêtes interceptées s\'afficheront ici.'),
      st.state.log.length ? h('button', { class: 'link-btn', onclick: async () => { try { st.state = await cmd('mock:clearLog'); } catch (e) { ctx.toast(e.message, 'error'); } render(); } }, 'Vider le journal') : null));
    add(el, small('Astuce : dans Trafic, « Simuler dans Mock » crée une règle à partir d\'une requête capturée, avec sa vraie réponse.'));
  }

  function importBtn() {
    const input = h('input', { type: 'file', accept: '.json', hidden: true, onchange: async (e) => { try { const list = JSON.parse(await e.target.files[0].text()); if (!Array.isArray(list)) throw new Error('liste attendue'); await saveRules([...st.state.rules, ...list.map((r) => ({ ...newRule(), ...r, id: newRule().id }))]); ctx.toast(list.length + ' règle(s) importée(s)'); } catch (err) { ctx.toast('Import impossible : ' + err.message, 'error'); } } });
    return h('span', null, input, btn('Importer', () => input.click()));
  }

  async function toggle() {
    try {
      st.state = await cmd(active() ? 'mock:disable' : 'mock:enable', { tabId: st.tab.id });
      ctx.toast(active() ? 'Interception active : recharge la page si besoin' : 'Interception arrêtée');
    } catch (e) {
      ctx.toast(/another debugger|already attached/i.test(e.message) ? 'Un autre débogueur est attaché (DevTools ouvert ?)' : e.message, 'error');
    }
    render();
  }

  function editor() {
    const r = st.edit;
    const field = (label, node, wide) => h('label', { class: wide ? 'wide' : null }, label, node);
    const inp = (k, type = 'text', ph = '') => h('input', { type, value: r[k] ?? '', placeholder: ph, oninput: (e) => (r[k] = type === 'number' ? +e.target.value : e.target.value) });
    const sel = (k, opts, redraw) => h('select', { onchange: (e) => { r[k] = e.target.value; if (redraw) render(); } }, opts.map(([v, l]) => h('option', { value: v, selected: String(r[k]) === String(v) }, l)));
    const ta = (k, rows, ph) => h('textarea', { rows, placeholder: ph, oninput: (e) => (r[k] = e.target.value) }, r[k] || '');
    const specific = {
      fulfill: [h('div', { class: 'opts' }, field('Code HTTP', inp('status', 'number')), field('Content-Type', inp('contentType'))), field('Corps de la réponse', ta('body', 8, '{"ok": true}'), true), field('En-têtes supplémentaires (Nom: valeur par ligne)', ta('headers', 2, 'Cache-Control: no-store'), true)],
      error: [field('Type d\'erreur', sel('errorReason', ERRORS.map((e) => [e, e])))],
      headers: [field('En-têtes de requête (Nom: valeur ; valeur vide = supprimer)', ta('headers', 3, 'Authorization: Bearer test\nX-Debug: 1\nCookie:'), true)],
      redirect: [field('Rediriger vers', inp('redirectTo', 'text', 'https://…'), true)],
      block: [], delay: [],
    }[r.action];
    return card(st.state.rules.some((x) => x.id === r.id) ? 'Modifier la règle' : 'Nouvelle règle', null,
      h('div', { class: 'opts' }, field('Nom', inp('name', 'text', 'facultatif'), true), field('Correspondance', sel('match', MATCHES)), field('Méthode', sel('method', [['', 'Toutes'], ...['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'].map((m) => [m, m])])), field('Type', sel('type', TYPES.map((t) => [t, t || 'Tous'])))),
      field('URL', inp('pattern', 'text', r.match === 'regex' ? '^https://api\\.exemple\\.com/v1/.*' : r.match === 'glob' ? 'https://*.exemple.com/api/*' : '/api/products'), true),
      h('div', { class: 'opts' }, field('Action', sel('action', ACTIONS, true)), field('Délai (ms)', inp('delay', 'number'))),
      specific,
      h('div', { class: 'row' }, btn('Enregistrer', async () => { const err = validateRule(r); if (err) return ctx.toast(err, 'error'); const rules = st.state.rules.some((x) => x.id === r.id) ? st.state.rules.map((x) => (x.id === r.id ? r : x)) : [...st.state.rules, r]; st.edit = null; await saveRules(rules); }, { kind: 'primary', ic: 'check' }), btn('Annuler', () => ((st.edit = null), render()))));
  }

  const listener = (msg) => { if (msg && msg.type === 'mock:changed') cmd('mock:state').then((s) => { st.state = s; if (!st.edit) render(); }).catch(() => {}); return false; };
  chrome.runtime.onMessage.addListener(listener);
  const off = ctx.onTabChange(load);
  load();
  return { unmount() { off(); chrome.runtime.onMessage.removeListener(listener); } };
}
