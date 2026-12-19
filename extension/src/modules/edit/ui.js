import { trUi } from '../../core/locale.js';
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
    if (!tab || !isInjectable(tab.url)) throw new Error(trUi('Open an ordinary web page.', "Ouvre une page web ordinaire."));
    return runInPage(tab.id, func, args);
  };
  const safe = (fn) => async () => { try { await fn(); } catch (e) { ctx.toast(e.message, 'error'); } render(); };

  function render() {
    clear(el);
    add(el, card(trUi('Editable text', "Texte modifiable"), st.design ? trUi('on', "actif") : trUi('off', "coupé"), h('p', null, st.design ? trUi('Click on the page and type: every text is editable, like in a word processor.', "Clique dans la page et tape : tous les textes sont modifiables, comme dans un traitement de texte.") : trUi('Makes every text on the page editable, to try out a title, a price or a label.', "Rends tous les textes de la page modifiables pour tester un titre, un prix ou un libellé.")),
      btn(st.design ? trUi('Stop editing', "Arrêter la modification") : trUi('Make the page editable', "Rendre la page modifiable"), safe(async () => (st.design = await run(setDesignMode, [!st.design]))), { kind: st.design ? 'danger' : 'primary' })));
    add(el, card(trUi('Hide elements', "Masquer des éléments"), st.hidden ? st.hidden + trUi(' hidden', " masqué(s)") : null, h('p', null, st.zapping ? trUi('On the page: click the elements to hide, Ctrl+Z to undo, Esc to finish.', "Dans la page : clique sur les éléments à masquer, Ctrl+Z pour annuler, Échap pour terminer.") : trUi('Removes ads, banners or blocks for a clean capture.', "Retire publicités, bandeaux ou blocs pour une capture propre.")),
      h('div', { class: 'row wrap' },
        btn(trUi('Hide by clicking', "Masquer en cliquant"), safe(async () => { st.zapping = true; render(); st.hidden = await run(startZap, ['hide']); st.zapping = false; }), { disabled: st.zapping, ic: 'target' }),
        btn(trUi('Keep a single element', "Garder un seul élément"), safe(async () => { st.zapping = true; render(); st.hidden = await run(startZap, ['isolate']); st.zapping = false; }), { disabled: st.zapping }),
        btn(trUi('Undo last', "Annuler le dernier"), safe(async () => (st.hidden = await run(undoZap, [false]))), { disabled: !st.hidden }),
        btn(trUi('Show everything again', "Tout réafficher"), safe(async () => (st.hidden = await run(undoZap, [true]))), { disabled: !st.hidden }))));
    const find = h('input', { type: 'text', value: st.find, placeholder: trUi('Text to find', "Texte à chercher"), oninput: (e) => (st.find = e.target.value) });
    const repl = h('input', { type: 'text', value: st.repl, placeholder: trUi('Replace with', "Remplacer par"), oninput: (e) => (st.repl = e.target.value) });
    add(el, card(trUi('Replace text', "Remplacer du texte"), null, h('div', { class: 'opts' }, h('label', null, trUi('Find', "Chercher"), find), h('label', null, trUi('Replace with', "Remplacer par"), repl)),
      h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: st.regex, onchange: (e) => (st.regex = e.target.checked) }), trUi('Regular expression', "Expression régulière")),
      btn(trUi('Replace on the page', "Remplacer dans la page"), safe(async () => { const n = await run(replaceText, [st.find, st.repl, st.regex]); ctx.toast(n < 0 ? trUi('Invalid expression', "Expression invalide") : n + trUi(' replacement(s)', " remplacement(s)"), n < 0 ? 'error' : 'info'); }))));
    add(el, card(trUi('Result', "Résultat"), null, h('div', { class: 'row wrap' },
      btn(trUi('Capture the edited page', "Capturer la page modifiée"), () => ctx.open('capture'), { ic: 'capture' }),
      btn(trUi('Download the HTML', "Télécharger le HTML"), safe(async () => { const html = await run(pageHtml, [true]); download(fileStem(hostOf(st.tab.url), 'edited-page') + '.html', html, 'text/html'); }), { ic: 'download' })),
      small(trUi('Changes only apply to this view: reloading the page undoes them. Nothing is sent to the site.', "Les modifications ne valent que pour cet affichage : recharger la page les annule. Rien n'est envoyé au site."))));
  }

  (async () => { try { st.hidden = await run(zapCount); st.design = await run(() => document.designMode === 'on'); } catch { /* page cannot be edited */ } render(); })();
  const off = ctx.onTabChange(() => { st.design = false; st.hidden = 0; render(); });
  return { unmount: off };
}
