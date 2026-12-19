import { trUi } from '../../core/locale.js';
// Monitor module: reads a page again at regular intervals and notifies when the chosen area changes.
import { h, clear } from '../../core/dom.js';
import { getActiveTab, isInjectable } from '../../core/page.js';
import { add, card, notice, small, btn, runInPage, trunc } from '../../core/ui.js';
import { pickElement, previewSelector } from '../../core/picker.js';
import { EVERY } from './lib/watch.js';
import { bgCommand } from '../../core/bg.js';

const cmd = async (type, payload = {}) => { const r = await bgCommand(type, payload); return { ...r, items: Array.isArray(r.items) ? r.items : [] }; };

export async function peek() {
  try { const { items } = await cmd('watch:list'); const n = items.reduce((k, x) => k + (x.unseen || 0), 0); return n ? { badge: n } : null; } catch { return null; }
}

export function mount(root, ctx) {
  const st = { items: [], form: null, preview: null, open: new Set() };
  const el = h('div', { class: 'watch stack' });
  add(root, el);

  async function load() { try { st.items = (await cmd('watch:list')).items; } catch (e) { ctx.toast(e.message, 'error'); } render(); }

  function render() {
    clear(el);
    add(el, h('div', { class: 'row' }, h('span', { class: 'stats grow' }, st.items.length + trUi(' page(s) monitored', " page(s) surveillée(s)")), btn(trUi('Monitor this page', "Surveiller cette page"), newForm, { kind: 'primary', ic: 'target' })));
    if (st.form) add(el, formCard());
    if (!st.items.length && !st.form) add(el, notice(trUi('Nothing monitored. Open a page (price, stock, job offer, news…) and click "Monitor this page".', "Aucune surveillance. Ouvre une page (prix, stock, offre d'emploi, actualité…) et clique sur « Surveiller cette page ».")));
    for (const it of st.items) add(el, itemCard(it));
    add(el, small(trUi('The page is read again without cookies, from the browser, while Chrome is open. A notification appears on every change.', "La page est relue sans cookies, depuis le navigateur, tant que Chrome est ouvert. Une notification apparaît à chaque changement.")));
  }

  async function newForm() {
    const tab = await getActiveTab();
    if (!tab || !/^https?:/.test(tab.url || '')) return ctx.toast(trUi('Open a web page first', "Ouvre une page web d'abord"), 'error');
    st.form = { url: tab.url, selector: '', every: 60, label: tab.title || '', tabId: tab.id, webhook: '' };
    st.preview = null;
    render();
  }

  function formCard() {
    const f = st.form;
    const prev = h('div', { class: 'stack' });
    const drawPrev = () => { clear(prev); const p = st.preview; if (!p) return; if (p.error) return add(prev, notice(p.error, 'error')); add(prev, small(p.count + trUi(' element(s) found on the open page', " élément(s) trouvé(s) dans la page ouverte")), p.texts.length ? h('pre', { class: 'code' }, p.texts.join('\n').slice(0, 1500)) : null); };
    const sel = h('input', { type: 'text', placeholder: trUi('CSS or XPath selector (empty = whole page)', "Sélecteur CSS ou XPath (vide = toute la page)"), value: f.selector, oninput: (e) => (f.selector = e.target.value) });
    const test = async () => { if (!f.selector) { st.preview = null; return drawPrev(); } try { st.preview = await runInPage(f.tabId, previewSelector, [f.selector]); } catch (e) { st.preview = { error: e.message }; } drawPrev(); };
    const pick = async () => { const tab = await getActiveTab(); if (!tab || !isInjectable(tab.url)) return; ctx.toast(trUi('Click the area to monitor on the page', "Clique sur la zone à surveiller dans la page")); const r = await runInPage(tab.id, pickElement, [trUi('Click the area to monitor · Esc to cancel', "Clique sur la zone à surveiller · Échap pour annuler")]).catch(() => null); if (r) { f.selector = r.css; sel.value = r.css; test(); } };
    drawPrev();
    return card(trUi('New monitor', "Nouvelle surveillance"), null,
      h('div', { class: 'opts' }, h('label', { class: 'wide' }, trUi('Name', "Nom"), h('input', { type: 'text', value: f.label, oninput: (e) => (f.label = e.target.value) })), h('label', { class: 'wide' }, trUi('Address', "Adresse"), h('input', { type: 'text', value: f.url, oninput: (e) => (f.url = e.target.value) })),
        h('label', null, trUi('Frequency', "Fréquence"), h('select', { onchange: (e) => (f.every = +e.target.value) }, EVERY.map(([v, l]) => h('option', { value: v, selected: f.every === v }, l))))),
      h('label', null, trUi('Monitored area', "Zone surveillée"), sel),
      webhookField(f),
      h('div', { class: 'row wrap' }, btn(trUi('Pick on page', "Choisir dans la page"), pick, { ic: 'target' }), btn(trUi('Test', "Tester"), test)), prev,
      small(trUi('Content loaded later by JavaScript is not seen: choose an area present in the page\'s HTML.', "Le contenu chargé plus tard par JavaScript n'est pas vu : choisis une zone présente dans le code HTML de la page.")),
      h('div', { class: 'row' }, btn(trUi('Create', "Créer"), async () => { try { st.items = (await cmd('watch:add', { url: f.url, selector: f.selector, every: f.every, label: f.label, webhook: f.webhook.trim() })).items; st.form = null; ctx.toast(trUi('Monitor created', "Surveillance créée")); } catch (e) { ctx.toast(e.message, 'error'); } render(); }, { kind: 'primary', ic: 'check' }), btn(trUi('Cancel', "Annuler"), () => ((st.form = null), render()))));
  }

  function itemCard(it) {
    const open = st.open.has(it.id);
    const last = it.checkedAt ? new Date(it.checkedAt).toLocaleString(trUi('en-GB', "fr-FR")) : trUi('never', "jamais");
    return h('section', { class: 'card' },
      h('button', { class: 'ep-head', 'aria-expanded': String(open), onclick: async () => { open ? st.open.delete(it.id) : st.open.add(it.id); if (!open && it.unseen) st.items = (await cmd('watch:update', { id: it.id, patch: { unseen: 0 } })).items; render(); } },
        h('b', { class: 'grow' }, trunc(it.label || it.url, 70)), it.unseen ? h('span', { class: 'badge' }, String(it.unseen)) : null, h('span', { class: 'stats' }, it.paused ? trUi('paused', "en pause") : EVERY.find(([v]) => v === it.every)?.[1] || it.every + ' min')),
      h('div', { class: 'req-sub' }, h('span', { class: 'mono' }, trunc(it.url, 90)), it.selector ? h('span', { class: 'mono' }, ' · ' + trunc(it.selector, 50)) : null),
      it.webhook ? h('div', { class: 'req-sub' }, trUi('Alert: ', "Alerte : ") + hostOfUrl(it.webhook) + (it.webhookError ? ' · ' : ''), it.webhookError ? h('span', { class: 'danger-text' }, it.webhookError) : null) : null,
      h('div', { class: 'req-sub' }, trUi('Last check: ', "Dernière vérification : ") + last, it.lastError ? h('span', { class: 'danger-text' }, trUi(' · error: ', " · erreur : ") + it.lastError) : null),
      open ? h('div', { class: 'stack' },
        it.last ? h('details', { class: 'foot' }, h('summary', null, trUi('Current contents', "Contenu actuel")), h('pre', { class: 'code' }, it.last.value.slice(0, 3000) || trUi('(empty)', "(vide)"))) : null,
        h('details', { class: 'foot' }, h('summary', null, trUi('External alert', "Alerte externe")), webhookField(it, async () => { st.items = (await cmd('watch:update', { id: it.id, patch: { webhook: it.webhook.trim(), webhookError: '' } })).items; ctx.toast(trUi('Alert saved', "Alerte enregistrée")); render(); })),
        it.history.length ? it.history.map((c) => h('div', { class: 'change' }, h('b', null, new Date(c.at).toLocaleString(trUi('en-GB', "fr-FR"))),
          h('div', { class: 'diff' }, c.removed.map((l) => h('div', { class: 'diff-line del' }, h('span', { class: 'diff-mark' }, '−'), h('span', { class: 'diff-text' }, l))), c.added.map((l) => h('div', { class: 'diff-line add' }, h('span', { class: 'diff-mark' }, '+'), h('span', { class: 'diff-text' }, l)))))) : small(trUi('No change since it was created.', "Aucun changement depuis la création.")),
        h('div', { class: 'row wrap' },
          btn(trUi('Check now', "Vérifier maintenant"), async () => { try { st.items = (await cmd('watch:check', { id: it.id })).items; } catch (e) { ctx.toast(e.message, 'error'); } render(); }, { ic: 'refresh' }),
          btn(it.paused ? trUi('Resume', "Reprendre") : trUi('Pause', "Mettre en pause"), async () => { st.items = (await cmd('watch:update', { id: it.id, patch: { paused: !it.paused } })).items; render(); }, { ic: it.paused ? 'play' : 'pause' }),
          h('a', { class: 'btn', href: it.url, target: '_blank', rel: 'noopener noreferrer' }, trUi('Open', "Ouvrir")),
          btn(trUi('Delete', "Supprimer"), async () => { st.items = (await cmd('watch:remove', { id: it.id })).items; render(); }, { kind: 'danger', ic: 'trash' }))) : null);
  }

  const hostOfUrl = (u) => { try { return new URL(u).hostname; } catch { return u; } };
  /** Webhook field (Discord, Slack or any address) with a test button. */
  function webhookField(obj, onSave) {
    const inp = h('input', { type: 'text', class: 'mono', value: obj.webhook || '', placeholder: trUi('https://discord.com/api/webhooks/…  or  https://hooks.slack.com/…', "https://discord.com/api/webhooks/…  ou  https://hooks.slack.com/…"), oninput: (e) => (obj.webhook = e.target.value) });
    const test = async () => {
      const w = (obj.webhook || '').trim();
      if (!/^https:\/\//.test(w)) return ctx.toast(trUi('https:// address expected', "Adresse https:// attendue"), 'error');
      try { await cmd('watch:testWebhook', { webhook: w, url: obj.url }); ctx.toast(trUi('Test message sent', "Message de test envoyé")); } catch (e) { ctx.toast(trUi('Failed: ', "Échec : ") + e.message, 'error'); }
    };
    return h('div', { class: 'stack' }, h('label', null, trUi('External alert (optional)', "Alerte externe (facultatif)"), inp), h('div', { class: 'row' }, btn(trUi('Send a test', "Envoyer un test"), test), onSave ? btn(trUi('Save', "Enregistrer"), onSave, { kind: 'primary' }) : null), small(trUi('On every change, a message is sent to this address (Discord or Slack format recognized, JSON otherwise). Keep it secret: it allows posting to your channel.', "À chaque changement, un message est envoyé à cette adresse (format Discord ou Slack reconnu, JSON sinon). Garde-la secrète : elle permet de publier dans ton salon.")));
  }

  const listener = (msg) => { if (msg && msg.type === 'watch:changed') load(); return false; };
  chrome.runtime.onMessage.addListener(listener);
  load();
  return { unmount() { chrome.runtime.onMessage.removeListener(listener); } };
}
