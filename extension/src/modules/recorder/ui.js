// Recorder module: record clicks, typing and navigation, replay them, export to Playwright or Puppeteer.
import { h, clear } from '../../core/dom.js';
import { getActiveTab, hostOf, isInjectable, waitForLoad } from '../../core/page.js';
import { bgCommand } from '../../core/bg.js';
import { download, fileStem } from '../../core/export.js';
import { add, card, notice, small, btn, seg, copy, runInPage, trunc } from '../../core/ui.js';
import { STEP_LABELS, describeStep, replayStep, toPlaywright, toPuppeteer } from './lib/record.js';

const SAVED = 'rec:saved';

export async function peek() {
  try { const s = await bgCommand('rec:state'); return s.recording ? { badge: 'REC' } : null; } catch { return null; }
}

export function mount(root, ctx) {
  const st = { s: { recording: false, steps: [] }, saved: [], replay: null, fmt: 'pw', err: '' };
  const el = h('div', { class: 'recorder stack' });
  add(root, el);

  async function load() {
    st.err = '';
    try { st.s = await bgCommand('rec:state'); } catch (e) { st.err = e.message; }
    st.s.steps = Array.isArray(st.s.steps) ? st.s.steps : [];
    st.saved = (await chrome.storage.local.get(SAVED))[SAVED] || [];
    render();
  }
  const cmd = async (type, payload) => { try { st.s = await bgCommand(type, payload); st.s.steps = st.s.steps || []; } catch (e) { ctx.toast(e.message, 'error'); } render(); };

  async function start(keep) {
    const tab = await getActiveTab();
    if (!tab || !isInjectable(tab.url)) return ctx.toast('Open an ordinary web page', 'error');
    await cmd('rec:start', { tabId: tab.id, url: tab.url, keep });
    ctx.toast('Recording: use the page now');
  }

  async function replay() {
    const tab = await getActiveTab();
    if (!tab || !isInjectable(tab.url)) return ctx.toast('Open an ordinary web page', 'error');
    const steps = st.s.steps;
    st.replay = { i: 0, results: [], stop: false };
    render();
    for (let i = 0; i < steps.length && !st.replay.stop; i++) {
      const s = steps[i];
      st.replay.i = i;
      let res;
      try {
        if (s.type === 'navigate') {
          if (i === 0) { await chrome.tabs.update(tab.id, { url: s.url }); await waitForLoad(tab.id, 20000); }
          else await new Promise((r) => setTimeout(r, 800)); // navigation caused by the previous step
          res = { ok: true };
        } else if (s.type === 'wait') { await new Promise((r) => setTimeout(r, +s.ms || 500)); res = { ok: true }; }
        else {
          const before = (await chrome.tabs.get(tab.id)).url;
          res = await runInPage(tab.id, replayStep, [{ ...s, value: s.secret ? (st.password || '') : s.value }, 8000]);
          await new Promise((r) => setTimeout(r, 350));
          const now = await chrome.tabs.get(tab.id);
          if (now.status === 'loading' || now.url !== before) await waitForLoad(tab.id, 20000);
        }
      } catch (e) { res = { ok: false, error: (e && e.message) || String(e) }; }
      st.replay.results[i] = res;
      render();
      if (!res.ok) break;
    }
    st.replay.done = true;
    render();
  }

  function render() {
    clear(el);
    const s = st.s;
    if (st.err) add(el, notice(st.err, 'error'));
    add(el, card('Registration', s.recording ? 'in progress' : s.steps.length + ' step(s)',
      h('p', null, s.recording ? 'Click, fill in fields, navigate: every action is added below. Passwords are never recorded.' : 'Record a journey (login, search, order…) to replay it or turn it into an automated test.'),
      h('div', { class: 'row wrap' }, s.recording ? btn('Stop', () => cmd('rec:stop'), { kind: 'danger solid', ic: 'stop' }) : [btn('New recording', () => start(false), { kind: 'primary', ic: 'record' }), s.steps.length ? btn('Continue', () => start(true), { ic: 'record' }) : null],
        !s.recording && s.steps.length ? btn(st.replay && !st.replay.done ? 'Playing…' : 'Replay', replay, { ic: 'play', disabled: !!(st.replay && !st.replay.done) }) : null,
        st.replay && !st.replay.done ? btn('Stop playback', () => (st.replay.stop = true), { kind: 'danger' }) : null)));
    if (s.steps.some((x) => x.secret) && !s.recording) add(el, h('label', null, 'Password for replay (kept in memory while this screen is open)', h('input', { type: 'password', autocomplete: 'off', value: st.password || '', oninput: (e) => (st.password = e.target.value) })));
    if (s.steps.length) {
      add(el, card('Steps', s.steps.length, h('ol', { class: 'steps' }, s.steps.map((x, i) => {
        const r = st.replay && st.replay.results[i];
        const cur = st.replay && !st.replay.done && st.replay.i === i;
        return h('li', { class: 'step' + (r && !r.ok ? ' failed' : '') + (cur ? ' current' : '') },
          h('span', { class: 'kind' }, STEP_LABELS[x.type] || x.type), h('span', { class: 'mono grow' }, trunc(describeStep(x), 110)),
          r ? h('span', { class: r.ok ? 'stats' : 'danger-text' }, r.ok ? '✓' : '✗ ' + r.error) : null,
          s.recording ? null : h('span', { class: 'step-actions' },
            h('button', { class: 'icon-btn', title: 'Add a pause after', 'aria-label': 'Add a pause', onclick: () => edit((l) => l.splice(i + 1, 0, { type: 'wait', ms: 1000 })) }, '⏱'),
            i > 0 ? h('button', { class: 'icon-btn', title: 'Move up', 'aria-label': 'Move up', onclick: () => edit((l) => l.splice(i - 1, 2, l[i], l[i - 1])) }, '↑') : null,
            h('button', { class: 'icon-btn', title: 'Delete', 'aria-label': 'Delete', onclick: () => edit((l) => l.splice(i, 1)) }, '×')));
      }))));
      if (!s.recording) {
        const code = st.fmt === 'pw' ? toPlaywright(s.steps) : st.fmt === 'py' ? toPlaywright(s.steps, { lang: 'python' }) : toPuppeteer(s.steps);
        const ext = st.fmt === 'py' ? 'py' : st.fmt === 'pw' ? 'spec.js' : 'js';
        add(el, card('Export', null, seg([['pw', 'Playwright (JS)'], ['py', 'Playwright (Python)'], ['pp', 'Puppeteer']], st.fmt, (v) => ((st.fmt = v), render())), h('pre', { class: 'code' }, code),
          h('div', { class: 'row wrap' }, btn('Copy', () => copy(ctx, code), { ic: 'copy' }), btn('Download', () => download(fileStem(hostOf((s.steps[0] || {}).url || ''), 'scenario') + '.' + ext, code, 'text/plain'), { ic: 'download' }),
            btn('Save scenario', async () => { const name = prompt('Scenario name:', hostOf((s.steps[0] || {}).url || '') || 'Scenario'); if (!name) return; st.saved = [{ id: Date.now().toString(36), name, steps: s.steps, at: Date.now() }, ...st.saved].slice(0, 50); await chrome.storage.local.set({ [SAVED]: st.saved }); render(); })),
          small('Selectors come from the page: add data-testid attributes to your site for stable tests. The password is read from the PASSWORD environment variable.')));
      }
    }
    if (st.saved.length) add(el, card('Saved scenarios', st.saved.length, h('div', { class: 'reqs' }, st.saved.map((x) => h('div', { class: 'req-line' },
      h('button', { class: 'req', onclick: () => cmd('rec:setSteps', { steps: x.steps }) }, h('span', { class: 'req-top' }, h('b', null, x.name), h('span', { class: 'stats grow-right' }, x.steps.length + ' steps')), h('span', { class: 'req-sub' }, new Date(x.at).toLocaleString('en-GB'))),
      h('button', { class: 'icon-btn', title: 'Delete', 'aria-label': 'Delete', onclick: async () => { st.saved = st.saved.filter((y) => y.id !== x.id); await chrome.storage.local.set({ [SAVED]: st.saved }); render(); } }, '×'))))));
  }

  const edit = (fn) => { const l = [...st.s.steps]; fn(l); cmd('rec:setSteps', { steps: l }); };
  const listener = (msg) => { if (msg && msg.type === 'rec:changed') load(); return false; };
  chrome.runtime.onMessage.addListener(listener);
  load();
  return { unmount() { chrome.runtime.onMessage.removeListener(listener); if (st.replay) st.replay.stop = true; } };
}
