import { french as uiFrench, trUi } from '../../core/locale.js';
// Forms module: fields, validation, filling in with test data, hidden fields, simulated submission in Requests.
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
    label: trUi('List forms', "Lister les formulaires"),
    collect: (t) => runInPage(t.id, collectForms),
    render(body, d) {
      const fields = d.forms.reduce((n, f) => n + f.fields.length, 0);
      add(body, statsRow(stat(d.forms.length, trUi('forms', "formulaires")), stat(fields, trUi('fields', "champs")), stat(d.forms.reduce((n, f) => n + f.fields.filter((x) => x.type === 'hidden').length, 0), trUi('hidden', "cachés")), stat(d.orphans, trUi('outside any form', "hors formulaire"))));
      add(body, h('div', { class: 'row wrap' }, btn(ui.revealed ? trUi('Hide hidden fields', "Masquer les champs cachés") : trUi('Show hidden fields', "Afficher les champs cachés"), async () => { ui.revealed = !ui.revealed; await act(revealHidden, [ui.revealed], (n) => (ui.revealed ? n + trUi(' field(s) shown', " champ(s) affiché(s)") : trUi('Fields hidden again', "Champs remasqués"))); tool.api.redraw(); })));
      if (!d.forms.length) return add(body, notice(trUi('No <form> on this page.', "Aucun formulaire <form> sur cette page.") + (d.orphans ? (uiFrench ? ` ${d.orphans} champ(s) hors formulaire (souvent gérés en JavaScript).` : ` ${d.orphans} field(s) outside any form (often handled in JavaScript).`) : '')));
      for (const f of d.forms) {
        const open = ui.open.has(f.index);
        const title = f.name || f.id || 'Formulaire ' + (f.index + 1);
        add(body, h('section', { class: 'card' },
          h('button', { class: 'ep-head', 'aria-expanded': String(open), onclick: () => (open ? ui.open.delete(f.index) : ui.open.add(f.index), tool.api.redraw()) }, h('span', { class: 'method' }, f.method.toUpperCase()), h('b', { class: 'grow' }, title), h('span', { class: 'stats' }, f.fields.length + trUi(' fields', " champs"))),
          open ? h('div', { class: 'stack' },
            kv([['Action', h('span', { class: 'mono' }, trunc(f.action, 140))], [trUi('Encoding', "Encodage"), f.enctype], [trUi('Browser validation', "Validation navigateur"), f.novalidate ? trUi('Disabled (novalidate)', "Désactivée (novalidate)") : 'Active'], f.target ? [trUi('Target', "Cible"), f.target] : null, ['Visible', f.visible ? trUi('Yes', "Oui") : trUi('No', "Non")]]),
            h('div', { class: 'tbl-wrap' }, h('table', null, h('thead', null, h('tr', null, [trUi('Name', "Nom"), 'Type', trUi('Label', "Étiquette"), trUi('Value', "Valeur"), trUi('Rules', "Règles")].map((x) => h('th', null, x)))),
              h('tbody', null, f.fields.map((x) => h('tr', null, h('td', { class: 'mono' }, x.name || x.id || '—'), h('td', null, x.type + (x.hidden ? trUi(' (hidden)', " (caché)") : '')), h('td', null, trunc(x.label, 40)), h('td', { class: 'mono' }, trunc(x.options ? x.options.map((o) => o.value).join(' | ') : x.value, 60)),
                h('td', null, [x.required ? trUi('required', "requis") : '', x.pattern ? 'motif ' + x.pattern : '', x.min || x.max ? `${x.min}…${x.max}` : '', x.maxlength ? '≤ ' + x.maxlength : '', x.autocomplete ? 'ac=' + x.autocomplete : ''].filter(Boolean).join(', '))))))),
            h('div', { class: 'row wrap' },
              btn(trUi('Fill with test data', "Remplir avec des données de test"), async () => { await act(fillForm, [f.index, testValues(f)], (n) => n + trUi(' field(s) filled', " champ(s) rempli(s)")); tool.api.analyse(); }, { kind: 'primary' }),
              btn(trUi('Show on page', "Montrer dans la page"), () => act(highlightForm, [f.index]), { ic: 'target' }),
              btn(trUi('Open in Requests', "Ouvrir dans Requêtes"), async () => { await setPending(formToDraft(f, blankDraft())); ctx.open('requests'); }, { ic: 'requests' }),
              btn(trUi('Copy as JSON', "Copier en JSON"), () => copy(ctx, JSON.stringify(Object.fromEntries(f.fields.filter((x) => x.name).map((x) => [x.name, x.value])), null, 2)), { ic: 'copy' })),
          ) : null));
      }
      add(body, small(trUi('Filling sends nothing: the form is only filled in on the page. The data is fictitious (@example.com emails). "Open in Requests" prepares the request without sending it.', "Le remplissage n'envoie rien : le formulaire est seulement rempli dans la page. Les données sont fictives (e-mails en @example.com). « Ouvrir dans Requêtes » prépare la requête sans l'envoyer.")));
    },
    foot: trUi('Reads the forms on the open page. Passwords already typed are never read.', "Lit les formulaires de la page ouverte. Les mots de passe déjà saisis ne sont jamais lus."),
  });
  return { unmount() { tool.unmount(); if (tab()) { runInPage(tab().id, highlightForm, [-1]).catch(() => {}); if (ui.revealed) runInPage(tab().id, revealHidden, [false]).catch(() => {}); } } };
}
