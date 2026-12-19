import { french as uiFrench, trUi } from '../../core/locale.js';
// Interface of the API module: understand a site's API (endpoints, schemas, authentication, documentation) and export it.
// Sources: traffic captured by the Traffic module, passive discovery of the page, documentation probes (after consent).
import { h, clear, icon } from '../../core/dom.js';
import { download, fileStem } from '../../core/export.js';
import { getActiveTab, hostOf, isInjectable } from '../../core/page.js';
import { loadBodies, loadBodiesFor, loadLatest, onChanged } from '../traffic/client.js';
import { draftFromRecord, blankDraft, splitQuery } from '../requests/lib/draft.js';
import { setPending } from '../requests/lib/store.js';
import { buildModel, compareWithSpec } from './lib/model.js';
import { toTypeScript } from './lib/infer.js';
import { collectInPage, DOC_PATHS, fetchScripts, GRAPHQL_PATHS, probeDocs, probeGraphql, scanSource } from './lib/discover.js';
import { scrubText, toOpenApi, toPostman, toTypes, toYaml, scrubSchema } from './lib/openapi.js';
import { compareModels, judgeProbe, probeUrls, toAxios, toClientModule, toFetch, toPython } from './lib/client.js';
import * as tdb from '../../background/traffic/db.js';

const CONSENT_KEY = 'api:consent';
const add = (parent, ...nodes) => (parent.append(...nodes.flat().filter(Boolean)), parent);
const PROTOCOL = { rest: 'REST', graphql: 'GraphQL', 'json-rpc': 'JSON-RPC', trpc: 'tRPC', soap: 'SOAP', 'grpc-web': 'gRPC-Web', websocket: 'WebSocket', xml: 'XML', http: 'HTTP' };
const VIEWS = [['endpoints', 'Endpoints'], ['security', trUi('Security', "Sécurité")], ['discover', trUi('Discovery', "Découverte")], ['export', 'Export']];
const fmtMs = (n) => (n == null ? '—' : n >= 1000 ? (n / 1000).toFixed(1) + ' s' : n + ' ms');
const fmtDur = (s) => (s == null ? '' : s <= 0 ? trUi('expired', "expiré") : s < 3600 ? Math.round(s / 60) + ' min' : s < 172800 ? Math.round(s / 3600) + ' h' : Math.round(s / 86400) + ' j');

export async function peek() {
  return null;
}

