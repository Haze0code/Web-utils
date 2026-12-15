// Module Édition : modifier le texte de la page, masquer ou isoler des éléments, remplacer du texte, exporter le résultat.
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
    if (!tab || !isInjectable(tab.url)) throw new Error('Ouvre une page web ordinaire.');
    return runInPage(tab.id, func, args);
  };
  const safe = (fn) => async () => { try { await fn(); } catch (e) { ctx.toast(e.message, 'error'); } render(); };

  function render() {
    clear(el);
    add(el, card('Texte modifiable', st.design ? 'actif' : 'coupé', h('p', null, st.design ? 'Clique dans la page et tape : tous les textes sont modifiables, comme dans un traitement de texte.' : 'Rends tous les textes de la page modifiables pour tester un titre, un prix ou un libellé.'),
      btn(st.design ? 'Arrêter la modification' : 'Rendre la page modifiable', safe(async () => (st.design = await run(setDesignMode, [!st.design]))), { kind: st.design ? 'danger' : 'primary' })));
    add(el, card('Masquer des éléments', st.hidden ? st.hidden + ' masqué(s)' : null, h('p', null, st.zapping ? 'Dans la page : clique sur les éléments à masquer, Ctrl+Z pour annuler, Échap pour terminer.' : 'Retire publicités, bandeaux ou blocs pour une capture propre.'),
      h('div', { class: 'row wrap' },
        btn('Masquer en cliquant', safe(async () => { st.zapping = true; render(); st.hidden = await run(startZap, ['hide']); st.zapping = false; }), { disabled: st.zapping, ic: 'target' }),
        btn('Garder un seul élément', safe(async () => { st.zapping = true; render(); st.hidden = await run(startZap, ['isolate']); st.zapping = false; }), { disabled: st.zapping }),
        btn('Annuler le dernier', safe(async () => (st.hidden = await run(undoZap, [false]))), { disabled: !st.hidden }),
        btn('Tout réafficher', safe(async () => (st.hidden = await run(undoZap, [true]))), { disabled: !st.hidden }))));
    const find = h('input', { type: 'text', value: st.find, placeholder: 'Texte à chercher', oninput: (e) => (st.find = e.target.value) });
    const repl = h('input', { type: 'text', value: st.repl, placeholder: 'Remplacer par', oninput: (e) => (st.repl = e.target.value) });
    add(el, card('Remplacer du texte', null, h('div', { class: 'opts' }, h('label', null, 'Chercher', find), h('label', null, 'Remplacer par', repl)),
      h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: st.regex, onchange: (e) => (st.regex = e.target.checked) }), 'Expression régulière'),
      btn('Remplacer dans la page', safe(async () => { const n = await run(replaceText, [st.find, st.repl, st.regex]); ctx.toast(n < 0 ? 'Expression invalide' : n + ' remplacement(s)', n < 0 ? 'error' : 'info'); }))));
    add(el, card('Résultat', null, h('div', { class: 'row wrap' },
      btn('Capturer la page modifiée', () => ctx.open('capture'), { ic: 'capture' }),
      btn('Télécharger le HTML', safe(async () => { const html = await run(pageHtml, [true]); download(fileStem(hostOf(st.tab.url), 'page-modifiee') + '.html', html, 'text/html'); }), { ic: 'download' })),
      small('Les modifications ne valent que pour cet affichage : recharger la page les annule. Rien n\'est envoyé au site.')));
  }

  (async () => { try { st.hidden = await run(zapCount); st.design = await run(() => document.designMode === 'on'); } catch { /* page non modifiable */ } render(); })();
  const off = ctx.onTabChange(() => { st.design = false; st.hidden = 0; render(); });
  return { unmount: off };
}
