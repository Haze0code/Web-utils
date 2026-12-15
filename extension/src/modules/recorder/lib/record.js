// Enregistreur d'actions : script injecté dans la page (autonome), relecture d'une étape, exports.

/** Injecté dans la page (monde isolé) : écoute clics, saisies, choix et Entrée, envoie chaque étape au service d'arrière-plan. */
export function startRecorder() {
  if (window.__wuRec) { window.__wuRec.on = true; return 'déjà actif'; }
  const st = (window.__wuRec = { on: true });
  const esc = (s) => (window.CSS && CSS.escape ? CSS.escape(s) : String(s).replace(/[^\w-]/g, (c) => '\\' + c));
  const unique = (sel) => { try { return document.querySelectorAll(sel).length === 1; } catch { return false; } };
  const selectorOf = (el) => {
    for (const a of ['data-testid', 'data-test', 'data-cy', 'data-qa']) { const v = el.getAttribute(a); if (v && unique(`[${a}="${v}"]`)) return `[${a}="${v}"]`; }
    if (el.id && /^[A-Za-z][\w-]*$/.test(el.id) && unique('#' + el.id)) return '#' + el.id;
    const tag = el.tagName.toLowerCase();
    const name = el.getAttribute('name');
    if (name && unique(`${tag}[name="${name}"]`)) return `${tag}[name="${name}"]`;
    const aria = el.getAttribute('aria-label');
    if (aria && unique(`${tag}[aria-label="${aria}"]`)) return `${tag}[aria-label="${aria}"]`;
    const ph = el.getAttribute('placeholder');
    if (ph && unique(`${tag}[placeholder="${ph}"]`)) return `${tag}[placeholder="${ph}"]`;
    const parts = [];
    let e = el;
    while (e && e.nodeType === 1 && e !== document.body && parts.length < 6) {
      let p = e.tagName.toLowerCase();
      if (e.id && /^[A-Za-z][\w-]*$/.test(e.id)) { parts.unshift('#' + esc(e.id)); break; }
      const cls = [...e.classList].filter((c) => /^[A-Za-z_][\w-]*$/.test(c) && !/active|hover|focus|open|selected|visible/.test(c)).slice(0, 2);
      if (cls.length) p += '.' + cls.join('.');
      const par = e.parentElement;
      if (par && par.querySelectorAll(':scope > ' + p).length > 1) p += `:nth-child(${[...par.children].indexOf(e) + 1})`;
      parts.unshift(p);
      if (unique(parts.join(' > '))) break;
      e = par;
    }
    return parts.join(' > ');
  };
  const target = (ev) => {
    let el = ev.target;
    if (el && el.nodeType !== 1) el = el.parentElement;
    return el && (el.closest('a,button,[role=button],input,select,textarea,label,summary,[onclick]') || el);
  };
  const textOf = (el) => (el.innerText || el.value || el.getAttribute('aria-label') || '').replace(/\s+/g, ' ').trim().slice(0, 60);
  const send = (step) => { if (!st.on) return; try { chrome.runtime.sendMessage({ type: 'rec:step', step: { ...step, url: location.href, at: Date.now() } }); } catch { st.on = false; } };
  document.addEventListener('click', (ev) => {
    const el = target(ev);
    if (!el || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) && !/^(checkbox|radio|submit|button|image)$/.test(el.type)) return;
    if (el.tagName === 'INPUT' && /^(checkbox|radio)$/.test(el.type)) return; // traité par « change »
    send({ type: 'click', selector: selectorOf(el), text: textOf(el), tag: el.tagName.toLowerCase() });
  }, true);
  document.addEventListener('change', (ev) => {
    const el = ev.target;
    if (!el || !el.tagName) return;
    if (el.tagName === 'SELECT') return send({ type: 'select', selector: selectorOf(el), value: el.value, text: (el.selectedOptions[0] || {}).text || '' });
    if (el.type === 'checkbox' || el.type === 'radio') return send({ type: el.checked ? 'check' : 'uncheck', selector: selectorOf(el) });
    if (el.type === 'file') return send({ type: 'upload', selector: selectorOf(el) });
    if (/^(INPUT|TEXTAREA)$/.test(el.tagName)) return send({ type: 'fill', selector: selectorOf(el), value: el.type === 'password' ? '' : el.value, secret: el.type === 'password' });
  }, true);
  document.addEventListener('keydown', (ev) => {
    if (ev.key !== 'Enter' || !ev.target || !/^(INPUT)$/.test(ev.target.tagName)) return;
    const el = ev.target;
    send({ type: 'fill', selector: selectorOf(el), value: el.type === 'password' ? '' : el.value, secret: el.type === 'password' });
    send({ type: 'press', selector: selectorOf(el), key: 'Enter' });
  }, true);
  return 'ok';
}

