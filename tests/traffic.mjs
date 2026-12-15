// Tests du module Trafic : base de données, processeur d'événements CDP, gestionnaire de capture,
// analyse, export HAR et extraits de code. Aucun navigateur : faux IndexedDB et faux chrome.debugger.
import 'fake-indexeddb/auto';
import * as db from '../extension/src/background/traffic/db.js';
import { TrafficStore } from '../extension/src/background/traffic/store.js';
import { NetworkProcessor } from '../extension/src/background/traffic/processor.js';
import { TrafficCapture } from '../extension/src/background/traffic/capture.js';
import { applyFilters, domainStats, endpointStats, isThirdParty, normalizePath, registrableDomain, summary } from '../extension/src/modules/traffic/lib/analysis.js';
import { buildHar, buildJson, MASK } from '../extension/src/modules/traffic/lib/har.js';
import { toCurl, toFetch, toPython } from '../extension/src/modules/traffic/lib/snippets.js';

let passed = 0;
let failed = 0;
function check(name, cond, extra = '') {
  if (cond) passed++;
  else {
    failed++;
    console.log('  ECHEC  ' + name + (extra ? '  ->  ' + extra : ''));
  }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const section = (t) => console.log(t);

// ---------- Base de données ----------
section('base de données');
{
  await db.clearAll();
  await db.putMany('requests', [
    { id: 'r001', sessionId: 'A', startedAt: 1 },
    { id: 'r002', sessionId: 'A', startedAt: 2 },
    { id: 'r003', sessionId: 'A', startedAt: 3 },
    { id: 'r004', sessionId: 'B', startedAt: 4 },
  ]);
  await db.put('bodies', { id: 'r001:res', requestId: 'r001', text: 'x' });
  await db.put('frames', { id: 'r001:f1', requestId: 'r001' });
  check('lecture par session', (await db.getAllByIndex('requests', 'bySession', 'A')).length === 3);
  const removed = await db.trimSession('A', 2);
  const left = (await db.getAllByIndex('requests', 'bySession', 'A')).map((r) => r.id);
  check('purge : la plus ancienne est supprimée', removed === 1 && left.join() === 'r002,r003', left.join());
  check('purge : corps et frames rattachés supprimés', (await db.count('bodies')) === 0 && (await db.count('frames')) === 0);
  await db.deleteSession('A');
  check('suppression de session', (await db.getAllByIndex('requests', 'bySession', 'A')).length === 0 && (await db.count('requests')) === 1);
  await db.clearAll();
  check('tout effacer', (await db.count('requests')) === 0);
}

// ---------- Processeur d'événements ----------
section('processeur d\'événements');
{
  await db.clearAll();
  const bodies = {
    '1': { body: '{"items":[{"id":1},{"id":2}]}', base64Encoded: false },
    '4': { body: 'x'.repeat(5000), base64Encoded: false },
  };
  const commands = [];
  const send = async (debuggee, method, params) => {
    commands.push([debuggee, method, params.requestId]);
    if (method === 'Network.getResponseBody') {
      if (!bodies[params.requestId]) throw new Error('No resource with given identifier found');
      return bodies[params.requestId];
    }
    if (method === 'Network.getRequestPostData') return { postData: '{"big":true}' };
    return {};
  };
  const store = new TrafficStore({ flushMs: 5 });
  const cfg = { maxBodyBytes: 1000, captureBodies: true };
  const p = new NetworkProcessor({ store, send, getSessionId: () => 'S1', getConfig: () => cfg });
  const ctx = { key: '7:main', debuggee: { tabId: 7 }, tabId: 7, topUrl: 'https://app.example.com/home' };
  const wall = 1_700_000_000;

  // 1. GET JSON avec en-têtes complets (ExtraInfo arrivant AVANT la requête)
  p.handle(ctx, 'Network.requestWillBeSentExtraInfo', { requestId: '1', headers: { Cookie: 'sid=abc' } });
  p.handle(ctx, 'Network.requestWillBeSent', { requestId: '1', timestamp: 100, wallTime: wall, type: 'Fetch', documentURL: 'https://app.example.com/home', initiator: { type: 'script', stack: { callFrames: [{ url: 'https://app.example.com/app.js' }] } }, request: { url: 'https://api.example.com/v1/items?page=2', method: 'GET', headers: { Accept: 'application/json' } } });
  p.handle(ctx, 'Network.responseReceived', { requestId: '1', timestamp: 100.2, type: 'Fetch', response: { status: 200, statusText: 'OK', mimeType: 'application/json', protocol: 'h2', headers: { 'content-type': 'application/json' }, timing: { dnsStart: 0, dnsEnd: 5, connectStart: 5, connectEnd: 25, sslStart: 10, sslEnd: 25, sendStart: 26, sendEnd: 27, receiveHeadersEnd: 120 } } });
  p.handle(ctx, 'Network.responseReceivedExtraInfo', { requestId: '1', headers: { 'set-cookie': 'a=1\nb=2' } });
  p.handle(ctx, 'Network.dataReceived', { requestId: '1', dataLength: 30 });
  p.handle(ctx, 'Network.loadingFinished', { requestId: '1', timestamp: 100.25, encodedDataLength: 28 });

  // 2. POST avec corps volumineux récupéré à part (hasPostData sans postData)
  p.handle(ctx, 'Network.requestWillBeSent', { requestId: '2', timestamp: 101, wallTime: wall + 1, type: 'XHR', request: { url: 'https://api.example.com/v1/items', method: 'POST', headers: { 'Content-Type': 'application/json' }, hasPostData: true } });
  p.handle(ctx, 'Network.responseReceived', { requestId: '2', timestamp: 101.1, response: { status: 201, mimeType: 'application/json', headers: {} } });
  p.handle(ctx, 'Network.loadingFinished', { requestId: '2', timestamp: 101.2, encodedDataLength: 5 });

  // 3. Redirection 301 -> 200
  p.handle(ctx, 'Network.requestWillBeSent', { requestId: '3', timestamp: 102, wallTime: wall + 2, type: 'Document', request: { url: 'http://app.example.com/', method: 'GET', headers: {} } });
  p.handle(ctx, 'Network.requestWillBeSent', { requestId: '3', timestamp: 102.1, wallTime: wall + 2.1, type: 'Document', redirectResponse: { status: 301, statusText: 'Moved', headers: { location: 'https://app.example.com/' }, mimeType: 'text/html' }, request: { url: 'https://app.example.com/', method: 'GET', headers: {} } });
  p.handle(ctx, 'Network.responseReceived', { requestId: '3', timestamp: 102.3, type: 'Document', response: { status: 200, mimeType: 'text/html', headers: {} } });
  p.handle(ctx, 'Network.loadingFinished', { requestId: '3', timestamp: 102.4, encodedDataLength: 10 });

  // 4. Corps plus grand que la limite -> tronqué
  p.handle(ctx, 'Network.requestWillBeSent', { requestId: '4', timestamp: 103, wallTime: wall + 3, type: 'Script', request: { url: 'https://cdn.tracker.net/t.js', method: 'GET', headers: {} } });
  p.handle(ctx, 'Network.responseReceived', { requestId: '4', timestamp: 103.1, response: { status: 200, mimeType: 'application/javascript', headers: {} } });
  p.handle(ctx, 'Network.loadingFinished', { requestId: '4', timestamp: 103.2, encodedDataLength: 5000 });

  // 5. Image : corps non enregistré ; 6. échec réseau ; 7. 404 JSON dont le corps est indisponible
  p.handle(ctx, 'Network.requestWillBeSent', { requestId: '5', timestamp: 104, wallTime: wall + 4, type: 'Image', request: { url: 'https://app.example.com/logo.png', method: 'GET', headers: {} } });
  p.handle(ctx, 'Network.responseReceived', { requestId: '5', timestamp: 104.1, response: { status: 200, mimeType: 'image/png', headers: {} } });
  p.handle(ctx, 'Network.loadingFinished', { requestId: '5', timestamp: 104.2, encodedDataLength: 900 });
  p.handle(ctx, 'Network.requestWillBeSent', { requestId: '6', timestamp: 105, wallTime: wall + 5, type: 'Fetch', request: { url: 'https://down.example.org/x', method: 'GET', headers: {} } });
  p.handle(ctx, 'Network.loadingFailed', { requestId: '6', timestamp: 105.5, errorText: 'net::ERR_CONNECTION_REFUSED' });
  p.handle(ctx, 'Network.requestWillBeSent', { requestId: '7', timestamp: 106, wallTime: wall + 6, type: 'Fetch', request: { url: 'https://api.example.com/v1/missing/123', method: 'GET', headers: {} } });
  p.handle(ctx, 'Network.responseReceived', { requestId: '7', timestamp: 106.1, response: { status: 404, mimeType: 'application/json', headers: {} } });
  p.handle(ctx, 'Network.loadingFinished', { requestId: '7', timestamp: 106.2, encodedDataLength: 20 });

  // 8. data: ignoré ; 9. WebSocket avec frames
  p.handle(ctx, 'Network.requestWillBeSent', { requestId: '8', timestamp: 107, request: { url: 'data:image/gif;base64,AAAA', method: 'GET', headers: {} } });
  p.handle(ctx, 'Network.webSocketCreated', { requestId: '9', url: 'wss://live.example.com/socket' });
  p.handle(ctx, 'Network.webSocketHandshakeResponseReceived', { requestId: '9', response: { status: 101, statusText: 'Switching Protocols', headers: { upgrade: 'websocket' } } });
  p.handle(ctx, 'Network.webSocketFrameSent', { requestId: '9', response: { opcode: 1, payloadData: '{"sub":"prices"}' } });
  p.handle(ctx, 'Network.webSocketFrameReceived', { requestId: '9', response: { opcode: 1, payloadData: '{"p":42}' } });
  p.handle(ctx, 'Network.webSocketFrameReceived', { requestId: '9', response: { opcode: 2, payloadData: 'AAEC' } });

  await p.drain();
  await store.flush();

  const recs = await db.getAllByIndex('requests', 'bySession', 'S1');
  const by = (url) => recs.filter((r) => r.url === url);
  const get = (id) => db.get('bodies', id);

  check('data: ignoré, 9 enregistrements attendus (dont redirection)', recs.length === 9 && !recs.some((r) => r.url.startsWith('data:')), String(recs.length));
  const r1 = by('https://api.example.com/v1/items?page=2')[0];
  check('GET : statut, type, domaine, initiateur', r1.status === 200 && r1.resourceType === 'Fetch' && r1.domain === 'api.example.com' && r1.initiator.url === 'https://app.example.com/app.js');
  check('GET : cookie reçu via ExtraInfo avant la requête', r1.requestHeaders.Cookie === 'sid=abc' && r1.requestHeaders.Accept === 'application/json');
  check('GET : Set-Cookie reçu via ExtraInfo', r1.responseHeaders['set-cookie'] === 'a=1\nb=2');
  check('GET : durée et TTFB', r1.durationMs === 250 && r1.timing.ttfb === 120 && r1.timing.dns === 5, JSON.stringify(r1.timing));
  check('GET : taille encodée et décodée', r1.encodedLength === 28 && r1.decodedLength === 30);
  const b1 = await get(r1.id + ':res');
  check('GET : corps JSON enregistré', r1.bodyState === 'stored' && b1.text.includes('"items"'));
  const r2 = by('https://api.example.com/v1/items')[0];
  const b2 = await get(r2.id + ':req');
  check('POST : corps de requête récupéré via getRequestPostData', r2.hasRequestBody && b2 && b2.text === '{"big":true}');
  const redirects = recs.filter((r) => r.cdpRequestId === '3').sort((a, b) => a.startedAt - b.startedAt);
  check('redirection : deux enregistrements chaînés', redirects.length === 2 && redirects[0].status === 301 && redirects[0].redirectTo === 'https://app.example.com/' && redirects[1].redirectFrom === redirects[0].id && redirects[1].status === 200);
  const r4 = by('https://cdn.tracker.net/t.js')[0];
  check('corps tronqué à la limite', r4.bodyState === 'truncated' && (await get(r4.id + ':res')).text.length === 1000);
  check('image : corps non enregistré', by('https://app.example.com/logo.png')[0].bodyState === 'skipped' && !(await get(by('https://app.example.com/logo.png')[0].id + ':res')));
  const r6 = by('https://down.example.org/x')[0];
  check('échec réseau', r6.failureText === 'net::ERR_CONNECTION_REFUSED' && r6.status === null);
  check('corps indisponible : état « failed » sans planter', by('https://api.example.com/v1/missing/123')[0].bodyState === 'failed');
  const ws = by('wss://live.example.com/socket')[0];
  const frames = await db.getAllByIndex('frames', 'byRequest', ws.id);
  check('WebSocket : handshake 101 et 3 frames', ws.status === 101 && ws.wsFrames === 3 && frames.length === 3);
  check('WebSocket : frame binaire résumée', frames.some((f) => f.opcode === 2 && /binaire/.test(f.payload)));
  check('mémoire : plus aucune requête « vivante » une fois terminées', [...p.live.values()].every((r) => r.resourceType === 'WebSocket'), String(p.live.size));
  check('commandes envoyées sur la bonne session', commands.every(([d]) => d.tabId === 7));

  // Les requêtes encore ouvertes sont marquées incomplètes à l'arrêt
  p.handle(ctx, 'Network.requestWillBeSent', { requestId: '20', timestamp: 200, wallTime: wall + 20, type: 'Fetch', request: { url: 'https://slow.example.com/', method: 'GET', headers: {} } });
  p.finalize();
  await store.flush();
  const slow = (await db.getAllByIndex('requests', 'bySession', 'S1')).find((r) => r.url === 'https://slow.example.com/');
  check('requête ouverte : marquée incomplète à l\'arrêt', slow && slow.incomplete === true);
}

// ---------- Gestionnaire de capture ----------
section('gestionnaire de capture');
{
  await db.clearAll();
  const mk = () => ({ addListener(f) { this.l.push(f); }, l: [] });
  const calls = [];
  const bodyStore = { 'q1': { body: '{"ok":true}', base64Encoded: false } };
  const tabs = {
    1: { id: 1, url: 'https://site.example.com/', title: 'Site' },
    2: { id: 2, url: 'https://autre.example.net/', title: 'Autre' },
    3: { id: 3, url: 'chrome://settings', title: 'Réglages' },
  };
  const failTabs = new Set();
  const stored = {};
  const messages = [];
  const chrome = {
    debugger: {
      onEvent: mk(),
      onDetach: mk(),
      attach: async (t) => {
        if (failTabs.has(t.tabId)) throw new Error('Another debugger is already attached to the tab with id: ' + t.tabId);
        calls.push(['attach', t.tabId]);
      },
      detach: async (t) => void calls.push(['detach', t.tabId]),
      sendCommand: async (t, m, p) => {
        calls.push([m, t.tabId, t.sessionId || null]);
        if (m === 'Network.getResponseBody') return bodyStore[p.requestId];
        return {};
      },
    },
    tabs: { get: async (id) => tabs[id], query: async () => Object.values(tabs), onCreated: mk(), onUpdated: mk(), onRemoved: mk() },
    storage: { local: { get: async (k) => ({ [k]: stored[k] }), set: async (o) => void Object.assign(stored, o) } },
    action: { setBadgeText: async ({ text }) => void (chrome.badge = text), setBadgeBackgroundColor: async () => {} },
    runtime: { sendMessage: async (m) => void messages.push(m) },
  };
  const cap = new TrafficCapture({ chrome });
  cap.listen();
  await cap.init();
  const emit = (source, method, params) => chrome.debugger.onEvent.l.forEach((f) => f(source, method, params));

  check('départ : état inactif', cap.getState().status === 'idle');
  let threw = false;
  try { await cap.handleMessage({ type: 'traffic:start', mode: 'tab' }); } catch { threw = true; }
  check('mode onglet sans onglet : refusé', threw);

  let st = await cap.handleMessage({ type: 'traffic:start', mode: 'tab', tabId: 1 });
  check('démarrage : actif, une session, onglet 1 attaché', st.status === 'active' && st.session && st.attached.join() === '1' && chrome.badge === 'REC');
  check('Network.enable puis auto-attach envoyés', calls.some((c) => c[0] === 'Network.enable' && c[1] === 1) && calls.some((c) => c[0] === 'Target.setAutoAttach' && c[1] === 1));

  emit({ tabId: 1 }, 'Network.requestWillBeSent', { requestId: 'q1', timestamp: 1, wallTime: 1_700_000_100, type: 'Fetch', request: { url: 'https://api.autre.com/data', method: 'GET', headers: {} } });
  emit({ tabId: 1 }, 'Network.responseReceived', { requestId: 'q1', timestamp: 1.1, response: { status: 200, mimeType: 'application/json', headers: {} } });
  emit({ tabId: 1 }, 'Network.loadingFinished', { requestId: 'q1', timestamp: 1.2, encodedDataLength: 11 });
  emit({ tabId: 2 }, 'Network.requestWillBeSent', { requestId: 'zz', timestamp: 1, request: { url: 'https://ignored.example.com/', method: 'GET', headers: {} } });
  emit({ tabId: 1, sessionId: 'child-1' }, 'Network.requestWillBeSent', { requestId: 'c1', timestamp: 2, wallTime: 1_700_000_101, type: 'Fetch', request: { url: 'https://iframe.example.com/x', method: 'GET', headers: {} } });
  emit({ tabId: 1, sessionId: 'child-1' }, 'Network.responseReceived', { requestId: 'c1', timestamp: 2.1, response: { status: 200, mimeType: 'application/json', headers: {} } });
  emit({ tabId: 1, sessionId: 'child-1' }, 'Network.loadingFinished', { requestId: 'c1', timestamp: 2.2, encodedDataLength: 11 });
  bodyStore['c1'] = { body: '{"iframe":1}', base64Encoded: false };
  emit({ tabId: 1 }, 'Target.attachedToTarget', { sessionId: 'child-2', targetInfo: { type: 'iframe' } });
  await sleep(30);
  check('iframe/worker : réseau activé sur la session enfant', calls.some((c) => c[0] === 'Network.enable' && c[1] === 1 && c[2] === 'child-2'));
  check('session enfant : le corps est lu avec le sessionId', calls.some((c) => c[0] === 'Network.getResponseBody' && c[2] === 'child-1'));

  st = await cap.handleMessage({ type: 'traffic:stop' });
  const recs = await db.getAllByIndex('requests', 'bySession', st.session.id);
  check('arrêt : session terminée, onglet détaché, badge vide', st.status === 'idle' && st.session.status === 'stopped' && st.attached.length === 0 && chrome.badge === '' && calls.some((c) => c[0] === 'detach' && c[1] === 1));
  check('seules les requêtes de l\'onglet 1 sont conservées (2 attendues)', recs.length === 2 && !recs.some((r) => r.domain === 'ignored.example.com'), recs.map((r) => r.url).join());
  check('le contexte de page (topUrl) est mémorisé', recs.every((r) => r.topUrl === 'https://site.example.com/'));
  check('le panneau est prévenu des changements', messages.some((m) => m.type === 'traffic:changed'));
  check('état persisté pour le redémarrage du service worker', stored.trafficState && stored.trafficState.status === 'idle');

  // Mode « tous les onglets » : onglet interne ignoré, conflit DevTools signalé
  failTabs.add(2);
  st = await cap.handleMessage({ type: 'traffic:start', mode: 'all' });
  check('tous les onglets : l\'onglet chrome:// est ignoré', st.attached.join() === '1');
  check('conflit avec DevTools : avertissement lisible', st.warnings.some((w) => /Onglet 2/.test(w) && /débogueur/.test(w)), st.warnings.join(' | '));
  chrome.tabs.onCreated.l.forEach((f) => f({ id: 4, url: 'https://nouveau.example.com/' }));
  await sleep(10);
  check('nouvel onglet attaché automatiquement', cap.getState().attached.includes(4));

  chrome.debugger.onDetach.l.forEach((f) => f({ tabId: 4 }, 'canceled_by_user'));
  chrome.debugger.onDetach.l.forEach((f) => f({ tabId: 1 }, 'canceled_by_user'));
  await sleep(30);
  check('bannière fermée dans Chrome : capture en pause + avertissement', cap.getState().status === 'paused' && cap.getState().warnings.some((w) => /bannière/.test(w)));
  st = await cap.handleMessage({ type: 'traffic:resume' });
  check('reprise : ré-attache les onglets', st.status === 'active' && st.attached.includes(1));

  st = await cap.handleMessage({ type: 'traffic:clear' });
  check('effacer : base vide, capture toujours active avec nouvelle session', (await db.count('requests')) === 0 && st.status === 'active');
  await cap.handleMessage({ type: 'traffic:stop' });

  // Redémarrage du service worker en pleine capture
  stored.trafficState = { status: 'active', session: { id: 'sX', startedAt: 1, mode: 'tab', tabId: 1, status: 'active' }, config: { mode: 'tab' }, targetTabId: 1 };
  const cap2 = new TrafficCapture({ chrome });
  cap2.listen();
  await cap2.init();
  check('redémarrage du service worker : capture reprise sur l\'onglet suivi', cap2.getState().status === 'active' && cap2.getState().attached.join() === '1');
  await cap2.stop();

  // Rétention des sessions
  await db.clearAll();
  const cap3 = new TrafficCapture({ chrome });
  cap3.listen();
  cap3.config.keepSessions = 2;
  for (let i = 0; i < 4; i++) { await cap3.start({ mode: 'tab', tabId: 1 }); await sleep(3); await cap3.stop(); }
  check('rétention : seules les 2 dernières sessions sont gardées', (await db.getAll('sessions')).length === 2);
}

// ---------- Analyse ----------
section('analyse');
{
  const rec = (o) => ({ id: Math.random().toString(36), startedAt: 1, method: 'GET', resourceType: 'Fetch', status: 200, requestHeaders: {}, responseHeaders: {}, topUrl: 'https://www.exemple.fr/page', ...o, domain: new URL(o.url).hostname });
  const recs = [
    rec({ url: 'https://api.exemple.fr/v1/users/42/orders', durationMs: 100, encodedLength: 1000, mimeType: 'application/json' }),
    rec({ url: 'https://api.exemple.fr/v1/users/57/orders', durationMs: 300, encodedLength: 3000, mimeType: 'application/json' }),
    rec({ url: 'https://api.exemple.fr/v1/users/9f1c2a3b-0000-4000-8000-123456789abc', status: 404, mimeType: 'application/json' }),
    rec({ url: 'https://www.google-analytics.com/collect?v=1', resourceType: 'Image', mimeType: 'image/gif', encodedLength: 35 }),
    rec({ url: 'https://static.exemple.fr/app.js', resourceType: 'Script', mimeType: 'application/javascript' }),
    rec({ url: 'https://api.exemple.fr/v1/users/42/orders', method: 'POST', status: 500, hasRequestBody: true, mimeType: 'application/json' }),
  ];
  check('domaine enregistrable', registrableDomain('cdn.exemple.co.uk') === 'exemple.co.uk' && registrableDomain('a.b.exemple.fr') === 'exemple.fr' && registrableDomain('127.0.0.1') === '127.0.0.1');
  check('tiers : analytics oui, sous-domaines du site non', isThirdParty(recs[3]) && !isThirdParty(recs[0]) && !isThirdParty(recs[4]));
  check('chemins normalisés', normalizePath('/v1/users/42/orders') === '/v1/users/{id}/orders' && normalizePath('/x/9f1c2a3b-0000-4000-8000-123456789abc') === '/x/{uuid}' && normalizePath('/u/abcdef0123456789abcdef') === '/u/{hash}');
  const eps = endpointStats(recs);
  const orders = eps.find((e) => e.key === 'GET api.exemple.fr/v1/users/{id}/orders');
  check('endpoints : 42 et 57 regroupés', orders && orders.count === 2 && orders.avgMs === 200 && orders.bytes === 4000);
  check('endpoints : POST séparé, images et scripts exclus', eps.some((e) => e.method === 'POST') && !eps.some((e) => /collect|app\.js/.test(e.key)));
  const doms = domainStats(recs);
  check('domaines : tri par nombre, tiers repéré', doms[0].domain === 'api.exemple.fr' && doms[0].count === 4 && doms.find((d) => d.domain === 'www.google-analytics.com').third);
  const s = summary(recs);
  check('résumé : erreurs (404 + 500) et tiers', s.errors === 2 && s.third === 1 && s.count === 6);
  check('filtre : erreurs 5xx', applyFilters(recs, { status: '5xx' }).length === 1);
  check('filtre : tiers + texte', applyFilters(recs, { party: 'third', text: 'collect' }).length === 1);
  check('filtre : endpoint', applyFilters(recs, { endpoint: 'GET api.exemple.fr/v1/users/{id}/orders' }).length === 2);
  check('filtre : type Image', applyFilters(recs, { type: 'img' }).length === 1);

  // HAR
  const full = { ...recs[0], id: 'h1', startedAt: 1_700_000_000_000, status: 200, statusText: 'OK', protocol: 'h2', remoteIP: '1.2.3.4', durationMs: 250, timing: { dns: 5, connect: 20, ssl: 15, send: 1, wait: 120, ttfb: 120 }, requestHeaders: { Authorization: 'Bearer SECRET', Cookie: 'sid=abc; theme=dark', Accept: 'application/json', ':authority': 'x' }, responseHeaders: { 'set-cookie': 'a=1; Path=/\nb=2', 'content-type': 'application/json' }, initiator: { url: 'https://www.exemple.fr/app.js' } };
  const bodies = new Map([['h1', { response: { text: '{"a":1}', mimeType: 'application/json' } }]]);
  const har = buildHar([full], bodies);
  const e = har.log.entries[0];
  check('HAR : structure 1.2', har.log.version === '1.2' && e.request.method === 'GET' && e.request.httpVersion === 'HTTP/2.0' && e.response.content.text === '{"a":1}');
  check('HAR : secrets masqués par défaut', e.request.headers.find((h) => h.name === 'Authorization').value === MASK && e.request.cookies.length === 0 && !JSON.stringify(har).includes('SECRET'));
  check('HAR : pseudo-en-têtes HTTP/2 retirés', !e.request.headers.some((h) => h.name.startsWith(':')));
  const raw = buildHar([full], bodies, { redact: false }).log.entries[0];
  check('HAR : sans masquage, cookies détaillés', raw.request.cookies.length === 2 && raw.response.cookies.length === 2 && raw.request.headers.find((h) => h.name === 'Authorization').value === 'Bearer SECRET');
  check('HAR : timings cohérents', e.timings.dns === 5 && e.timings.wait === 120 && e.timings.receive === 250 - (5 + 20 + 1 + 120) && e.time === 250);
  check('HAR : paramètres de requête', buildHar([{ ...full, url: 'https://x.io/a?b=1&c=2' }]).log.entries[0].request.queryString.length === 2);
  const js = buildJson([full], bodies);
  check('JSON : corps inclus, champs internes retirés', js[0].responseBody === '{"a":1}' && js[0].requestHeaders.Authorization === MASK && !('ts0' in js[0]));

  // Extraits de code
  const post = { ...full, method: 'POST', url: "https://x.io/it's", requestHeaders: { 'Content-Type': 'application/json', Host: 'x.io', 'Content-Length': '5' } };
  const curl = toCurl(post, '{"a":"it\'s"}');
  check('cURL : méthode, en-tête, corps échappé, sans Host/Content-Length', curl.includes('-X POST') && curl.includes("-H 'Content-Type: application/json'") && curl.includes("--data-raw '{\"a\":\"it'\\''s\"}'") && !/Host|Content-Length/i.test(curl) && curl.includes("'https://x.io/it'\\''s'"), curl);
  check('fetch : JSON valide dans les options', /fetch\("https:\/\/x\.io\/it's", \{/.test(toFetch(post, 'b')) && toFetch(post, 'b').includes('"body": "b"'));
  check('Python : requests.request avec data', toPython(post, 'b').includes('requests.request(') && toPython(post, 'b').includes('data="b"'));
}

console.log(`\n${passed} vérifications réussies, ${failed} échec(s)`);
process.exit(failed ? 1 : 0);
