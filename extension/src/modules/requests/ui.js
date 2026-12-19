import { trUi } from '../../core/locale.js';
// Interface of the Requests module: HTTP call builder, response, history, saved requests, cURL import.
import { h, clear, icon } from '../../core/dom.js';
import { download } from '../../core/export.js';
import { AUTH_TYPES, BODY_TYPES, METHODS, blankDraft } from './lib/draft.js';
import { buildRequest, sendRequest } from './lib/send.js';
import { parseCurl } from './lib/curl.js';
import { varNames } from './lib/vars.js';
import * as store from './lib/store.js';
import { toCurl, toFetch, toPython } from '../traffic/lib/snippets.js';
import { fmtBytes, fmtMs, prettyBody, pathOf } from '../traffic/lib/format.js';
import { TESTS_HELP, runTests } from './lib/tests.js';
import { exportPostman, importPostman, importPostmanEnv } from './lib/postman.js';
import { take } from '../../core/handoff.js';
import { lineDiff } from '../toolbox/lib/diff.js';

const DISPLAY_MAX = 200_000;
const add = (parent, ...nodes) => (parent.append(...nodes.flat().filter(Boolean)), parent);

export async function peek() {
  return null;
}

export function mount(root, ctx) {
  const st = {
    draft: blankDraft(),
    vars: {},
    tab: 'params',
    result: null,
    built: null,
    sending: false,
    resTab: 'body',
    list: 'history',
    history: [],
    saved: [],
    notice: '',
    showImport: false,
    confirmClear: false,
    envs: null,
    tests: null,
    prev: null,
    lastByKey: new Map(),
    diff: null,
  };
  let abort = null;
  let saveTimer = null;

  const urlInput = h('input', { type: 'text', class: 'grow mono', placeholder: trUi('https://api.example.com/v1/…  or  {{base}}/users', "https://api.exemple.com/v1/…  ou  {{base}}/users"), 'aria-label': 'URL', spellcheck: 'false', oninput: (e) => ((st.draft.url = e.target.value), persist(), refreshTabLabels()) });
  const methodSel = h('select', { 'aria-label': trUi('Method', "Méthode"), class: 'method-sel', onchange: (e) => ((st.draft.method = e.target.value), persist()) }, METHODS.map((m) => h('option', { value: m }, m)));
  const sendRow = h('div', { class: 'row' });
  const noticeEl = h('div', { class: 'stack' });
  const tabsEl = h('div', { class: 'seg', role: 'tablist' });
  const editorEl = h('div', { class: 'stack' });
  const importEl = h('div', { class: 'stack' });
  const resultEl = h('div', { class: 'stack' });
  const listTabsEl = h('div', { class: 'seg', role: 'tablist' });
  const listEl = h('div', { class: 'stack' });

  const postmanInput = h('input', { type: 'file', accept: '.json', hidden: true, onchange: (e) => importPostmanFile(e.target.files[0]) });
  const builder = h('section', { class: 'card' }, h('div', { class: 'row' }, methodSel, urlInput), sendRow);
  const actions = h(
    'div',
    { class: 'row wrap' },
    h('button', { class: 'btn', onclick: saveCurrent }, trUi('Save', "Enregistrer")),
    h('button', { class: 'btn', onclick: () => ((st.showImport = !st.showImport), renderImport()) }, trUi('Import cURL', "Importer cURL")),
    h('button', { class: 'btn', onclick: useTabUrl }, trUi('Page URL', "URL de la page")),
    h('button', { class: 'btn', onclick: newDraft }, trUi('New', "Nouvelle")),
    postmanInput,
    h('button', { class: 'btn', title: trUi('Import a Postman collection or environment (JSON)', "Importer une collection ou un environnement Postman (JSON)"), onclick: () => postmanInput.click() }, trUi('Import Postman', "Importer Postman")),
  );
  add(root, h('div', { class: 'requests stack' }, builder, noticeEl, actions, importEl, tabsEl, editorEl, resultEl, listTabsEl, listEl));

  // ---------- Persistence ----------
  function persist() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => store.setDraft(st.draft).catch(() => {}), 400);
  }

  async function loadLists() {
    [st.history, st.saved] = await Promise.all([store.getHistory(), store.getSaved()]);
    renderList();
  }

  function setDraft(d) {
    st.draft = { ...blankDraft(), ...d, auth: { ...blankDraft().auth, ...(d.auth || {}) } };
    st.result = null;
    st.built = null;
    st.notice = '';
    urlInput.value = st.draft.url;
    methodSel.value = st.draft.method;
    persist();
    renderAll();
  }

  function newDraft() {
    setDraft(blankDraft());
    urlInput.focus();
  }

  async function saveCurrent() {
    if (!st.draft.url.trim()) return ctx.toast(trUi('Enter a URL before saving.', "Renseigne une URL avant d'enregistrer."), 'error');
    if (!st.draft.name) st.draft.name = st.draft.method + ' ' + pathOf(st.draft.url);
    st.draft = await store.saveDraft(st.draft);
    ctx.toast(trUi('Request saved', "Requête enregistrée"));
    st.list = 'saved';
    await loadLists();
    renderListTabs();
  }

  async function useTabUrl() {
    const tab = await ctx.getTab();
    if (!tab || !/^https?:/.test(tab.url || '')) return ctx.toast(trUi('The current tab has no http(s) URL.', "L'onglet actuel n'a pas d'URL http(s)."), 'error');
    st.draft.url = tab.url;
    urlInput.value = tab.url;
    persist();
  }

  // ---------- cURL import ----------
  function renderImport() {
    clear(importEl);
    if (!st.showImport) return;
    const ta = h('textarea', { rows: 5, class: 'mono', placeholder: trUi("curl 'https://api.example.com/v1/items' -H 'Authorization: Bearer …'", "curl 'https://api.exemple.com/v1/items' -H 'Authorization: Bearer …'"), 'aria-label': trUi('cURL command', "Commande cURL"), spellcheck: 'false' });
    const err = h('p', { class: 'notice error', hidden: true });
    add(
      importEl,
      h(
        'section',
        { class: 'card' },
        h('div', { class: 'card-head' }, h('h2', null, trUi('Import a cURL command', "Importer une commande cURL"))),
        ta,
        err,
        h('div', { class: 'row' }, h('button', { class: 'btn primary grow', onclick: doImport }, trUi('Import', "Importer")), h('button', { class: 'btn', onclick: () => ((st.showImport = false), renderImport()) }, trUi('Close', "Fermer"))),
      ),
    );
    function doImport() {
      try {
        const { draft, notes } = parseCurl(ta.value);
        st.showImport = false;
        setDraft(draft);
        if (notes.length) ctx.toast(notes.join(' '));
      } catch (e) {
        err.hidden = false;
        clear(err).append(icon('alert'), h('span', null, e.message));
      }
    }
    ta.focus();
  }

  // ---------- Editor ----------
  const countOn = (l) => l.filter((x) => x.on && x.k.trim()).length;
  const TABS = () => [
    ['params', 'Params', countOn(st.draft.params)],
    ['headers', trUi('Headers', "En-têtes"), countOn(st.draft.headers)],
    ['body', trUi('Body', "Corps"), st.draft.bodyType === 'none' ? 0 : 1],
    ['auth', 'Auth', st.draft.auth.type === 'none' ? 0 : 1],
    ['tests', 'Tests', String(st.draft.tests || '').split('\n').filter((l) => l.trim() && !l.trim().startsWith('#')).length],
    ['vars', 'Variables', Object.keys(st.vars).length],
  ];

  function renderTabs() {
    clear(tabsEl);
    for (const [id, label, n] of TABS()) {
      add(tabsEl, h('button', { class: 'seg-btn', role: 'tab', 'aria-selected': String(st.tab === id), onclick: () => ((st.tab = id), renderTabs(), renderEditor()) }, label, n ? h('span', { class: 'count' }, String(n)) : null));
    }
  }
  const refreshTabLabels = () => renderTabs();

  function kvEditor(list, { keyPh = trUi('Name', "Nom"), valPh = trUi('Value', "Valeur"), onChange }) {
    const box = h('div', { class: 'kvedit' });
    const changed = () => (persist(), onChange && onChange());
    const draw = () => {
      clear(box);
      list.forEach((row, i) => {
        add(
          box,
          h(
            'div',
            { class: 'kvedit-row' },
            h('input', { type: 'checkbox', checked: row.on, 'aria-label': trUi('Enable', "Activer"), onchange: (e) => ((row.on = e.target.checked), changed()) }),
            h('input', { type: 'text', class: 'mono', value: row.k, placeholder: keyPh, 'aria-label': keyPh, spellcheck: 'false', oninput: (e) => ((row.k = e.target.value), changed()) }),
            h('input', { type: 'text', class: 'mono', value: row.v, placeholder: valPh, 'aria-label': valPh, spellcheck: 'false', oninput: (e) => ((row.v = e.target.value), changed()) }),
            h('button', { class: 'icon-btn', title: trUi('Remove this row', "Retirer cette ligne"), 'aria-label': trUi('Remove this row', "Retirer cette ligne"), onclick: () => (list.splice(i, 1), draw(), changed()) }, '×'),
          ),
        );
      });
      add(box, h('button', { class: 'link-btn', onclick: () => (list.push({ on: true, k: '', v: '' }), draw(), box.querySelector('.kvedit-row:last-of-type input[type=text]').focus()) }, trUi('+ Add a row', "+ Ajouter une ligne")));
    };
    draw();
    return box;
  }

  const field = (label, input) => h('label', { class: 'field' }, label, input);
  const textIn = (obj, key, props = {}) => h('input', { type: 'text', class: 'mono', value: obj[key], spellcheck: 'false', oninput: (e) => ((obj[key] = e.target.value), persist(), refreshTabLabels()), ...props });
  const pwIn = (obj, key, props = {}) => h('input', { type: 'password', class: 'mono', value: obj[key], autocomplete: 'off', spellcheck: 'false', oninput: (e) => ((obj[key] = e.target.value), persist()), ...props });

  function renderEditor() {
    clear(editorEl);
    const d = st.draft;
    if (st.tab === 'params') {
      add(editorEl, h('section', { class: 'card' }, kvEditor(d.params, { keyPh: trUi('Parameter', "Paramètre"), onChange: refreshTabLabels }), h('p', { class: 'stats' }, trUi('Added to the URL when sending, encoded automatically.', "Ajoutés à l'URL à l'envoi, encodés automatiquement."))));
    } else if (st.tab === 'headers') {
      add(editorEl, h('section', { class: 'card' }, kvEditor(d.headers, { keyPh: trUi('Header', "En-tête"), onChange: refreshTabLabels }), h('p', { class: 'stats' }, trUi('Cookie, Origin, Referer, User-Agent and Sec-* headers are managed by the browser and cannot be changed.', "Cookie, Origin, Referer, User-Agent et les en-têtes Sec-* sont gérés par le navigateur et ne peuvent pas être modifiés."))));
    } else if (st.tab === 'body') {
      const content = h('div', { class: 'stack' });
      const drawBody = () => {
        clear(content);
        if (d.bodyType === 'json' || d.bodyType === 'text') {
          add(
            content,
            h('textarea', { rows: 9, class: 'mono', value: d.body, 'aria-label': trUi('Body', "Corps"), spellcheck: 'false', placeholder: d.bodyType === 'json' ? trUi('{\n  "key": "value"\n}', "{\n  \"clé\": \"valeur\"\n}") : trUi('Plain text', "Texte brut"), oninput: (e) => ((d.body = e.target.value), persist()) }),
            d.bodyType === 'json' ? h('button', { class: 'link-btn', onclick: formatJson }, trUi('Format', "Mettre en forme")) : null,
          );
        } else if (d.bodyType === 'form') add(content, kvEditor(d.form, { keyPh: trUi('Field', "Champ") }));
        else add(content, h('p', { class: 'stats' }, trUi('No body. Used for GET, HEAD and calls without data.', "Pas de corps. Utilisé pour GET, HEAD et les appels sans données.")));
        if (d.method === 'GET' || d.method === 'HEAD') if (d.bodyType !== 'none') add(content, h('p', { class: 'notice' }, trUi('A ', "Une requête ") + d.method + trUi(' request does not send a body.', " n'envoie pas de corps.")));
      };
      const formatJson = () => {
        try {
          d.body = JSON.stringify(JSON.parse(d.body), null, 2);
          persist();
          drawBody();
        } catch {
          ctx.toast(trUi('Invalid JSON: cannot be formatted.', "JSON invalide : impossible de le mettre en forme."), 'error');
        }
      };
      add(editorEl, h('section', { class: 'card' }, h('div', { class: 'seg' }, BODY_TYPES.map(([id, label]) => h('button', { class: 'seg-btn', 'aria-selected': String(d.bodyType === id), onclick: () => ((d.bodyType = id), persist(), renderTabs(), renderEditor()) }, label))), content));
      drawBody();
    } else if (st.tab === 'auth') {
      const a = d.auth;
      const fields = h('div', { class: 'stack' });
      const drawAuth = () => {
        clear(fields);
        if (a.type === 'bearer') add(fields, field(trUi('Token', "Jeton"), pwIn(a, 'token', { placeholder: trUi('eyJhbGciOi… or {{token}}', "eyJhbGciOi… ou {{token}}") })));
        else if (a.type === 'basic') add(fields, field(trUi('Username', "Utilisateur"), textIn(a, 'user')), field(trUi('Password', "Mot de passe"), pwIn(a, 'pass')));
        else if (a.type === 'apikey') add(fields, field(trUi('Header name', "Nom de l'en-tête"), textIn(a, 'name', { placeholder: 'X-API-Key' })), field(trUi('Value', "Valeur"), pwIn(a, 'value')));
        else add(fields, h('p', { class: 'stats' }, trUi('No authentication added.', "Aucune authentification ajoutée.")));
      };
      add(editorEl, h('section', { class: 'card' }, h('label', { class: 'field' }, 'Type', h('select', { onchange: (e) => ((a.type = e.target.value), persist(), renderTabs(), drawAuth()) }, AUTH_TYPES.map(([id, l]) => h('option', { value: id, selected: a.type === id }, l)))), fields, h('p', { class: 'stats' }, trUi('Credentials are kept in plain text in the extension\'s local storage (history and saved requests). Prefer a {{token}} variable for long-lived secrets.', "Les identifiants sont gardés en clair dans le stockage local de l'extension (historique et requêtes enregistrées). Préfère une variable {{jeton}} pour les secrets de longue durée."))));
      drawAuth();
      add(editorEl, h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: d.credentials, onchange: (e) => ((d.credentials = e.target.checked), persist()) }), trUi('Send the browser\'s cookies for this site', "Envoyer les cookies du navigateur pour ce site")));
    } else if (st.tab === 'tests') {
      add(editorEl, h('section', { class: 'card' }, h('textarea', { rows: 6, class: 'mono', 'aria-label': 'Tests', spellcheck: 'false', placeholder: 'status == 200\ntime < 800\njson $.data[0].id exists', oninput: (e) => ((d.tests = e.target.value), persist(), renderTabs()) }, d.tests || ''), h('p', { class: 'stats' }, trUi('One check per line, run on every send. Examples: ', "Une vérification par ligne, lancée à chaque envoi. Exemples : ") + TESTS_HELP)));
    } else {
      add(editorEl, envBar());
      const rows = Object.entries(st.vars).map(([k, v]) => ({ on: true, k, v }));
      const box = kvEditor(rows, { keyPh: trUi('Name', "Nom"), valPh: trUi('Value', "Valeur"), onChange: () => (st.vars = Object.fromEntries(rows.filter((r) => r.on && r.k.trim()).map((r) => [r.k.trim(), r.v])), (st.envs.list[st.envs.active] = st.vars), store.setVars(st.vars), renderTabs()) });
      const used = [...new Set([d.url, d.body, ...d.params.flatMap((p) => [p.k, p.v]), ...d.headers.flatMap((p) => [p.k, p.v]), d.auth.token, d.auth.value].flatMap(varNames))];
      const unset = used.filter((n) => !(n in st.vars));
      add(editorEl, h('section', { class: 'card' }, box, h('p', { class: 'stats' }, trUi('Usable everywhere with {{name}}. Dynamic: {{$uuid}}, {{$timestamp}}, {{$isoDate}}.', "Utilisables partout avec {{nom}}. Dynamiques : {{$uuid}}, {{$timestamp}}, {{$isoDate}}.")), unset.length ? h('p', { class: 'notice error' }, icon('alert'), h('span', null, trUi('Without a value: ', "Sans valeur : ") + unset.join(', '))) : null));
    }
  }

  // ---------- Sending ----------
  function renderSendRow() {
    clear(sendRow);
    if (st.sending) add(sendRow, h('button', { class: 'btn danger solid grow', onclick: () => abort && abort.abort() }, icon('stop'), trUi('Cancel', "Annuler")), h('span', { class: 'stats' }, trUi('Sending…', "Envoi en cours…")));
    else add(sendRow, h('button', { class: 'btn primary grow', onclick: send }, icon('play'), trUi('Send', "Envoyer")));
  }

  function renderNotice() {
    clear(noticeEl);
    if (st.notice) add(noticeEl, h('p', { class: 'notice error' }, icon('alert'), h('span', null, st.notice)));
  }

  async function send() {
    const built = buildRequest(st.draft, st.vars);
    st.notice = '';
    if (built.error) st.notice = built.error;
    else if (built.missing.length) st.notice = trUi('Variables without a value: ', "Variables sans valeur : ") + built.missing.join(', ') + trUi('. Define them in the Variables tab.', ". Définis-les dans l'onglet Variables.");
    if (st.notice) return (renderNotice(), st.tab !== 'vars' && built.missing.length && ((st.tab = 'vars'), renderTabs(), renderEditor()));
    st.built = built;
    st.sending = true;
    st.result = null;
    abort = new AbortController();
    renderSendRow();
    renderNotice();
    renderResult();
    const res = await sendRequest(built, { signal: abort.signal, credentials: st.draft.credentials });
    abort = null;
    st.sending = false;
    const key = st.draft.method + ' ' + st.draft.url;
    st.prev = st.lastByKey.get(key) || null;
    if (!res.error) st.lastByKey.set(key, res);
    st.diff = null;
    st.tests = !res.error && st.draft.tests ? runTests(st.draft.tests, res) : null;
    st.result = res;
    st.resTab = 'body';
    st.notice = res.error && !res.canceled ? res.error : '';
    renderSendRow();
    renderNotice();
    renderResult();
    if (!res.canceled) {
      await store.addHistory(st.draft, res).catch(() => {});
      await loadLists();
    }
  }

  // ---------- Response ----------
  const copy = (text, label) => navigator.clipboard.writeText(text).then(() => ctx.toast(label + trUi(' copied', " copié")), () => ctx.toast(trUi('Copy refused by the browser', "Copie refusée par le navigateur"), 'error'));

  function snippetRec() {
    const b = st.built || buildRequest(st.draft, st.vars);
    return { rec: { url: b.url, method: b.method, requestHeaders: b.headers || {} }, body: b.body };
  }

  function renderResult() {
    clear(resultEl);
    const r = st.result;
    const copies = h('div', { class: 'row wrap' }, ...[['cURL', toCurl], ['fetch', toFetch], ['Python', toPython]].map(([label, fn]) => h('button', { class: 'btn', onclick: () => {
      const b = buildRequest(st.draft, st.vars);
      if (b.error || b.missing.length) return ctx.toast(b.error || trUi('Variables without a value: ', "Variables sans valeur : ") + b.missing.join(', '), 'error');
      st.built = b;
      const { rec, body } = snippetRec();
      copy(fn(rec, body), label);
    } }, icon('copy', 14), label)));
    if (st.sending) return;
    if (!r || r.error) return void add(resultEl, h('div', { class: 'card-head' }, h('h2', null, trUi('Copy request', "Copier la requête"))), copies);
    const cls = r.status >= 400 ? 's-5xx' : '';
    add(
      resultEl,
      h(
        'section',
        { class: 'card' },
        h('div', { class: 'rec-line' }, h('b', { class: 'status ' + cls }, r.status + ' ' + (r.statusText || '')), h('span', { class: 'stats' }, fmtMs(r.ms) + ' · ' + fmtBytes(r.size) + (r.mime ? ' · ' + r.mime : ''))),
        r.redirected ? h('p', { class: 'stats' }, trUi('Redirected to ', "Redirigée vers ") + r.finalUrl) : null,
        st.built && st.built.warnings.length ? h('p', { class: 'stats' }, st.built.warnings.join(' ')) : null,
        h('div', { class: 'seg' }, [['body', trUi('Body', "Corps")], ['headers', trUi('Headers (', "En-têtes (") + r.headers.length + ')']].map(([id, l]) => h('button', { class: 'seg-btn', 'aria-selected': String(st.resTab === id), onclick: () => ((st.resTab = id), renderResult()) }, l))),
        st.resTab === 'headers' ? h('div', { class: 'kv' }, r.headers.map(([k, v]) => h('div', { class: 'kv-row' }, h('span', { class: 'k' }, k), h('span', { class: 'v' }, v)))) : bodyView(r),
      ),
      st.tests ? testsCard() : null,
      st.prev && st.prev.text != null && r.text != null ? h('div', { class: 'row' }, h('button', { class: 'btn', onclick: () => { try { st.diff = lineDiff(prettyBody(st.prev.text, st.prev.mime).slice(0, 200000), prettyBody(r.text, r.mime).slice(0, 200000)); } catch (e) { return ctx.toast(e.message, 'error'); } renderResult(); } }, trUi('Compare with the previous response', "Comparer avec la réponse précédente")), h('span', { class: 'stats' }, trUi('previous: ', "précédente : ") + st.prev.status + ' · ' + fmtMs(st.prev.ms))) : null,
      st.diff ? diffCard() : null,
      h('div', { class: 'card-head' }, h('h2', null, trUi('Copy request', "Copier la requête"))),
      copies,
    );
  }

  function testsCard() {
    const ok = st.tests.filter((x) => x.pass).length;
    return h('section', { class: 'card' }, h('div', { class: 'card-head' }, h('h2', null, 'Tests'), h('span', { class: 'stats' + (ok < st.tests.length ? ' danger-text' : '') }, ok + ' / ' + st.tests.length + trUi(' passed', " réussis"))),
      h('ul', { class: 'plain' }, st.tests.map((x) => h('li', { class: x.pass ? '' : 'danger-text' }, (x.pass ? '✓ ' : '✗ ') , h('span', { class: 'mono' }, x.line), x.error ? ' · ' + x.error : !x.pass ? trUi(' · got: ', " · obtenu : ") + String(x.actual).slice(0, 120) + (String(x.actual).length > 120 ? '…' : '') : ''))));
  }

  function diffCard() {
    const ops = st.diff.ops.filter((o) => o.type !== 'same');
    return h('section', { class: 'card' }, h('div', { class: 'card-head' }, h('h2', null, trUi('Differences with the previous response', "Différences avec la réponse précédente")), h('span', { class: 'stats' }, '+' + st.diff.added + ' / −' + st.diff.removed)),
      ops.length ? h('div', { class: 'diff' }, ops.slice(0, 300).map((o) => h('div', { class: 'diff-line ' + o.type }, h('span', { class: 'diff-mark' }, o.type === 'add' ? '+' : '−'), h('span', { class: 'diff-text' }, o.text)))) : h('p', { class: 'stats' }, trUi('Identical bodies.', "Corps identiques.")),
      h('button', { class: 'link-btn', onclick: () => ((st.diff = null), renderResult()) }, trUi('Close', "Fermer")));
  }

  // ---------- Environments ----------
  function envBar() {
    const e = st.envs;
    if (!e) return null;
    const names = Object.keys(e.list);
    const switchTo = async (name) => { e.active = name; await store.saveEnvs(e); st.vars = { ...e.list[name] }; renderTabs(); renderEditor(); };
    return h('section', { class: 'card' }, h('div', { class: 'card-head' }, h('h2', null, trUi('Environment', "Environnement"))),
      h('div', { class: 'row' }, h('select', { class: 'grow', 'aria-label': trUi('Active environment', "Environnement actif"), onchange: (ev) => switchTo(ev.target.value) }, names.map((n) => h('option', { value: n, selected: n === e.active }, n))),
        h('button', { class: 'btn', onclick: async () => { const n = prompt(trUi('Name of the new environment (e.g. Production, Staging):', "Nom du nouvel environnement (ex. Production, Recette) :")); if (!n || e.list[n]) return; e.list[n] = { ...st.vars }; await switchTo(n); ctx.toast(trUi('Environment created (copy of the current variables)', "Environnement créé (copie des variables actuelles)")); } }, trUi('New', "Nouveau")),
        names.length > 1 ? h('button', { class: 'btn danger', onclick: async () => { delete e.list[e.active]; await switchTo(Object.keys(e.list)[0]); } }, trUi('Delete', "Supprimer")) : null),
      h('p', { class: 'stats' }, trUi('The same requests with {{base}}, {{token}}… point to the chosen environment.', "Les mêmes requêtes avec {{base}}, {{token}}… pointent vers l'environnement choisi.")));
  }

  // ---------- Postman ----------
  async function importPostmanFile(file) {
    if (!file) return;
    postmanInput.value = '';
    try {
      const json = JSON.parse(await file.text());
      if (json.values && !json.item) {
        const env = importPostmanEnv(json);
        st.envs.list[env.name] = env.vars;
        st.envs.active = env.name;
        await store.saveEnvs(st.envs);
        st.vars = { ...env.vars };
        ctx.toast(trUi('Environment " ', "Environnement « ") + env.name + trUi(' " imported (', " » importé (") + Object.keys(env.vars).length + ' variables)');
        return renderAll();
      }
      const c = importPostman(json);
      await store.addSavedMany(c.drafts);
      if (Object.keys(c.vars).length) { st.envs.list[c.name] = { ...(st.envs.list[c.name] || {}), ...c.vars }; await store.saveEnvs(st.envs); }
      ctx.toast(c.drafts.length + trUi(' request(s) imported from " ', " requête(s) importée(s) depuis « ") + c.name + trUi('"', " »") + (Object.keys(c.vars).length ? trUi(', variables in the environment of the same name', ", variables dans l'environnement du même nom") : ''));
      st.list = 'saved';
      await loadLists();
    } catch (e) {
      ctx.toast(trUi('Import failed: ', "Import impossible : ") + e.message, 'error');
    }
  }

  function bodyView(r) {
    if (r.text === null) return h('p', { class: 'stats' }, trUi('Binary content (', "Contenu binaire (") + (r.mime || trUi('unknown type', "type inconnu")) + ', ' + fmtBytes(r.size) + trUi('): not shown.', ") : non affiché."));
    if (!r.text) return h('p', { class: 'stats' }, trUi('Empty response.', "Réponse vide."));
    const text = prettyBody(r.text, r.mime);
    return h(
      'div',
      { class: 'stack' },
      h('div', { class: 'row' }, h('span', { class: 'stats grow' }, r.truncated ? trUi('Truncated to 5 MB', "Tronqué à 5 Mo") : ''), h('button', { class: 'link-btn', onclick: () => copy(text, trUi('Body', "Corps")) }, trUi('Copy', "Copier")), h('button', { class: 'link-btn', onclick: () => download(trUi('response.', "reponse.") + (/json/.test(r.mime) ? 'json' : 'txt'), text, r.mime || 'text/plain') }, trUi('Download', "Télécharger"))),
      h('pre', { class: 'code' }, text.length > DISPLAY_MAX ? text.slice(0, DISPLAY_MAX) : text),
      text.length > DISPLAY_MAX ? h('p', { class: 'stats' }, trUi('Display limited to ', "Affichage limité à ") + DISPLAY_MAX / 1000 + trUi(' ,000 characters; "Copy" and "Download" take everything.', " 000 caractères ; « Copier » et « Télécharger » prennent tout.")) : null,
    );
  }

  // ---------- History and saved requests ----------
  function renderListTabs() {
    clear(listTabsEl);
    for (const [id, l, n] of [['history', trUi('History', "Historique"), st.history.length], ['saved', trUi('Saved', "Enregistrées"), st.saved.length]]) {
      add(listTabsEl, h('button', { class: 'seg-btn', role: 'tab', 'aria-selected': String(st.list === id), onclick: () => ((st.list = id), renderListTabs(), renderList()) }, l, n ? h('span', { class: 'count' }, String(n)) : null));
    }
  }

  function renderList() {
    renderListTabs();
    clear(listEl);
    const items = st.list === 'history' ? st.history : st.saved;
    if (!items.length) return void add(listEl, h('p', { class: 'notice' }, st.list === 'history' ? trUi('Nothing sent yet.', "Aucun envoi pour l'instant.") : trUi('No saved requests. "Save" keeps the current request.', "Aucune requête enregistrée. « Enregistrer » garde la requête actuelle.")));
    add(
      listEl,
      h(
        'div',
        { class: 'reqs' },
        items.map((it) => {
          const d = it.draft || it;
          const sc = it.status != null ? (it.status >= 400 ? 's-5xx' : '') : it.error ? 's-err' : '';
          return h(
            'div',
            { class: 'req-line' },
            h('button', { class: 'req', onclick: () => setDraft(JSON.parse(JSON.stringify(d))) }, h('span', { class: 'req-top' }, h('b', { class: 'method' }, d.method), it.status != null ? h('span', { class: 'status ' + sc }, String(it.status)) : it.error ? h('span', { class: 'status s-err' }, trUi('failed', "échec")) : null, h('span', { class: 'path', title: d.url }, st.list === 'saved' && d.name ? d.name : d.url)), h('span', { class: 'req-sub' }, st.list === 'history' ? [h('span', null, new Date(it.at).toLocaleString()), it.ms != null ? h('span', null, fmtMs(it.ms)) : null] : h('span', null, d.url))),
            st.list === 'saved' ? h('button', { class: 'icon-btn', title: trUi('Delete this request', "Supprimer cette requête"), 'aria-label': trUi('Delete this request', "Supprimer cette requête"), onclick: async () => (await store.deleteSaved(it.id), loadLists()) }, icon('trash', 14)) : null,
          );
        }),
      ),
      st.list === 'saved' ? h('button', { class: 'btn', onclick: () => download('web-utils_collection.postman_collection.json', JSON.stringify(exportPostman(st.saved), null, 2), 'application/json') }, icon('download'), trUi('Export as a Postman collection', "Exporter en collection Postman")) : null,
      st.list === 'history'
        ? h('button', { class: 'btn danger' + (st.confirmClear ? ' solid' : ''), onclick: async () => {
            if (!st.confirmClear) return ((st.confirmClear = true), renderList(), setTimeout(() => ((st.confirmClear = false), renderList()), 3500));
            st.confirmClear = false;
            await store.clearHistory();
            loadLists();
          } }, icon('trash'), st.confirmClear ? trUi('Confirm deletion', "Confirmer l'effacement") : trUi('Clear history', "Effacer l'historique"))
        : null,
    );
  }

  // ---------- Overall rendering ----------
  function renderAll() {
    renderSendRow();
    renderNotice();
    renderTabs();
    renderEditor();
    renderResult();
    renderImport();
    renderList();
  }

  (async () => {
    st.envs = await store.getEnvs();
    st.vars = { ...st.envs.list[st.envs.active] };
    const pending = await store.takePending();
    const saved = pending || (await store.getDraft());
    if (saved) {
      st.draft = { ...blankDraft(), ...saved, auth: { ...blankDraft().auth, ...(saved.auth || {}) } };
      urlInput.value = st.draft.url;
      methodSel.value = st.draft.method;
    }
    renderAll();
    await loadLists();
    if (pending) store.setDraft(st.draft);
    // Address or cURL command pasted on the home screen.
    const sent = take('requests');
    if (sent && sent.curl) {
      try { const { draft, notes } = parseCurl(sent.curl); setDraft(draft); if (notes.length) ctx.toast(notes.join(' ')); } catch (e) { ctx.toast(e.message, 'error'); }
    }
  })();

  return {
    unmount() {
      clearTimeout(saveTimer);
      store.setDraft(st.draft);
      if (abort) abort.abort();
    },
  };
}
