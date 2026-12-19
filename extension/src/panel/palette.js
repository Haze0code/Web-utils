import { trUi } from '../core/locale.js';
// Command palette (Ctrl+K): go to a tool or run an action, from the keyboard.
import { h, clear, icon } from '../core/dom.js';
import { AUTO_KEY, readAuto } from '../core/idle.js';
import { searchModules } from './groups.js';

let current = null;

export function openPalette({ modules, open, home }) {
  if (current) return current.input.focus();
  const actions = [
    { name: trUi('Home', "Accueil"), description: trUi('Back to the tool list', "Revenir à la liste des outils"), icon: 'back', run: home },
    { name: trUi('Automatic analysis: toggle', "Analyse automatique : basculer"), description: trUi('Turns automatic page analysis on or off', "Active ou coupe l'analyse automatique de la page"), icon: 'refresh', run: async () => { const v = !(await readAuto()); await chrome.storage.local.set({ [AUTO_KEY]: v }); home(); } },
  ];
  const input = h('input', { type: 'search', placeholder: trUi('Tool or action…', "Outil ou action…"), 'aria-label': trUi('Search', "Rechercher") });
  const list = h('div', { class: 'palette-list', role: 'listbox' });
  const wrap = h('div', { class: 'palette-bg', onclick: (e) => e.target === wrap && close() }, h('div', { class: 'palette', role: 'dialog', 'aria-label': trUi('Command palette', "Palette de commandes") }, h('div', { class: 'palette-input' }, icon('search'), input), list, h('p', { class: 'palette-help' }, trUi('↑ ↓ to choose · Enter to open · Esc to close', "↑ ↓ pour choisir · Entrée pour ouvrir · Échap pour fermer"))));
  let items = [];
  let sel = 0;
  const draw = () => {
    const q = input.value.trim();
    const mods = searchModules(modules.filter((m) => m.status === 'ready'), q).map((m) => ({ ...m, run: () => open(m) }));
    const acts = actions.filter((a) => !q || a.name.toLowerCase().includes(q.toLowerCase()));
    items = [...mods, ...acts];
    sel = Math.min(sel, Math.max(0, items.length - 1));
    clear(list);
    if (!items.length) list.append(h('p', { class: 'notice' }, trUi('No results.', "Aucun résultat.")));
    items.forEach((it, i) => list.append(h('button', { class: 'palette-item', role: 'option', 'aria-selected': String(i === sel), onmouseenter: () => { sel = i; mark(); }, onclick: () => choose(i) }, icon(it.icon, 18), h('span', null, h('b', null, it.name), h('small', null, it.description)))));
  };
  const mark = () => [...list.children].forEach((c, i) => c.setAttribute('aria-selected', String(i === sel)));
  const choose = (i) => { const it = items[i]; close(); if (it) it.run(); };
  function close() { wrap.remove(); current = null; }
  input.addEventListener('input', () => { sel = 0; draw(); });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); sel = (sel + 1) % Math.max(1, items.length); mark(); list.children[sel]?.scrollIntoView({ block: 'nearest' }); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); sel = (sel - 1 + items.length) % Math.max(1, items.length); mark(); list.children[sel]?.scrollIntoView({ block: 'nearest' }); }
    else if (e.key === 'Enter') { e.preventDefault(); choose(sel); }
    else if (e.key === 'Escape') { e.preventDefault(); close(); }
  });
  document.body.append(wrap);
  current = { input };
  draw();
  input.focus();
}
