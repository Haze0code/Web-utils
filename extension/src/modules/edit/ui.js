// Editing module: change the page's text, hide or isolate elements, replace text, export the result.
import { h, clear } from '../../core/dom.js';
import { getActiveTab, hostOf, isInjectable } from '../../core/page.js';
import { download, fileStem } from '../../core/export.js';
import { add, card, notice, small, btn, runInPage } from '../../core/ui.js';
import { pageHtml, replaceText, setDesignMode, startZap, undoZap, zapCount } from './lib/edit.js';

export async function peek() { return null; }

export function mount(root, ctx) {
  const st = { tab: null, design: false, zapping: false, hidden: 0, find: '', repl: '', regex: false };
  const el = h('div', { class: 'edit stack' });
  add(root, el);
  const run = async (func, args = []) => {
    const tab = (st.tab = await getActiveTab());
    if (!tab || !isInjectable(tab.url)) throw new Error('Open an ordinary web page.');
    return runInPage(tab.id, func, args);
  };
  const safe = (fn) => async () => { try { await fn(); } catch (e) { ctx.toast(e.message, 'error'); } render(); };

  function render() {
    clear(el);
    add(el, card('Editable text', st.design ? 'on' : 'off', h('p', null, st.design ? 'Click on the page and type: every text is editable, like in a word processor.' : 'Makes every text on the page editable, to try out a title, a price or a label.'),
      btn(st.design ? 'Stop editing' : 'Make the page editable', safe(async () => (st.design = await run(setDesignMode, [!st.design]))), { kind: st.design ? 'danger' : 'primary' })));
    add(el, card('Hide elements', st.hidden ? st.hidden + ' hidden' : null, h('p', null, st.zapping ? 'On the page: click the elements to hide, Ctrl+Z to undo, Esc to finish.' : 'Removes ads, banners or blocks for a clean capture.'),
      h('div', { class: 'row wrap' },
        btn('Hide by clicking', safe(async () => { st.zapping = true; render(); st.hidden = await run(startZap, ['hide']); st.zapping = false; }), { disabled: st.zapping, ic: 'target' }),
        btn('Keep a single element', safe(async () => { st.zapping = true; render(); st.hidden = await run(startZap, ['isolate']); st.zapping = false; }), { disabled: st.zapping }),
        btn('Undo last', safe(async () => (st.hidden = await run(undoZap, [false]))), { disabled: !st.hidden }),
        btn('Show everything again', safe(async () => (st.hidden = await run(undoZap, [true]))), { disabled: !st.hidden }))));
    const find = h('input', { type: 'text', value: st.find, placeholder: 'Text to find', oninput: (e) => (st.find = e.target.value) });
    const repl = h('input', { type: 'text', value: st.repl, placeholder: 'Replace with', oninput: (e) => (st.repl = e.target.value) });
    add(el, card('Replace text', null, h('div', { class: 'opts' }, h('label', null, 'Find', find), h('label', null, 'Replace with', repl)),
      h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: st.regex, onchange: (e) => (st.regex = e.target.checked) }), 'Regular expression'),
      btn('Replace on the page', safe(async () => { const n = await run(replaceText, [st.find, st.repl, st.regex]); ctx.toast(n < 0 ? 'Invalid expression' : n + ' replacement(s)', n < 0 ? 'error' : 'info'); }))));
    add(el, card('Result', null, h('div', { class: 'row wrap' },
      btn('Capture the edited page', () => ctx.open('capture'), { ic: 'capture' }),
      btn('Download the HTML', safe(async () => { const html = await run(pageHtml, [true]); download(fileStem(hostOf(st.tab.url), 'edited-page') + '.html', html, 'text/html'); }), { ic: 'download' })),
      small('Changes only apply to this view: reloading the page undoes them. Nothing is sent to the site.')));
  }

  (async () => { try { st.hidden = await run(zapCount); st.design = await run(() => document.designMode === 'on'); } catch { /* page cannot be edited */ } render(); })();
  const off = ctx.onTabChange(() => { st.design = false; st.hidden = 0; render(); });
  return { unmount: off };
}