export function stopRecorder() {
  if (window.__wuRec) window.__wuRec.on = false;
  return true;
}

/** Injecté : rejoue une étape (attend l'élément jusqu'à `timeout` ms). */
export async function replayStep(step, timeout) {
  const t0 = Date.now();
  let el = null;
  while (Date.now() - t0 < timeout) {
    try { el = document.querySelector(step.selector); } catch { return { ok: false, error: 'sélecteur invalide' }; }
    if (el) break;
    await new Promise((r) => setTimeout(r, 150));
  }
  if (!el) return { ok: false, error: 'élément introuvable : ' + step.selector };
  el.scrollIntoView({ block: 'center' });
  const prev = el.style.outline;
  el.style.outline = '3px solid #e5484d';
  setTimeout(() => (el.style.outline = prev), 600);
  const setValue = (v) => {
    const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : el.tagName === 'SELECT' ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
    const d = Object.getOwnPropertyDescriptor(proto, 'value');
    d && d.set ? d.set.call(el, v) : (el.value = v);
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  };
  switch (step.type) {
    case 'click': el.click(); break;
    case 'fill': el.focus(); setValue(step.value ?? ''); break;
    case 'select': setValue(step.value); break;
    case 'check': case 'uncheck': if (el.checked !== (step.type === 'check')) el.click(); break;
    case 'press': {
      for (const type of ['keydown', 'keypress', 'keyup']) el.dispatchEvent(new KeyboardEvent(type, { key: step.key, code: step.key, keyCode: 13, which: 13, bubbles: true }));
      if (step.key === 'Enter' && el.form) el.form.requestSubmit ? el.form.requestSubmit() : el.form.submit();
      break;
    }
    default: return { ok: true, skipped: true };
  }
  return { ok: true };
}

// ---------- Fusion des étapes ----------
/** Ajoute une étape en fusionnant les saisies successives du même champ. */
export function pushStep(steps, step) {
  const last = steps[steps.length - 1];
  if (step.type === 'fill' && last && last.type === 'fill' && last.selector === step.selector) { steps[steps.length - 1] = step; return steps; }
  if (step.type === 'navigate' && last && last.type === 'navigate' && last.url === step.url) return steps;
  steps.push(step);
  return steps;
}

export const STEP_LABELS = { navigate: 'Ouvrir', click: 'Cliquer', fill: 'Saisir', select: 'Choisir', check: 'Cocher', uncheck: 'Décocher', press: 'Touche', upload: 'Fichier', wait: 'Attendre' };

export function describeStep(s) {
  switch (s.type) {
    case 'navigate': return s.url;
    case 'click': return (s.text ? '« ' + s.text + ' » ' : '') + s.selector;
    case 'fill': return s.selector + ' = ' + (s.secret ? '(mot de passe)' : JSON.stringify(s.value));
    case 'select': return s.selector + ' = ' + (s.text || s.value);
    case 'press': return s.key + ' dans ' + s.selector;
    case 'wait': return s.ms + ' ms';
    default: return s.selector || '';
  }
}

