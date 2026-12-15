// Briques d'interface partagées par les modules « inspecteurs de page » (Cookies, SEO, Sécurité…).
import { h, clear, icon } from './dom.js';
import { getActiveTab, hostOf, isInjectable } from './page.js';
import { idleCard } from './idle.js';
import { flashElement } from './picker.js';

export const add = (parent, ...nodes) => (parent.append(...nodes.flat(Infinity).filter((n) => n != null && n !== false)), parent);

export const card = (title, right, ...body) => h('section', { class: 'card' }, h('div', { class: 'card-head' }, h('h2', null, title), right == null ? null : typeof right === 'string' || typeof right === 'number' ? h('span', { class: 'stats' }, String(right)) : right), ...body);
export const stat = (v, l) => h('div', { class: 'stat' }, h('b', null, String(v)), h('span', null, l));
export const statsRow = (...items) => h('div', { class: 'stats-row' }, ...items);
export const notice = (text, kind = '') => h('p', { class: 'notice' + (kind ? ' ' + kind : '') }, kind === 'error' ? icon('alert') : null, h('span', null, text));
export const kv = (rows) => h('div', { class: 'kv' }, rows.filter(Boolean).map(([k, v, title]) => h('div', { class: 'kv-row' }, h('span', { class: 'k', title: title || null }, k), h('span', { class: 'v' }, v == null || v === '' ? '—' : v))));
export const small = (text) => h('p', { class: 'stats' }, text);
export const btn = (label, onclick, { kind = '', ic = null, title = null, disabled = false } = {}) => h('button', { class: 'btn' + (kind ? ' ' + kind : ''), onclick, title, disabled }, ic ? icon(ic, 14) : null, label);

/** Boutons à onglets : options [[id, label, count?]]. */
export function seg(options, value, onChange) {
  return h('div', { class: 'seg', role: 'tablist' }, options.map(([id, label, n]) => h('button', { class: 'seg-btn', role: 'tab', 'aria-selected': String(id === value), onclick: () => onChange(id) }, label, n ? h('span', { class: 'count' }, String(n)) : null)));
}

const SEV = { danger: ['Critique', 'sev-danger'], warn: ['À corriger', 'sev-warn'], info: ['Conseil', 'sev-info'], ok: ['OK', 'sev-ok'] };
const SEV_ORDER = ['danger', 'warn', 'info', 'ok'];

/**
 * Liste de constats : [{ sev, title, detail?, fix?, where?: [{ label?, sel?, url?, line?, code? }], goto?: { id, label } }].
 * where : emplacements précis (élément de la page, fichier et ligne, adresse), avec « Voir dans la page » et « Ouvrir ».
 * goto  : outil où approfondir. opts.ctx est requis pour les actions (toast, ouverture d'un outil).
 * Au-delà de 5 constats, un filtre par gravité apparaît.
 */
export function findings(list, { empty = 'Aucun problème relevé.', ctx = null, limit = 6 } = {}) {
  if (!list.length) return notice(empty);
  const wrap = h('div', { class: 'stack' });
  let filter = '';
  const counts = Object.fromEntries(SEV_ORDER.map((s) => [s, list.filter((f) => f.sev === s).length]));
  const draw = () => {
    clear(wrap);
    if (list.length > 5) add(wrap, h('div', { class: 'row wrap sev-filter' }, [['', 'Tous', list.length], ...SEV_ORDER.filter((s) => counts[s]).map((s) => [s, SEV[s][0], counts[s]])].map(([id, l, n]) => h('button', { class: 'chip-btn' + (id ? ' ' + SEV[id][1] : ''), 'aria-pressed': String(filter === id), onclick: () => ((filter = id), draw()) }, l + ' · ' + n))));
    add(wrap, h('ul', { class: 'findings' }, list.filter((f) => !filter || f.sev === filter).map((f) => item(f))));
  };
  const item = (f) => {
    const [label, cls] = SEV[f.sev] || SEV.info;
    const where = (f.where || []).filter((w) => w && (w.sel || w.url || w.code || w.label));
    let open = false;
    const box = h('div', { class: 'where', hidden: true });
    const toggle = where.length ? h('button', { class: 'link-btn where-btn', onclick: () => { open = !open; box.hidden = !open; toggle.textContent = open ? 'Masquer les emplacements' : 'Où ? (' + where.length + ')'; if (open && !box.childNodes.length) fillWhere(box, where, f, limit); } }, 'Où ? (' + where.length + ')') : null;
    return h('li', { class: 'finding ' + cls }, h('span', { class: 'sev' }, label), h('div', { class: 'grow' }, h('b', null, f.title), f.detail ? h('p', null, f.detail) : null, f.fix ? h('p', { class: 'fix' }, f.fix) : null,
      toggle || f.goto ? h('div', { class: 'row wrap finding-actions' }, toggle, f.goto && ctx ? h('button', { class: 'link-btn', onclick: () => ctx.open(f.goto.id) }, (f.goto.label || 'Ouvrir l\'outil') + ' →') : null) : null, box));
  };
  const fillWhere = (box, where, f, max) => {
    const show = async (w) => {
      const tab = await getActiveTab();
      try {
        const n = await runInPage(tab.id, flashElement, [w.sel, w.label || f.title]);
        if (!n && ctx) ctx.toast('Élément introuvable : il est peut-être masqué, ou la page a changé depuis l\'analyse.', 'error');
      } catch (e) { if (ctx) ctx.toast(e.message, 'error'); }
    };
    const rows = where.slice(0, max).map((w) => h('div', { class: 'where-row' },
      h('div', { class: 'grow' }, w.label ? h('span', null, w.label) : null, w.url ? h('span', { class: 'mono' }, trunc(w.url, 110) + (w.line ? ' · ligne ' + w.line : '')) : null, w.sel && !w.label ? h('span', { class: 'mono' }, trunc(w.sel, 100)) : null, w.code ? h('code', { class: 'where-code' }, w.code) : null),
      h('div', { class: 'row' },
        w.sel ? h('button', { class: 'chip-btn', onclick: () => show(w) }, 'Voir dans la page') : null,
        w.url && /^https?:/.test(w.url) ? h('button', { class: 'chip-btn', onclick: () => chrome.tabs.create({ url: w.url, active: true }) }, 'Ouvrir') : null,
        w.url || w.sel ? h('button', { class: 'chip-btn', title: 'Copier', onclick: () => navigator.clipboard.writeText(w.url || w.sel).then(() => ctx && ctx.toast('Copié')) }, 'Copier') : null)));
    add(box, rows);
    if (where.length > max) add(box, h('button', { class: 'link-btn', onclick: (e) => { clear(box); fillWhere(box, where, f, where.length); } }, 'Voir les ' + where.length + ' emplacements'));
  };
  draw();
  return wrap;
}

