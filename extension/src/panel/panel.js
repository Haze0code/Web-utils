import { profiles, profileKey, switchProfile } from './profiles.js';
import { openActivity } from './activity.js';
import { dataLock } from '../core/data-lock.js';
import { languageChoice } from '../core/language.js';
import { customize } from './customize.js';
import { normalizeLayout, validTools, quickLaunch, shortcutTarget } from './dashboard.js';
import { trUi } from '../core/locale.js';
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

// --- Tab changes, passed on to the modules (debounced) ---
// Tools are only notified if the active tab or its address (apart from the #anchor) really changes:
// a background tab that finishes loading, or a site that refreshes its state, must not
// reset a tool.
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
  reloadPanel: () => location.reload(),
  /** "Analyze automatically" setting (off by default): modules only read the page when it is on. */
  auto: readAuto,
  /** Opens another module (e.g. "Open in Requests" from Traffic). */
  open(id) {
    const m = modules.find((x) => x.id === id && x.status === 'ready');
    if (m) openModule(m);
  },
};

// --- Favorites and last opened tools ---
const prefs = { favs: [], recents: [], layout: normalizeLayout() };
const prefsReady = chrome.storage.local.get(['panel:favs', 'panel:recents', 'panel:layout', 'panel:language', 'panel:profile']).then((s) => {
  prefs.favs = validTools(s['panel:favs']);
  prefs.recents = validTools(s['panel:recents']).slice(0, 8);
  prefs.layout = normalizeLayout(s['panel:layout']);
  prefs.profile = profileKey(s['panel:profile']);
  prefs.language = languageChoice(s['panel:language'], chrome.runtime.getManifest());
});
function editHome() {
  customize(modules, prefs, async (next) => {
    await chrome.storage.local.set({
      'panel:layout': next.layout, 'panel:favs': next.favs, 'panel:language': next.language
    });
    if (next.language !== prefs.language) return location.reload();
    Object.assign(prefs, next);
    showHome();
  });
}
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
  const label = on ? trUi('Remove from favorites', "Retirer des favoris") : trUi('Add to favorites', "Ajouter aux favoris");
  return h('button', { class: 'star' + (on ? ' on' : ''), title: label, 'aria-label': label + trUi(': ', " : ") + m.name, 'aria-pressed': String(on), onclick: () => { toggleFav(m.id); after(); } }, icon('star', 16));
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
  if (mine !== screen) return; // a tool was opened in the meantime
  clear(app);
  const hostEl = h('span', { class: 'host' }, '');
  const layout = prefs.layout;
  const visible = modules.filter((m) => !layout.hidden.includes(m.id));
  const grid = h('div', { class: layout.compact ? 'stack compact' : 'stack' });
  const label = trUi('Customize', 'Personnaliser');
  const settings = h('button', { class: 'btn edit-home', onclick: editHome, title: label, 'aria-label': label },
    icon('settings', 16), h('span', null, label));
  const search = h('input', { type: 'search', class: 'home-search', placeholder: trUi('Search for a tool…  (Ctrl+K)', "Rechercher un outil…  (Ctrl+K)"), 'aria-label': trUi('Search for a tool', "Rechercher un outil"), oninput: () => drawGrid() });
  const profile = h('select', { class: 'grow', 'aria-label': trUi('Home profile', 'Profil d’accueil') },
    Object.entries(profiles).map(([value, [name]]) => h('option', { value }, name)));
  profile.value = prefs.profile;
  profile.onchange = async () => {
    profile.disabled = true;
    try {
      await dataLock(async () => {
        const data = await chrome.storage.local.get(['panel:profile','panel:profiles','panel:favs','panel:layout']);
        const next = switchProfile(data, profile.value);
        await chrome.storage.local.set(next);
        prefs.profile = next['panel:profile'];
        prefs.favs = next['panel:favs'];
        prefs.layout = next['panel:layout'];
      });
      if (mine === screen) showHome();
    } catch (e) { profile.value = prefs.profile; toast(e.message, 'error'); }
    finally { profile.disabled = false; }
  };
  const tools = h('div', { class: 'row home-actions' }, profile,
    h('button', { class: 'btn activity-open', onclick: () => openActivity(ctx) }, trUi('Activity', 'Activité')));
  const picker = h('input', { type: 'file', hidden: true, onchange: () => { if (picker.files[0]) propose(detectFile(picker.files[0])); picker.value = ''; } });
  const drop = h('button', { class: 'drop slim', onclick: () => picker.click() }, icon('upload', 18), h('span', null, h('b', null, trUi('Drop or paste anything', "Dépose ou colle n'importe quoi")), h('small', null, trUi('Image, JSON, link, cURL, token, table… the right tool opens with it', "Image, JSON, lien, cURL, jeton, tableau… le bon outil s'ouvre avec"))));
  const found = h('div');
  const autoBox = h('input', { type: 'checkbox', id: 'auto-scan', onchange: async () => { await chrome.storage.local.set({ [AUTO_KEY]: autoBox.checked }); refresh(); } });
  const autoRow = h('label', { class: 'auto-row', for: 'auto-scan' }, autoBox, h('span', null, h('b', null, trUi('Analyze automatically', "Analyser automatiquement")), h('small', null, trUi('When off, tools wait for a click unless Videos is set to always scan.', 'Si désactivé, les outils attendent un clic sauf si Vidéos est réglé sur « Toujours détecter ».'))));
  readAuto().then((v) => (autoBox.checked = v));
  app.append(
    h('header', { class: 'bar home-bar' }, h('h1', null, 'Web-utils'), hostEl, settings),
    h('main', { class: 'view home-view' }, search, tools, layout.drop && drop, picker, found, grid, autoRow),
  );

  // A tool may appear twice (favorite and group): one badge per appearance, same value.
  const values = new Map();
  const badge = (id) => { const v = values.get(id); return h('span', { class: 'badge', dataset: { id }, hidden: v == null, title: trUi('Items suggested on this page', "Éléments proposés sur cette page") }, v == null ? '' : String(v)); };
  const setBadge = (id, v) => { values.set(id, v); grid.querySelectorAll('.badge[data-id="' + id + '"]').forEach((b) => { b.hidden = v == null; b.textContent = v == null ? '' : v; }); };

  /** Suggests the tools for what has just been dropped or pasted. */
  async function propose(promise) {
    let r;
    try { r = await promise; } catch (e) { return toast(trUi('Could not read: ', "Lecture impossible : ") + e.message, 'error'); }
    clear(found);
    if (!r) return;
    found.append(h('section', { class: 'card', role: 'status' },
      h('div', { class: 'card-head' }, h('h2', null, trUi('Recognized: ', "Reconnu : ") + r.kind), h('button', { class: 'icon-btn', title: trUi('Close', "Fermer"), 'aria-label': trUi('Close', "Fermer"), onclick: () => clear(found) }, icon('close', 16))),
      h('div', { class: 'stack tight' }, r.actions.map((a, i) => h('button', { class: 'btn' + (i ? '' : ' primary'), onclick: () => { give(a.module, a.payload); ctx.open(a.module); } }, a.label)))));
    found.querySelector('.btn').focus();
  }
  const onPaste = (e) => {
    if (document.querySelector('dialog[open]') || e.target.closest?.('input, textarea, [contenteditable], .palette')) return;
    const d = e.clipboardData;
    if (!d) return;
    if (d.files.length) { e.preventDefault(); return void propose(detectFile(d.files[0])); }
    const t = d.getData('text');
    e.preventDefault();
    propose(Promise.resolve(detectText(t)));
  };
  const hasData = (e) => { const t = [...(e.dataTransfer ? e.dataTransfer.types : [])]; return t.includes('Files') || t.includes('text/plain'); };
  const onOver = (e) => { if (hasData(e)) { e.preventDefault(); drop.classList.add('over'); } };
  const onLeave = (e) => { if (!e.relatedTarget) drop.classList.remove('over'); };
  const onDrop = (e) => {
    if (document.querySelector('dialog[open]')) return;
    drop.classList.remove('over');
    const f = e.dataTransfer.files[0], t = e.dataTransfer.getData('text/uri-list') || e.dataTransfer.getData('text/plain');
    if (!f && !t) return;
    e.preventDefault();
    propose(f ? detectFile(f) : Promise.resolve(detectText(t)));
  };
  const HOOKS = [['paste', onPaste], ['dragover', onOver], ['dragleave', onLeave], ['drop', onDrop]];
  if (layout.drop) for (const [ev, fn] of HOOKS) document.addEventListener(ev, fn);
  const tile = (m) => {
    const slot = quickLaunch(prefs.favs, layout).indexOf(m.id) + 1;
    const ready = m.status === 'ready';
    return h('div', { class: 'tool-line' }, h(
      'button',
      { class: 'tool' + (ready ? '' : ' soon'), disabled: !ready, onclick: () => openModule(m) },
      h('span', { class: 'tool-icon' }, icon(m.icon, 22)),
      h('span', { class: 'tool-text' }, h('span', { class: 'tool-name' }, m.name), h('span', { class: 'tool-desc' }, m.description)),
      slot ? h('kbd', null, 'Alt ' + slot) : null,
      ready ? badge(m.id) : h('span', { class: 'chip' }, trUi('Coming soon', "Bientôt")),
    ), star(m, drawGrid));
  };
  function drawGrid() {
    clear(grid);
    const q = search.value.trim();
    if (q) {
      const found = searchModules(visible, q);
      grid.append(found.length ? h('div', { class: 'grid' }, found.map(tile)) : h('p', { class: 'notice' }, trUi('No matching tool.', "Aucun outil ne correspond.")));
      return;
    }
    const pick = (ids) => ids.map((id) => visible.find((m) => m.id === id)).filter(Boolean);
    const favs = pick(prefs.favs), recents = pick(prefs.recents.filter((id) => !prefs.favs.includes(id))).slice(0, 5);
    if (favs.length) grid.append(h('section', { class: 'tool-group' }, h('h2', { class: 'group-title' }, trUi('Favorites', "Favoris")), h('div', { class: 'grid' }, favs.map(tile))));
    if (layout.recent && recents.length) grid.append(h('section', { class: 'tool-group' }, h('h2', { class: 'group-title' }, trUi('Recent', "Récents")), h('div', { class: 'row wrap' }, recents.map((m) => h('button', { class: 'chip-btn recent', title: m.description, onclick: () => openModule(m) }, icon(m.icon, 14), m.name)))));
    if (!visible.length) grid.append(h('button', { class: 'btn', onclick: editHome }, trUi('Choose visible tools', 'Choisir les outils visibles')));
    for (const id of layout.order) {
      const group = GROUPS.find((g) => g.id === id);
      const list = pick(group.ids);
      if (!list.length) continue;
      const body = h('div', { class: 'grid', hidden: layout.collapsed.includes(id) }, list.map(tile));
      const toggle = h('button', { class: 'group-toggle', 'aria-expanded': String(!body.hidden), onclick: () => {
        body.hidden = !body.hidden;
        toggle.setAttribute('aria-expanded', String(!body.hidden));
        layout.collapsed = layout.collapsed.filter((key) => key !== id);
        if (body.hidden) layout.collapsed.push(id);
        chrome.storage.local.set({ 'panel:layout': layout });
      } }, icon('chevron', 14), group.label, h('span', { class: 'stats' }, String(list.length)));
      grid.append(h('section', { class: 'tool-group' }, h('h2', { class: 'group-title' }, toggle), body));
    }
  }
  drawGrid();
  search.addEventListener('keydown', (e) => { if (e.key === 'Enter') { const f = searchModules(visible, search.value.trim())[0]; if (f) openModule(f); } });

  let revision = 0;
  const refresh = async () => {
    const request = ++revision;
    const tab = await getActiveTab();
    hostEl.textContent = tab?.url?.startsWith('http') ? hostOf(tab.url) : '';
    hostEl.title = hostEl.textContent;
    if (!(await readAuto())) {
      for (const m of modules) setBadge(m.id, null);
      return;
    }
    for (const m of visible.filter((x) => x.status === 'ready')) {
      if (mine !== screen || request !== revision) return;
      try {
        const mod = await m.load();
        if (mine !== screen || request !== revision) return;
        const r = mod.peek ? await mod.peek(ctx) : null;
        if (mine !== screen || request !== revision) return;
        setBadge(m.id, r && r.badge != null && r.badge !== 0 ? r.badge : null);
      } catch {
        /* page cannot be analyzed: no badge */
      }
    }
  };
  refresh();
  const off = ctx.onTabChange(refresh);
  active = { api: { unmount() { off(); for (const [ev, fn] of HOOKS) document.removeEventListener(ev, fn); } } };
}

