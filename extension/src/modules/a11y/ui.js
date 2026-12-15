// Module Accessibilité : contrôles WCAG automatiques, mise en évidence dans la page, testeur de contraste.
import { h, clear } from '../../core/dom.js';
import { hostOf } from '../../core/page.js';
import { downloadJson, fileStem } from '../../core/export.js';
import { add, card, stat, statsRow, notice, small, btn, seg, scoreOf, runInPage, pageTool, trunc } from '../../core/ui.js';
import { recordScore } from '../../core/history.js';
import { auditA11y, contrast, highlight, toFindings } from './lib/a11y.js';

export async function peek() { return null; }

export async function analyseA11y(tab) {
  const res = await runInPage(tab.id, auditA11y, [40]);
  const list = toFindings(res);
  const weighted = list.flatMap((f) => (f.items.length ? f.items.slice(0, 5).map(() => f) : [f]));
  return { res, list, score: scoreOf(weighted), host: hostOf(tab.url) };
}

export function mount(root, ctx) {
  const ui = { view: 'issues', open: new Set(), fg: '#555555', bg: '#ffffff' };
  const show = async (sel) => { try { const ok = await runInPage(tool.api.st.tab.id, highlight, [sel]); if (!ok) ctx.toast('Élément introuvable (la page a changé ?)', 'error'); } catch (e) { ctx.toast(e.message, 'error'); } };
  const tool = pageTool(root, ctx, {
    cls: 'a11y',
    label: 'Contrôler l\'accessibilité',
    collect: async (tab) => { const r = await analyseA11y(tab); recordScore(tab.url, 'a11y', r.score).catch(() => {}); return r; },
    render(body, r) {
      const n = (s) => r.list.filter((f) => f.sev === s).reduce((k, f) => k + Math.max(1, f.items.length), 0);
      add(body, statsRow(stat(r.score + '/100', 'score'), stat(n('danger'), 'bloquants'), stat(n('warn'), 'à corriger'), stat(r.res.checkedText, 'textes testés')));
      add(body, seg([['issues', 'Problèmes', r.list.length], ['contrast', 'Testeur de contraste']], ui.view, (v) => ((ui.view = v), tool.api.redraw())));
      if (ui.view === 'issues') {
        if (!r.list.length) add(body, notice('Aucun problème détecté automatiquement.'));
        for (const f of r.list) {
          const open = ui.open.has(f.id);
          add(body, h('section', { class: 'card finding-card sev-' + f.sev },
            h('button', { class: 'ep-head', 'aria-expanded': String(open), onclick: () => (open ? ui.open.delete(f.id) : ui.open.add(f.id), tool.api.redraw()) }, h('span', { class: 'sev' }, { danger: 'Bloquant', warn: 'À corriger', info: 'Conseil' }[f.sev]), h('b', { class: 'grow' }, f.title), h('span', { class: 'stats' }, f.ref)),
            open ? h('div', { class: 'stack' }, f.fix ? small(f.fix) : null, f.items.map((it) => h('div', { class: 'a11y-item' }, h('div', { class: 'grow' }, h('code', { class: 'mono' }, trunc(it.sel, 90)), it.extra ? h('small', null, trunc(it.extra, 140)) : null), btn('Voir', () => show(it.sel), { ic: 'target' })))) : null));
        }
        add(body, h('div', { class: 'row' }, btn('Effacer la mise en évidence', () => show(''), {}), btn('Exporter (JSON)', () => downloadJson(fileStem(r.host, 'accessibilite'), { url: r.res.url, score: r.score, constats: r.list }), { ic: 'download' })));
        add(body, small('Les tests automatiques ne repèrent qu\'environ un tiers des problèmes : la navigation au clavier et au lecteur d\'écran reste nécessaire.'));
      } else {
        const out = h('div', { class: 'stack' });
        const draw = () => {
          clear(out);
          let ratio;
          try { ratio = contrast(ui.fg, ui.bg); } catch { return; }
          const ok = (min) => (ratio >= min ? 'Conforme' : 'Insuffisant');
          add(out, h('div', { class: 'contrast-sample', style: `color:${ui.fg};background:${ui.bg}` }, h('b', null, 'Texte d\'exemple'), h('span', null, 'Petit texte de démonstration')),
            statsRow(stat(ratio.toFixed(2) + ':1', 'rapport'), stat(ok(4.5), 'AA texte'), stat(ok(3), 'AA grand texte'), stat(ok(7), 'AAA')));
        };
        const pick = (k) => h('label', null, k === 'fg' ? 'Texte' : 'Fond', h('input', { type: 'color', value: ui[k], oninput: (e) => ((ui[k] = e.target.value), draw()) }));
        add(body, card('Contraste de deux couleurs', null, h('div', { class: 'row' }, pick('fg'), pick('bg')), out));
        draw();
      }
    },
    foot: 'Contrôles faits dans la page ouverte. « Voir » encadre l\'élément en rouge.',
  });
  return { unmount() { tool.unmount(); if (tool.api.st.tab) runInPage(tool.api.st.tab.id, highlight, ['']).catch(() => {}); } };
}
