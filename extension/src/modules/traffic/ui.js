import { trUi } from '../../core/locale.js';
// Interface of the Traffic module: capture, filterable list, domains, endpoints, request details, exports.
import { h, clear, icon } from '../../core/dom.js';
import { getActiveTab, hostOf, isInjectable } from '../../core/page.js';
import { download, fileStem } from '../../core/export.js';
import { command, loadLatest, loadBodies, loadBodiesFor, loadFrames, onChanged } from './client.js';
import { applyFilters, domainStats, endpointStats, summary, isThirdParty } from './lib/analysis.js';
import { BODY_STATE_LABEL, TYPE_LABELS, fmtBytes, fmtMs, fmtTime, headerEntries, pathOf, prettyBody, queryOf, statusClass, statusLabel, typeGroup } from './lib/format.js';
import { buildHar, buildJson } from './lib/har.js';
import { toCurl, toFetch, toPython } from './lib/snippets.js';
import { draftFromRecord } from '../requests/lib/draft.js';
import { setPending } from '../requests/lib/store.js';
import { ruleFromRecord } from '../mock/lib/rules.js';
import { compareSessions } from './lib/compare.js';
import * as tdb from '../../background/traffic/db.js';

const add = (parent, ...nodes) => (parent.append(...nodes.flat().filter(Boolean)), parent);
const SAVED_KEY = 'traffic:savedFilters';
const PAGE_SIZE = 150;
const BODY_DISPLAY_MAX = 200_000;
const STATUS_OPTIONS = [['all', trUi('All statuses', "Tous les statuts")], ['2xx', trUi('2xx · success', "2xx · succès")], ['3xx', trUi('3xx · redirect', "3xx · redirection")], ['4xx', trUi('4xx · client error', "4xx · erreur client")], ['5xx', trUi('5xx · server error', "5xx · erreur serveur")], ['err', trUi('Network failures', "Échecs réseau")]];

export async function peek() {
  // No page analysis: the badge only shows that a capture is running.
  const r = await command('traffic:state').catch(() => null);
  return r && r.status === 'active' ? { badge: 'REC' } : null;
}