async function openModule(m) {
  teardown();
  const mine = ++screen;
  await prefsReady;
  if (mine !== screen) return;
  clear(app);
  remember(m.id);
  const view = h('main', { class: 'view' });
  const fav = h('span', { class: 'bar-star' });
  const drawFav = () => { clear(fav); fav.append(star(m, drawFav)); };
  drawFav();
  app.append(
    h('header', { class: 'bar' }, h('button', { class: 'icon-btn', title: trUi('Back to tools', "Retour aux outils"), 'aria-label': trUi('Back to tools', "Retour aux outils"), onclick: showHome }, icon('back')), h('h1', null, m.name), fav),
    view,
  );
  try {
    const mod = await m.load();
    if (mine !== screen) return;
    active = { api: mod.mount(view, ctx) || {} };
  } catch (e) {
    view.append(h('p', { class: 'notice error' }, trUi('Could not load the module: ', "Impossible de charger le module : ") + (e && e.message ? e.message : e)));
  }
}

// Command palette: Ctrl+K (or Cmd+K) from any screen.
document.addEventListener('keydown', (e) => {
  if (document.querySelector('dialog[open]')) return;
  const id = shortcutTarget(e, quickLaunch(prefs.favs, prefs.layout));
  if (id && !document.querySelector('.palette')) {
    e.preventDefault();
    ctx.open(id);
    return;
  }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
    e.preventDefault();
    openPalette({ modules, open: (m) => openModule(m), home: showHome });
  }
});

showHome();

// Tool requested from the context menu (valid for 15 s): when the panel opens or if it is already open.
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
