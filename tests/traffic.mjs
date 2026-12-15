// Tests of the Traffic module: database, CDP event processor, capture manager,
// analysis, HAR export and code snippets. No browser: fake IndexedDB and fake chrome.debugger.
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
    console.log('  FAIL  ' + name + (extra ? '  ->  ' + extra : ''));
  }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const section = (t) => console.log(t);

// ---------- Database ----------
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
  check('reading by session', (await db.getAllByIndex('requests', 'bySession', 'A')).length === 3);
  const removed = await db.trimSession('A', 2);
  const left = (await db.getAllByIndex('requests', 'bySession', 'A')).map((r) => r.id);
  check('purge: the oldest is deleted', removed === 1 && left.join() === 'r002,r003', left.join());
  check('purge: attached bodies and frames deleted', (await db.count('bodies')) === 0 && (await db.count('frames')) === 0);
  await db.deleteSession('A');
  check('session deletion', (await db.getAllByIndex('requests', 'bySession', 'A')).length === 0 && (await db.count('requests')) === 1);
  await db.clearAll();
  check('clear everything', (await db.count('requests')) === 0);
}

// ---------- Event processor ----------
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

  // 1. GET JSON with full headers (ExtraInfo arriving BEFORE the request)
  p.handle(ctx, 'Network.requestWillBeSentExtraInfo', { requestId: '1', headers: { Cookie: 'sid=abc' } });
  p.handle(ctx, 'Network.requestWillBeSent', { requestId: '1', timestamp: 100, wallTime: wall, type: 'Fetch', documentURL: 'https://app.example.com/home', initiator: { type: 'script', stack: { callFrames: [{ url: 'https://app.example.com/app.js' }] } }, request: { url: 'https://api.example.com/v1/items?page=2', method: 'GET', headers: { Accept: 'application/json' } } });
  p.handle(ctx, 'Network.responseReceived', { requestId: '1', timestamp: 100.2, type: 'Fetch', response: { status: 200, statusText: 'OK', mimeType: 'application/json', protocol: 'h2', headers: { 'content-type': 'application/json' }, timing: { dnsStart: 0, dnsEnd: 5, connectStart: 5, connectEnd: 25, sslStart: 10, sslEnd: 25, sendStart: 26, sendEnd: 27, receiveHeadersEnd: 120 } } });
  p.handle(ctx, 'Network.responseReceivedExtraInfo', { requestId: '1', headers: { 'set-cookie': 'a=1\nb=2' } });
  p.handle(ctx, 'Network.dataReceived', { requestId: '1', dataLength: 30 });
  p.handle(ctx, 'Network.loadingFinished', { requestId: '1', timestamp: 100.25, encodedDataLength: 28 });

  // 2. POST with a large body fetched separately (hasPostData without postData)
  p.handle(ctx, 'Network.requestWillBeSent', { requestId: '2', timestamp: 101, wallTime: wall + 1, type: 'XHR', request: { url: 'https://api.example.com/v1/items', method: 'POST', headers: { 'Content-Type': 'application/json' }, hasPostData: true } });
  p.handle(ctx, 'Network.responseReceived', { requestId: '2', timestamp: 101.1, response: { status: 201, mimeType: 'application/json', headers: {} } });
  p.handle(ctx, 'Network.loadingFinished', { requestId: '2', timestamp: 101.2, encodedDataLength: 5 });

  // 3. Redirect 301 -> 200
  p.handle(ctx, 'Network.requestWillBeSent', { requestId: '3', timestamp: 102, wallTime: wall + 2, type: 'Document', request: { url: 'http://app.example.com/', method: 'GET', headers: {} } });
  p.handle(ctx, 'Network.requestWillBeSent', { requestId: '3', timestamp: 102.1, wallTime: wall + 2.1, type: 'Document', redirectResponse: { status: 301, statusText: 'Moved', headers: { location: 'https://app.example.com/' }, mimeType: 'text/html' }, request: { url: 'https://app.example.com/', method: 'GET', headers: {} } });
  p.handle(ctx, 'Network.responseReceived', { requestId: '3', timestamp: 102.3, type: 'Document', response: { status: 200, mimeType: 'text/html', headers: {} } });
  p.handle(ctx, 'Network.loadingFinished', { requestId: '3', timestamp: 102.4, encodedDataLength: 10 });

  // 4. Body larger than the limit -> truncated
  p.handle(ctx, 'Network.requestWillBeSent', { requestId: '4', timestamp: 103, wallTime: wall + 3, type: 'Script', request: { url: 'https://cdn.tracker.net/t.js', method: 'GET', headers: {} } });
  p.handle(ctx, 'Network.responseReceived', { requestId: '4', timestamp: 103.1, response: { status: 200, mimeType: 'application/javascript', headers: {} } });
  p.handle(ctx, 'Network.loadingFinished', { requestId: '4', timestamp: 103.2, encodedDataLength: 5000 });

  // 5. Image: body not saved; 6. network failure; 7. JSON 404 whose body is unavailable
  p.handle(ctx, 'Network.requestWillBeSent', { requestId: '5', timestamp: 104, wallTime: wall + 4, type: 'Image', request: { url: 'https://app.example.com/logo.png', method: 'GET', headers: {} } });
  p.handle(ctx, 'Network.responseReceived', { requestId: '5', timestamp: 104.1, response: { status: 200, mimeType: 'image/png', headers: {} } });
  p.handle(ctx, 'Network.loadingFinished', { requestId: '5', timestamp: 104.2, encodedDataLength: 900 });
  p.handle(ctx, 'Network.requestWillBeSent', { requestId: '6', timestamp: 105, wallTime: wall + 5, type: 'Fetch', request: { url: 'https://down.example.org/x', method: 'GET', headers: {} } });
  p.handle(ctx, 'Network.loadingFailed', { requestId: '6', timestamp: 105.5, errorText: 'net::ERR_CONNECTION_REFUSED' });
  p.handle(ctx, 'Network.requestWillBeSent', { requestId: '7', timestamp: 106, wallTime: wall + 6, type: 'Fetch', request: { url: 'https://api.example.com/v1/missing/123', method: 'GET', headers: {} } });
  p.handle(ctx, 'Network.responseReceived', { requestId: '7', timestamp: 106.1, response: { status: 404, mimeType: 'application/json', headers: {} } });
  p.handle(ctx, 'Network.loadingFinished', { requestId: '7', timestamp: 106.2, encodedDataLength: 20 });

  // 8. data: ignored; 9. WebSocket with frames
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

  check('data: ignored, 9 records expected (including the redirect)', recs.length === 9 && !recs.some((r) => r.url.startsWith('data:')), String(recs.length));
  const r1 = by('https://api.example.com/v1/items?page=2')[0];
  check('GET: status, type, domain, initiator', r1.status === 200 && r1.resourceType === 'Fetch' && r1.domain === 'api.example.com' && r1.initiator.url === 'https://app.example.com/app.js');
  check('GET: cookie received through ExtraInfo before the request', r1.requestHeaders.Cookie === 'sid=abc' && r1.requestHeaders.Accept === 'application/json');
  check('GET: Set-Cookie received through ExtraInfo', r1.responseHeaders['set-cookie'] === 'a=1\nb=2');
  check('GET: duration and TTFB', r1.durationMs === 250 && r1.timing.ttfb === 120 && r1.timing.dns === 5, JSON.stringify(r1.timing));
  check('GET: encoded and decoded size', r1.encodedLength === 28 && r1.decodedLength === 30);
  const b1 = await get(r1.id + ':res');
  check('GET: JSON body saved', r1.bodyState === 'stored' && b1.text.includes('"items"'));
  const r2 = by('https://api.example.com/v1/items')[0];
  const b2 = await get(r2.id + ':req');
  check('POST: request body fetched through getRequestPostData', r2.hasRequestBody && b2 && b2.text === '{"big":true}');
  const redirects = recs.filter((r) => r.cdpRequestId === '3').sort((a, b) => a.startedAt - b.startedAt);
  check('redirect: two chained records', redirects.length === 2 && redirects[0].status === 301 && redirects[0].redirectTo === 'https://app.example.com/' && redirects[1].redirectFrom === redirects[0].id && redirects[1].status === 200);
  const r4 = by('https://cdn.tracker.net/t.js')[0];
  check('body truncated at the limit', r4.bodyState === 'truncated' && (await get(r4.id + ':res')).text.length === 1000);
  check('image: body not saved', by('https://app.example.com/logo.png')[0].bodyState === 'skipped' && !(await get(by('https://app.example.com/logo.png')[0].id + ':res')));
  const r6 = by('https://down.example.org/x')[0];
  check('network failure', r6.failureText === 'net::ERR_CONNECTION_REFUSED' && r6.status === null);
  check('body unavailable: "failed" state without crashing', by('https://api.example.com/v1/missing/123')[0].bodyState === 'failed');
  const ws = by('wss://live.example.com/socket')[0];
  const frames = await db.getAllByIndex('frames', 'byRequest', ws.id);
  check('WebSocket: 101 handshake and 3 frames', ws.status === 101 && ws.wsFrames === 3 && frames.length === 3);
  check('WebSocket: binary frame summarized', frames.some((f) => f.opcode === 2 && /binaire/.test(f.payload)));
  check('memory: no "live" request left once finished', [...p.live.values()].every((r) => r.resourceType === 'WebSocket'), String(p.live.size));
  check('commands sent on the right session', commands.every(([d]) => d.tabId === 7));

  // Requests still open are marked incomplete on stop
  p.handle(ctx, 'Network.requestWillBeSent', { requestId: '20', timestamp: 200, wallTime: wall + 20, type: 'Fetch', request: { url: 'https://slow.example.com/', method: 'GET', headers: {} } });
  p.finalize();
  await store.flush();
  const slow = (await db.getAllByIndex('requests', 'bySession', 'S1')).find((r) => r.url === 'https://slow.example.com/');
  check('open request: marked incomplete on stop', slow && slow.incomplete === true);
}