export function mount(root, ctx) {
  const st = {
    state: null,
    session: null,
    recs: [],
    view: 'list',
    scope: 'tab',
    tabHost: '',
    filters: { text: '', type: 'all', status: 'all', party: 'all', domain: '', endpoint: '' },
    limit: PAGE_SIZE,
    detailId: null,
    detailTab: 'headers',
    detailData: null,
    redact: true,
    confirmClear: false,
  };

  // ---------- Skeleton: independent areas so that fields do not lose focus ----------
  const controlsEl = h('section', { class: 'card' });
  const warningsEl = h('div', { class: 'stack' });
  const summaryEl = h('div', { class: 'stats-row' });
  const tabsEl = h('div', { class: 'seg', role: 'tablist' });
  const filtersEl = buildFilters();
  const chipsEl = h('div', { class: 'row' });
  const contentEl = h('div', { class: 'stack' });
  const compareEl = h('div', { class: 'stack' });
  const exportEl = buildExport();
  const listWrap = h('div', { class: 'stack' }, summaryEl, tabsEl, filtersEl, chipsEl, contentEl, exportEl);
  const detailWrap = h('div', { class: 'stack', hidden: true });
  root.append(h('div', { class: 'traffic stack' }, controlsEl, warningsEl, listWrap, detailWrap));

  // ---------- Data ----------
  async function refreshState() {
    try {
      st.state = await command('traffic:state');
    } catch {
      st.state = null;
    }
  }

  async function reload() {
    const { session, recs } = await loadLatest();
    st.session = session;
    st.recs = recs;
    if (st.detailId && !recs.some((r) => r.id === st.detailId)) closeDetail();
    renderAll();
  }

  async function refresh() {
    await refreshState();
    await reload();
  }

  const filtered = () => applyFilters(st.recs, st.filters);

  // ---------- Commands ----------
  async function run(type, payload, okMessage) {
    try {
      st.state = await command(type, payload);
      if (okMessage) ctx.toast(okMessage);
    } catch (e) {
      ctx.toast(e && e.message ? e.message : String(e), 'error');
    }
    await reload();
  }

  async function start() {
    const tab = await getActiveTab();
    if (st.scope === 'tab' && (!tab || !isInjectable(tab.url))) {
      ctx.toast(trUi('This page cannot be captured. Open an ordinary website.', "Cette page ne peut pas être capturée. Ouvre un site web ordinaire."), 'error');
      return;
    }
    st.filters = { text: '', type: 'all', status: 'all', party: 'all', domain: '', endpoint: '' };
    syncFilterInputs();
    await run('traffic:start', { mode: st.scope, tabId: tab ? tab.id : null });
  }

  function askClear() {
    if (!st.confirmClear) {
      st.confirmClear = true;
      renderControls();
      setTimeout(() => {
        st.confirmClear = false;
        renderControls();
      }, 3500);
      return;
    }
    st.confirmClear = false;
    run('traffic:clear', {}, trUi('Data cleared', "Données effacées"));
  }

  // ---------- Capture controls ----------
  function renderControls() {
    const s = st.state;
    const status = s ? s.status : 'idle';
    const label = status === 'active' ? trUi('Capturing', "Capture en cours") : status === 'paused' ? trUi('Capture paused', "Capture en pause") : st.session ? trUi('Capture stopped', "Capture arrêtée") : trUi('Ready', "Prête");
    const head = h('div', { class: 'rec-line' }, h('span', { class: 'dot ' + status, 'aria-hidden': 'true' }), h('b', null, label), h('span', { class: 'stats' }, st.recs.length ? st.recs.length + trUi(' requests', " requêtes") : ''));
    const body = [head];

    if (status === 'idle') {
      body.push(
        h('label', { class: 'field' }, trUi('Scope', "Portée"), h('select', { onchange: (e) => (st.scope = e.target.value) }, h('option', { value: 'tab', selected: st.scope === 'tab' }, trUi('Current tab', "Onglet actuel") + (st.tabHost ? ' (' + st.tabHost + ')' : '')), h('option', { value: 'all', selected: st.scope === 'all' }, trUi('All tabs', "Tous les onglets")))),
        h('div', { class: 'row' }, h('button', { class: 'btn primary grow', onclick: start }, icon('record'), st.session ? trUi('New capture', "Nouvelle capture") : trUi('Start capture', "Démarrer la capture")), clearButton()),
        h('p', { class: 'stats' }, trUi('Chrome will show a "debugging" banner while the capture is running. Reload the page after starting to capture its loading.', "Chrome affichera une bannière « débogage en cours » tant que la capture tourne. Recharge la page après le démarrage pour capturer son chargement.")),
      );
    } else {
      body.push(
        h(
          'div',
          { class: 'row' },
          status === 'active' ? h('button', { class: 'btn grow', onclick: () => run('traffic:pause') }, icon('pause'), 'Pause') : h('button', { class: 'btn primary grow', onclick: () => run('traffic:resume') }, icon('play'), trUi('Resume', "Reprendre")),
          h('button', { class: 'btn danger solid grow', onclick: () => run('traffic:stop', {}, trUi('Capture stopped', "Capture arrêtée")) }, icon('stop'), trUi('Stop', "Arrêter")),
          clearButton(),
        ),
      );
    }
    add(clear(controlsEl), ...body);
  }

  function clearButton() {
    if (!st.recs.length) return null;
    return h('button', { class: 'btn danger' + (st.confirmClear ? ' solid' : ''), title: trUi('Clear all captured data', "Effacer toutes les données capturées"), onclick: askClear }, icon('trash'), st.confirmClear ? trUi('Confirm deletion', "Confirmer l'effacement") : trUi('Clear', "Effacer"));
  }

  function renderWarnings() {
    clear(warningsEl);
    for (const w of (st.state && st.state.warnings) || []) warningsEl.append(h('p', { class: 'notice error' }, icon('alert'), h('span', null, w)));
  }

  // ---------- Summary ----------
  function renderSummary() {
    clear(summaryEl);
    if (!st.recs.length) return;
    const s = summary(st.recs);
    const stat = (v, l) => h('div', { class: 'stat' }, h('b', null, v), h('span', null, l));
    summaryEl.append(stat(s.count, 'requests'), stat(fmtBytes(s.bytes), 'transferred'), stat(s.errors, 'errors'), stat(s.third, 'to third parties'), stat(s.domains, 'domains'));
  }

  // ---------- Views ----------
  function renderTabs() {
    clear(tabsEl);
    for (const [id, label] of [['list', 'Requests'], ['domains', 'Domains'], ['endpoints', 'Endpoints']]) {
      tabsEl.append(h('button', { class: 'seg-btn', role: 'tab', 'aria-selected': String(st.view === id), onclick: () => ((st.view = id), renderAll()) }, label));
    }
  }

  function buildFilters() {
    const search = h('input', { type: 'search', id: 'tf-text', placeholder: trUi('Filter by URL, method, status…', "Filtrer par URL, méthode, statut…"), 'aria-label': trUi('Filter', "Filtrer"), oninput: (e) => ((st.filters.text = e.target.value), (st.limit = PAGE_SIZE), renderContent()) });
    const type = h('select', { id: 'tf-type', 'aria-label': 'Type', onchange: (e) => ((st.filters.type = e.target.value), (st.limit = PAGE_SIZE), renderContent()) }, h('option', { value: 'all' }, trUi('All types', "Tous les types")), Object.entries(TYPE_LABELS).map(([k, v]) => h('option', { value: k }, v)));
    const status = h('select', { id: 'tf-status', 'aria-label': trUi('Status', "Statut"), onchange: (e) => ((st.filters.status = e.target.value), (st.limit = PAGE_SIZE), renderContent()) }, STATUS_OPTIONS.map(([k, v]) => h('option', { value: k }, v)));
    const party = h('select', { id: 'tf-party', 'aria-label': trUi('Origin', "Origine"), onchange: (e) => ((st.filters.party = e.target.value), (st.limit = PAGE_SIZE), renderContent()) }, h('option', { value: 'all' }, trUi('All origins', "Toutes origines")), h('option', { value: 'first' }, trUi('First party', "1re partie")), h('option', { value: 'third' }, trUi('Third party', "Tiers")));
    const saved = h('select', { id: 'tf-saved', 'aria-label': trUi('Saved filters', "Filtres enregistrés"), onchange: (e) => applySaved(e.target.value) });
    const saveBtn = h('button', { class: 'btn', title: trUi('Save current filters', "Enregistrer les filtres actuels"), onclick: saveFilter }, trUi('Save filter', "Enregistrer le filtre"));
    loadSaved(saved);
    return h('div', { class: 'filters' }, search, h('div', { class: 'opts3' }, type, status, party), h('div', { class: 'row' }, saved, saveBtn));
  }

  // ---------- Saved filters ----------
  async function loadSaved(sel = filtersEl && filtersEl.querySelector('#tf-saved')) {
    const list = (await chrome.storage.local.get(SAVED_KEY))[SAVED_KEY] || [];
    clear(sel);
    sel.append(h('option', { value: '' }, list.length ? trUi('Saved filters…', "Filtres enregistrés…") : trUi('No saved filters', "Aucun filtre enregistré")), ...list.map((f, i) => h('option', { value: String(i) }, f.name)), list.length ? h('option', { value: 'del' }, trUi('Delete a filter…', "Supprimer un filtre…")) : null);
  }
  async function saveFilter() {
    const name = prompt(trUi('Filter name:', "Nom du filtre :"), st.filters.text || st.filters.domain || trUi('My filter', "Mon filtre"));
    if (!name) return;
    const list = (await chrome.storage.local.get(SAVED_KEY))[SAVED_KEY] || [];
    list.push({ name, filters: { ...st.filters } });
    await chrome.storage.local.set({ [SAVED_KEY]: list });
    loadSaved();
    ctx.toast(trUi('Filter saved', "Filtre enregistré"));
  }
  async function applySaved(v) {
    const list = (await chrome.storage.local.get(SAVED_KEY))[SAVED_KEY] || [];
    if (v === 'del') {
      const name = prompt(trUi('Name of the filter to delete:\n', "Nom du filtre à supprimer :\n") + list.map((f) => '· ' + f.name).join('\n'));
      await chrome.storage.local.set({ [SAVED_KEY]: list.filter((f) => f.name !== name) });
      return loadSaved();
    }
    const f = list[+v];
    if (!f) return;
    st.filters = { ...st.filters, ...f.filters };
    st.limit = PAGE_SIZE;
    syncFilterInputs();
    renderAll();
  }

  function syncFilterInputs() {
    const f = st.filters;
    filtersEl.querySelector('#tf-text').value = f.text;
    filtersEl.querySelector('#tf-type').value = f.type;
    filtersEl.querySelector('#tf-status').value = f.status;
    filtersEl.querySelector('#tf-party').value = f.party;
  }

  function renderChips() {
    clear(chipsEl);
    const chip = (label, key) => h('button', { class: 'chip-btn', title: trUi('Remove this filter', "Retirer ce filtre"), onclick: () => ((st.filters[key] = ''), (st.view = 'list'), renderAll()) }, label, h('span', { 'aria-hidden': 'true' }, ' ×'));
    if (st.filters.domain) chipsEl.append(chip(trUi('Domain: ', "Domaine : ") + st.filters.domain, 'domain'));
    if (st.filters.endpoint) chipsEl.append(chip(trUi('Endpoint: ', "Endpoint : ") + st.filters.endpoint, 'endpoint'));
  }

  function requestRow(r) {
    const cls = statusClass(r);
    return h(
      'button',
      { class: 'req', onclick: () => openDetail(r.id) },
      h('span', { class: 'req-top' }, h('b', { class: 'method' }, r.method), h('span', { class: 'status s-' + cls }, statusLabel(r)), h('span', { class: 'path', title: r.url }, pathOf(r.url))),
      h('span', { class: 'req-sub' }, h('span', null, r.domain || '—'), h('span', null, TYPE_LABELS[typeGroup(r)]), h('span', null, fmtBytes(r.encodedLength)), h('span', null, fmtMs(r.durationMs)), isThirdParty(r) ? h('span', { class: 'kind' }, trUi('third party', "tiers")) : null),
    );
  }

  function renderContent() {
    clear(contentEl);
    if (!st.recs.length) {
      contentEl.append(h('p', { class: 'notice' }, icon('traffic'), h('span', null, st.state && st.state.status !== 'idle' ? trUi('Waiting for traffic… Reload the page or browse the site.', "En attente de trafic… Recharge la page ou navigue sur le site.") : trUi('No data. Start a capture, then browse or reload the page.', "Aucune donnée. Lance une capture, puis navigue ou recharge la page."))));
      return;
    }
    const list = filtered();
    if (st.view === 'list') {
      if (!list.length) return void contentEl.append(h('p', { class: 'notice' }, trUi('No request matches the filters.', "Aucune requête ne correspond aux filtres.")));
      contentEl.append(h('p', { class: 'stats' }, list.length === st.recs.length ? list.length + trUi(' requests, most recent first', " requêtes, les plus récentes en haut") : list.length + trUi(' of ', " sur ") + st.recs.length + trUi(' requests', " requêtes")));
      contentEl.append(h('div', { class: 'reqs' }, list.slice(0, st.limit).map(requestRow)));
      if (list.length > st.limit) contentEl.append(h('button', { class: 'btn', onclick: () => ((st.limit += PAGE_SIZE), renderContent()) }, trUi('Show ', "Afficher ") + Math.min(PAGE_SIZE, list.length - st.limit) + trUi(' more (', " de plus (") + (list.length - st.limit) + trUi(' left)', " restantes)")));
    } else if (st.view === 'domains') {
      const doms = domainStats(applyFilters(st.recs, { ...st.filters, domain: '' }));
      contentEl.append(
        h(
          'div',
          { class: 'tbl-wrap' },
          h(
            'table',
            null,
            h('thead', null, h('tr', null, [trUi('Domain', "Domaine"), 'Req.', trUi('Size', "Taille"), 'Err.', trUi('Origin', "Origine")].map((t) => h('th', null, t)))),
            h('tbody', null, doms.map((d) => h('tr', { class: 'clickable', tabindex: 0, onclick: () => filterBy('domain', d.key), onkeydown: (e) => e.key === 'Enter' && filterBy('domain', d.key) }, h('td', { title: d.domain }, d.domain), h('td', null, d.count), h('td', null, fmtBytes(d.bytes)), h('td', null, d.errors || ''), h('td', null, d.third ? trUi('third party', "tiers") : trUi('First party', "1re partie"))))),
          ),
        ),
        h('p', { class: 'stats' }, trUi('Click a domain to see its requests. "Third party": a domain different from the page\'s own.', "Clique sur un domaine pour voir ses requêtes. « Tiers » : domaine différent de celui de la page.")),
      );
    } else {
      const eps = endpointStats(applyFilters(st.recs, { ...st.filters, endpoint: '' }));
      if (!eps.length) return void contentEl.append(h('p', { class: 'notice' }, trUi('No API call (Fetch/XHR or JSON response) in this capture.', "Aucun appel d'API (Fetch/XHR ou réponse JSON) dans cette capture.")));
      contentEl.append(
        h(
          'div',
          { class: 'reqs' },
          eps.map((e) =>
            h(
              'button',
              { class: 'req', onclick: () => filterBy('endpoint', e.key) },
              h('span', { class: 'req-top' }, h('span', { class: 'path', title: e.key }, e.key), h('span', { class: 'kind' }, '×' + e.count)),
              h('span', { class: 'req-sub' }, h('span', null, e.statuses.map(([s, n]) => (n > 1 ? s + ' ×' + n : s)).join(' · ')), h('span', null, 'moy. ' + fmtMs(e.avgMs)), h('span', null, fmtBytes(e.bytes)), e.hasBody ? h('span', null, trUi('with body', "avec corps")) : null),
            ),
          ),
        ),
        h('p', { class: 'stats' }, trUi('Variable segments are grouped: /users/42 and /users/57 become /users/{id}.', "Les segments variables sont regroupés : /users/42 et /users/57 donnent /users/{id}.")),
      );
    }
  }

  function filterBy(key, value) {
    st.filters[key] = value;
    st.view = 'list';
    st.limit = PAGE_SIZE;
    renderAll();
  }

  // ---------- Exports ----------
  function buildExport() {
    return h(
      'section',
      { class: 'card', id: 'tf-export' },
      h('div', { class: 'card-head' }, h('h2', null, trUi('Export the displayed list', "Exporter la liste affichée"))),
      h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: true, onchange: (e) => (st.redact = e.target.checked) }), trUi('Hide cookies, tokens and API keys', "Masquer cookies, jetons et clés d'API")),
      h('div', { class: 'row' }, h('button', { class: 'btn grow', onclick: () => doExport('har') }, icon('download'), 'HAR'), h('button', { class: 'btn grow', onclick: () => doExport('json') }, icon('download'), 'JSON')),
      h('p', { class: 'stats' }, trUi('Response bodies may contain sensitive data that redaction does not recognize: review an export before sharing it.', "Les corps de réponse peuvent contenir des données sensibles que le masquage ne reconnaît pas : relis un export avant de le partager.")),
      h('div', { class: 'row' }, h('button', { class: 'btn', onclick: compare }, trUi('Compare with the previous session', "Comparer avec la session précédente"))),
      compareEl,
    );
  }

  async function compare() {
    clear(compareEl);
    const sessions = (await tdb.getAll('sessions')).sort((a, b) => b.startedAt - a.startedAt);
    if (sessions.length < 2) return add(compareEl, h('p', { class: 'notice' }, trUi('You need at least two capture sessions (the last 3 are kept).', "Il faut au moins deux sessions de capture (les 3 dernières sont gardées).")));
    const [b, a] = await Promise.all(sessions.slice(0, 2).map((s) => tdb.getAllByIndex('requests', 'bySession', s.id)));
    const c = compareSessions(a, b);
    const when = (s) => new Date(s.startedAt).toLocaleString(trUi('en-GB', "fr-FR"));
    const list = (items, fmt) => (items.length ? h('ul', { class: 'plain' }, items.slice(0, 60).map((x) => h('li', { class: 'mono' }, fmt(x)))) : h('p', { class: 'stats' }, trUi('None.', "Aucun.")));
    add(compareEl, h('p', { class: 'stats' }, when(sessions[1]) + ' (' + c.totals.before + trUi(' requests) → ', " requêtes) → ") + when(sessions[0]) + ' (' + c.totals.after + ')'),
      h('b', null, trUi('New endpoints (', "Nouveaux endpoints (") + c.added.length + ')'), list(c.added, (x) => x.key + ' ×' + x.count),
      h('b', null, trUi('Gone (', "Disparus (") + c.removed.length + ')'), list(c.removed, (x) => x.key + ' ×' + x.count),
      h('b', null, trUi('Changed (', "Modifiés (") + c.changed.length + ')'), list(c.changed, (x) => x.key + (x.statusChanged ? trUi(' · status ', " · statut ") + (x.before.statuses || '—') + ' → ' + (x.after.statuses || '—') : '') + (x.slower ? trUi(' · slower ', " · plus lent ") + Math.round(x.before.ms) + ' → ' + Math.round(x.after.ms) + ' ms' : x.faster ? trUi(' · faster ', " · plus rapide ") + Math.round(x.before.ms) + ' → ' + Math.round(x.after.ms) + ' ms' : '') + (x.before.count !== x.after.count ? ' · ×' + x.before.count + ' → ×' + x.after.count : '')));
  }

  async function doExport(kind) {
    const list = filtered();
    if (!list.length) return ctx.toast(trUi('Nothing to export.', "Rien à exporter."), 'error');
    try {
      const bodies = await loadBodiesFor(list);
      const stem = fileStem(hostOf((list[0] && list[0].topUrl) || '') || 'capture', 'traffic');
      if (kind === 'har') download(stem + '.har', JSON.stringify(buildHar(list, bodies, { redact: st.redact }), null, 2), 'application/json');
      else download(stem + '.json', JSON.stringify(buildJson(list, bodies, { redact: st.redact }), null, 2), 'application/json');
      ctx.toast(list.length + trUi(' requests exported', " requêtes exportées"));
    } catch (e) {
      ctx.toast(trUi('Export failed: ', "Export impossible : ") + (e && e.message ? e.message : e), 'error');
    }
  }

  // ---------- Request details ----------
  async function openDetail(id) {
    st.detailId = id;
    st.detailTab = 'headers';
    st.detailData = null;
    renderAll();
    const rec = st.recs.find((r) => r.id === id);
    const [bodies, frames] = await Promise.all([loadBodies(id), rec && rec.resourceType === 'WebSocket' ? loadFrames(id) : []]);
    if (st.detailId !== id) return;
    st.detailData = { bodies, frames };
    renderDetail();
  }

  function closeDetail() {
    st.detailId = null;
    st.detailData = null;
  }

  const kvTable = (entries) =>
    entries.length
      ? h('div', { class: 'kv' }, entries.map(([k, v]) => h('div', { class: 'kv-row' }, h('span', { class: 'k' }, k), h('span', { class: 'v' }, String(v)))))
      : h('p', { class: 'stats' }, trUi('None.', "Aucun."));

  const section = (title, ...children) => h('section', { class: 'card' }, h('div', { class: 'card-head' }, h('h2', null, title)), ...children);

  const copy = (text, label) => navigator.clipboard.writeText(text).then(() => ctx.toast(label + trUi(' copied', " copié")), () => ctx.toast(trUi('Copy refused by the browser', "Copie refusée par le navigateur"), 'error'));

  function bodyBlock(title, body, fallback) {
    if (!body) return section(title, h('p', { class: 'stats' }, fallback));
    const text = prettyBody(body.text, body.mimeType);
    const shown = text.length > BODY_DISPLAY_MAX ? text.slice(0, BODY_DISPLAY_MAX) : text;
    return section(
      title,
      h('div', { class: 'row' }, h('span', { class: 'stats grow' }, (body.mimeType || trUi('unknown type', "type inconnu")) + ' · ' + body.size + ' car.' + (body.truncated ? trUi(' · truncated', " · tronqué") : '')), h('button', { class: 'link-btn', onclick: () => copy(text, trUi('Body', "Corps")) }, trUi('Copy', "Copier"))),
      h('pre', { class: 'code' }, shown),
      text.length > BODY_DISPLAY_MAX ? h('p', { class: 'stats' }, trUi('Display limited to the first ', "Affichage limité aux ") + BODY_DISPLAY_MAX / 1000 + trUi(' thousand characters; "Copy" takes everything.', " premiers milliers de caractères ; « Copier » prend tout.")) : null,
    );
  }

  function renderDetail() {
    const r = st.recs.find((x) => x.id === st.detailId);
    clear(detailWrap);
    if (!r) return;
    const bodies = st.detailData ? st.detailData.bodies : { request: null, response: null };
    const reqBody = bodies.request ? bodies.request.text : '';
    const cls = statusClass(r);

    add(detailWrap, 
      h('button', { class: 'link-btn back', onclick: () => (closeDetail(), renderAll()) }, icon('back', 14), trUi(' Back to the list', " Retour à la liste")),
      h('section', { class: 'card' }, h('div', { class: 'rec-line' }, h('b', { class: 'method' }, r.method), h('span', { class: 'status s-' + cls }, statusLabel(r) + (r.statusText ? ' ' + r.statusText : ''))), h('p', { class: 'url' }, r.url), h('div', { class: 'row' }, ...[['URL', () => r.url], ['cURL', () => toCurl(r, reqBody)], ['fetch', () => toFetch(r, reqBody)], ['Python', () => toPython(r, reqBody)]].map(([label, fn]) => h('button', { class: 'btn', onclick: () => copy(fn(), label) }, icon('copy', 14), label)), h('button', { class: 'btn primary', title: trUi('Open this request in the Requests module to edit and replay it', "Ouvrir cette requête dans le module Requêtes pour la modifier et la rejouer"), onclick: async () => (await setPending(draftFromRecord(r, reqBody)), ctx.open('requests')) }, icon('requests', 14), trUi('Replay in Requests', "Rejouer dans Requêtes")), h('button', { class: 'btn', title: trUi('Create a Mock rule that returns this response', "Créer une règle Mock qui renvoie cette réponse"), onclick: async () => { await chrome.storage.local.set({ 'mock:pendingRule': ruleFromRecord(r, bodies.response ? bodies.response.text : '') }); ctx.open('mock'); } }, icon('mock', 14), trUi('Simulate in Mock', "Simuler dans Mock")))),
      h('div', { class: 'seg', role: 'tablist' }, [['headers', trUi('Headers', "En-têtes")], ['body', trUi('Body', "Corps")], ['info', 'Infos']].map(([id, label]) => h('button', { class: 'seg-btn', role: 'tab', 'aria-selected': String(st.detailTab === id), onclick: () => ((st.detailTab = id), renderDetail()) }, label))),
    );

    if (st.detailTab === 'headers') {
      const q = queryOf(r.url);
      add(detailWrap, 
        section(trUi('General', "Général"), kvTable([[trUi('Method', "Méthode"), r.method], [trUi('Status', "Statut"), statusLabel(r) + (r.statusText ? ' ' + r.statusText : '')], [trUi('Protocol', "Protocole"), r.protocol || '—'], [trUi('Remote IP', "IP distante"), r.remoteIP || '—'], ['Type', r.resourceType], [trUi('Initiator', "Initiateur"), r.initiator && r.initiator.url ? r.initiator.url : r.initiator && r.initiator.type ? r.initiator.type : '—'], ['Page', r.topUrl || '—']])),
        q.length ? section(trUi('URL parameters', "Paramètres de l'URL"), kvTable(q.map((p) => [p.name, p.value]))) : null,
        section(trUi('Request headers', "En-têtes de la requête"), kvTable(headerEntries(r.requestHeaders))),
        section(trUi('Response headers', "En-têtes de la réponse"), kvTable(headerEntries(r.responseHeaders))),
      );
    } else if (st.detailTab === 'body') {
      if (!st.detailData) add(detailWrap, h('p', { class: 'notice' }, trUi('Loading…', "Chargement…")));
      else {
        add(detailWrap, bodyBlock(trUi('Request body', "Corps de la requête"), bodies.request, trUi('No body sent.', "Pas de corps envoyé.")), bodyBlock(trUi('Response body', "Corps de la réponse"), bodies.response, BODY_STATE_LABEL[r.bodyState] || trUi('Unavailable.', "Indisponible.")));
        if (r.resourceType === 'WebSocket') add(detailWrap, framesBlock());
      }
    } else {
      const t = r.timing;
      add(detailWrap, 
        section(trUi('Time', "Temps"), kvTable([[trUi('Start', "Début"), fmtTime(r.startedAt)], [trUi('Total duration', "Durée totale"), fmtMs(r.durationMs)], [trUi('DNS resolution', "Résolution DNS"), fmtMs(t && t.dns)], [trUi('Connection', "Connexion"), fmtMs(t && t.connect)], [trUi('including TLS', "dont TLS"), fmtMs(t && t.ssl)], [trUi('Sending', "Envoi"), fmtMs(t && t.send)], [trUi('Waiting for the server', "Attente du serveur"), fmtMs(t && t.wait)]])),
        section(trUi('Size and cache', "Taille et cache"), kvTable([[trUi('Transferred', "Transférée"), fmtBytes(r.encodedLength)], [trUi('Uncompressed', "Décompressée"), fmtBytes(r.decodedLength)], [trUi('Disk cache', "Cache disque"), r.fromDiskCache ? trUi('yes', "oui") : trUi('no', "non")], [trUi('Memory cache', "Cache mémoire"), r.fromMemoryCache ? trUi('yes', "oui") : trUi('no', "non")], ['Service worker', r.fromServiceWorker ? trUi('yes', "oui") : trUi('no', "non")]])),
        r.redirectTo || r.redirectFrom || r.failureText || r.incomplete ? section(trUi('Notable points', "Particularités"), kvTable([r.redirectTo ? [trUi('Redirected to', "Redirigée vers"), r.redirectTo] : null, r.redirectFrom ? [trUi('Result of a redirect', "Issue d'une redirection"), trUi('yes', "oui")] : null, r.failureText ? [trUi('Failure', "Échec"), r.failureText + (r.blockedReason ? ' (' + r.blockedReason + ')' : '')] : null, r.incomplete ? [trUi('Status', "État"), trUi('incomplete when the capture stopped', "incomplète à l'arrêt de la capture")] : null].filter(Boolean))) : null,
      );
    }
  }

  function framesBlock() {
    const frames = st.detailData ? st.detailData.frames : [];
    return section(
      trUi('WebSocket messages (', "Messages WebSocket (") + frames.length + ')',
      frames.length
        ? h('div', { class: 'tbl-wrap' }, h('table', null, h('thead', null, h('tr', null, [trUi('Time', "Heure"), trUi('Direction', "Sens"), trUi('Size', "Taille"), trUi('Content', "Contenu")].map((x) => h('th', null, x)))), h('tbody', null, frames.slice(0, 300).map((f) => h('tr', null, h('td', null, fmtTime(f.time)), h('td', null, f.dir === 'sent' ? trUi('sent', "envoyé") : trUi('received', "reçu")), h('td', null, f.length), h('td', { title: f.payload }, f.payload))))))
        : h('p', { class: 'stats' }, trUi('No messages.', "Aucun message.")),
    );
  }

  // ---------- Overall rendering ----------
  function renderAll() {
    renderControls();
    renderWarnings();
    const inDetail = !!st.detailId;
    listWrap.hidden = inDetail;
    detailWrap.hidden = !inDetail;
    if (inDetail) return renderDetail();
    renderSummary();
    renderTabs();
    renderChips();
    renderContent();
    exportEl.hidden = !st.recs.length;
  }

  // ---------- Life cycle ----------
  let timer = null;
  const off = onChanged(() => {
    clearTimeout(timer);
    timer = setTimeout(refresh, 350);
  });
  const offTab = ctx.onTabChange(async () => {
    const tab = await getActiveTab();
    st.tabHost = tab ? hostOf(tab.url) : '';
    if (!st.detailId) renderControls();
  });

  getActiveTab().then((tab) => {
    st.tabHost = tab ? hostOf(tab.url) : '';
    return refresh();
  });
  renderAll();

  return {
    unmount() {
      off();
      offTab();
      clearTimeout(timer);
    },
  };
}
