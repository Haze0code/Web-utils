// "Automatic analysis" setting (panel home) and the card modules show when it is off.
import { h, icon } from './dom.js';

export const AUTO_KEY = 'settings:auto';

export async function readAuto() {
  const r = await chrome.storage.local.get(AUTO_KEY);
  return !!r[AUTO_KEY];
}

/** "Analysis pending" card: nothing is read or sent until the user clicks. */
export function idleCard(label, onRun) {
  return h(
    'section',
    { class: 'card' },
    h('div', { class: 'card-head' }, h('h2', null, 'Automatic analysis is off')),
    h('p', null, 'Nothing has been read on the page. Run the analysis whenever you like, or turn on "Analyze automatically" on the home screen.'),
    h('button', { class: 'btn primary', onclick: onRun }, icon('play', 14), label),
  );
}
