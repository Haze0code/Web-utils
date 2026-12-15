// Formulaires : collecte et actions dans la page (fonctions autonomes), données de test (fonctions pures).

export function collectForms() {
  const labelOf = (el) => {
    if (el.id) { const l = document.querySelector(`label[for="${CSS.escape(el.id)}"]`); if (l) return l.textContent.trim(); }
    const p = el.closest('label');
    if (p) return p.textContent.trim();
    return el.getAttribute('aria-label') || el.getAttribute('placeholder') || '';
  };
  const fieldsOf = (root) => [...root.querySelectorAll('input,select,textarea,button[name]')].map((el, i) => ({
    i, tag: el.tagName.toLowerCase(), type: (el.type || el.tagName).toLowerCase(), name: el.name || '', id: el.id || '', label: labelOf(el).replace(/\s+/g, ' ').slice(0, 80),
    value: el.type === 'password' ? (el.value ? '••••' : '') : String(el.value || '').slice(0, 300), required: !!el.required, disabled: !!el.disabled, readonly: !!el.readOnly,
    placeholder: el.getAttribute('placeholder') || '', autocomplete: el.getAttribute('autocomplete') || '', pattern: el.getAttribute('pattern') || '', min: el.getAttribute('min') || '', max: el.getAttribute('max') || '', maxlength: el.maxLength > 0 ? el.maxLength : null,
    checked: !!el.checked, options: el.tagName === 'SELECT' ? [...el.options].slice(0, 50).map((o) => ({ value: o.value, text: o.text.trim() })) : null, hidden: el.type === 'hidden' || el.offsetParent === null,
  }));
  const forms = [...document.forms].map((f, i) => ({ index: i, id: f.id, name: f.getAttribute('name') || '', action: f.action || location.href, method: (f.getAttribute('method') || 'get').toLowerCase(), enctype: f.enctype, novalidate: f.noValidate, target: f.target, fields: fieldsOf(f), visible: f.offsetParent !== null }));
  const orphans = [...document.querySelectorAll('input,select,textarea')].filter((el) => !el.form && el.type !== 'hidden');
  return { url: location.href, forms, orphans: orphans.length };
}

/** Remplit un formulaire : values = { indexDuChamp: valeur | true/false pour les cases }. */
export function fillForm(formIndex, values) {
  const f = document.forms[formIndex];
  if (!f) return false;
  const fields = [...f.querySelectorAll('input,select,textarea,button[name]')];
  const setter = (el, v) => {
    const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : el.tagName === 'SELECT' ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
    const desc = Object.getOwnPropertyDescriptor(proto, 'value');
    desc && desc.set ? desc.set.call(el, v) : (el.value = v);
  };
  let n = 0;
  for (const [i, v] of Object.entries(values)) {
    const el = fields[+i];
    if (!el || el.disabled) continue;
    if (el.type === 'checkbox' || el.type === 'radio') el.checked = !!v;
    else setter(el, v);
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    n++;
  }
  return n;
}

/** Affiche ou masque les champs cachés (type=hidden) de toute la page. */
export function revealHidden(on) {
  if (on) {
    for (const el of document.querySelectorAll('input[type=hidden]')) {
      el.dataset.wuHidden = '1';
      el.type = 'text';
      el.style.outline = '2px dashed #e5484d';
      el.title = 'Champ caché : ' + (el.name || el.id || '(sans nom)');
    }
    return document.querySelectorAll('[data-wu-hidden]').length;
  }
  for (const el of document.querySelectorAll('[data-wu-hidden]')) { el.type = 'hidden'; el.style.outline = ''; delete el.dataset.wuHidden; }
  return 0;
}

export function highlightForm(i) {
  document.querySelectorAll('[data-wu-form]').forEach((e) => { e.style.outline = ''; delete e.dataset.wuForm; });
  const f = document.forms[i];
  if (!f) return false;
  f.dataset.wuForm = '1';
  f.style.outline = '3px solid #e5484d';
  f.scrollIntoView({ block: 'center', behavior: 'smooth' });
  return true;
}

// ---------- Données de test ----------
const pick = (arr, r) => arr[Math.floor(r() * arr.length)];
const FIRST = ['Camille', 'Louis', 'Inès', 'Hugo', 'Léa', 'Noah', 'Chloé', 'Jules'];
const LAST = ['Martin', 'Bernard', 'Dubois', 'Durand', 'Lefèvre', 'Moreau', 'Garnier', 'Roux'];
const CITY = [['Paris', '75011'], ['Lyon', '69003'], ['Nantes', '44000'], ['Lille', '59000'], ['Bordeaux', '33000']];
const STREET = ['rue des Lilas', 'avenue de la République', 'boulevard Voltaire', 'rue du Moulin'];

