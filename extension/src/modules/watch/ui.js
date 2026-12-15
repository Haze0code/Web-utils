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
    add(el, h('div', { class: 'row' }, h('span', { class: 'stats grow' }, st.items.length + ' page(s) monitored'), btn('Monitor this page', newForm, { kind: 'primary', ic: 'target' })));
    if (st.form) add(el, formCard());
    if (!st.items.length && !st.form) add(el, notice('Nothing monitored. Open a page (price, stock, job offer, news…) and click "Monitor this page".'));
    for (const it of st.items) add(el, itemCard(it));
    add(el, small('The page is read again without cookies, from the browser, while Chrome is open. A notification appears on every change.'));
  }

  async function newForm() {
    const tab = await getActiveTab();
    if (!tab || !/^https?:/.test(tab.url || '')) return ctx.toast('Open a web page first', 'error');
    st.form = { url: tab.url, selector: '', every: 60, label: tab.title || '', tabId: tab.id, webhook: '' };
    st.preview = null;
    render();
  }

  function formCard() {
    const f = st.form;
    const prev = h('div', { class: 'stack' });
    const drawPrev = () => { clear(prev); const p = st.preview; if (!p) return; if (p.error) return add(prev, notice(p.error, 'error')); add(prev, small(p.count + ' element(s) found on the open page'), p.texts.length ? h('pre', { class: 'code' }, p.texts.join('\n').slice(0, 1500)) : null); };
    const sel = h('input', { type: 'text', placeholder: 'CSS or XPath selector (empty = whole page)', value: f.selector, oninput: (e) => (f.selector = e.target.value) });
    const test = async () => { if (!f.selector) { st.preview = null; return drawPrev(); } try { st.preview = await runInPage(f.tabId, previewSelector, [f.selector]); } catch (e) { st.preview = { error: e.message }; } drawPrev(); };
    const pick = async () => { const tab = await getActiveTab(); if (!tab || !isInjectable(tab.url)) return; ctx.toast('Click the area to monitor on the page'); const r = await runInPage(tab.id, pickElement, ['Click the area to monitor · Esc to cancel']).catch(() => null); if (r) { f.selector = r.css; sel.value = r.css; test(); } };
    drawPrev();
    return card('New monitor', null,
      h('div', { class: 'opts' }, h('label', { class: 'wide' }, 'Name', h('input', { type: 'text', value: f.label, oninput: (e) => (f.label = e.target.value) })), h('label', { class: 'wide' }, 'Address', h('input', { type: 'text', value: f.url, oninput: (e) => (f.url = e.target.value) })),
        h('label', null, 'Frequency', h('select', { onchange: (e) => (f.every = +e.target.value) }, EVERY.map(([v, l]) => h('option', { value: v, selected: f.every === v }, l))))),
      h('label', null, 'Monitored area', sel),
      webhookField(f),
      h('div', { class: 'row wrap' }, btn('Pick on page', pick, { ic: 'target' }), btn('Test', test)), prev,
      small('Content loaded later by JavaScript is not seen: choose an area present in the page\'s HTML.'),
      h('div', { class: 'row' }, btn('Create', async () => { try { st.items = (await cmd('watch:add', { url: f.url, selector: f.selector, every: f.every, label: f.label, webhook: f.webhook.trim() })).items; st.form = null; ctx.toast('Monitor created'); } catch (e) { ctx.toast(e.message, 'error'); } render(); }, { kind: 'primary', ic: 'check' }), btn('Cancel', () => ((st.form = null), render()))));
  }

  function itemCard(it) {
    const open = st.open.has(it.id);
    const last = it.checkedAt ? new Date(it.checkedAt).toLocaleString('en-GB') : 'never';
    return h('section', { class: 'card' },
      h('button', { class: 'ep-head', 'aria-expanded': String(open), onclick: async () => { open ? st.open.delete(it.id) : st.open.add(it.id); if (!open && it.unseen) st.items = (await cmd('watch:update', { id: it.id, patch: { unseen: 0 } })).items; render(); } },
        h('b', { class: 'grow' }, trunc(it.label || it.url, 70)), it.unseen ? h('span', { class: 'badge' }, String(it.unseen)) : null, h('span', { class: 'stats' }, it.paused ? 'paused' : EVERY.find(([v]) => v === it.every)?.[1] || it.every + ' min')),
      h('div', { class: 'req-sub' }, h('span', { class: 'mono' }, trunc(it.url, 90)), it.selector ? h('span', { class: 'mono' }, ' · ' + trunc(it.selector, 50)) : null),
      it.webhook ? h('div', { class: 'req-sub' }, 'Alert: ' + hostOfUrl(it.webhook) + (it.webhookError ? ' · ' : ''), it.webhookError ? h('span', { class: 'danger-text' }, it.webhookError) : null) : null,
      h('div', { class: 'req-sub' }, 'Last check: ' + last, it.lastError ? h('span', { class: 'danger-text' }, ' · error: ' + it.lastError) : null),
      open ? h('div', { class: 'stack' },
        it.last ? h('details', { class: 'foot' }, h('summary', null, 'Current contents'), h('pre', { class: 'code' }, it.last.value.slice(0, 3000) || '(empty)')) : null,
        h('details', { class: 'foot' }, h('summary', null, 'External alert'), webhookField(it, async () => { st.items = (await cmd('watch:update', { id: it.id, patch: { webhook: it.webhook.trim(), webhookError: '' } })).items; ctx.toast('Alert saved'); render(); })),
        it.history.length ? it.history.map((c) => h('div', { class: 'change' }, h('b', null, new Date(c.at).toLocaleString('en-GB')),
          h('div', { class: 'diff' }, c.removed.map((l) => h('div', { class: 'diff-line del' }, h('span', { class: 'diff-mark' }, '−'), h('span', { class: 'diff-text' }, l))), c.added.map((l) => h('div', { class: 'diff-line add' }, h('span', { class: 'diff-mark' }, '+'), h('span', { class: 'diff-text' }, l)))))) : small('No change since it was created.'),
        h('div', { class: 'row wrap' },
          btn('Check now', async () => { try { st.items = (await cmd('watch:check', { id: it.id })).items; } catch (e) { ctx.toast(e.message, 'error'); } render(); }, { ic: 'refresh' }),
          btn(it.paused ? 'Resume' : 'Pause', async () => { st.items = (await cmd('watch:update', { id: it.id, patch: { paused: !it.paused } })).items; render(); }, { ic: it.paused ? 'play' : 'pause' }),
          h('a', { class: 'btn', href: it.url, target: '_blank', rel: 'noopener noreferrer' }, 'Open'),
          btn('Delete', async () => { st.items = (await cmd('watch:remove', { id: it.id })).items; render(); }, { kind: 'danger', ic: 'trash' }))) : null);
  }

  const hostOfUrl = (u) => { try { return new URL(u).hostname; } catch { return u; } };
  /** Webhook field (Discord, Slack or any address) with a test button. */
  function webhookField(obj, onSave) {
    const inp = h('input', { type: 'text', class: 'mono', value: obj.webhook || '', placeholder: 'https://discord.com/api/webhooks/…  or  https://hooks.slack.com/…', oninput: (e) => (obj.webhook = e.target.value) });
    const test = async () => {
      const w = (obj.webhook || '').trim();
      if (!/^https:\/\//.test(w)) return ctx.toast('https:// address expected', 'error');
      try { await cmd('watch:testWebhook', { webhook: w, url: obj.url }); ctx.toast('Test message sent'); } catch (e) { ctx.toast('Failed: ' + e.message, 'error'); }
    };
    return h('div', { class: 'stack' }, h('label', null, 'External alert (optional)', inp), h('div', { class: 'row' }, btn('Send a test', test), onSave ? btn('Save', onSave, { kind: 'primary' }) : null), small('On every change, a message is sent to this address (Discord or Slack format recognized, JSON otherwise). Keep it secret: it allows posting to your channel.'));
  }

  const listener = (msg) => { if (msg && msg.type === 'watch:changed') load(); return false; };
  chrome.runtime.onMessage.addListener(listener);
  load();
  return { unmount() { chrome.runtime.onMessage.removeListener(listener); } };
}
