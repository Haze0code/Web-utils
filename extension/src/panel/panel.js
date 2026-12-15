import { modules } from '../core/registry.js';
import { h, clear, icon } from '../core/dom.js';
import { getActiveTab, hostOf } from '../core/page.js';
import { AUTO_KEY, readAuto } from '../core/idle.js';
import { GROUPS, searchModules } from './groups.js';
import { openPalette } from './palette.js';
import { detectFile, detectText } from './detect.js';
import { give } from '../core/handoff.js';

const app = document.getElementById('app');
const toasts = document.getElementById('toasts');

// --- Changements d'onglet, relayés aux modules (avec anti-rebond) ---
// On ne prévient les outils que si l'onglet actif ou son adresse (hors #ancre) change vraiment :
// un onglet en arrière-plan qui finit de charger, ou un site qui rafraîchit son état, ne doit pas
// remettre un outil à zéro.
const listeners = new Set();
let debounce;
let lastKey = null;
const keyOf = (tab) => (tab ? tab.id + '|' + String(tab.url || '').replace(/#.*$/, '') : '');
function notifyTab() {
  clearTimeout(debounce);
  debounce = setTimeout(async () => {
    const key = keyOf(await getActiveTab().catch(() => null));
    if (key === lastKey) return;
    lastKey = key;
    listeners.forEach((cb) => cb());
  }, 350);
}
getActiveTab().then((t) => (lastKey = keyOf(t))).catch(() => {});
chrome.tabs.onActivated.addListener(notifyTab);
chrome.tabs.onUpdated.addListener((_id, info, tab) => {
  if (info.status === 'complete' && (!tab || tab.active)) notifyTab();
});

function toast(message, kind = 'info') {
  const el = h('div', { class: 'toast ' + kind }, message);
  toasts.append(el);
  setTimeout(() => el.remove(), kind === 'error' ? 6000 : 2800);
}

const ctx = {
  getTab: getActiveTab,
  onTabChange(cb) {
    listeners.add(cb);
    return () => listeners.delete(cb);
  },
  toast,
  /** Réglage « Analyser automatiquement » (coupé par défaut) : les modules ne lisent la page que si c'est actif. */
  auto: readAuto,
  /** Ouvre un autre module (ex. « Ouvrir dans Requêtes » depuis Trafic). */
  open(id) {
    const m = modules.find((x) => x.id === id && x.status === 'ready');
    if (m) openModule(m);
  },
};

// --- Favoris et derniers outils ouverts ---
const prefs = { favs: [], recents: [] };
const prefsReady = chrome.storage.local.get(['panel:favs', 'panel:recents']).then((s) => {
  prefs.favs = Array.isArray(s['panel:favs']) ? s['panel:favs'] : [];
  prefs.recents = Array.isArray(s['panel:recents']) ? s['panel:recents'] : [];
});
function toggleFav(id) {
  prefs.favs = prefs.favs.includes(id) ? prefs.favs.filter((x) => x !== id) : [...prefs.favs, id];
  chrome.storage.local.set({ 'panel:favs': prefs.favs });
}
function remember(id) {
  prefs.recents = [id, ...prefs.recents.filter((x) => x !== id)].slice(0, 8);
  chrome.storage.local.set({ 'panel:recents': prefs.recents });
}
function star(m, after) {
  const on = prefs.favs.includes(m.id);
  const label = on ? 'Retirer des favoris' : 'Ajouter aux favoris';
  return h('button', { class: 'star' + (on ? ' on' : ''), title: label, 'aria-label': label + ' : ' + m.name, 'aria-pressed': String(on), onclick: () => { toggleFav(m.id); after(); } }, icon('star', 16));
}

let active = null;
function teardown() {
  if (active && active.api && active.api.unmount) active.api.unmount();
  active = null;
}

let screen = 0;
async function showHome() {
  teardown();
  const mine = ++screen;
  await prefsReady;
  if (mine !== screen) return; // un outil a été ouvert entre-temps
  clear(app);
  const hostEl = h('span', { class: 'host' }, '');
  const grid = h('div', { class: 'stack' });
  const search = h('input', { type: 'search', class: 'home-search', placeholder: 'Rechercher un outil…  (Ctrl+K)', 'aria-label': 'Rechercher un outil', oninput: () => drawGrid() });
  const picker = h('input', { type: 'file', hidden: true, onchange: () => { if (picker.files[0]) propose(detectFile(picker.files[0])); picker.value = ''; } });
  const drop = h('button', { class: 'drop slim', onclick: () => picker.click() }, icon('upload', 18), h('span', null, h('b', null, 'Dépose ou colle n\'importe quoi'), h('small', null, 'Image, JSON, lien, cURL, jeton, tableau… le bon outil s\'ouvre avec')));
  const found = h('div');
  const autoBox = h('input', { type: 'checkbox', id: 'auto-scan', onchange: async () => { await chrome.storage.local.set({ [AUTO_KEY]: autoBox.checked }); refresh(); } });
  const autoRow = h('label', { class: 'auto-row', for: 'auto-scan' }, autoBox, h('span', null, h('b', null, 'Analyser automatiquement'), h('small', null, 'Coupé : les outils attendent que tu cliques avant de lire la page ou d\'envoyer des requêtes.')));
  readAuto().then((v) => (autoBox.checked = v));
  app.append(
    h('header', { class: 'bar' }, h('h1', null, 'Web-utils'), hostEl),
    h('main', { class: 'view' }, search, drop, picker, found, grid, autoRow),
  );

  // Un outil peut apparaître deux fois (favori et groupe) : une pastille par apparition, même valeur.
  const values = new Map();
  const badge = (id) => { const v = values.get(id); return h('span', { class: 'badge', dataset: { id }, hidden: v == null, title: 'Éléments proposés sur cette page' }, v == null ? '' : String(v)); };
  const setBadge = (id, v) => { values.set(id, v); grid.querySelectorAll('.badge[data-id="' + id + '"]').forEach((b) => { b.hidden = v == null; b.textContent = v == null ? '' : v; }); };

  /** Propose les outils pour ce qui vient d'être déposé ou collé. */
  async function propose(promise) {
    let r;
    try { r = await promise; } catch (e) { return toast('Lecture impossible : ' + e.message, 'error'); }
    clear(found);
    if (!r) return;
    found.append(h('section', { class: 'card', role: 'status' },
      h('div', { class: 'card-head' }, h('h2', null, 'Reconnu : ' + r.kind), h('button', { class: 'icon-btn', title: 'Fermer', 'aria-label': 'Fermer', onclick: () => clear(found) }, icon('close', 16))),
      h('div', { class: 'stack tight' }, r.actions.map((a, i) => h('button', { class: 'btn' + (i ? '' : ' primary'), onclick: () => { give(a.module, a.payload); ctx.open(a.module); } }, a.label)))));
    found.querySelector('.btn').focus();
  }
  const onPaste = (e) => {
    const d = e.clipboardData;
    if (!d) return;
    if (d.files.length) { e.preventDefault(); return void propose(detectFile(d.files[0])); }
    const t = d.getData('text');
    // Dans la recherche, un mot court reste une recherche.
    if (e.target.closest && e.target.closest('.palette')) return;
    if (e.target === search && t.trim().length < 12) return;
    e.preventDefault();
    propose(Promise.resolve(detectText(t)));
  };
  const hasData = (e) => { const t = [...(e.dataTransfer ? e.dataTransfer.types : [])]; return t.includes('Files') || t.includes('text/plain'); };
  const onOver = (e) => { if (hasData(e)) { e.preventDefault(); drop.classList.add('over'); } };
  const onLeave = (e) => { if (!e.relatedTarget) drop.classList.remove('over'); };
  const onDrop = (e) => {
    drop.classList.remove('over');
    const f = e.dataTransfer.files[0], t = e.dataTransfer.getData('text/uri-list') || e.dataTransfer.getData('text/plain');
    if (!f && !t) return;
    e.preventDefault();
    propose(f ? detectFile(f) : Promise.resolve(detectText(t)));
  };
  const HOOKS = [['paste', onPaste], ['dragover', onOver], ['dragleave', onLeave], ['drop', onDrop]];
  for (const [ev, fn] of HOOKS) document.addEventListener(ev, fn);
  const tile = (m) => {
    const ready = m.status === 'ready';
    return h('div', { class: 'tool-line' }, h(
      'button',
      { class: 'tool' + (ready ? '' : ' soon'), disabled: !ready, onclick: () => openModule(m) },
      h('span', { class: 'tool-icon' }, icon(m.icon, 22)),
      h('span', { class: 'tool-text' }, h('span', { class: 'tool-name' }, m.name), h('span', { class: 'tool-desc' }, m.description)),
      ready ? badge(m.id) : h('span', { class: 'chip' }, 'Bientôt'),
    ), star(m, drawGrid));
  };
  function drawGrid() {
    clear(grid);
    const q = search.value.trim();
    if (q) {
      const found = searchModules(modules, q);
      grid.append(found.length ? h('div', { class: 'grid' }, found.map(tile)) : h('p', { class: 'notice' }, 'Aucun outil ne correspond.'));
      return;
    }
    const pick = (ids) => ids.map((id) => modules.find((m) => m.id === id)).filter(Boolean);
    const favs = pick(prefs.favs), recents = pick(prefs.recents.filter((id) => !prefs.favs.includes(id))).slice(0, 5);
    if (favs.length) grid.append(h('section', { class: 'tool-group' }, h('h2', { class: 'group-title' }, 'Favoris'), h('div', { class: 'grid' }, favs.map(tile))));
    if (recents.length) grid.append(h('section', { class: 'tool-group' }, h('h2', { class: 'group-title' }, 'Récents'), h('div', { class: 'row wrap' }, recents.map((m) => h('button', { class: 'chip-btn recent', title: m.description, onclick: () => openModule(m) }, icon(m.icon, 14), m.name)))));
    for (const g of GROUPS) {
      const list = g.ids.map((id) => modules.find((m) => m.id === id)).filter(Boolean);
      if (list.length) grid.append(h('section', { class: 'tool-group' }, h('h2', { class: 'group-title' }, g.label), h('div', { class: 'grid' }, list.map(tile))));
    }
  }
  drawGrid();
  search.addEventListener('keydown', (e) => { if (e.key === 'Enter') { const f = searchModules(modules, search.value.trim())[0]; if (f) openModule(f); } });

  const refresh = async () => {
    const tab = await getActiveTab();
    hostEl.textContent = tab ? hostOf(tab.url) : '';
    if (!(await readAuto())) {
      for (const m of modules) setBadge(m.id, null);
      return;
    }
    for (const m of modules.filter((x) => x.status === 'ready')) {
      try {
        const mod = await m.load();
        const r = mod.peek ? await mod.peek(ctx) : null;
        setBadge(m.id, r && r.badge != null && r.badge !== 0 ? r.badge : null);
      } catch {
        /* page non analysable : pas de badge */
      }
    }
  };
  refresh();
  const off = ctx.onTabChange(refresh);
  active = { api: { unmount() { off(); for (const [ev, fn] of HOOKS) document.removeEventListener(ev, fn); } } };
}

async function openModule(m) {
  teardown();
  screen++;
  clear(app);
  remember(m.id);
  const view = h('main', { class: 'view' });
  const fav = h('span', { class: 'bar-star' });
  const drawFav = () => { clear(fav); fav.append(star(m, drawFav)); };
  drawFav();
  app.append(
    h('header', { class: 'bar' }, h('button', { class: 'icon-btn', title: 'Retour aux outils', 'aria-label': 'Retour aux outils', onclick: showHome }, icon('back')), h('h1', null, m.name), fav),
    view,
  );
  try {
    const mod = await m.load();
    active = { api: mod.mount(view, ctx) || {} };
  } catch (e) {
    view.append(h('p', { class: 'notice error' }, 'Impossible de charger le module : ' + (e && e.message ? e.message : e)));
  }
}

// Palette de commandes : Ctrl+K (ou Cmd+K) depuis n'importe quel écran.
document.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
    e.preventDefault();
    openPalette({ modules, open: (m) => openModule(m), home: showHome });
  }
});

showHome();

// Outil demandé depuis le menu clic droit (valable 15 s) : à l'ouverture du panneau ou s'il est déjà ouvert.
async function openRequested() {
  const r = (await chrome.storage.local.get('panel:open'))['panel:open'];
  if (!r) return;
  await chrome.storage.local.remove('panel:open');
  if (Date.now() - r.at > 15000) return;
  const m = modules.find((x) => x.id === r.id && x.status === 'ready');
  if (m) openModule(m);
}
openRequested();
chrome.storage.onChanged.addListener((ch, area) => { if (area === 'local' && ch['panel:open'] && ch['panel:open'].newValue) openRequested(); });