export function mount(root, ctx) {
  const st = {
    tab: null,
    recs: [],
    byId: new Map(),
    bodies: new Map(),
    model: null,
    session: null,
    view: 'endpoints',
    host: '',
    q: '',
    open: new Set(),
    consent: false,
    scan: { state: 'idle', data: null, error: '' },
    docs: { state: 'idle', data: null, error: '', progress: '' },
    exportFmt: 'openapi',
    fuzz: {},
    cmp: null,
  };
  const tabsEl = h('div', { class: 'seg', role: 'tablist' });
  const bodyEl = h('div', { class: 'stack' });
  add(root, h('div', { class: 'api stack' }, tabsEl, bodyEl));

  // ---------- Data ----------
  let loadRun = 0;
  async function load() {
    const run = ++loadRun;
    st.tab = await getActiveTab();
    const { session, recs } = await loadLatest();
    const api = recs.filter((r) => r.resourceType === 'Fetch' || r.resourceType === 'XHR' || /json|graphql|xml/i.test(r.mimeType || '') || r.resourceType === 'WebSocket');
    const bodies = await loadBodiesFor(api.slice(0, 3000));
    if (run !== loadRun) return;
    st.session = session;
    st.recs = recs;
    st.byId = new Map(recs.map((r) => [r.id, r]));
    st.bodies = bodies;
    st.model = buildModel(recs, bodies);
    if (!st.host || !st.model.hosts.some((x) => x.host === st.host)) st.host = defaultHost();
    render();
  }
  function defaultHost() {
    const tabHost = st.tab && st.tab.url ? hostOf(st.tab.url) : '';
    const hosts = st.model.hosts;
    const tabFull = (() => { try { return new URL(st.tab.url).host; } catch { return ''; } })();
    return (hosts.find((x) => x.host === tabFull) || hosts.find((x) => x.host === tabHost) || hosts[0] || {}).host || '';
  }
  const hostEndpoints = () => (st.model ? st.model.endpoints.filter((e) => !st.host || e.host === st.host) : []);

  // ---------- Passive discovery ----------
  async function scanPage() {
    const tab = await getActiveTab();
    st.tab = tab;
    if (!tab || !isInjectable(tab.url)) {
      st.scan = { state: 'error', data: null, error: trUi('This page cannot be analyzed (open an http or https site).', "Cette page ne peut pas être analysée (ouvre un site http ou https).") };
      return render();
    }
    st.scan = { state: 'loading', data: null, error: '' };
    render();
    try {
      const [inj] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, world: 'MAIN', func: collectInPage, args: [600000] });
      const page = inj.result;
      const found = new Map();
      const addAll = (list, source) => {
        for (const f of list) {
          const key = f.url.split('?')[0];
          if (!found.has(key)) found.set(key, { ...f, source });
        }
      };
      for (const code of page.inline) addAll(scanSource(code, page.url), trUi('page script', "script de la page"));
      const scripts = await fetchScripts(page.scripts, page.origin);
      for (const s of scripts) addAll(scanSource(s.text, page.url), new URL(s.src).pathname.split('/').pop() || 'script');
      const seen = page.resources.map((r) => ({ url: r.url, type: r.type, ms: r.ms }));
      st.scan = { state: 'ok', data: { page, seen, found: [...found.values()].filter((f) => !seen.some((s) => s.url.split('?')[0] === f.url.split('?')[0])), scripts: scripts.length, scriptsTotal: page.scripts.length }, error: '' };
    } catch (e) {
      st.scan = { state: 'error', data: null, error: (e && e.message) || String(e) };
    }
    render();
  }

  async function searchDocs() {
    const tab = await getActiveTab();
    if (!tab || !isInjectable(tab.url)) {
      st.docs = { state: 'error', data: null, error: trUi('Open an http or https site first.', "Ouvre d'abord un site http ou https."), progress: '' };
      return render();
    }
    const origin = new URL(tab.url).origin;
    st.docs = { state: 'loading', data: null, error: '', progress: '0 / ' + DOC_PATHS.length };
    render();
    try {
      const docs = await probeDocs(origin, { onProgress: (i, n) => ((st.docs.progress = `${i} / ${n}`), renderProgress()) });
      const known = (st.model ? st.model.endpoints : []).filter((e) => e.protocol === 'graphql').map((e) => new URL(e.origin).pathname + e.path).filter((p) => p.startsWith('/'));
      const gql = await probeGraphql(origin, { extraPaths: known.filter((p) => !GRAPHQL_PATHS.includes(p)) });
      st.docs = { state: 'ok', data: { origin, ...docs, graphql: gql }, error: '', progress: '' };
    } catch (e) {
      st.docs = { state: 'error', data: null, error: (e && e.message) || String(e), progress: '' };
    }
    render();
  }
  function renderProgress() {
    const el = bodyEl.querySelector('[data-progress]');
    if (el) el.textContent = trUi('Probes: ', "Sondes : ") + st.docs.progress;
  }

  // ---------- Bridge to Requests ----------
  async function replay(e) {
    const id = e.sampleIds['2xx'] || e.sampleIds.any;
    const rec = st.byId.get(id);
    if (!rec) return ctx.toast(trUi('Original request not found', "Requête d'origine introuvable"), 'error');
    const b = await loadBodies(id);
    await setPending(draftFromRecord(rec, b.request && b.request.text));
    ctx.open('requests');
  }
  async function openUrl(url, method) {
    const d = blankDraft();
    const { base, params } = splitQuery(url);
    d.url = base;
    d.params = params;
    d.method = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].includes(method) ? method : 'GET';
    d.name = d.method + ' ' + new URL(url).pathname;
    await setPending(d);
    ctx.open('requests');
  }
  const copy = async (text, label) => {
    try {
      await navigator.clipboard.writeText(text);
      ctx.toast(label + trUi(' copied', " copié"), 'ok');
    } catch {
      ctx.toast(trUi('Could not copy', "Copie impossible"), 'error');
    }
  };

  // ---------- Rendering: shared ----------
  const card = (title, ...children) => h('section', { class: 'card' }, h('div', { class: 'card-head' }, h('h2', null, title)), ...children);
  const kv = (rows) => h('div', { class: 'kv' }, rows.filter(Boolean).map(([k, v]) => h('div', { class: 'kv-row' }, h('span', { class: 'k' }, k), h('span', { class: 'v' }, v))));
  const stat = (n, label) => h('span', null, h('b', null, String(n)), ' ' + label);
  const note = (text, kind) => h('p', { class: 'notice' + (kind === 'error' ? ' error' : '') }, icon(kind === 'error' ? 'alert' : 'check'), h('span', null, text));
  const code = (text) => h('pre', { class: 'code' }, text);

  function render() {
    clear(tabsEl);
    for (const [id, label] of VIEWS) tabsEl.append(h('button', { class: 'seg-btn', role: 'tab', 'aria-selected': String(st.view === id), onclick: () => ((st.view = id), render()) }, label));
    clear(bodyEl);
    const m = st.model;
    if (!m) return add(bodyEl, h('p', { class: 'stats' }, trUi('Loading…', "Chargement…")));
    const view = { endpoints: viewEndpoints, security: viewSecurity, discover: viewDiscover, export: viewExport }[st.view];
    add(bodyEl, hostBar(), view());
  }

  function hostBar() {
    const m = st.model;
    if (!m.hosts.length || st.view === 'discover') return null;
    return h(
      'div',
      { class: 'row filters' },
      h('select', { 'aria-label': trUi('Host', "Hôte"), class: 'grow', onchange: (e) => ((st.host = e.target.value), render()) }, m.hosts.map((x) => h('option', { value: x.host, selected: x.host === st.host }, `${x.host} — ${x.calls} call${x.calls > 1 ? 's' : ''}${x.firstParty ? '' : trUi(' (third party)', " (tiers)")}`))),
      h('button', { class: 'icon-btn', title: trUi('Refresh from captured traffic', "Actualiser depuis le trafic capturé"), onclick: load }, icon('refresh', 16)),
    );
  }

  function emptyTraffic() {
    return card(
      trUi('No API calls captured', "Aucun appel d'API capturé"),
      h('p', null, trUi('This module analyzes the calls the site really makes. Start a capture in Traffic, browse the site (or use its features), then come back: endpoints, parameters and schemas show up on their own.', "Ce module analyse les appels que le site fait vraiment. Lance une capture dans Trafic, navigue sur le site (ou utilise ses fonctions), puis reviens ici : les endpoints, leurs paramètres et leurs schémas apparaissent tout seuls.")),
      h('div', { class: 'row' }, h('button', { class: 'btn primary', onclick: () => ctx.open('traffic') }, icon('record', 14), trUi('Open Traffic', "Ouvrir Trafic")), h('button', { class: 'btn', onclick: () => ((st.view = 'discover'), render()) }, trUi('Discover without capturing', "Découvrir sans capture"))),
    );
  }

  // ---------- View: endpoints ----------
  function viewEndpoints() {
    const m = st.model;
    if (!m.endpoints.length) return emptyTraffic();
    const eps = hostEndpoints();
    const q = st.q.trim().toLowerCase();
    const shown = eps.filter((e) => !q || (e.method + ' ' + e.path + ' ' + e.graphql.join(' ')).toLowerCase().includes(q));
    const protocols = [...new Set(eps.map((e) => PROTOCOL[e.protocol] || e.protocol))];
    const calls = eps.reduce((n, e) => n + e.count, 0);
    const out = [];
    out.push(
      h(
        'section',
        { class: 'card' },
        h('div', { class: 'stats row' }, stat(eps.length, 'endpoint' + (eps.length > 1 ? 's' : '')), stat(calls, trUi('calls', "appels")), h('span', null, protocols.join(' · ') || '—'), st.session ? h('span', { class: 'grow' }) : null),
        h('input', { type: 'search', placeholder: trUi('Filter (path, method, operation)…', "Filtrer (chemin, méthode, opération)…"), value: st.q, 'aria-label': trUi('Filter endpoints', "Filtrer les endpoints"), class: 'filters-input', oninput: (e) => { st.q = e.target.value; renderList(); } }),
      ),
    );
    const list = h('div', { class: 'stack', 'data-list': '' });
    out.push(list);
    out.push(graphqlCard());
    setTimeout(renderList, 0);
    return out;
  }
  function renderList() {
    const list = bodyEl.querySelector('[data-list]');
    if (!list) return;
    clear(list);
    const q = st.q.trim().toLowerCase();
    const eps = hostEndpoints().filter((e) => !q || (e.method + ' ' + e.path + ' ' + e.graphql.join(' ')).toLowerCase().includes(q));
    if (!eps.length) return add(list, h('p', { class: 'stats' }, trUi('No matching endpoint.', "Aucun endpoint ne correspond.")));
    for (const e of eps.slice(0, 200)) add(list, endpointCard(e));
    if (eps.length > 200) add(list, h('p', { class: 'stats' }, (uiFrench ? `${eps.length - 200} autres : affine le filtre.` : `${eps.length - 200} more: narrow the filter.`)));
  }

  function statusSummary(e) {
    return e.statuses.slice(0, 4).map(([s, n]) => (n > 1 ? `${s}×${n}` : s)).join(' ');
  }
  function endpointCard(e) {
    const open = st.open.has(e.key);
    const head = h(
      'button',
      { class: 'ep-head', 'aria-expanded': String(open), onclick: () => (open ? st.open.delete(e.key) : st.open.add(e.key), renderList()) },
      h('b', { class: 'method' }, e.method),
      h('span', { class: 'url grow' }, e.path),
      e.protocol !== 'rest' ? h('span', { class: 'chip' }, PROTOCOL[e.protocol] || e.protocol) : null,
      h('span', { class: 'stats' }, `${e.count}×`),
      icon('chevron', 14),
    );
    const card = h('section', { class: 'card ep' + (open ? ' open' : '') }, head);
    if (!open) {
      card.append(h('div', { class: 'stats ep-sub' }, [statusSummary(e), fmtMs(e.avgMs), e.pagination ? trUi('paginated', "paginé") : '', e.graphql.length ? e.graphql.length + trUi(' operation', " opération") + (e.graphql.length > 1 ? 's' : '') : ''].filter(Boolean).join(' · ')));
      return card;
    }
    add(card, endpointDetail(e));
    return card;
  }

  function schemaBlock(title, schema, name) {
    if (!schema) return null;
    const safe = scrubSchema(schema);
    const ts = toTypeScript(safe, name);
    return h('details', { class: 'foot', open: true }, h('summary', null, title), code(ts), h('div', { class: 'row' }, h('button', { class: 'btn', onclick: () => copy(ts, 'TypeScript') }, icon('copy', 14), 'TypeScript'), h('button', { class: 'btn', onclick: () => copy(JSON.stringify(safe, null, 2), 'JSON Schema') }, icon('copy', 14), 'JSON Schema')));
  }
  function endpointDetail(e) {
    const base = e.method[0] + e.method.slice(1).toLowerCase() + e.path.split('/').filter((s) => s && !s.startsWith('{')).map((s) => s.replace(/[^A-Za-z0-9]/g, '')).map((s) => s[0].toUpperCase() + s.slice(1)).join('');
    const parts = [];
    parts.push(h('p', { class: 'url' }, e.origin + e.path));
    parts.push(
      kv([
        [trUi('Calls', "Appels"), `${e.count} (${statusSummary(e)})`],
        [trUi('Average duration', "Durée moyenne"), fmtMs(e.avgMs)],
        e.contentType ? [trUi('Response', "Réponse"), e.contentType] : null,
        e.requestType ? [trUi('Body sent', "Corps envoyé"), e.requestType] : null,
        e.cache ? ['Cache', e.cache + (e.etag ? ' · ETag' : '')] : e.etag ? ['Cache', 'ETag'] : null,
        e.cors ? ['CORS', trUi('Access-Control-Allow-Origin: ', "Access-Control-Allow-Origin : ") + e.cors] : null,
        e.server ? [trUi('Server', "Serveur"), e.server] : null,
        Object.keys(e.rateLimit).length ? [trUi('Rate limit', "Limite de débit"), Object.entries(e.rateLimit).map(([k, v]) => `${k}: ${v}`).join(' · ')] : null,
        e.pagination ? ['Pagination', `${e.pagination.style}${e.pagination.params.length ? trUi(' — parameters: ', " — paramètres : ") + e.pagination.params.join(', ') : ''}${e.pagination.fields.length ? trUi(' — fields: ', " — champs : ") + e.pagination.fields.join(', ') : ''}`] : null,
      ]),
    );
    if (e.pathParams.length || e.query.length) {
      parts.push(
        h('details', { class: 'foot', open: true }, h('summary', null, trUi('Parameters', "Paramètres")),
          kv([...e.pathParams.map((p) => [(uiFrench ? `{${p.name}} (chemin)` : `{${p.name}} (path)`), `${p.type} — ex. ${p.values.slice(0, 3).join(', ')}`]), ...e.query.map((p) => [p.name + (p.required ? ' *' : ''), `${p.type}${p.values.length ? ' — ex. ' + p.values.filter((v) => !/token|key|secret/i.test(p.name)).slice(0, 4).join(', ') : ''}`])]),
          h('p', { class: 'stats' }, trUi('* present in every call', "* présent à chaque appel")),
        ),
      );
    }
    if (e.formFields.length) parts.push(h('details', { class: 'foot' }, h('summary', null, trUi('Form fields', "Champs du formulaire")), kv(e.formFields.map((f) => [f.name, f.values.some((v) => /pass|pwd|secret|token/i.test(f.name)) ? trUi('[redacted]', "[masqué]") : f.values.slice(0, 3).join(', ')]))));
    if (e.customHeaders.length) parts.push(h('details', { class: 'foot' }, h('summary', null, trUi('Notable headers', "En-têtes particuliers")), h('p', null, e.customHeaders.map((x) => x.name + (x.always ? '' : trUi(' (sometimes)', " (parfois)"))).join(', '))));
    if (e.graphql.length) parts.push(h('details', { class: 'foot' }, h('summary', null, trUi('GraphQL operations', "Opérations GraphQL")), h('ul', { class: 'plain' }, e.graphql.map((g) => h('li', { class: 'mono' }, g)))));
    parts.push(schemaBlock(trUi('Request body', "Corps de requête"), e.requestSchema, base + 'Request'));
    parts.push(schemaBlock(trUi('Response (success)', "Réponse (succès)"), e.responses['2xx'], base + 'Response'));
    if (e.responses['4xx']) parts.push(schemaBlock(trUi('Error response (4xx)', "Réponse d'erreur (4xx)"), e.responses['4xx'], base + 'Error'));
    if (e.examples.response[0]) {
      const ex = scrubText(e.examples.response[0]);
      if (ex !== undefined) parts.push(h('details', { class: 'foot' }, h('summary', null, trUi('Sample response (sensitive values redacted)', "Exemple de réponse (valeurs sensibles masquées)")), code(JSON.stringify(ex, null, 2).slice(0, 3000))));
    }
    parts.push(h('div', { class: 'row' }, h('button', { class: 'btn primary', onclick: () => replay(e) }, icon('requests', 14), trUi('Replay in Requests', "Rejouer dans Requêtes")), h('button', { class: 'btn', onclick: () => copy(e.origin + e.path, 'URL') }, icon('copy', 14), 'URL')));
    parts.push(h('div', { class: 'row wrap' }, h('span', { class: 'stats' }, trUi('Client code:', "Code client :")), [['fetch', toFetch], ['axios', toAxios], ['Python', toPython]].map(([l, fn]) => h('button', { class: 'chip-btn', onclick: () => copy(fn(e), 'Code ' + l) }, l))));
    parts.push(fuzzBlock(e));
    return h('div', { class: 'stack' }, parts);
  }

  // ---------- Robustness test (GET, no cookies, 12 tries at most) ----------
  function fuzzBlock(e) {
    const k = e.method + ' ' + e.host + e.path;
    const f = st.fuzz[k];
    const rec = st.byId.get(e.sampleIds['2xx'] || e.sampleIds.any);
    if (e.method !== 'GET' || !rec) return null;
    const probes = probeUrls(e, rec.url);
    if (!probes.length) return null;
    const run = async () => {
      const res = { state: 'run', rows: [], base: null };
      st.fuzz[k] = res;
      render();
      const get = async (url) => { const t0 = Date.now(); try { const r = await fetch(url, { credentials: 'omit', cache: 'no-store' }); const text = (await r.text()).slice(0, 200000); return { status: r.status, size: text.length, text, ms: Date.now() - t0 }; } catch (err) { return { error: err.message }; } };
      res.base = await get(rec.url);
      for (const p of probes) {
        if (st.fuzz[k] !== res) return;
        const r = await get(p.url);
        res.rows.push({ p, r, j: judgeProbe(p, r, res.base) });
        render();
        await new Promise((ok) => setTimeout(ok, 300));
      }
      res.state = 'done';
      render();
    };
    return h('details', { class: 'foot', open: !!f }, h('summary', null, trUi('Test robustness (', "Tester la robustesse (") + probes.length + trUi(' tries)', " essais)")),
      h('p', { class: 'stats' }, trUi('Sends ', "Envoie ") + probes.length + trUi(' variants of this GET request (empty value, very long, special characters…), one at a time, without cookies. Only use on a site you are allowed to test.', " variantes de cette requête GET (valeur vide, très longue, caractères spéciaux…), une à la fois, sans cookies. À utiliser seulement sur un site que tu as le droit de tester.")),
      !f ? h('button', { class: 'btn', onclick: run }, icon('play', 14), trUi('Run', "Lancer")) : null,
      f ? h('ul', { class: 'findings' }, f.rows.map(({ p, r, j }) => h('li', { class: 'finding sev-' + j.sev }, h('span', { class: 'sev' }, r.status || 'ERR'), h('div', null, h('b', { class: 'mono' }, p.target + trUi(': ', " : ") + p.label), h('p', null, j.notes.join(' · ') + (r.ms ? ' · ' + fmtMs(r.ms) : '')))))) : null,
      f && f.state === 'run' ? h('p', { class: 'stats' }, trUi('Try ', "Essai ") + (f.rows.length + 1) + ' / ' + probes.length + '…') : null);
  }

  function graphqlCard() {
    const ops = st.model.graphql.filter((g) => !st.host || g.host === st.host);
    if (!ops.length) return null;
    return card(
      (uiFrench ? `GraphQL — ${ops.length} opération${ops.length > 1 ? 's' : ''}` : `GraphQL — ${ops.length} operation${ops.length > 1 ? 's' : ''}`),
      h('div', { class: 'stack' }, ops.slice(0, 40).map((g) => h('div', { class: 'kv-row' }, h('span', { class: 'k mono' }, `${g.type} ${g.name || trUi('(anonymous)', "(anonyme)")}`), h('span', { class: 'v' }, [g.calls + '×', g.persisted ? trUi('persisted query', "requête persistée") : '', g.fields.length ? trUi('fields: ', "champs : ") + g.fields.slice(0, 4).join(', ') : '', g.variableKeys.length ? trUi('variables: ', "variables : ") + g.variableKeys.join(', ') : ''].filter(Boolean).join(' · '))))),
    );
  }

  // ---------- View: security ----------
  function viewSecurity() {
    const m = st.model;
    if (!m.endpoints.length) return emptyTraffic();
    const a = m.auth;
    const out = [];
    const pct = a.total ? Math.round((a.authenticated / a.total) * 100) : 0;
    out.push(card(trUi('Observed authentication', "Authentification observée"), h('p', { class: 'stats' }, (uiFrench ? `${a.authenticated} appel${a.authenticated > 1 ? 's' : ''} sur ${a.total} portent des identifiants (${pct} %). Aucun secret n'est affiché ni exporté : seuls les types, noms et revendications publiques le sont.` : `${a.authenticated} call${a.authenticated > 1 ? 's' : ''} out of ${a.total} carry credentials (${pct}%). No secret is displayed or exported: only types, names and public claims are.`))));
    if (a.schemes.length) {
      out.push(
        card(
          trUi('Methods', "Méthodes"),
          h('div', { class: 'stack' }, a.schemes.map((s) => {
            const i = s.info;
            const lines = [[trUi('Where', "Où"), s.where + (s.name && s.name !== 'Authorization' ? trUi(' "', " « ") + s.name + trUi('"', " »") : '')], [trUi('Calls', "Appels"), String(s.count)], [trUi('Hosts', "Hôtes"), s.hosts.join(', ')]];
            if (i && i.kind === 'JWT') {
              lines.push([trUi('Token', "Jeton"), `JWT (${i.alg || '?'}), ${i.status === 'valid' ? trUi('expires in ', "expire dans ") + fmtDur(i.secondsLeft) : i.status}`]);
              if (i.iss) lines.push([trUi('Issuer', "Émetteur"), i.iss]);
              if (i.aud) lines.push(['Audience', i.aud]);
              if (i.scope) lines.push([trUi('Scope', "Portée"), String(i.scope)]);
              lines.push([trUi('Claims', "Revendications"), i.claims.join(', ')]);
              (i.warnings || []).forEach((w) => lines.push([trUi('Warning', "Attention"), w]));
            } else if (i) lines.push([trUi('Token', "Jeton"), i.kind === 'opaque' ? (uiFrench ? `opaque (${i.length} caractères)` : `opaque (${i.length} characters)`) : i.kind]);
            return h('div', { class: 'stack' }, h('b', null, { bearer: 'Bearer', basic: 'Basic', apikey: trUi('API key', "Clé d'API"), 'query-token': trUi('Token in the URL', "Jeton dans l'URL") }[s.type] || s.type), kv(lines), s.type === 'query-token' ? note(trUi('A token in the URL can end up in logs and history: prefer a header.', "Un jeton dans l'URL peut finir dans les journaux et l'historique : préférer un en-tête."), 'error') : null);
          })),
        ),
      );
    } else out.push(card(trUi('Methods', "Méthodes"), h('p', null, trUi('No authentication header seen: calls are anonymous or rely on cookies.', "Aucun en-tête d'authentification vu : les appels sont anonymes ou reposent sur des cookies."))));
    if (a.cookies.length) {
      out.push(card(trUi('Cookies sent to the API', "Cookies envoyés à l'API"), kv(a.cookies.slice(0, 20).map((c) => [c.name, [c.sent ? c.sent + trUi(' times sent', " envois") : '', c.flags ? [c.flags.httpOnly ? 'HttpOnly' : trUi('readable by JS', "lisible par JS"), c.flags.secure ? 'Secure' : trUi('without Secure', "sans Secure"), c.flags.sameSite ? 'SameSite=' + c.flags.sameSite : trUi('SameSite missing', "SameSite absent")].join(' · ') : ''].filter(Boolean).join(' — ')]))));
    }
    if (a.csrf.length) out.push(card(trUi('CSRF protection / anti-forgery headers', "Protection CSRF / en-têtes anti-forgery"), h('p', null, a.csrf.join(', '))));
    if (a.oauth.length) out.push(card(trUi('Login / OAuth endpoints', "Points de connexion / OAuth"), h('ul', { class: 'plain' }, a.oauth.map((u) => h('li', { class: 'url' }, u)))));
    // Surface summary
    const eps = hostEndpoints();
    const writes = eps.filter((e) => /^(POST|PUT|PATCH|DELETE)$/.test(e.method) && e.protocol !== 'graphql');
    const limited = eps.filter((e) => Object.keys(e.rateLimit).length);
    out.push(card(trUi('API surface', "Surface de l'API"), kv([[trUi('Read endpoints', "Endpoints en lecture"), String(eps.filter((e) => e.method === 'GET').length)], [trUi('Endpoints that change data', "Endpoints qui modifient des données"), String(writes.length)], [trUi('With an announced rate limit', "Avec limite de débit annoncée"), (uiFrench ? `${limited.length} sur ${eps.length}` : `${limited.length} of ${eps.length}`)], [trUi('With HTTP caching', "Avec cache HTTP"), (uiFrench ? `${eps.filter((e) => e.cache || e.etag).length} sur ${eps.length}` : `${eps.filter((e) => e.cache || e.etag).length} of ${eps.length}`)], [trUi('4xx/5xx errors observed', "Erreurs 4xx/5xx observées"), String(eps.reduce((n, e) => n + e.statuses.filter(([s]) => /^[45]/.test(s)).reduce((k, [, c]) => k + c, 0), 0))]])));
    return out;
  }

  // ---------- View: discovery ----------
  function viewDiscover() {
    const out = [];
    out.push(scanCard());
    out.push(docsCard());
    const spec = st.docs.data && st.docs.data.found.find((f) => f.endpoints && f.endpoints.length);
    if (spec && st.model && st.model.endpoints.length) {
      const c = compareWithSpec({ endpoints: hostEndpoints() }, spec.endpoints);
      out.push(
        card(
          trUi('Documentation versus real API', "Documentation et API réelle"),
          kv([[trUi('Documented and observed', "Documentés et observés"), String(c.matched.length)], [trUi('Observed but missing from the documentation', "Observés mais absents de la documentation"), String(c.undocumented.length)], [trUi('Documented but never seen', "Documentés mais jamais vus"), String(c.unseen.length)]]),
          c.undocumented.length ? h('details', { class: 'foot' }, h('summary', null, trUi('Undocumented', "Non documentés")), h('ul', { class: 'plain' }, c.undocumented.slice(0, 60).map((e) => h('li', { class: 'mono' }, `${e.method} ${e.path}`)))) : null,
          c.unseen.length ? h('details', { class: 'foot' }, h('summary', null, trUi('Never seen in traffic', "Jamais vus dans le trafic")), h('ul', { class: 'plain' }, c.unseen.slice(0, 80).map((e) => h('li', { class: 'mono' }, `${e.method} ${e.path}`)))) : null,
        ),
      );
    }
    return out;
  }

  function scanCard() {
    const s = st.scan;
    const body = [
      h('p', null, trUi('Without capturing anything: lists the calls the page has already made, then looks for API addresses in its JavaScript code. To do so, up to 12 of the site\'s JavaScript files are downloaded (without cookies).', "Sans rien capturer : relève les appels que la page a déjà faits, puis cherche des adresses d'API dans son code JavaScript. Pour cela, jusqu'à 12 fichiers JavaScript du site sont téléchargés (sans cookies).")),
      h('div', { class: 'row' }, h('button', { class: 'btn primary', disabled: s.state === 'loading', onclick: scanPage }, icon('target', 14), s.state === 'loading' ? trUi('Analyzing…', "Analyse…") : trUi('Analyze the page', "Analyser la page"))),
    ];
    if (s.state === 'error') body.push(note(s.error, 'error'));
    if (s.state === 'ok') {
      const d = s.data;
      body.push(h('p', { class: 'stats' }, (uiFrench ? `${d.seen.length} call${d.seen.length > 1 ? 's' : ''} already made by the page · ${d.found.length} URL${d.found.length > 1 ? 's' : ''} found in the code · ${d.scripts}/${d.scriptsTotal} scripts lus` : `${d.seen.length} call${d.seen.length > 1 ? 's' : ''} already made by the page · ${d.found.length} URL${d.found.length > 1 ? 's' : ''} found in the code · ${d.scripts}/${d.scriptsTotal} scripts read`)));
      if (d.page.globals.length) body.push(h('p', null, trUi('Embedded data: ', "Données embarquées : "), d.page.globals.join(', ')));
      if (d.page.links.length) body.push(h('details', { class: 'foot' }, h('summary', null, trUi('API links declared in the page', "Liens d'API déclarés dans la page")), h('ul', { class: 'plain' }, d.page.links.map((l) => h('li', { class: 'url' }, l.href)))));
      const rows = (list, withVia) => h('div', { class: 'stack' }, list.slice(0, 80).map((f) => h('div', { class: 'cand' }, h('b', { class: 'method' }, f.method || 'GET'), h('span', { class: 'url grow' }, f.url.replace(/^https?:\/\//, '')), h('button', { class: 'icon-btn', title: trUi('Open in Requests', "Ouvrir dans Requêtes"), onclick: () => openUrl(f.url, f.method) }, icon('requests', 15)))));
      if (d.seen.length) body.push(h('details', { class: 'foot', open: true }, h('summary', null, trUi('Already called by the page', "Déjà appelés par la page")), rows(d.seen.map((x) => ({ url: x.url, method: '' })))));
      if (d.found.length) body.push(h('details', { class: 'foot', open: true }, h('summary', null, trUi('Found in the code (unconfirmed)', "Trouvés dans le code (non confirmés)")), rows(d.found)));
      body.push(h('p', { class: 'stats' }, trUi('These addresses come from the code: some are never called. To confirm them and get schemas, capture the traffic.', "Ces adresses viennent du code : certaines ne sont jamais appelées. Pour les confirmer et obtenir les schémas, capture le trafic.")));
    }
    return card(trUi('Analyze the page', "Analyser la page"), ...body);
  }

  function setConsent(v) {
    st.consent = v;
    chrome.storage.local.set({ [CONSENT_KEY]: v });
    render();
  }
  function docsCard() {
    const d = st.docs;
    if (!st.consent) {
      return card(
        trUi('Look for documentation', "Chercher la documentation"),
        h('p', null, trUi('Sends GET requests (without cookies or credentials) to the analyzed site, at usual documentation addresses. Nothing is sent to any other service, and no attack is attempted:', "Envoie des requêtes GET (sans cookies ni identifiants) vers le site analysé, à des adresses classiques de documentation. Rien n'est envoyé à un autre service, et aucun test d'attaque n'est fait :")),
        h('ul', { class: 'plain' }, h('li', null, h('b', null, `${DOC_PATHS.length} adresses`), trUi(': ', " : ") + DOC_PATHS.slice(0, 9).join(', ') + '…'), h('li', null, h('b', null, 'GraphQL'), trUi(': one read query "{ __typename }" on ', " : une requête de lecture « { __typename } » sur ") + GRAPHQL_PATHS.join(', ') + trUi(', then a schema introspection request (read only).', ", puis une demande d'introspection du schéma (lecture seule)."))),
        h('button', { class: 'btn primary', onclick: () => setConsent(true) }, trUi('Allow', "Autoriser")),
      );
    }
    const body = [h('div', { class: 'row' }, h('button', { class: 'btn primary', disabled: d.state === 'loading', onclick: searchDocs }, icon('play', 14), d.state === 'loading' ? trUi('Searching…', "Recherche…") : trUi('Look for documentation', "Chercher la documentation")), h('button', { class: 'link-btn', onclick: () => setConsent(false) }, trUi('Withdraw permission', "Retirer l'autorisation")))];
    if (d.state === 'loading') body.push(h('p', { class: 'stats', 'data-progress': '' }, trUi('Probes: ', "Sondes : ") + d.progress));
    if (d.state === 'error') body.push(note(d.error, 'error'));
    if (d.state === 'ok') {
      const r = d.data;
      if (!r.found.length && !r.graphql.length) body.push(h('p', null, (uiFrench ? `Aucune documentation publique trouvée sur ${new URL(r.origin).host} (${r.probed} adresses testées). C'est courant : le trafic capturé reste la meilleure source.` : `No public documentation found on ${new URL(r.origin).host} (${r.probed} addresses tried). That is common: captured traffic remains the best source.`)));
      for (const f of r.found) {
        body.push(
          h('div', { class: 'stack doc' }, h('b', null, f.title || f.path), kv([['Type', f.spec], f.version ? ['Version', f.version] : null, [trUi('Address', "Adresse"), h('a', { class: 'link-btn', href: f.url, target: '_blank', rel: 'noopener noreferrer' }, f.url.replace(/^https?:\/\//, ''))], f.count ? [trUi('Operations', "Opérations"), String(f.count)] : null, f.servers && f.servers.length ? [trUi('Servers', "Serveurs"), f.servers.join(', ')] : null, f.security && f.security.length ? [trUi('Security', "Sécurité"), f.security.join(', ')] : null, f.oidc ? [trUi('Issuer', "Émetteur"), f.oidc.issuer] : null, f.oidc ? [trUi('Token', "Jeton"), f.oidc.token] : null]),
            f.endpoints && f.endpoints.length ? h('details', { class: 'foot' }, h('summary', null, (uiFrench ? `${f.endpoints.length} opérations` : `${f.endpoints.length} operations`)), h('ul', { class: 'plain' }, f.endpoints.slice(0, 150).map((e) => h('li', { class: 'mono' }, `${e.method} ${e.path}${e.deprecated ? trUi(' (deprecated)', " (obsolète)") : ''}${e.summary ? ' — ' + e.summary : ''}`)))) : null),
        );
      }
      for (const g of r.graphql) {
        const i = g.introspection;
        body.push(
          h('div', { class: 'stack doc' }, h('b', null, 'GraphQL ' + new URL(g.url).pathname), i ? kv([['Introspection', trUi('enabled', "activée")], [trUi('Requests', "Requêtes"), String(i.queries.length)], ['Mutations', String(i.mutations.length)], ['Types', String(i.types)]]) : note(trUi('Active endpoint. Introspection: ', "Point d'entrée actif. Introspection : ") + (g.error || trUi('unavailable', "indisponible")) + '.'),
            i ? h('details', { class: 'foot' }, h('summary', null, trUi('Queries and mutations', "Requêtes et mutations")), h('ul', { class: 'plain' }, [...i.queries.map((q) => `query ${q.name}(${q.args.join(', ')}): ${q.returns}`), ...i.mutations.map((q) => `mutation ${q.name}(${q.args.join(', ')}): ${q.returns}`)].slice(0, 150).map((t) => h('li', { class: 'mono' }, t)))) : null),
        );
      }
      if (r.hints.length) body.push(h('details', { class: 'foot' }, h('summary', null, trUi('API paths listed in robots.txt', "Chemins d'API cités dans robots.txt")), h('ul', { class: 'plain' }, r.hints.map((x) => h('li', { class: 'mono' }, x.path)))));
    }
    return card(trUi('Public documentation', "Documentation publique"), ...body);
  }

  // ---------- View: export ----------
  const FORMATS = [
    ['openapi', 'OpenAPI (JSON)', 'json'],
    ['yaml', 'OpenAPI (YAML)', 'yaml'],
    ['postman', 'Postman', 'json'],
    ['ts', 'TypeScript', 'ts'],
    ['client', trUi('JavaScript client', "Client JavaScript"), 'js'],
    ['model', trUi('Raw model (JSON)', "Modèle brut (JSON)"), 'json'],
  ];
  function buildExport(fmt) {
    const m = st.model;
    const sub = { ...m, endpoints: hostEndpoints() };
    const host = st.host;
    if (fmt === 'openapi') return JSON.stringify(toOpenApi(sub, { host }), null, 2);
    if (fmt === 'yaml') return toYaml(toOpenApi(sub, { host }));
    if (fmt === 'postman') return JSON.stringify(toPostman(sub, { host }), null, 2);
    if (fmt === 'ts') return toTypes(sub, { host });
    if (fmt === 'client') return toClientModule(sub.endpoints, host);
    return JSON.stringify({ host, endpoints: sub.endpoints.map((e) => ({ ...e, examples: undefined, sampleIds: undefined, requestSchema: e.requestSchema && scrubSchema(e.requestSchema), responses: Object.fromEntries(Object.entries(e.responses).map(([k, v]) => [k, scrubSchema(v)])) })), graphql: m.graphql.filter((g) => g.host === host) }, null, 2);
  }
  function viewExport() {
    const m = st.model;
    if (!m.endpoints.length) return emptyTraffic();
    const fmt = FORMATS.find((f) => f[0] === st.exportFmt) || FORMATS[0];
    const text = buildExport(fmt[0]);
    return card(
      trUi('Export the API of ', "Exporter l'API de ") + (st.host || trUi('this site', "ce site")),
      h('div', { class: 'row', role: 'group' }, FORMATS.map(([id, label]) => h('button', { class: 'chip-btn', 'aria-pressed': String(st.exportFmt === id), onclick: () => ((st.exportFmt = id), render()) }, label))),
      h('p', { class: 'stats' }, (uiFrench ? `${hostEndpoints().length} endpoints · ${(text.length / 1024).toFixed(1)} Ko. Les jetons, mots de passe, cookies et valeurs sensibles sont masqués.` : `${hostEndpoints().length} endpoints · ${(text.length / 1024).toFixed(1)} KB. Tokens, passwords, cookies and sensitive values are redacted.`)),
      h('div', { class: 'row' }, h('button', { class: 'btn primary', onclick: () => download(fileStem(st.host || 'api', 'api') + '.' + fmt[2], text, 'text/plain;charset=utf-8') }, icon('download', 14), trUi('Download', "Télécharger")), h('button', { class: 'btn', onclick: () => copy(text, fmt[1]) }, icon('copy', 14), trUi('Copy', "Copier"))),
      h('details', { class: 'foot' }, h('summary', null, trUi('Preview', "Aperçu")), code(text.slice(0, 6000) + (text.length > 6000 ? '\n…' : ''))),
      compareBlock(),
    );
  }

  function compareBlock() {
    const c = st.cmp;
    const list = (items) => (items.length ? h('ul', { class: 'plain' }, items.slice(0, 50).map((x) => h('li', { class: 'mono' }, x))) : h('p', { class: 'stats' }, trUi('None.', "Aucun.")));
    return h('div', { class: 'stack' }, h('div', { class: 'row' }, h('button', { class: 'btn', onclick: compareSessions }, trUi('Compare with the previous capture', "Comparer avec la capture précédente"))),
      c && c.error ? h('p', { class: 'notice' }, c.error) : null,
      c && !c.error ? h('div', { class: 'stack' }, h('p', { class: 'stats' }, c.label), h('b', null, trUi('New endpoints (', "Nouveaux endpoints (") + c.r.added.length + ')'), list(c.r.added), h('b', null, trUi('Gone (', "Disparus (") + c.r.removed.length + ')'), list(c.r.removed),
        h('b', null, trUi('Changed responses (', "Réponses modifiées (") + c.r.changed.length + ')'), c.r.changed.length ? h('ul', { class: 'plain' }, c.r.changed.slice(0, 30).map((x) => h('li', null, h('span', { class: 'mono' }, x.key), h('br'), x.added.length ? h('small', null, '+ ' + x.added.slice(0, 8).join(', ') + ' ') : null, x.removed.length ? h('small', { class: 'danger-text' }, '− ' + x.removed.slice(0, 8).join(', ')) : null))) : h('p', { class: 'stats' }, trUi('None.', "Aucune."))) : null);
  }

  async function compareSessions() {
    const sessions = (await tdb.getAll('sessions')).sort((a, b) => b.startedAt - a.startedAt);
    if (sessions.length < 2) { st.cmp = { error: trUi('You need at least two capture sessions in Traffic (the last 3 are kept).', "Il faut au moins deux sessions de capture dans Trafic (les 3 dernières sont gardées).") }; return render(); }
    const prev = await tdb.getAllByIndex('requests', 'bySession', sessions[1].id);
    const bodies = await loadBodiesFor(prev.filter((r) => r.resourceType === 'Fetch' || r.resourceType === 'XHR' || /json|graphql/i.test(r.mimeType || '')).slice(0, 3000));
    st.cmp = { label: trUi('Captured on ', "Capture du ") + new Date(sessions[1].startedAt).toLocaleString(trUi('en-GB', "fr-FR")) + trUi(' → current capture', " → capture actuelle"), r: compareModels(buildModel(prev, bodies), st.model) };
    render();
  }

  // ---------- Life cycle ----------
  const offTab = ctx.onTabChange(() => {
    st.host = '';
    load();
  });
  let timer = 0;
  const offTraffic = onChanged(() => {
    clearTimeout(timer);
    timer = setTimeout(load, 1500);
  });
  (async () => {
    const r = await chrome.storage.local.get(CONSENT_KEY);
    st.consent = !!r[CONSENT_KEY];
    await load();
  })();
  return {
    unmount() {
      loadRun++;
      clearTimeout(timer);
      offTab();
      offTraffic();
    },
  };
}
