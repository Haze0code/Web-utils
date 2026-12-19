import { h, clear, icon } from '../core/dom.js';
import { trUi as t } from '../core/locale.js';
import { GROUPS, searchModules } from './groups.js';
import { move, normalizeLayout, quickLaunch } from './dashboard.js';

export function customize(modules, prefs, onSave) {
  const byId = new Map(modules.map((m) => [m.id, m]));
  const favs = [...prefs.favs];
  let layout = normalizeLayout(prefs.layout);
  const dialog = h('dialog', { class: 'customize', 'aria-labelledby': 'custom-title', onclose: () => dialog.remove() });
  const title = h('h2', { id: 'custom-title' }, t('Customize home', 'Personnaliser l’accueil'));
  const language = h('select', { id: 'language' },
    h('option', { value: 'auto' }, t('Browser language', 'Langue du navigateur')),
    h('option', { value: 'fr' }, 'Français'), h('option', { value: 'en' }, 'English'));
  language.value = ['fr', 'en'].includes(prefs.language) ? prefs.language : 'auto';
  const options = h('div', { class: 'stack tight' });
  const order = h('div');
  const tools = h('div');
  const count = h('span', { class: 'stats', role: 'status' });
  const filter = h('input', { class: 'home-search', type: 'search', placeholder: t('Filter tools…', 'Filtrer les outils…'),
    'aria-label': t('Filter tools', 'Filtrer les outils'), oninput: drawTools });

  function drawOptions() {
    clear(options);
    for (const [key, label] of [
      ['compact', t('Compact view', 'Affichage compact')],
      ['recent', t('Recent tools', 'Outils récents')],
      ['drop', t('Drop and paste area', 'Zone de dépôt et de collage')],
      ['shortcuts', t('Alt + 1–9 opens a favorite', 'Alt + 1 à 9 ouvre un favori')],
    ]) {
      const box = h('input', { type: 'checkbox', checked: layout[key], onchange: () => {
        layout[key] = box.checked;
        if (key === 'shortcuts') drawOrder();
      } });
      options.append(h('label', { class: 'check' }, box, label));
    }
  }

  function drawOrder() {
    clear(order);
    const launch = quickLaunch(favs, layout);
    function row(list, id, label, prefix) {
      const arrows = [-1, 1].map((delta) => {
        const hint = (delta < 0 ? t('Move up', 'Monter') : t('Move down', 'Descendre')) + ' · ' + label;
        return h('button', { class: 'icon-btn', title: hint, 'aria-label': hint,
          disabled: !list[list.indexOf(id) + delta], onclick: () => {
            move(list, id, delta);
            drawOrder();
            const buttons = order.querySelectorAll('[data-item="' + id + '"] button');
            const next = [...buttons].find((b) => b.title === hint && !b.disabled) || [...buttons].find((b) => !b.disabled);
            next?.focus();
          } }, delta < 0 ? '↑' : '↓');
      });
      return h('div', { class: 'layout-row', dataset: { item: id } }, prefix, h('span', { class: 'grow' }, label), arrows);
    }
    order.append(h('h3', null, t('Favorite order', 'Ordre des favoris')));
    if (!favs.length) order.append(h('small', null, t('Use the stars below to pin a tool.', 'Utilise les étoiles ci-dessous pour épingler un outil.')));
    for (const id of favs) {
      const number = launch.indexOf(id) + 1;
      order.append(row(favs, id, byId.get(id).name, number ? h('kbd', null, 'Alt ' + number) :
        layout.hidden.includes(id) ? h('small', null, t('Hidden', 'Masqué')) : null));
    }
    order.append(h('h3', null, t('Section order', 'Ordre des rubriques')));
    for (const id of layout.order) order.append(row(layout.order, id, GROUPS.find((g) => g.id === id).label));
  }

  function updateCount() {
    count.textContent = (modules.length - layout.hidden.length) + ' / ' + modules.length;
  }
  function drawTools() {
    clear(tools);
    updateCount();
    const matches = searchModules(modules, filter.value.trim());
    if (!matches.length) tools.append(h('small', null, t('No results.', 'Aucun résultat.')));
    for (const m of matches) {
      const box = h('input', { type: 'checkbox', checked: !layout.hidden.includes(m.id), onchange: () => {
        if (box.checked) layout.hidden = layout.hidden.filter((id) => id !== m.id);
        else layout.hidden.push(m.id);
        updateCount();
        drawOrder();
      } });
      const star = h('button', { onclick: () => {
        if (favs.includes(m.id)) favs.splice(favs.indexOf(m.id), 1);
        else favs.push(m.id);
        updateStar();
        drawOrder();
      } }, icon('star', 16));
      function updateStar() {
        const on = favs.includes(m.id);
        star.className = on ? 'star on' : 'star';
        star.setAttribute('aria-pressed', String(on));
        star.title = (on ? t('Unpin', 'Désépingler') : t('Pin', 'Épingler')) + ' · ' + m.name;
        star.setAttribute('aria-label', star.title);
      }
      updateStar();
      tools.append(h('div', { class: 'layout-row' }, h('label', { class: 'check grow' }, box, m.name), star));
    }
  }
  const error = h('small', { role: 'alert' });
  const save = h('button', { class: 'btn primary', onclick: async () => {
    save.disabled = true;
    try {
      await onSave({ layout, favs, language: language.value });
      dialog.close();
    } catch (e) { error.textContent = e.message; save.disabled = false; }
  } }, t('Apply', 'Appliquer'));
  const reset = h('button', { class: 'btn', onclick: () => {
    layout = normalizeLayout();
    filter.value = '';
    drawOptions(); drawOrder(); drawTools();
  } }, t('Reset layout', 'Réinitialiser la vue'));
  const cancel = h('button', { class: 'btn', onclick: () => dialog.close() }, t('Cancel', 'Annuler'));
  dialog.append(title, h('div', { class: 'layout-body' },
    h('label', { class: 'field' }, 'Langue / Language', language),
    options, order,
    h('div', { class: 'layout-filter' }, h('div', { class: 'row' }, h('h3', { class: 'grow' }, t('Visible tools', 'Outils visibles')), count), filter),
    h('small', null, t('Hidden tools stay available via Ctrl+K. Background features keep running.',
      'Les outils masqués restent accessibles avec Ctrl+K. Les fonctions en arrière-plan restent actives.')),
    tools), h('footer', null, error, reset, cancel, save));
  drawOptions(); drawOrder(); drawTools();
  document.body.append(dialog);
  dialog.showModal();
}