/** Valeur plausible pour un champ, d'après son type, son nom, son autocomplete et ses contraintes. */
export function testValue(field, rand = Math.random) {
  const k = (field.name + ' ' + field.id + ' ' + field.autocomplete + ' ' + field.label + ' ' + field.placeholder).toLowerCase();
  const t = field.type;
  const first = pick(FIRST, rand), last = pick(LAST, rand), [city, zip] = pick(CITY, rand);
  const num = (a, b) => String(Math.floor(a + rand() * (b - a + 1)));
  if (t === 'checkbox' || t === 'radio') return field.required || /cgu|terms|accept|consent|rgpd/.test(k);
  if (field.options && field.options.length) { const o = field.options.find((x) => x.value && !/^(choisir|select|--)/i.test(x.text)); return o ? o.value : field.options[0].value; }
  if (t === 'email' || /e-?mail|courriel/.test(k)) return `test+${num(100, 999)}@example.com`;
  if (t === 'password' || /pass|mot de passe|mdp/.test(k)) return 'Test-' + Math.random().toString(36).slice(2, 10) + '!9';
  if (t === 'tel' || /phone|tel|mobile|portable/.test(k)) return '06' + num(10000000, 99999999);
  if (t === 'url' || /website|site|url/.test(k)) return 'https://example.com';
  if (t === 'date') return new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10);
  if (t === 'datetime-local') return new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 16);
  if (t === 'time') return '14:30';
  if (t === 'month') return new Date().toISOString().slice(0, 7);
  if (t === 'color') return '#336699';
  if (t === 'number' || t === 'range') { const a = field.min !== '' ? +field.min : 1, b = field.max !== '' ? +field.max : Math.max(a + 10, 10); return num(a, b); }
  if (/birth|naissance|bday/.test(k)) return '1990-05-14';
  if (/given|first|prenom|prénom|fname/.test(k)) return first;
  if (/family|last|surname|nom de famille|lname/.test(k)) return last;
  if (/^(name|nom)\b|full.?name|nom complet|\bname\b/.test(k)) return first + ' ' + last;
  if (/zip|postal|cp\b|code postal/.test(k)) return zip;
  if (/city|ville|locality/.test(k)) return city;
  if (/country|pays/.test(k)) return 'France';
  if (/address|adresse|street|rue/.test(k)) return num(1, 120) + ' ' + pick(STREET, rand);
  if (/company|société|societe|entreprise|organization/.test(k)) return 'Exemple SARL';
  if (/siret/.test(k)) return '73282932000074';
  if (/user|login|pseudo|identifiant/.test(k)) return 'test_' + num(1000, 9999);
  if (/search|recherche|\bq\b/.test(k)) return 'test';
  if (field.tag === 'textarea' || /message|comment|description/.test(k)) return 'Message de test envoyé avec Web-utils.';
  let v = 'Test';
  if (field.maxlength && v.length > field.maxlength) v = v.slice(0, field.maxlength);
  return v;
}

/** Valeurs de test pour tous les champs modifiables. */
export function testValues(form, rand) {
  const out = {};
  for (const f of form.fields) {
    if (f.disabled || f.readonly || f.type === 'hidden' || f.type === 'submit' || f.type === 'button' || f.type === 'reset' || f.type === 'file' || f.type === 'image' || f.tag === 'button') continue;
    if (f.type === 'radio' && Object.keys(out).some((i) => form.fields[i].type === 'radio' && form.fields[i].name === f.name)) continue;
    out[f.i] = testValue(f, rand);
  }
  return out;
}

/** Brouillon pour le module Requêtes à partir d'un formulaire (valeurs actuelles de la page). */
export function formToDraft(form, base) {
  const d = base;
  d.method = form.method === 'post' ? 'POST' : 'GET';
  const pairs = form.fields.filter((f) => f.name && !f.disabled && !['submit', 'button', 'reset', 'file', 'image'].includes(f.type) && f.tag !== 'button' && (!['checkbox', 'radio'].includes(f.type) || f.checked)).map((f) => ({ on: true, k: f.name, v: f.type === 'password' ? '' : ['checkbox', 'radio'].includes(f.type) ? f.value || 'on' : f.value }));
  try { const u = new URL(form.action); if (d.method === 'GET') { d.params = pairs; u.search = ''; } d.url = u.href; } catch { d.url = form.action; }
  if (d.method === 'POST') { d.bodyType = 'form'; d.form = pairs; }
  d.name = 'Formulaire ' + (form.name || form.id || '#' + (form.index + 1));
  return d;
}
