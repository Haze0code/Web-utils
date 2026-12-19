import { trUi } from '../../core/locale.js';
// GraphQL module: load the schema (introspection), browse it, generate and send queries.
import { h, clear } from '../../core/dom.js';
import { getActiveTab, hostOf } from '../../core/page.js';
import { download, fileStem } from '../../core/export.js';
import { add, card, notice, kv, small, btn, seg, copy, trunc, fmtMs } from '../../core/ui.js';
import { loadLatest } from '../traffic/client.js';
import { looksLikeGraphqlUrl } from '../api/lib/graphql.js';
import { blankDraft } from '../requests/lib/draft.js';
import { setPending } from '../requests/lib/store.js';
import { FULL_INTROSPECTION, buildOperation, parseHeaders, schemaModel, toSdl, typeList, typeString } from './lib/gql.js';

const KEY = 'graphql:state';

export async function peek() { return null; }

export function mount(root, ctx) {
  const st = { endpoint: '', headers: '', cookies: false, query: '{\n  __typename\n}', variables: '{}', model: null, loading: false, err: '', result: null, view: 'query', filter: '', open: null, seen: [] };
  const el = h('div', { class: 'graphql stack' });
  add(root, el);

  const persist = () => chrome.storage.local.set({ [KEY]: { endpoint: st.endpoint, headers: st.headers, query: st.query, variables: st.variables, cookies: st.cookies } });
  async function init() {
    Object.assign(st, (await chrome.storage.local.get(KEY))[KEY] || {});
    try { const { recs } = await loadLatest(); st.seen = [...new Set(recs.filter((r) => looksLikeGraphqlUrl(r.url) || /graphql/i.test(r.url)).map((r) => r.url.split('?')[0]))].slice(0, 8); } catch { /* no capture */ }
    if (!st.endpoint) { const tab = await getActiveTab(); if (st.seen[0]) st.endpoint = st.seen[0]; else if (tab && /^https?:/.test(tab.url || '')) st.endpoint = new URL(tab.url).origin + '/graphql'; }
    render();
  }

  async function send(body) {
    const headers = { 'Content-Type': 'application/json', Accept: 'application/json', ...parseHeaders(st.headers) };
    const t0 = Date.now();
    const r = await fetch(st.endpoint, { method: 'POST', headers, body: JSON.stringify(body), credentials: st.cookies ? 'include' : 'omit' });
    const text = await r.text();
    let json = null;
    try { json = JSON.parse(text); } catch { /* not JSON */ }
    return { status: r.status, ms: Date.now() - t0, text, json };
  }

  async function loadSchema() {
    st.loading = true; st.err = ''; render();
    try {
      const r = await send({ query: FULL_INTROSPECTION, operationName: 'WebUtilsIntrospection' });
      if (!r.json) throw new Error(trUi('HTTP response ', "Réponse HTTP ") + r.status + trUi(' that is not JSON: is this really a GraphQL endpoint?', " qui n'est pas du JSON : est-ce bien un point d'accès GraphQL ?"));
      st.model = schemaModel(r.json);
      st.view = 'schema';
      persist();
    } catch (e) { st.err = e.message; }
    st.loading = false;
    render();
  }

  async function run() {
    let variables;
    try { variables = JSON.parse(st.variables || '{}'); } catch { return ctx.toast(trUi('Variables: invalid JSON', "Variables : JSON invalide"), 'error'); }
    st.loading = true; st.err = ''; persist(); render();
    try { st.result = await send({ query: st.query, variables }); st.view = 'query'; } catch (e) { st.err = trUi('Could not send: ', "Envoi impossible : ") + e.message + trUi(' (CORS, network or address?)', " (CORS, réseau ou adresse ?)"); }
    st.loading = false;
    render();
  }

  function use(kind, field) {
    try { const op = buildOperation(st.model, kind, field); st.query = op.query; st.variables = JSON.stringify(op.variables, null, 2); st.view = 'query'; persist(); render(); } catch (e) { ctx.toast(e.message, 'error'); }
  }

  function render() {
    clear(el);
    add(el, card(trUi('Endpoint', "Point d'accès"), st.model ? st.model.types.size + ' types' : null,
      h('div', { class: 'row' }, h('input', { type: 'text', class: 'mono grow', value: st.endpoint, placeholder: 'https://api.exemple.fr/graphql', oninput: (e) => (st.endpoint = e.target.value) }), btn(st.loading ? '…' : trUi('Load schema', "Charger le schéma"), loadSchema, { kind: 'primary', disabled: st.loading })),
      st.seen.length ? h('div', { class: 'row wrap' }, h('span', { class: 'stats' }, trUi('Seen in Traffic:', "Vus dans Trafic :")), st.seen.map((u) => h('button', { class: 'chip-btn', onclick: () => ((st.endpoint = u), render()) }, trunc(u.replace(/^https?:\/\//, ''), 40)))) : null,
      h('details', { class: 'foot' }, h('summary', null, trUi('Headers and cookies', "En-têtes et cookies")), h('textarea', { rows: 3, class: 'mono', placeholder: 'Authorization: Bearer …', oninput: (e) => (st.headers = e.target.value) }, st.headers),
        h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: st.cookies, onchange: (e) => (st.cookies = e.target.checked) }), trUi('Send my cookies for this site', "Envoyer mes cookies pour ce site")))));
    if (st.err) add(el, notice(st.err, 'error'));
    add(el, seg([['query', trUi('Request', "Requête")], ['schema', trUi('Schema', "Schéma"), st.model ? st.model.types.size : 0]], st.view, (v) => ((st.view = v), render())));
    if (st.view === 'schema') return renderSchema();
    const q = h('textarea', { rows: 12, class: 'mono', spellcheck: 'false', oninput: (e) => (st.query = e.target.value) }, st.query);
    const v = h('textarea', { rows: 4, class: 'mono', spellcheck: 'false', oninput: (e) => (st.variables = e.target.value) }, st.variables);
    add(el, card(trUi('Request', "Requête"), null, q, h('label', null, 'Variables (JSON)', v), h('div', { class: 'row wrap' }, btn(st.loading ? trUi('Sending…', "Envoi…") : trUi('Send', "Envoyer"), run, { kind: 'primary', ic: 'play', disabled: st.loading }),
      btn(trUi('Open in Requests', "Ouvrir dans Requêtes"), async () => { const d = blankDraft(); d.method = 'POST'; d.url = st.endpoint; d.bodyType = 'json'; d.body = JSON.stringify({ query: st.query, variables: JSON.parse(st.variables || '{}') }, null, 2); d.headers = Object.entries(parseHeaders(st.headers)).map(([k, val]) => ({ on: true, k, v: val })); d.name = 'GraphQL ' + hostOf(st.endpoint); await setPending(d); ctx.open('requests'); }, { ic: 'requests' }),
      btn(trUi('Copy', "Copier"), () => copy(ctx, st.query), { ic: 'copy' }))));
    const r = st.result;
    if (r) add(el, card(trUi('Response', "Réponse"), r.status + ' · ' + fmtMs(r.ms), r.json && r.json.errors ? notice(r.json.errors.map((e) => e.message).join(' · '), 'error') : null, h('pre', { class: 'code' }, r.json ? JSON.stringify(r.json, null, 2).slice(0, 300000) : r.text.slice(0, 50000))));
    add(el, small(trUi('Requests are sent by the extension, without cookies unless you enable them. A mutation really changes the service\'s data.', "Les requêtes partent de l'extension, sans cookies sauf si tu l'actives. Une mutation modifie réellement les données du service.")));
  }

  function renderSchema() {
    const m = st.model;
    if (!m) return add(el, notice(trUi('Load the schema to browse it. Many public APIs disable introspection: the API module can then rebuild the operations from traffic.', "Charge le schéma pour le parcourir. Beaucoup d'API publiques désactivent l'introspection : le module API peut alors reconstituer les opérations à partir du trafic.")));
    const roots = [['query', trUi('Requests', "Requêtes"), m.query], ['mutation', 'Mutations', m.mutation], ['subscription', trUi('Subscriptions', "Abonnements"), m.subscription]].filter(([, , n]) => n);
    for (const [kind, label, name] of roots) {
      const t = m.types.get(name);
      add(el, card(label, t.fields.length, h('div', { class: 'reqs' }, t.fields.filter((f) => !st.filter || f.name.toLowerCase().includes(st.filter)).slice(0, 200).map((f) => h('button', { class: 'req', title: trUi('Generate query', "Générer la requête"), onclick: () => use(kind, f.name) },
        h('span', { class: 'req-top' }, h('b', { class: 'mono' }, f.name), h('span', { class: 'stats grow-right mono' }, typeString(f.type))),
        f.args && f.args.length ? h('span', { class: 'req-sub mono' }, '(' + f.args.map((a) => a.name + ': ' + typeString(a.type)).join(', ') + ')') : null,
        f.description ? h('span', { class: 'req-sub' }, trunc(f.description, 120)) : null)))));
    }
    const types = typeList(m, st.filter).filter((t) => !roots.some(([, , n]) => n === t.name));
    add(el, h('input', { type: 'search', placeholder: trUi('Filter types and fields…', "Filtrer types et champs…"), value: st.filter, onchange: (e) => ((st.filter = e.target.value.toLowerCase()), render()) }));
    add(el, card('Types', types.length, h('div', { class: 'stack' }, types.slice(0, 300).map((t) => h('details', { class: 'foot' }, h('summary', null, h('span', { class: 'mono' }, t.name), h('small', { class: 'stats' }, ' · ' + t.kind.toLowerCase())),
      t.description ? small(t.description) : null,
      t.fields ? kv(t.fields.map((f) => [f.name + (f.isDeprecated ? trUi(' (deprecated)', " (obsolète)") : ''), typeString(f.type)])) : t.inputFields ? kv(t.inputFields.map((f) => [f.name, typeString(f.type)])) : t.enumValues ? small(t.enumValues.map((v) => v.name).join(' · ')) : null)))),
      h('div', { class: 'row' }, btn(trUi('Download schema (SDL)', "Télécharger le schéma (SDL)"), () => download(fileStem(hostOf(st.endpoint), 'schema') + '.graphql', toSdl(m), 'text/plain'), { ic: 'download' })));
  }

  init();
  return { unmount: persist };
}
