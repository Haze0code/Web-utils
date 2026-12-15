// Module Émulation : appareil, réseau, processeur, position, langue, fuseau, couleurs, vision, JavaScript.
import { h, clear } from '../../core/dom.js';
import { getActiveTab, hostOf } from '../../core/page.js';
import { bgCommand } from '../../core/bg.js';
import { add, card, notice, small, btn } from '../../core/ui.js';
import { DEVICES, NETWORKS, PLACES, VISION, describe } from './lib/presets.js';

const DRAFT = 'emulate:draft';
const blank = () => ({ device: '', width: 400, height: 800, dpr: 2, mobile: true, network: '', cpu: 1, geo: '', lat: 48.8566, lon: 2.3522, locale: '', timezone: '', colorScheme: '', reducedMotion: false, forcedColors: false, print: false, vision: 'none', noJs: false, userAgent: '' });

export async function peek() {
  try { const tab = await getActiveTab(); const r = await bgCommand('emulate:state', { tabId: tab.id }); return r.settings ? { badge: 'actif' } : null; } catch { return null; }
}

export function mount(root, ctx) {
  const st = { tab: null, active: null, s: blank(), busy: false, err: '' };
  const el = h('div', { class: 'emulate stack' });
  add(root, el);

  async function load() {
    st.tab = await getActiveTab();
    st.err = '';
    const saved = (await chrome.storage.local.get(DRAFT))[DRAFT];
    if (saved) st.s = { ...blank(), ...saved };
    try { const r = await bgCommand('emulate:state', { tabId: st.tab && st.tab.id }); st.active = r.settings; if (r.settings) st.s = { ...blank(), ...r.settings }; } catch (e) { st.err = e.message; }
    render();
  }

  async function apply() {
    if (!st.tab || !/^https?:|^file:/.test(st.tab.url || '')) return ctx.toast('Ouvre une page web ordinaire', 'error');
    st.busy = true;
    render();
    try {
      await chrome.storage.local.set({ [DRAFT]: st.s });
      const r = await bgCommand('emulate:apply', { tabId: st.tab.id, settings: st.s });
      st.active = r.settings;
      ctx.toast(r.errors && r.errors.length ? 'Appliqué, sauf : ' + r.errors.join(' ; ') : 'Émulation appliquée' + (st.s.network || st.s.noJs || st.s.userAgent || st.s.locale ? ' : recharge la page' : ''), r.errors && r.errors.length ? 'error' : 'info');
    } catch (e) {
      ctx.toast(/another debugger|already attached/i.test(e.message) ? 'DevTools est ouvert sur cet onglet : ferme-le pour émuler.' : e.message, 'error');
    }
    st.busy = false;
    render();
  }

  async function reset() {
    try { await bgCommand('emulate:clear', { tabId: st.tab.id }); st.active = null; ctx.toast('Émulation retirée'); } catch (e) { ctx.toast(e.message, 'error'); }
    render();
  }

  function render() {
    clear(el);
    const s = st.s;
    const sel = (k, opts, redraw) => h('select', { onchange: (e) => { s[k] = e.target.value; if (redraw) render(); } }, opts.map(([v, l]) => h('option', { value: v, selected: String(s[k]) === String(v) }, l)));
    const num = (k, step = 1) => h('input', { type: 'number', step, value: s[k], oninput: (e) => (s[k] = +e.target.value) });
    const txt = (k, ph) => h('input', { type: 'text', value: s[k], placeholder: ph, oninput: (e) => (s[k] = e.target.value) });
    const chk = (k, l) => h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: !!s[k], onchange: (e) => (s[k] = e.target.checked) }), l);
    const field = (l, n) => h('label', null, l, n);
    if (st.err) add(el, notice(st.err, 'error'));
    add(el, card('État', st.active ? 'actif' : 'aucune émulation', st.active ? h('p', null, describe(st.active).join(' · ') || 'Réglages par défaut') : h('p', null, 'L\'onglet s\'affiche normalement.'),
      h('div', { class: 'row' }, btn(st.busy ? 'Application…' : 'Appliquer à cet onglet', apply, { kind: 'primary', ic: 'play', disabled: st.busy }), st.active ? btn('Tout réinitialiser', reset, { kind: 'danger', ic: 'stop' }) : null),
      small('Utilise le débogueur de Chrome : la bannière « débogage » reste affichée tant que l\'émulation est active. Les réglages ne valent que pour cet onglet.')));
    add(el, card('Écran et appareil', null, h('div', { class: 'opts' }, field('Appareil', sel('device', DEVICES.map((d) => [d.id, d.label]), true)),
      s.device === 'custom' ? [field('Largeur', num('width')), field('Hauteur', num('height')), field('Densité', num('dpr', 0.25))] : null),
      s.device === 'custom' ? chk('mobile', 'Mobile (tactile, viewport mobile)') : null,
      field('User-Agent (vide = celui de l\'appareil)', txt('userAgent', 'Mozilla/5.0 …'))));
    add(el, card('Réseau et processeur', null, h('div', { class: 'opts' }, field('Réseau', sel('network', NETWORKS.map((n) => [n.id, n.label]))), field('Processeur', sel('cpu', [[1, 'Normal'], [4, '4× plus lent'], [6, '6× plus lent'], [20, '20× plus lent']]))), chk('noJs', 'Désactiver JavaScript (recharger la page)')));
    add(el, card('Lieu et langue', null, h('div', { class: 'opts' }, field('Position', sel('geo', PLACES, true)), s.geo === 'custom' ? [field('Latitude', num('lat', 0.0001)), field('Longitude', num('lon', 0.0001))] : null,
      field('Langue', sel('locale', [['', 'Réelle'], ['fr-FR', 'Français (France)'], ['en-US', 'Anglais (États-Unis)'], ['en-GB', 'Anglais (Royaume-Uni)'], ['de-DE', 'Allemand'], ['es-ES', 'Espagnol'], ['it-IT', 'Italien'], ['ja-JP', 'Japonais'], ['ar-SA', 'Arabe']])),
      field('Fuseau horaire', sel('timezone', [['', 'Réel'], ['Europe/Paris', 'Paris'], ['Europe/London', 'Londres'], ['America/New_York', 'New York'], ['America/Los_Angeles', 'Los Angeles'], ['Asia/Tokyo', 'Tokyo'], ['Australia/Sydney', 'Sydney'], ['UTC', 'UTC']])))));
    add(el, card('Affichage et vision', null, h('div', { class: 'opts' }, field('Thème du système', sel('colorScheme', [['', 'Réel'], ['dark', 'Sombre'], ['light', 'Clair']])), field('Vision', sel('vision', VISION))),
      h('div', { class: 'row wrap' }, chk('reducedMotion', 'Animations réduites'), chk('forcedColors', 'Couleurs forcées (contraste élevé)'), chk('print', 'Style d\'impression'))));
  }

  const off = ctx.onTabChange(load);
  load();
  return { unmount: off };
}