export const sevOrder = (a, b) => ['danger', 'warn', 'info', 'ok'].indexOf(a.sev) - ['danger', 'warn', 'info', 'ok'].indexOf(b.sev);

/** Score sur 100 à partir des constats (danger -15, warn -6, info -2). */
export function scoreOf(list) {
  const s = list.reduce((acc, f) => acc - (f.sev === 'danger' ? 15 : f.sev === 'warn' ? 6 : f.sev === 'info' ? 2 : 0), 100);
  return Math.max(0, Math.min(100, s));
}

export function copy(ctx, text, msg = 'Copié') {
  return navigator.clipboard.writeText(text).then(() => ctx.toast(msg), () => ctx.toast('Copie refusée par le navigateur', 'error'));
}

export const fmtBytes = (n) => (n == null || isNaN(n) ? '—' : n < 1024 ? n + ' o' : n < 1048576 ? (n / 1024).toFixed(1) + ' Ko' : (n / 1048576).toFixed(2) + ' Mo');
export const fmtMs = (n) => (n == null || isNaN(n) ? '—' : n < 1000 ? Math.round(n) + ' ms' : (n / 1000).toFixed(2) + ' s');
export const trunc = (s, n = 80) => (s && s.length > n ? s.slice(0, n - 1) + '…' : s || '');

/** Exécute une fonction autonome dans l'onglet et renvoie son résultat. */
export async function runInPage(tabId, func, args = [], world = 'ISOLATED') {
  const res = await chrome.scripting.executeScript({ target: { tabId }, world, func, args });
  const r = res && res[0];
  if (!r) throw new Error('La page n\'a pas répondu (rechargement en cours ?).');
  if (r.result && r.result.__error) throw new Error(r.result.__error);
  return r.result;
}

/**
 * Squelette d'un outil qui analyse la page ouverte : gère l'attente (« Analyser automatiquement » coupé),
 * le changement d'onglet, le chargement, les erreurs et les analyses concurrentes.
 *   collect(tab) -> données   render(body, data, api)   options : label, needsPage, intro
 */
export function pageTool(root, ctx, { cls = '', label = 'Analyser cette page', needsPage = true, manual = false, idleText = '', collect, render, foot = '' }) {
  const st = { idle: false, loading: false, error: '', tab: null, data: null, run: 0 };
  const head = h('div', { class: 'stack' });
  const body = h('div', { class: 'stack' });
  add(root, h('div', { class: 'stack ' + cls }, head, body, foot ? small(foot) : null));

  async function analyse() {
    st.idle = false;
    const run = ++st.run;
    const tab = await getActiveTab();
    st.tab = tab;
    st.error = '';
    if (needsPage && (!tab || !isInjectable(tab.url))) {
      st.data = null;
      st.error = 'Cette page ne peut pas être analysée. Ouvre un site web ordinaire (http ou https).';
      return draw();
    }
    st.loading = true;
    draw();
    try {
      const data = await collect(tab, api);
      if (run !== st.run) return;
      st.data = data;
    } catch (e) {
      if (run !== st.run) return;
      st.data = null;
      st.error = 'Analyse impossible : ' + ((e && e.message) || e);
    }
    st.loading = false;
    draw();
  }

  function draw() {
    clear(head);
    clear(body);
    if (st.idle && !st.loading) return add(head, idleText ? card('Prêt', null, h('p', null, idleText), btn(label, analyse, { kind: 'primary', ic: 'play' })) : idleCard(label, analyse));
    if (st.loading) return add(head, notice('Analyse de ' + (st.tab ? hostOf(st.tab.url) : 'la page') + '…'));
    add(head, h('div', { class: 'row' }, h('span', { class: 'stats grow' }, st.tab ? hostOf(st.tab.url) : ''), btn('Analyser à nouveau', analyse, { ic: 'refresh' })));
    if (st.error) add(head, notice(st.error, 'error'));
    if (st.data != null) render(body, st.data, api);
  }

  const api = { st, analyse, redraw: draw, ctx };
  const start = async () => {
    if (!manual && (await ctx.auto())) return analyse();
    st.run++;
    st.data = null;
    st.error = '';
    st.loading = false;
    st.idle = true;
    draw();
  };
  const off = ctx.onTabChange(start);
  start();
  return { api, unmount() { st.run++; off(); } };
}
