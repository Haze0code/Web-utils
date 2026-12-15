// Interface du module Trafic : capture, liste filtrable, domaines, endpoints, détail d'une requête, exports.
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
const STATUS_OPTIONS = [['all', 'Tous les statuts'], ['2xx', '2xx · succès'], ['3xx', '3xx · redirection'], ['4xx', '4xx · erreur client'], ['5xx', '5xx · erreur serveur'], ['err', 'Échecs réseau']];

export async function peek() {
  // Pas d'analyse de la page : le badge indique seulement qu'une capture tourne.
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

  // ---------- Squelette : zones indépendantes pour ne pas perdre le focus des champs ----------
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

  // ---------- Données ----------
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

  // ---------- Commandes ----------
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
      ctx.toast('Cette page ne peut pas être capturée. Ouvre un site web ordinaire.', 'error');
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
    run('traffic:clear', {}, 'Données effacées');
  }

  // ---------- Contrôles de capture ----------
  function renderControls() {
    const s = st.state;
    const status = s ? s.status : 'idle';
    const label = status === 'active' ? 'Capture en cours' : status === 'paused' ? 'Capture en pause' : st.session ? 'Capture arrêtée' : 'Prête';
    const head = h('div', { class: 'rec-line' }, h('span', { class: 'dot ' + status, 'aria-hidden': 'true' }), h('b', null, label), h('span', { class: 'stats' }, st.recs.length ? st.recs.length + ' requêtes' : ''));
    const body = [head];

    if (status === 'idle') {
      body.push(
        h('label', { class: 'field' }, 'Portée', h('select', { onchange: (e) => (st.scope = e.target.value) }, h('option', { value: 'tab', selected: st.scope === 'tab' }, 'Onglet actuel' + (st.tabHost ? ' (' + st.tabHost + ')' : '')), h('option', { value: 'all', selected: st.scope === 'all' }, 'Tous les onglets'))),
        h('div', { class: 'row' }, h('button', { class: 'btn primary grow', onclick: start }, icon('record'), st.session ? 'Nouvelle capture' : 'Démarrer la capture'), clearButton()),
        h('p', { class: 'stats' }, 'Chrome affichera une bannière « débogage en cours » tant que la capture tourne. Recharge la page après le démarrage pour capturer son chargement.'),
      );
    } else {
      body.push(
        h(
          'div',
          { class: 'row' },
          status === 'active' ? h('button', { class: 'btn grow', onclick: () => run('traffic:pause') }, icon('pause'), 'Pause') : h('button', { class: 'btn primary grow', onclick: () => run('traffic:resume') }, icon('play'), 'Reprendre'),
          h('button', { class: 'btn danger solid grow', onclick: () => run('traffic:stop', {}, 'Capture arrêtée') }, icon('stop'), 'Arrêter'),
          clearButton(),
        ),
      );
    }
    add(clear(controlsEl), ...body);
  }

  function clearButton() {
    if (!st.recs.length) return null;
    return h('button', { class: 'btn danger' + (st.confirmClear ? ' solid' : ''), title: 'Effacer toutes les données capturées', onclick: askClear }, icon('trash'), st.confirmClear ? 'Confirmer l\'effacement' : 'Effacer');
  }

  function renderWarnings() {
    clear(warningsEl);
    for (const w of (st.state && st.state.warnings) || []) warningsEl.append(h('p', { class: 'notice error' }, icon('alert'), h('span', null, w)));
  }

  // ---------- Résumé ----------
  function renderSummary() {
    clear(summaryEl);
    if (!st.recs.length) return;
    const s = summary(st.recs);
    const stat = (v, l) => h('div', { class: 'stat' }, h('b', null, v), h('span', null, l));
    summaryEl.append(stat(s.count, 'requêtes'), stat(fmtBytes(s.bytes), 'transférés'), stat(s.errors, 'erreurs'), stat(s.third, 'vers des tiers'), stat(s.domains, 'domaines'));
  }

  // ---------- Vues ----------
  function renderTabs() {
    clear(tabsEl);
    for (const [id, label] of [['list', 'Requêtes'], ['domains', 'Domaines'], ['endpoints', 'Endpoints']]) {
      tabsEl.append(h('button', { class: 'seg-btn', role: 'tab', 'aria-selected': String(st.view === id), onclick: () => ((st.view = id), renderAll()) }, label));
    }
  }

  function buildFilters() {
    const search = h('input', { type: 'search', id: 'tf-text', placeholder: 'Filtrer par URL, méthode, statut…', 'aria-label': 'Filtrer', oninput: (e) => ((st.filters.text = e.target.value), (st.limit = PAGE_SIZE), renderContent()) });
    const type = h('select', { id: 'tf-type', 'aria-label': 'Type', onchange: (e) => ((st.filters.type = e.target.value), (st.limit = PAGE_SIZE), renderContent()) }, h('option', { value: 'all' }, 'Tous les types'), Object.entries(TYPE_LABELS).map(([k, v]) => h('option', { value: k }, v)));
    const status = h('select', { id: 'tf-status', 'aria-label': 'Statut', onchange: (e) => ((st.filters.status = e.target.value), (st.limit = PAGE_SIZE), renderContent()) }, STATUS_OPTIONS.map(([k, v]) => h('option', { value: k }, v)));
    const party = h('select', { id: 'tf-party', 'aria-label': 'Origine', onchange: (e) => ((st.filters.party = e.target.value), (st.limit = PAGE_SIZE), renderContent()) }, h('option', { value: 'all' }, 'Toutes origines'), h('option', { value: 'first' }, '1re partie'), h('option', { value: 'third' }, 'Tiers'));
    const saved = h('select', { id: 'tf-saved', 'aria-label': 'Filtres enregistrés', onchange: (e) => applySaved(e.target.value) });
    const saveBtn = h('button', { class: 'btn', title: 'Enregistrer les filtres actuels', onclick: saveFilter }, 'Enregistrer le filtre');
    loadSaved(saved);
    return h('div', { class: 'filters' }, search, h('div', { class: 'opts3' }, type, status, party), h('div', { class: 'row' }, saved, saveBtn));
  }

  // ---------- Filtres enregistrés ----------
  async function loadSaved(sel = filtersEl && filtersEl.querySelector('#tf-saved')) {
    const list = (await chrome.storage.local.get(SAVED_KEY))[SAVED_KEY] || [];
    clear(sel);
    sel.append(h('option', { value: '' }, list.length ? 'Filtres enregistrés…' : 'Aucun filtre enregistré'), ...list.map((f, i) => h('option', { value: String(i) }, f.name)), list.length ? h('option', { value: 'del' }, 'Supprimer un filtre…') : null);
  }
  async function saveFilter() {
    const name = prompt('Nom du filtre :', st.filters.text || st.filters.domain || 'Mon filtre');
    if (!name) return;
    const list = (await chrome.storage.local.get(SAVED_KEY))[SAVED_KEY] || [];
    list.push({ name, filters: { ...st.filters } });
    await chrome.storage.local.set({ [SAVED_KEY]: list });
    loadSaved();
    ctx.toast('Filtre enregistré');
  }
  async function applySaved(v) {
    const list = (await chrome.storage.local.get(SAVED_KEY))[SAVED_KEY] || [];
    if (v === 'del') {
      const name = prompt('Nom du filtre à supprimer :\n' + list.map((f) => '· ' + f.name).join('\n'));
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
    const chip = (label, key) => h('button', { class: 'chip-btn', title: 'Retirer ce filtre', onclick: () => ((st.filters[key] = ''), (st.view = 'list'), renderAll()) }, label, h('span', { 'aria-hidden': 'true' }, ' ×'));
    if (st.filters.domain) chipsEl.append(chip('Domaine : ' + st.filters.domain, 'domain'));
    if (st.filters.endpoint) chipsEl.append(chip('Endpoint : ' + st.filters.endpoint, 'endpoint'));
  }

  function requestRow(r) {
    const cls = statusClass(r);
    return h(
      'button',
      { class: 'req', onclick: () => openDetail(r.id) },
      h('span', { class: 'req-top' }, h('b', { class: 'method' }, r.method), h('span', { class: 'status s-' + cls }, statusLabel(r)), h('span', { class: 'path', title: r.url }, pathOf(r.url))),
      h('span', { class: 'req-sub' }, h('span', null, r.domain || '—'), h('span', null, TYPE_LABELS[typeGroup(r)]), h('span', null, fmtBytes(r.encodedLength)), h('span', null, fmtMs(r.durationMs)), isThirdParty(r) ? h('span', { class: 'kind' }, 'tiers') : null),
    );
  }

  function renderContent() {
    clear(contentEl);
    if (!st.recs.length) {
      contentEl.append(h('p', { class: 'notice' }, icon('traffic'), h('span', null, st.state && st.state.status !== 'idle' ? 'En attente de trafic… Recharge la page ou navigue sur le site.' : 'Aucune donnée. Lance une capture, puis navigue ou recharge la page.')));
      return;
    }
    const list = filtered();
    if (st.view === 'list') {
      if (!list.length) return void contentEl.append(h('p', { class: 'notice' }, 'Aucune requête ne correspond aux filtres.'));
      contentEl.append(h('p', { class: 'stats' }, list.length === st.recs.length ? list.length + ' requêtes, les plus récentes en haut' : list.length + ' sur ' + st.recs.length + ' requêtes'));
      contentEl.append(h('div', { class: 'reqs' }, list.slice(0, st.limit).map(requestRow)));
      if (list.length > st.limit) contentEl.append(h('button', { class: 'btn', onclick: () => ((st.limit += PAGE_SIZE), renderContent()) }, 'Afficher ' + Math.min(PAGE_SIZE, list.length - st.limit) + ' de plus (' + (list.length - st.limit) + ' restantes)'));
    } else if (st.view === 'domains') {
      const doms = domainStats(applyFilters(st.recs, { ...st.filters, domain: '' }));
      contentEl.append(
        h(
          'div',
          { class: 'tbl-wrap' },
          h(
            'table',
            null,
            h('thead', null, h('tr', null, ['Domaine', 'Req.', 'Taille', 'Err.', 'Origine'].map((t) => h('th', null, t)))),
            h('tbody', null, doms.map((d) => h('tr', { class: 'clickable', tabindex: 0, onclick: () => filterBy('domain', d.key), onkeydown: (e) => e.key === 'Enter' && filterBy('domain', d.key) }, h('td', { title: d.domain }, d.domain), h('td', null, d.count), h('td', null, fmtBytes(d.bytes)), h('td', null, d.errors || ''), h('td', null, d.third ? 'tiers' : '1re partie')))),
          ),
        ),
        h('p', { class: 'stats' }, 'Clique sur un domaine pour voir ses requêtes. « Tiers » : domaine différent de celui de la page.'),
      );
    } else {
      const eps = endpointStats(applyFilters(st.recs, { ...st.filters, endpoint: '' }));
      if (!eps.length) return void contentEl.append(h('p', { class: 'notice' }, 'Aucun appel d\'API (Fetch/XHR ou réponse JSON) dans cette capture.'));
      contentEl.append(
        h(
          'div',
          { class: 'reqs' },
          eps.map((e) =>
            h(
              'button',
              { class: 'req', onclick: () => filterBy('endpoint', e.key) },
              h('span', { class: 'req-top' }, h('span', { class: 'path', title: e.key }, e.key), h('span', { class: 'kind' }, '×' + e.count)),
              h('span', { class: 'req-sub' }, h('span', null, e.statuses.map(([s, n]) => (n > 1 ? s + ' ×' + n : s)).join(' · ')), h('span', null, 'moy. ' + fmtMs(e.avgMs)), h('span', null, fmtBytes(e.bytes)), e.hasBody ? h('span', null, 'avec corps') : null),
            ),
          ),
        ),
        h('p', { class: 'stats' }, 'Les segments variables sont regroupés : /users/42 et /users/57 donnent /users/{id}.'),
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
      h('div', { class: 'card-head' }, h('h2', null, 'Exporter la liste affichée')),
      h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: true, onchange: (e) => (st.redact = e.target.checked) }), 'Masquer cookies, jetons et clés d\'API'),
      h('div', { class: 'row' }, h('button', { class: 'btn grow', onclick: () => doExport('har') }, icon('download'), 'HAR'), h('button', { class: 'btn grow', onclick: () => doExport('json') }, icon('download'), 'JSON')),
      h('p', { class: 'stats' }, 'Les corps de réponse peuvent contenir des données sensibles que le masquage ne reconnaît pas : relis un export avant de le partager.'),
      h('div', { class: 'row' }, h('button', { class: 'btn', onclick: compare }, 'Comparer avec la session précédente')),
      compareEl,
    );
  }

  async function compare() {
    clear(compareEl);
    const sessions = (await tdb.getAll('sessions')).sort((a, b) => b.startedAt - a.startedAt);
    if (sessions.length < 2) return add(compareEl, h('p', { class: 'notice' }, 'Il faut au moins deux sessions de capture (les 3 dernières sont gardées).'));
    const [b, a] = await Promise.all(sessions.slice(0, 2).map((s) => tdb.getAllByIndex('requests', 'bySession', s.id)));
    const c = compareSessions(a, b);
    const when = (s) => new Date(s.startedAt).toLocaleString('fr-FR');
    const list = (items, fmt) => (items.length ? h('ul', { class: 'plain' }, items.slice(0, 60).map((x) => h('li', { class: 'mono' }, fmt(x)))) : h('p', { class: 'stats' }, 'Aucun.'));
    add(compareEl, h('p', { class: 'stats' }, when(sessions[1]) + ' (' + c.totals.before + ' requêtes) → ' + when(sessions[0]) + ' (' + c.totals.after + ')'),
      h('b', null, 'Nouveaux endpoints (' + c.added.length + ')'), list(c.added, (x) => x.key + ' ×' + x.count),
      h('b', null, 'Disparus (' + c.removed.length + ')'), list(c.removed, (x) => x.key + ' ×' + x.count),
      h('b', null, 'Modifiés (' + c.changed.length + ')'), list(c.changed, (x) => x.key + (x.statusChanged ? ' · statut ' + (x.before.statuses || '—') + ' → ' + (x.after.statuses || '—') : '') + (x.slower ? ' · plus lent ' + Math.round(x.before.ms) + ' → ' + Math.round(x.after.ms) + ' ms' : x.faster ? ' · plus rapide ' + Math.round(x.before.ms) + ' → ' + Math.round(x.after.ms) + ' ms' : '') + (x.before.count !== x.after.count ? ' · ×' + x.before.count + ' → ×' + x.after.count : '')));
  }

  async function doExport(kind) {
    const list = filtered();
    if (!list.length) return ctx.toast('Rien à exporter.', 'error');
    try {
      const bodies = await loadBodiesFor(list);
      const stem = fileStem(hostOf((list[0] && list[0].topUrl) || '') || 'capture', 'trafic');
      if (kind === 'har') download(stem + '.har', JSON.stringify(buildHar(list, bodies, { redact: st.redact }), null, 2), 'application/json');
      else download(stem + '.json', JSON.stringify(buildJson(list, bodies, { redact: st.redact }), null, 2), 'application/json');
      ctx.toast(list.length + ' requêtes exportées');
    } catch (e) {
      ctx.toast('Export impossible : ' + (e && e.message ? e.message : e), 'error');
    }
  }

  // ---------- Détail d'une requête ----------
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
      : h('p', { class: 'stats' }, 'Aucun.');

  const section = (title, ...children) => h('section', { class: 'card' }, h('div', { class: 'card-head' }, h('h2', null, title)), ...children);

  const copy = (text, label) => navigator.clipboard.writeText(text).then(() => ctx.toast(label + ' copié'), () => ctx.toast('Copie refusée par le navigateur', 'error'));

  function bodyBlock(title, body, fallback) {
    if (!body) return section(title, h('p', { class: 'stats' }, fallback));
    const text = prettyBody(body.text, body.mimeType);
    const shown = text.length > BODY_DISPLAY_MAX ? text.slice(0, BODY_DISPLAY_MAX) : text;
    return section(
      title,
      h('div', { class: 'row' }, h('span', { class: 'stats grow' }, (body.mimeType || 'type inconnu') + ' · ' + body.size + ' car.' + (body.truncated ? ' · tronqué' : '')), h('button', { class: 'link-btn', onclick: () => copy(text, 'Corps') }, 'Copier')),
      h('pre', { class: 'code' }, shown),
      text.length > BODY_DISPLAY_MAX ? h('p', { class: 'stats' }, 'Affichage limité aux ' + BODY_DISPLAY_MAX / 1000 + ' premiers milliers de caractères ; « Copier » prend tout.') : null,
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
      h('button', { class: 'link-btn back', onclick: () => (closeDetail(), renderAll()) }, icon('back', 14), ' Retour à la liste'),
      h('section', { class: 'card' }, h('div', { class: 'rec-line' }, h('b', { class: 'method' }, r.method), h('span', { class: 'status s-' + cls }, statusLabel(r) + (r.statusText ? ' ' + r.statusText : ''))), h('p', { class: 'url' }, r.url), h('div', { class: 'row' }, ...[['URL', () => r.url], ['cURL', () => toCurl(r, reqBody)], ['fetch', () => toFetch(r, reqBody)], ['Python', () => toPython(r, reqBody)]].map(([label, fn]) => h('button', { class: 'btn', onclick: () => copy(fn(), label) }, icon('copy', 14), label)), h('button', { class: 'btn primary', title: 'Ouvrir cette requête dans le module Requêtes pour la modifier et la rejouer', onclick: async () => (await setPending(draftFromRecord(r, reqBody)), ctx.open('requests')) }, icon('requests', 14), 'Rejouer dans Requêtes'), h('button', { class: 'btn', title: 'Créer une règle Mock qui renvoie cette réponse', onclick: async () => { await chrome.storage.local.set({ 'mock:pendingRule': ruleFromRecord(r, bodies.response ? bodies.response.text : '') }); ctx.open('mock'); } }, icon('mock', 14), 'Simuler dans Mock'))),
      h('div', { class: 'seg', role: 'tablist' }, [['headers', 'En-têtes'], ['body', 'Corps'], ['info', 'Infos']].map(([id, label]) => h('button', { class: 'seg-btn', role: 'tab', 'aria-selected': String(st.detailTab === id), onclick: () => ((st.detailTab = id), renderDetail()) }, label))),
    );

    if (st.detailTab === 'headers') {
      const q = queryOf(r.url);
      add(detailWrap, 
        section('Général', kvTable([['Méthode', r.method], ['Statut', statusLabel(r) + (r.statusText ? ' ' + r.statusText : '')], ['Protocole', r.protocol || '—'], ['IP distante', r.remoteIP || '—'], ['Type', r.resourceType], ['Initiateur', r.initiator && r.initiator.url ? r.initiator.url : r.initiator && r.initiator.type ? r.initiator.type : '—'], ['Page', r.topUrl || '—']])),
        q.length ? section('Paramètres de l\'URL', kvTable(q.map((p) => [p.name, p.value]))) : null,
        section('En-têtes de la requête', kvTable(headerEntries(r.requestHeaders))),
        section('En-têtes de la réponse', kvTable(headerEntries(r.responseHeaders))),
      );
    } else if (st.detailTab === 'body') {
      if (!st.detailData) add(detailWrap, h('p', { class: 'notice' }, 'Chargement…'));
      else {
        add(detailWrap, bodyBlock('Corps de la requête', bodies.request, 'Pas de corps envoyé.'), bodyBlock('Corps de la réponse', bodies.response, BODY_STATE_LABEL[r.bodyState] || 'Indisponible.'));
        if (r.resourceType === 'WebSocket') add(detailWrap, framesBlock());
      }
    } else {
      const t = r.timing;
      add(detailWrap, 
        section('Temps', kvTable([['Début', fmtTime(r.startedAt)], ['Durée totale', fmtMs(r.durationMs)], ['Résolution DNS', fmtMs(t && t.dns)], ['Connexion', fmtMs(t && t.connect)], ['dont TLS', fmtMs(t && t.ssl)], ['Envoi', fmtMs(t && t.send)], ['Attente du serveur', fmtMs(t && t.wait)]])),
        section('Taille et cache', kvTable([['Transférée', fmtBytes(r.encodedLength)], ['Décompressée', fmtBytes(r.decodedLength)], ['Cache disque', r.fromDiskCache ? 'oui' : 'non'], ['Cache mémoire', r.fromMemoryCache ? 'oui' : 'non'], ['Service worker', r.fromServiceWorker ? 'oui' : 'non']])),
        r.redirectTo || r.redirectFrom || r.failureText || r.incomplete ? section('Particularités', kvTable([r.redirectTo ? ['Redirigée vers', r.redirectTo] : null, r.redirectFrom ? ['Issue d\'une redirection', 'oui'] : null, r.failureText ? ['Échec', r.failureText + (r.blockedReason ? ' (' + r.blockedReason + ')' : '')] : null, r.incomplete ? ['État', 'incomplète à l\'arrêt de la capture'] : null].filter(Boolean))) : null,
      );
    }
  }

  function framesBlock() {
    const frames = st.detailData ? st.detailData.frames : [];
    return section(
      'Messages WebSocket (' + frames.length + ')',
      frames.length
        ? h('div', { class: 'tbl-wrap' }, h('table', null, h('thead', null, h('tr', null, ['Heure', 'Sens', 'Taille', 'Contenu'].map((x) => h('th', null, x)))), h('tbody', null, frames.slice(0, 300).map((f) => h('tr', null, h('td', null, fmtTime(f.time)), h('td', null, f.dir === 'sent' ? 'envoyé' : 'reçu'), h('td', null, f.length), h('td', { title: f.payload }, f.payload))))))
        : h('p', { class: 'stats' }, 'Aucun message.'),
    );
  }

  // ---------- Rendu global ----------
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

  // ---------- Cycle de vie ----------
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