// ---------- Capture manager ----------
section('gestionnaire de capture');
{
  await db.clearAll();
  const mk = () => ({ addListener(f) { this.l.push(f); }, l: [] });
  const calls = [];
  const bodyStore = { 'q1': { body: '{"ok":true}', base64Encoded: false } };
  const tabs = {
    1: { id: 1, url: 'https://site.example.com/', title: 'Site' },
    2: { id: 2, url: 'https://autre.example.net/', title: 'Other' },
    3: { id: 3, url: 'chrome://settings', title: 'Settings' },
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

  check('start: inactive state', cap.getState().status === 'idle');
  let threw = false;
  try { await cap.handleMessage({ type: 'traffic:start', mode: 'tab' }); } catch { threw = true; }
  check('tab mode without a tab: refused', threw);

  let st = await cap.handleMessage({ type: 'traffic:start', mode: 'tab', tabId: 1 });
  check('startup: active, one session, tab 1 attached', st.status === 'active' && st.session && st.attached.join() === '1' && chrome.badge === 'REC');
  check('Network.enable then auto-attach sent', calls.some((c) => c[0] === 'Network.enable' && c[1] === 1) && calls.some((c) => c[0] === 'Target.setAutoAttach' && c[1] === 1));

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
  check('iframe/worker: network enabled on the child session', calls.some((c) => c[0] === 'Network.enable' && c[1] === 1 && c[2] === 'child-2'));
  check('child session: the body is read with the sessionId', calls.some((c) => c[0] === 'Network.getResponseBody' && c[2] === 'child-1'));

  st = await cap.handleMessage({ type: 'traffic:stop' });
  const recs = await db.getAllByIndex('requests', 'bySession', st.session.id);
  check('stop: session finished, tab detached, empty badge', st.status === 'idle' && st.session.status === 'stopped' && st.attached.length === 0 && chrome.badge === '' && calls.some((c) => c[0] === 'detach' && c[1] === 1));
  check('only tab 1\'s requests are kept (2 expected)', recs.length === 2 && !recs.some((r) => r.domain === 'ignored.example.com'), recs.map((r) => r.url).join());
  check('the page context (topUrl) is remembered', recs.every((r) => r.topUrl === 'https://site.example.com/'));
  check('the panel is notified of changes', messages.some((m) => m.type === 'traffic:changed'));
  check('state persisted for the service worker restart', stored.trafficState && stored.trafficState.status === 'idle');

  // "All tabs" mode: internal tab ignored, DevTools conflict reported
  failTabs.add(2);
  st = await cap.handleMessage({ type: 'traffic:start', mode: 'all' });
  check('all tabs: the chrome:// tab is ignored', st.attached.join() === '1');
  check('conflict with DevTools: readable warning', st.warnings.some((w) => /Tab 2/.test(w) && /debugger/.test(w)), st.warnings.join(' | '));
  chrome.tabs.onCreated.l.forEach((f) => f({ id: 4, url: 'https://nouveau.example.com/' }));
  await sleep(10);
  check('new tab attached automatically', cap.getState().attached.includes(4));

  chrome.debugger.onDetach.l.forEach((f) => f({ tabId: 4 }, 'canceled_by_user'));
  chrome.debugger.onDetach.l.forEach((f) => f({ tabId: 1 }, 'canceled_by_user'));
  await sleep(30);
  check('banner closed in Chrome: capture paused + warning', cap.getState().status === 'paused' && cap.getState().warnings.some((w) => /banner/.test(w)));
  st = await cap.handleMessage({ type: 'traffic:resume' });
  check('resume: attaches the tabs again', st.status === 'active' && st.attached.includes(1));

  st = await cap.handleMessage({ type: 'traffic:clear' });
  check('clear: empty database, capture still active with a new session', (await db.count('requests')) === 0 && st.status === 'active');
  await cap.handleMessage({ type: 'traffic:stop' });

  // Service worker restart in the middle of a capture
  stored.trafficState = { status: 'active', session: { id: 'sX', startedAt: 1, mode: 'tab', tabId: 1, status: 'active' }, config: { mode: 'tab' }, targetTabId: 1 };
  const cap2 = new TrafficCapture({ chrome });
  cap2.listen();
  await cap2.init();
  check('service worker restart: capture resumed on the followed tab', cap2.getState().status === 'active' && cap2.getState().attached.join() === '1');
  await cap2.stop();

  // Session retention
  await db.clearAll();
  const cap3 = new TrafficCapture({ chrome });
  cap3.listen();
  cap3.config.keepSessions = 2;
  for (let i = 0; i < 4; i++) { await cap3.start({ mode: 'tab', tabId: 1 }); await sleep(3); await cap3.stop(); }
  check('retention: only the last 2 sessions are kept', (await db.getAll('sessions')).length === 2);
}

// ---------- Analysis ----------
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
  check('registrable domain', registrableDomain('cdn.exemple.co.uk') === 'exemple.co.uk' && registrableDomain('a.b.exemple.fr') === 'exemple.fr' && registrableDomain('127.0.0.1') === '127.0.0.1');
  check('third parties: analytics yes, the site\'s subdomains no', isThirdParty(recs[3]) && !isThirdParty(recs[0]) && !isThirdParty(recs[4]));
  check('normalized paths', normalizePath('/v1/users/42/orders') === '/v1/users/{id}/orders' && normalizePath('/x/9f1c2a3b-0000-4000-8000-123456789abc') === '/x/{uuid}' && normalizePath('/u/abcdef0123456789abcdef') === '/u/{hash}');
  const eps = endpointStats(recs);
  const orders = eps.find((e) => e.key === 'GET api.exemple.fr/v1/users/{id}/orders');
  check('endpoints: 42 and 57 grouped', orders && orders.count === 2 && orders.avgMs === 200 && orders.bytes === 4000);
  check('endpoints: separate POST, images and scripts excluded', eps.some((e) => e.method === 'POST') && !eps.some((e) => /collect|app\.js/.test(e.key)));
  const doms = domainStats(recs);
  check('domains: sorted by count, third party spotted', doms[0].domain === 'api.exemple.fr' && doms[0].count === 4 && doms.find((d) => d.domain === 'www.google-analytics.com').third);
  const s = summary(recs);
  check('summary: errors (404 + 500) and third parties', s.errors === 2 && s.third === 1 && s.count === 6);
  check('filter: 5xx errors', applyFilters(recs, { status: '5xx' }).length === 1);
  check('filter: third party + text', applyFilters(recs, { party: 'third', text: 'collect' }).length === 1);
  check('filter: endpoint', applyFilters(recs, { endpoint: 'GET api.exemple.fr/v1/users/{id}/orders' }).length === 2);
  check('filter: Image type', applyFilters(recs, { type: 'img' }).length === 1);

  // HAR
  const full = { ...recs[0], id: 'h1', startedAt: 1_700_000_000_000, status: 200, statusText: 'OK', protocol: 'h2', remoteIP: '1.2.3.4', durationMs: 250, timing: { dns: 5, connect: 20, ssl: 15, send: 1, wait: 120, ttfb: 120 }, requestHeaders: { Authorization: 'Bearer SECRET', Cookie: 'sid=abc; theme=dark', Accept: 'application/json', ':authority': 'x' }, responseHeaders: { 'set-cookie': 'a=1; Path=/\nb=2', 'content-type': 'application/json' }, initiator: { url: 'https://www.exemple.fr/app.js' } };
  const bodies = new Map([['h1', { response: { text: '{"a":1}', mimeType: 'application/json' } }]]);
  const har = buildHar([full], bodies);
  const e = har.log.entries[0];
  check('HAR: 1.2 structure', har.log.version === '1.2' && e.request.method === 'GET' && e.request.httpVersion === 'HTTP/2.0' && e.response.content.text === '{"a":1}');
  check('HAR: secrets masked by default', e.request.headers.find((h) => h.name === 'Authorization').value === MASK && e.request.cookies.length === 0 && !JSON.stringify(har).includes('SECRET'));
  check('HAR: HTTP/2 pseudo-headers removed', !e.request.headers.some((h) => h.name.startsWith(':')));
  const raw = buildHar([full], bodies, { redact: false }).log.entries[0];
  check('HAR: without masking, detailed cookies', raw.request.cookies.length === 2 && raw.response.cookies.length === 2 && raw.request.headers.find((h) => h.name === 'Authorization').value === 'Bearer SECRET');
  check('HAR: consistent timings', e.timings.dns === 5 && e.timings.wait === 120 && e.timings.receive === 250 - (5 + 20 + 1 + 120) && e.time === 250);
  check('HAR: query parameters', buildHar([{ ...full, url: 'https://x.io/a?b=1&c=2' }]).log.entries[0].request.queryString.length === 2);
  const js = buildJson([full], bodies);
  check('JSON: bodies included, internal fields removed', js[0].responseBody === '{"a":1}' && js[0].requestHeaders.Authorization === MASK && !('ts0' in js[0]));

  // Code snippets
  const post = { ...full, method: 'POST', url: "https://x.io/it's", requestHeaders: { 'Content-Type': 'application/json', Host: 'x.io', 'Content-Length': '5' } };
  const curl = toCurl(post, '{"a":"it\'s"}');
  check('cURL: method, header, escaped body, no Host/Content-Length', curl.includes('-X POST') && curl.includes("-H 'Content-Type: application/json'") && curl.includes("--data-raw '{\"a\":\"it'\\''s\"}'") && !/Host|Content-Length/i.test(curl) && curl.includes("'https://x.io/it'\\''s'"), curl);
  check('fetch: valid JSON in the options', /fetch\("https:\/\/x\.io\/it's", \{/.test(toFetch(post, 'b')) && toFetch(post, 'b').includes('"body": "b"'));
  check('Python: requests.request with data', toPython(post, 'b').includes('requests.request(') && toPython(post, 'b').includes('data="b"'));
}

console.log(`\n${passed} checks passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
