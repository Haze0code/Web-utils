// Emulation module: device, network, processor, position, language, time zone, colors, vision, JavaScript.
import { h, clear } from '../../core/dom.js';
import { getActiveTab, hostOf } from '../../core/page.js';
import { bgCommand } from '../../core/bg.js';
import { add, card, notice, small, btn } from '../../core/ui.js';
import { DEVICES, NETWORKS, PLACES, VISION, describe } from './lib/presets.js';

const DRAFT = 'emulate:draft';
const blank = () => ({ device: '', width: 400, height: 800, dpr: 2, mobile: true, network: '', cpu: 1, geo: '', lat: 48.8566, lon: 2.3522, locale: '', timezone: '', colorScheme: '', reducedMotion: false, forcedColors: false, print: false, vision: 'none', noJs: false, userAgent: '' });

export async function peek() {
  try { const tab = await getActiveTab(); const r = await bgCommand('emulate:state', { tabId: tab.id }); return r.settings ? { badge: 'on' } : null; } catch { return null; }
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
    if (!st.tab || !/^https?:|^file:/.test(st.tab.url || '')) return ctx.toast('Open an ordinary web page', 'error');
    st.busy = true;
    render();
    try {
      await chrome.storage.local.set({ [DRAFT]: st.s });
      const r = await bgCommand('emulate:apply', { tabId: st.tab.id, settings: st.s });
      st.active = r.settings;
      ctx.toast(r.errors && r.errors.length ? 'Applied, except: ' + r.errors.join('; ') : 'Emulation applied' + (st.s.network || st.s.noJs || st.s.userAgent || st.s.locale ? ': reload the page' : ''), r.errors && r.errors.length ? 'error' : 'info');
    } catch (e) {
      ctx.toast(/another debugger|already attached/i.test(e.message) ? 'DevTools is open on this tab: close it to emulate.' : e.message, 'error');
    }
    st.busy = false;
    render();
  }

  async function reset() {
    try { await bgCommand('emulate:clear', { tabId: st.tab.id }); st.active = null; ctx.toast('Emulation removed'); } catch (e) { ctx.toast(e.message, 'error'); }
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
    add(el, card('Status', st.active ? 'on' : 'no emulation', st.active ? h('p', null, describe(st.active).join(' · ') || 'Default settings') : h('p', null, 'The tab displays normally.'),
      h('div', { class: 'row' }, btn(st.busy ? 'Applying…' : 'Apply to this tab', apply, { kind: 'primary', ic: 'play', disabled: st.busy }), st.active ? btn('Reset everything', reset, { kind: 'danger', ic: 'stop' }) : null),
      small('Uses Chrome\'s debugger: the "debugging" banner stays while emulation is active. Settings only apply to this tab.')));
    add(el, card('Screen and device', null, h('div', { class: 'opts' }, field('Device', sel('device', DEVICES.map((d) => [d.id, d.label]), true)),
      s.device === 'custom' ? [field('Width', num('width')), field('Height', num('height')), field('Density', num('dpr', 0.25))] : null),
      s.device === 'custom' ? chk('mobile', 'Mobile (touch, mobile viewport)') : null,
      field('User-Agent (empty = the device\'s own)', txt('userAgent', 'Mozilla/5.0 …'))));
    add(el, card('Network and processor', null, h('div', { class: 'opts' }, field('Network', sel('network', NETWORKS.map((n) => [n.id, n.label]))), field('Processor', sel('cpu', [[1, 'Normal'], [4, '4× slower'], [6, '6× slower'], [20, '20× slower']]))), chk('noJs', 'Disable JavaScript (reload the page)')));
    add(el, card('Place and language', null, h('div', { class: 'opts' }, field('Location', sel('geo', PLACES, true)), s.geo === 'custom' ? [field('Latitude', num('lat', 0.0001)), field('Longitude', num('lon', 0.0001))] : null,
      field('Language', sel('locale', [['', 'Actual'], ['fr-FR', 'French (France)'], ['en-US', 'English (United States)'], ['en-GB', 'English (United Kingdom)'], ['de-DE', 'German'], ['es-ES', 'Spanish'], ['it-IT', 'Italian'], ['ja-JP', 'Japanese'], ['ar-SA', 'Arabic']])),
      field('Time zone', sel('timezone', [['', 'Actual'], ['Europe/Paris', 'Paris'], ['Europe/London', 'London'], ['America/New_York', 'New York'], ['America/Los_Angeles', 'Los Angeles'], ['Asia/Tokyo', 'Tokyo'], ['Australia/Sydney', 'Sydney'], ['UTC', 'UTC']])))));
    add(el, card('Display and vision', null, h('div', { class: 'opts' }, field('System theme', sel('colorScheme', [['', 'Actual'], ['dark', 'Dark'], ['light', 'Light']])), field('Vision', sel('vision', VISION))),
      h('div', { class: 'row wrap' }, chk('reducedMotion', 'Reduced motion'), chk('forcedColors', 'Forced colors (high contrast)'), chk('print', 'Print style'))));
  }

  const off = ctx.onTabChange(load);
  load();
  return { unmount: off };
}
