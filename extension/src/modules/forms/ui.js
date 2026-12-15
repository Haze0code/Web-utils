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
    label: 'List forms',
    collect: (t) => runInPage(t.id, collectForms),
    render(body, d) {
      const fields = d.forms.reduce((n, f) => n + f.fields.length, 0);
      add(body, statsRow(stat(d.forms.length, 'forms'), stat(fields, 'fields'), stat(d.forms.reduce((n, f) => n + f.fields.filter((x) => x.type === 'hidden').length, 0), 'hidden'), stat(d.orphans, 'outside any form')));
      add(body, h('div', { class: 'row wrap' }, btn(ui.revealed ? 'Hide hidden fields' : 'Show hidden fields', async () => { ui.revealed = !ui.revealed; await act(revealHidden, [ui.revealed], (n) => (ui.revealed ? n + ' field(s) shown' : 'Fields hidden again')); tool.api.redraw(); })));
      if (!d.forms.length) return add(body, notice('No <form> on this page.' + (d.orphans ? ` ${d.orphans} field(s) outside any form (often handled in JavaScript).` : '')));
      for (const f of d.forms) {
        const open = ui.open.has(f.index);
        const title = f.name || f.id || 'Formulaire ' + (f.index + 1);
        add(body, h('section', { class: 'card' },
          h('button', { class: 'ep-head', 'aria-expanded': String(open), onclick: () => (open ? ui.open.delete(f.index) : ui.open.add(f.index), tool.api.redraw()) }, h('span', { class: 'method' }, f.method.toUpperCase()), h('b', { class: 'grow' }, title), h('span', { class: 'stats' }, f.fields.length + ' fields')),
          open ? h('div', { class: 'stack' },
            kv([['Action', h('span', { class: 'mono' }, trunc(f.action, 140))], ['Encoding', f.enctype], ['Browser validation', f.novalidate ? 'Disabled (novalidate)' : 'Active'], f.target ? ['Target', f.target] : null, ['Visible', f.visible ? 'Yes' : 'No']]),
            h('div', { class: 'tbl-wrap' }, h('table', null, h('thead', null, h('tr', null, ['Name', 'Type', 'Label', 'Value', 'Rules'].map((x) => h('th', null, x)))),
              h('tbody', null, f.fields.map((x) => h('tr', null, h('td', { class: 'mono' }, x.name || x.id || '—'), h('td', null, x.type + (x.hidden ? ' (hidden)' : '')), h('td', null, trunc(x.label, 40)), h('td', { class: 'mono' }, trunc(x.options ? x.options.map((o) => o.value).join(' | ') : x.value, 60)),
                h('td', null, [x.required ? 'required' : '', x.pattern ? 'motif ' + x.pattern : '', x.min || x.max ? `${x.min}…${x.max}` : '', x.maxlength ? '≤ ' + x.maxlength : '', x.autocomplete ? 'ac=' + x.autocomplete : ''].filter(Boolean).join(', '))))))),
            h('div', { class: 'row wrap' },
              btn('Fill with test data', async () => { await act(fillForm, [f.index, testValues(f)], (n) => n + ' field(s) filled'); tool.api.analyse(); }, { kind: 'primary' }),
              btn('Show on page', () => act(highlightForm, [f.index]), { ic: 'target' }),
              btn('Open in Requests', async () => { await setPending(formToDraft(f, blankDraft())); ctx.open('requests'); }, { ic: 'requests' }),
              btn('Copy as JSON', () => copy(ctx, JSON.stringify(Object.fromEntries(f.fields.filter((x) => x.name).map((x) => [x.name, x.value])), null, 2)), { ic: 'copy' })),
          ) : null));
      }
      add(body, small('Filling sends nothing: the form is only filled in on the page. The data is fictitious (@example.com emails). "Open in Requests" prepares the request without sending it.'));
    },
    foot: 'Reads the forms on the open page. Passwords already typed are never read.',
  });
  return { unmount() { tool.unmount(); if (tab()) { runInPage(tab().id, highlightForm, [-1]).catch(() => {}); if (ui.revealed) runInPage(tab().id, revealHidden, [false]).catch(() => {}); } } };
}
