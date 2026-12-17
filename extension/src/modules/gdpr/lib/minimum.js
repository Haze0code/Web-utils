// Only act on explicit choices in a bounded cookie dialog. No site code is evaluated.
const normalize = (s) => (s || '').normalize('NFD').replace(/\p{M}/gu, '')
  .toLowerCase().replace(/[’'–-]/g, ' ').replace(/\s+/g, ' ').replace(/[.!…]+$/, '').trim();

export const containers = [
  '#onetrust-banner-sdk', '#onetrust-pc-sdk', '#didomi-host', '#CybotCookiebotDialog',
  '#qc-cmp2-container', '.qc-cmp2-container', '.qc-cmp2-ui', '#usercentrics-root',
  '#cookie-banner', '#cookie-consent', '#cookie-settings', '.cookie-banner', '.cookie-consent',
  '[id*="cookie" i][id*="banner" i]', '[class*="cookie" i][class*="banner" i]',
  '[id*="cookie" i][id*="consent" i]', '[role="dialog"]', '[role="alertdialog"]', 'dialog[open]'
].join(',');

const reject = /^(?:(?:tout refuser|refuser tout|tout rejeter|rejeter tout|refuser|je refuse|refuser (?:tous )?les cookies(?: non essentiels)?|continuer sans accepter|continuer sans consentir|non merci,? continuer sans accepter|refuser et continuer)|(?:reject|decline|deny|refuse)(?: all)?(?: cookies| optional cookies| non essential cookies)?|continue without accepting|alle ablehnen|alles ablehnen|rechazar (?:todo|todas|todas las cookies)|rifiuta tutt[oi]|rejeitar tod[oa]s|alles weigeren)$/;
const necessary = /^(?:(?:accepter |autoriser )?(?:uniquement )?(?:les )?(?:cookies )?(?:strictement )?(?:necessaires|essentiels)(?: uniquement)?|(?:accept |allow |use )?(?:only )?(?:strictly )?(?:necessary|essential)(?: cookies)?(?: only)?|nur (?:notwendige|erforderliche)(?: cookies)?|solo (?:cookies )?necesarias|solo cookie necessari|apenas (?:cookies )?necessarios|alleen noodzakelijke cookies)$/;
const manage = /^(?:personnaliser(?: mes choix)?|gerer (?:mes |les )?(?:choix|preferences|cookies)|parametrer(?: les cookies)?|parametres des cookies|(?:manage|customize|customise|change)(?: cookie)? (?:preferences|options|choices|settings|cookies|consent)|cookie settings|customi[sz]e|einstellungen|configurar cookies|personalizar|gestisci preferenze)$/;
const save = /^(?:(?:enregistrer|valider|confirmer|sauvegarder)(?: (?:mes |les )?(?:choix|preferences|parametres|la selection))?|(?:save|confirm|apply)(?: (?:my )?(?:preferences|choices|settings|selection))?|auswahl speichern|guardar preferencias|salva preferenze)$/;
const legal = /\b(?:cgu|cgv|conditions (?:generales|d utilisation)|terms (?:and conditions|& conditions|of (?:use|service))|terms|tos|legal agreement|vertrag|terminos y condiciones|contrat|contract|purchase|payer|acheter|abonnement|subscribe and|subscription|age verification|confirm (?:my |your )?age)\b/;
const cookie = /\bcookies?\b/;
const provider = /^(?:onetrust-(?:banner|pc)-sdk|didomi-host|CybotCookiebotDialog|qc-cmp2-container|usercentrics-root)$/;
const toggles = 'input[type="checkbox"],[role="switch"],[role="checkbox"]';
const buttons = 'button,[role="button"],input[type="button"],a[href="#"]';
const visible = (el) => !el.closest('[hidden],[inert],[aria-hidden="true"]') &&
  el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) && el.getClientRects().length > 0;
const disabled = (el) => el.matches(':disabled,[aria-disabled="true"]');
const label = (el) => normalize(el.innerText?.trim() || el.value || el.getAttribute('aria-label'));
const essential = /\b(?:essential|essentiels?|necessaires?|necessary|required|obligatoires?|always active|toujours actif|notwendig|necesarias?|necessari)\b/;
const optional = /\b(?:analytics|analytique[s]?|analyse|statisti(?:cs|ques)|performance|mesure|audience|marketing|publicite|publicitaires?|advertising|ads|targeting|ciblage|personnalis\w*|personali[sz]\w*|preferences|functionality|functional|fonctionnels?|social|reseaux sociaux|partenaires|partners|geolocalisation|geolocation|localisation|tracking|suivi|legitimate interest[s]?|interets? legitimes?|newsletter|notifications?|communications? commerciales?|profilage|profiling|optional|facultatifs?)\b/;
const inverse = /\b(?:opt out|i object|je m oppose|s opposer|opposition|do not (?:sell|share))\b/;

function toggleDecision(el) {
  const name = normalize(el.getAttribute('aria-label') ||
    Array.from(el.labels || [], (label) => label.innerText).join(' ') ||
    el.getAttribute('aria-labelledby')?.split(/\s+/).map((id) => el.getRootNode().getElementById(id)?.innerText).join(' ') ||
    el.innerText);
  if (!name || legal.test(name) || el.closest('form') || el.hasAttribute('form')) return;
  if (essential.test(name) && !/\b(?:non|not) (?:essential|essentiel|necessaire|necessary)/.test(name)) {
    return disabled(el) ? 'skip' : undefined;
  }
  const oppose = inverse.test(name);
  if (oppose && /\b(?:allow|agree|accept|autoriser|accepter|disable|desactiver)\b/.test(name)) return;
  if (!oppose && (!optional.test(name) || /\b(?:not|no|never|non|ne pas|desactiver|disable|refuser|reject|sans|decline)\b/.test(name))) return;
  const state = el.matches('input') ? (el.indeterminate ? null : el.checked)
    : ({ true: true, false: false })[el.getAttribute('aria-checked')];
  if (typeof state !== 'boolean') return;
  if (state === oppose) return 'skip';
  return !disabled(el) && visible(el) ? 'switch' : undefined;
}

export function decide(root) {
  if (!visible(root) || root.closest('[contenteditable="true"],form') || root.isContentEditable) return;
  const scope = root.shadowRoot || root;
  const body = normalize(scope.host ? scope.textContent : root.innerText);
  if ((!cookie.test(body) && !provider.test(root.id) && !root.closest('#didomi-host,#qc-cmp2-container')) ||
      legal.test(body) || body.length > 30000 ||
      scope.querySelector('input:not([type="checkbox"],[type="button"],[type="hidden"]),textarea,select,[role="radio"]')) return;
  const actions = Array.from(scope.querySelectorAll(buttons)).filter((el) =>
    visible(el) && !disabled(el) && !el.closest('form,a[href]:not([href="#"])') &&
    !el.hasAttribute('form') && !el.matches('[aria-haspopup],[aria-expanded],[aria-pressed]'));
  if (actions.some((el) => legal.test(label(el)) || legal.test(normalize(el.getAttribute('aria-label'))))) return;
  const find = (pattern) => actions.find((el) => {
    const aria = normalize(el.getAttribute('aria-label'));
    return pattern.test(label(el)) && (!aria || pattern.test(aria));
  });
  const refusal = find(reject);
  if (refusal) return { action: 'reject', el: refusal };
  const minimum = find(necessary);
  if (minimum && !/^(?:necessary|essential|necessaires|essentiels)(?: cookies)?$/.test(label(minimum))) return { action: 'necessary', el: minimum };
  const controls = [...scope.querySelectorAll(toggles)];
  if (!controls.some(visible) && !find(save)) {
    const more = find(manage);
    if (more) return { action: 'manage', el: more };
    return;
  }
  const confirm = find(save);
  if (!confirm || controls.length > 40 || scope.querySelector('[aria-expanded="false"]')) return;
  const states = controls.map(toggleDecision);
  if (states.includes(undefined)) return;
  const i = states.indexOf('switch');
  if (i !== -1) return { action: 'adjust', el: controls[i] };
  if (controls.some((el) => !disabled(el))) return { action: 'save', el: confirm };
}
