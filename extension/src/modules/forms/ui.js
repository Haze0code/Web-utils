// Module Formulaires : champs, validation, remplissage avec des données de test, champs cachés, envoi simulé dans Requêtes.
import { h } from '../../core/dom.js';
import { add, card, stat, statsRow, notice, kv, small, btn, copy, runInPage, pageTool, trunc } from '../../core/ui.js';
import { blankDraft } from '../requests/lib/draft.js';
import { setPending } from '../requests/lib/store.js';
import { collectForms, fillForm, formToDraft, highlightForm, revealHidden, testValues } from './lib/forms.js';

export async function peek() { return null; }

export function mount(root, ctx) {
  const ui = { open: new Set([0]), revealed: false };
  const tab = () => tool.api.st.tab;
  const act = async (func, args, msg) => { try { const r = await runInPage(tab().id, func, args); if (msg) ctx.toast(typeof msg === 'function' ? msg(r) : msg); return r; } catch (e) { ctx.toast(e.message, 'error'); } };
  const tool = pageTool(root, ctx, {
    cls: 'forms',
    label: 'Lister les formulaires',
    collect: (t) => runInPage(t.id, collectForms),
    render(body, d) {
      const fields = d.forms.reduce((n, f) => n + f.fields.length, 0);
      add(body, statsRow(stat(d.forms.length, 'formulaires'), stat(fields, 'champs'), stat(d.forms.reduce((n, f) => n + f.fields.filter((x) => x.type === 'hidden').length, 0), 'cachés'), stat(d.orphans, 'hors formulaire')));
      add(body, h('div', { class: 'row wrap' }, btn(ui.revealed ? 'Masquer les champs cachés' : 'Afficher les champs cachés', async () => { ui.revealed = !ui.revealed; await act(revealHidden, [ui.revealed], (n) => (ui.revealed ? n + ' champ(s) affiché(s)' : 'Champs remasqués')); tool.api.redraw(); })));
      if (!d.forms.length) return add(body, notice('Aucun formulaire <form> sur cette page.' + (d.orphans ? ` ${d.orphans} champ(s) hors formulaire (souvent gérés en JavaScript).` : '')));
      for (const f of d.forms) {
        const open = ui.open.has(f.index);
        const title = f.name || f.id || 'Formulaire ' + (f.index + 1);
        add(body, h('section', { class: 'card' },
          h('button', { class: 'ep-head', 'aria-expanded': String(open), onclick: () => (open ? ui.open.delete(f.index) : ui.open.add(f.index), tool.api.redraw()) }, h('span', { class: 'method' }, f.method.toUpperCase()), h('b', { class: 'grow' }, title), h('span', { class: 'stats' }, f.fields.length + ' champs')),
          open ? h('div', { class: 'stack' },
            kv([['Action', h('span', { class: 'mono' }, trunc(f.action, 140))], ['Encodage', f.enctype], ['Validation navigateur', f.novalidate ? 'Désactivée (novalidate)' : 'Active'], f.target ? ['Cible', f.target] : null, ['Visible', f.visible ? 'Oui' : 'Non']]),
            h('div', { class: 'tbl-wrap' }, h('table', null, h('thead', null, h('tr', null, ['Nom', 'Type', 'Étiquette', 'Valeur', 'Règles'].map((x) => h('th', null, x)))),
              h('tbody', null, f.fields.map((x) => h('tr', null, h('td', { class: 'mono' }, x.name || x.id || '—'), h('td', null, x.type + (x.hidden ? ' (caché)' : '')), h('td', null, trunc(x.label, 40)), h('td', { class: 'mono' }, trunc(x.options ? x.options.map((o) => o.value).join(' | ') : x.value, 60)),
                h('td', null, [x.required ? 'requis' : '', x.pattern ? 'motif ' + x.pattern : '', x.min || x.max ? `${x.min}…${x.max}` : '', x.maxlength ? '≤ ' + x.maxlength : '', x.autocomplete ? 'ac=' + x.autocomplete : ''].filter(Boolean).join(', '))))))),
            h('div', { class: 'row wrap' },
              btn('Remplir avec des données de test', async () => { await act(fillForm, [f.index, testValues(f)], (n) => n + ' champ(s) rempli(s)'); tool.api.analyse(); }, { kind: 'primary' }),
              btn('Montrer dans la page', () => act(highlightForm, [f.index]), { ic: 'target' }),
              btn('Ouvrir dans Requêtes', async () => { await setPending(formToDraft(f, blankDraft())); ctx.open('requests'); }, { ic: 'requests' }),
              btn('Copier en JSON', () => copy(ctx, JSON.stringify(Object.fromEntries(f.fields.filter((x) => x.name).map((x) => [x.name, x.value])), null, 2)), { ic: 'copy' })),
          ) : null));
      }
      add(body, small('Le remplissage n\'envoie rien : le formulaire est seulement rempli dans la page. Les données sont fictives (e-mails en @example.com). « Ouvrir dans Requêtes » prépare la requête sans l\'envoyer.'));
    },
    foot: 'Lit les formulaires de la page ouverte. Les mots de passe déjà saisis ne sont jamais lus.',
  });
  return { unmount() { tool.unmount(); if (tab()) { runInPage(tab().id, highlightForm, [-1]).catch(() => {}); if (ui.revealed) runInPage(tab().id, revealHidden, [false]).catch(() => {}); } } };
}
