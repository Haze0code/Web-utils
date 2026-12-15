// Réglage « Analyse automatique » (accueil du panneau) et carte affichée par les modules quand il est coupé.
import { h, icon } from './dom.js';

export const AUTO_KEY = 'settings:auto';

export async function readAuto() {
  const r = await chrome.storage.local.get(AUTO_KEY);
  return !!r[AUTO_KEY];
}

/** Carte « analyse en attente » : rien n'est lu ni envoyé tant que l'utilisateur n'a pas cliqué. */
export function idleCard(label, onRun) {
  return h(
    'section',
    { class: 'card' },
    h('div', { class: 'card-head' }, h('h2', null, 'Analyse automatique désactivée')),
    h('p', null, 'Rien n\'a été lu sur la page. Lance l\'analyse quand tu veux, ou active « Analyser automatiquement » sur l\'écran d\'accueil.'),
    h('button', { class: 'btn primary', onclick: onRun }, icon('play', 14), label),
  );
}
