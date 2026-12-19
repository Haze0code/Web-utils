import { trUi } from '../../core/locale.js';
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
    if (!tab || !isInjectable(tab.url)) return ctx.toast(trUi('Open an ordinary web page', "Ouvre une page web ordinaire"), 'error');
    await cmd('rec:start', { tabId: tab.id, url: tab.url, keep });
    ctx.toast(trUi('Recording: use the page now', "Enregistrement en cours : agis dans la page"));
  }

  async function replay() {
    const tab = await getActiveTab();
    if (!tab || !isInjectable(tab.url)) return ctx.toast(trUi('Open an ordinary web page', "Ouvre une page web ordinaire"), 'error');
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
    add(el, card(trUi('Registration', "Enregistrement"), s.recording ? trUi('in progress', "en cours") : s.steps.length + trUi(' step(s)', " étape(s)"),
      h('p', null, s.recording ? trUi('Click, fill in fields, navigate: every action is added below. Passwords are never recorded.', "Clique, remplis des champs, navigue : chaque action est ajoutée ci-dessous. Les mots de passe ne sont jamais enregistrés.") : trUi('Record a journey (login, search, order…) to replay it or turn it into an automated test.', "Enregistre un parcours (connexion, recherche, commande…) pour le rejouer ou en faire un test automatisé.")),
      h('div', { class: 'row wrap' }, s.recording ? btn(trUi('Stop', "Arrêter"), () => cmd('rec:stop'), { kind: 'danger solid', ic: 'stop' }) : [btn(trUi('New recording', "Nouvel enregistrement"), () => start(false), { kind: 'primary', ic: 'record' }), s.steps.length ? btn(trUi('Continue', "Continuer"), () => start(true), { ic: 'record' }) : null],
        !s.recording && s.steps.length ? btn(st.replay && !st.replay.done ? trUi('Playing…', "Lecture…") : trUi('Replay', "Rejouer"), replay, { ic: 'play', disabled: !!(st.replay && !st.replay.done) }) : null,
        st.replay && !st.replay.done ? btn(trUi('Stop playback', "Arrêter la lecture"), () => (st.replay.stop = true), { kind: 'danger' }) : null)));
    if (s.steps.some((x) => x.secret) && !s.recording) add(el, h('label', null, trUi('Password for replay (kept in memory while this screen is open)', "Mot de passe pour la relecture (gardé en mémoire le temps de cet écran)"), h('input', { type: 'password', autocomplete: 'off', value: st.password || '', oninput: (e) => (st.password = e.target.value) })));
    if (s.steps.length) {
      add(el, card(trUi('Steps', "Étapes"), s.steps.length, h('ol', { class: 'steps' }, s.steps.map((x, i) => {
        const r = st.replay && st.replay.results[i];
        const cur = st.replay && !st.replay.done && st.replay.i === i;
        return h('li', { class: 'step' + (r && !r.ok ? ' failed' : '') + (cur ? ' current' : '') },
          h('span', { class: 'kind' }, STEP_LABELS[x.type] || x.type), h('span', { class: 'mono grow' }, trunc(describeStep(x), 110)),
          r ? h('span', { class: r.ok ? 'stats' : 'danger-text' }, r.ok ? '✓' : '✗ ' + r.error) : null,
          s.recording ? null : h('span', { class: 'step-actions' },
            h('button', { class: 'icon-btn', title: trUi('Add a pause after', "Ajouter une pause après"), 'aria-label': trUi('Add a pause', "Ajouter une pause"), onclick: () => edit((l) => l.splice(i + 1, 0, { type: 'wait', ms: 1000 })) }, '⏱'),
            i > 0 ? h('button', { class: 'icon-btn', title: trUi('Move up', "Monter"), 'aria-label': trUi('Move up', "Monter"), onclick: () => edit((l) => l.splice(i - 1, 2, l[i], l[i - 1])) }, '↑') : null,
            h('button', { class: 'icon-btn', title: trUi('Delete', "Supprimer"), 'aria-label': trUi('Delete', "Supprimer"), onclick: () => edit((l) => l.splice(i, 1)) }, '×')));
      }))));
      if (!s.recording) {
        const code = st.fmt === 'pw' ? toPlaywright(s.steps) : st.fmt === 'py' ? toPlaywright(s.steps, { lang: 'python' }) : toPuppeteer(s.steps);
        const ext = st.fmt === 'py' ? 'py' : st.fmt === 'pw' ? 'spec.js' : 'js';
        add(el, card(trUi('Export', "Exporter"), null, seg([['pw', 'Playwright (JS)'], ['py', 'Playwright (Python)'], ['pp', 'Puppeteer']], st.fmt, (v) => ((st.fmt = v), render())), h('pre', { class: 'code' }, code),
          h('div', { class: 'row wrap' }, btn(trUi('Copy', "Copier"), () => copy(ctx, code), { ic: 'copy' }), btn(trUi('Download', "Télécharger"), () => download(fileStem(hostOf((s.steps[0] || {}).url || ''), 'scenario') + '.' + ext, code, 'text/plain'), { ic: 'download' }),
            btn(trUi('Save scenario', "Enregistrer le scénario"), async () => { const name = prompt(trUi('Scenario name:', "Nom du scénario :"), hostOf((s.steps[0] || {}).url || '') || trUi('Scenario', "Scénario")); if (!name) return; st.saved = [{ id: Date.now().toString(36), name, steps: s.steps, at: Date.now() }, ...st.saved].slice(0, 50); await chrome.storage.local.set({ [SAVED]: st.saved }); render(); })),
          small(trUi('Selectors come from the page: add data-testid attributes to your site for stable tests. The password is read from the PASSWORD environment variable.', "Les sélecteurs viennent de la page : préfère ajouter des attributs data-testid à ton site pour des tests stables. Le mot de passe est lu depuis la variable d'environnement MOT_DE_PASSE."))));
      }
    }
    if (st.saved.length) add(el, card(trUi('Saved scenarios', "Scénarios enregistrés"), st.saved.length, h('div', { class: 'reqs' }, st.saved.map((x) => h('div', { class: 'req-line' },
      h('button', { class: 'req', onclick: () => cmd('rec:setSteps', { steps: x.steps }) }, h('span', { class: 'req-top' }, h('b', null, x.name), h('span', { class: 'stats grow-right' }, x.steps.length + trUi(' steps', " étapes"))), h('span', { class: 'req-sub' }, new Date(x.at).toLocaleString(trUi('en-GB', "fr-FR")))),
      h('button', { class: 'icon-btn', title: trUi('Delete', "Supprimer"), 'aria-label': trUi('Delete', "Supprimer"), onclick: async () => { st.saved = st.saved.filter((y) => y.id !== x.id); await chrome.storage.local.set({ [SAVED]: st.saved }); render(); } }, '×'))))));
  }

  const edit = (fn) => { const l = [...st.s.steps]; fn(l); cmd('rec:setSteps', { steps: l }); };
  const listener = (msg) => { if (msg && msg.type === 'rec:changed') load(); return false; };
  chrome.runtime.onMessage.addListener(listener);
  load();
  return { unmount() { chrome.runtime.onMessage.removeListener(listener); if (st.replay) st.replay.stop = true; } };
}