// ---------- Exports ----------
const q = (s) => "'" + String(s).replace(/\\/g, '\\\\').replace(/'/g, "\\'") + "'";
const pq = (s) => JSON.stringify(String(s));

export function toPlaywright(steps, { lang = 'js' } = {}) {
  const lines = [];
  let first = true;
  for (const s of steps) {
    if (lang === 'python') {
      const loc = `page.locator(${pq(s.selector)})`;
      if (s.type === 'navigate') lines.push(first ? `    page.goto(${pq(s.url)})` : `    page.wait_for_url(${pq(s.url)})`);
      else if (s.type === 'click') lines.push(`    ${loc}.click()`);
      else if (s.type === 'fill') lines.push(`    ${loc}.fill(${s.secret ? 'os.environ["MOT_DE_PASSE"]' : pq(s.value)})`);
      else if (s.type === 'select') lines.push(`    ${loc}.select_option(${pq(s.value)})`);
      else if (s.type === 'check' || s.type === 'uncheck') lines.push(`    ${loc}.${s.type}()`);
      else if (s.type === 'press') lines.push(`    ${loc}.press(${pq(s.key)})`);
      else if (s.type === 'wait') lines.push(`    page.wait_for_timeout(${+s.ms})`);
    } else {
      const loc = `page.locator(${q(s.selector)})`;
      if (s.type === 'navigate') lines.push(first ? `  await page.goto(${q(s.url)});` : `  await page.waitForURL(${q(s.url)});`);
      else if (s.type === 'click') lines.push(`  await ${loc}.click();`);
      else if (s.type === 'fill') lines.push(`  await ${loc}.fill(${s.secret ? 'process.env.MOT_DE_PASSE' : q(s.value)});`);
      else if (s.type === 'select') lines.push(`  await ${loc}.selectOption(${q(s.value)});`);
      else if (s.type === 'check' || s.type === 'uncheck') lines.push(`  await ${loc}.${s.type}();`);
      else if (s.type === 'press') lines.push(`  await ${loc}.press(${q(s.key)});`);
      else if (s.type === 'wait') lines.push(`  await page.waitForTimeout(${+s.ms});`);
    }
    if (s.type === 'navigate') first = false;
  }
  if (lang === 'python') return `# Script généré par Web-utils (Playwright pour Python)\nimport os\nfrom playwright.sync_api import sync_playwright\n\nwith sync_playwright() as p:\n    browser = p.chromium.launch(headless=False)\n    page = browser.new_page()\n${lines.join('\n')}\n    browser.close()\n`;
  return `// Script généré par Web-utils (Playwright Test)\nimport { test, expect } from '@playwright/test';\n\ntest('scénario enregistré', async ({ page }) => {\n${lines.join('\n')}\n});\n`;
}

export function toPuppeteer(steps) {
  const lines = [];
  let first = true;
  for (const s of steps) {
    const sel = q(s.selector || '');
    if (s.type === 'navigate') lines.push(first ? `  await page.goto(${q(s.url)}, { waitUntil: 'networkidle2' });` : `  await page.waitForNavigation({ waitUntil: 'networkidle2' }).catch(() => {});`);
    else if (s.type === 'click') lines.push(`  await page.waitForSelector(${sel});\n  await page.click(${sel});`);
    else if (s.type === 'fill') lines.push(`  await page.waitForSelector(${sel});\n  await page.$eval(${sel}, (el) => (el.value = ''));\n  await page.type(${sel}, ${s.secret ? 'process.env.MOT_DE_PASSE' : q(s.value)});`);
    else if (s.type === 'select') lines.push(`  await page.select(${sel}, ${q(s.value)});`);
    else if (s.type === 'check' || s.type === 'uncheck') lines.push(`  await page.$eval(${sel}, (el, on) => { if (el.checked !== on) el.click(); }, ${s.type === 'check'});`);
    else if (s.type === 'press') lines.push(`  await page.focus(${sel});\n  await page.keyboard.press(${q(s.key)});`);
    else if (s.type === 'wait') lines.push(`  await new Promise((r) => setTimeout(r, ${+s.ms}));`);
    if (s.type === 'navigate') first = false;
  }
  return `// Script généré par Web-utils (Puppeteer)\nimport puppeteer from 'puppeteer';\n\nconst browser = await puppeteer.launch({ headless: false });\nconst page = await browser.newPage();\n${lines.join('\n')}\nawait browser.close();\n`;
}
