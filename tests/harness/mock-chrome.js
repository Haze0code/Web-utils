// Simule les API chrome.* utilisées par le panneau et le service worker, autour de l'iframe cible de la page parente.
// Le faux débogueur rejoue un scénario de trafic réaliste quand le réseau est activé sur l'onglet.
(function () {
  const frame = () => window.parent.document.getElementById('target');
  const updated = new Set();
  const fire = (info) => updated.forEach((f) => f(1, info, { id: 1, active: true }));
  frame().addEventListener('load', () => fire({ status: 'complete' }));

  const tabNow = () => {
    const w = frame().contentWindow;
    return { id: 1, active: true, incognito: false, url: w.location.href, title: w.document.title };
  };

  // ---------- Messagerie interne (runtime) ----------
  const msgListeners = new Set();
  const runtime = {
    id: 'mock-extension',
    onInstalled: { addListener() {} },
    onMessage: { addListener: (f) => msgListeners.add(f), removeListener: (f) => msgListeners.delete(f) },
    sendMessage: (msg) =>
      new Promise((resolve) => {
        let answered = false;
        for (const l of [...msgListeners]) {
          const keep = l(JSON.parse(JSON.stringify(msg)), { id: 'mock-extension' }, (r) => {
            if (!answered) {
              answered = true;
              resolve(r);
            }
          });
          if (keep === true) continue;
        }
        setTimeout(() => !answered && resolve(undefined), 3000);
      }),
  };

  // ---------- Débogueur simulé ----------
  const dbgEvent = new Set();
  const attached = new Set();
  const BODIES = {};
  let rid = 0;
  const emit = (method, params) => dbgEvent.forEach((f) => f({ tabId: 1 }, method, params));
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const origin = () => frame().contentWindow.location.origin;

  async function http(o) {
    const id = 'sim' + ++rid;
    const t0 = performance.now() / 1000;
    const wall = Date.now() / 1000;
    if (o.body != null) BODIES[id] = { body: o.body, base64Encoded: false };
    emit('Network.requestWillBeSent', { requestId: id, timestamp: t0, wallTime: wall, type: o.type || 'Fetch', documentURL: frame().contentWindow.location.href, initiator: { type: 'script', url: origin() + '/static/app.js' }, request: { url: o.url, method: o.method || 'GET', headers: { Accept: o.accept || '*/*', 'User-Agent': 'Mozilla/5.0', ...(o.reqHeaders || {}) }, hasPostData: !!o.postData, postData: o.postData } });
    if (o.cookie) emit('Network.requestWillBeSentExtraInfo', { requestId: id, headers: { Cookie: o.cookie } });
    await sleep(o.ms || 40);
    if (o.fail) return emit('Network.loadingFailed', { requestId: id, timestamp: t0 + 0.4, errorText: o.fail });
    if (o.redirect) {
      emit('Network.requestWillBeSent', { requestId: id, timestamp: t0 + 0.05, wallTime: wall + 0.05, type: o.type || 'Document', documentURL: o.url, redirectResponse: { status: 302, statusText: 'Found', mimeType: 'text/html', headers: { location: o.redirect } }, request: { url: o.redirect, method: 'GET', headers: {} } });
    }
    emit('Network.responseReceived', { requestId: id, timestamp: t0 + 0.12, type: o.type || 'Fetch', response: { status: o.status || 200, statusText: o.statusText || 'OK', mimeType: o.mime || 'application/json', protocol: 'h2', remoteIPAddress: '203.0.113.7', headers: { 'content-type': o.mime || 'application/json', ...(o.resHeaders || {}) }, timing: { dnsStart: 0, dnsEnd: 4, connectStart: 4, connectEnd: 22, sslStart: 8, sslEnd: 22, sendStart: 23, sendEnd: 24, receiveHeadersEnd: 90 + (o.ms || 0) } } });
    if (o.setCookie) emit('Network.responseReceivedExtraInfo', { requestId: id, headers: { 'set-cookie': o.setCookie } });
    const size = o.size || (o.body ? o.body.length : 0);
    emit('Network.dataReceived', { requestId: id, dataLength: size });
    emit('Network.loadingFinished', { requestId: id, timestamp: t0 + 0.2 + (o.ms || 0) / 1000, encodedDataLength: size });
  }

  async function simulate() {
    const o = origin();
    const quotes = (n) => JSON.stringify({ page: n, quotes: Array.from({ length: 3 }, (_, i) => ({ id: n * 10 + i, text: 'Citation ' + (n * 10 + i), author: 'Auteur ' + i })) });
    await Promise.all([
      http({ url: o + '/site/', type: 'Document', mime: 'text/html', body: '<!doctype html><title>Quotes</title><h1>Quotes to Scrape</h1>', cookie: 'session=abc123; theme=dark' }),
      http({ url: o + '/static/app.js', type: 'Script', mime: 'application/javascript', body: 'console.log("app");', size: 21 }),
      http({ url: o + '/static/style.css', type: 'Stylesheet', mime: 'text/css', body: 'body{margin:0}' }),
      http({ url: o + '/img/logo.png', type: 'Image', mime: 'image/png', size: 4800 }),
      http({ url: 'https://cdn.jsdelivr.net/npm/lib@1/dist/lib.min.js', type: 'Script', mime: 'application/javascript', body: '!function(){}();', size: 18000 }),
      http({ url: 'https://www.google-analytics.com/g/collect?v=2&tid=G-ABC123', type: 'Image', status: 204, statusText: 'No Content', mime: 'text/plain' }),
    ]);
    await sleep(120);
    for (const n of [1, 2, 3]) await http({ url: `${o}/api/quotes?page=${n}`, body: quotes(n), reqHeaders: { Authorization: 'Bearer eyJhbGciOi.demo.token' }, ms: 30 + n * 40 });
    await Promise.all([
      http({ url: o + '/api/users/42', body: '{"id":42,"name":"Ada"}' }),
      http({ url: o + '/api/users/57', body: '{"id":57,"name":"Linus"}' }),
      http({ url: o + '/api/login', method: 'POST', status: 401, statusText: 'Unauthorized', body: '{"error":"invalid credentials"}', postData: '{"email":"a@b.c","password":"hunter2"}', reqHeaders: { 'Content-Type': 'application/json' }, setCookie: 'csrf=xyz; Path=/; HttpOnly' }),
      http({ url: o + '/api/missing', status: 404, statusText: 'Not Found', body: '{"error":"not found"}' }),
      http({ url: o + '/go', type: 'Document', mime: 'text/html', redirect: o + '/final', body: '<h1>ok</h1>' }),
      http({ url: 'https://down.example.org/x', fail: 'net::ERR_CONNECTION_REFUSED' }),
    ]);
    // WebSocket
    const ws = 'ws' + ++rid;
    emit('Network.webSocketCreated', { requestId: ws, url: 'wss://localhost/live' });
    emit('Network.webSocketHandshakeResponseReceived', { requestId: ws, response: { status: 101, statusText: 'Switching Protocols', headers: { upgrade: 'websocket' } } });
    emit('Network.webSocketFrameSent', { requestId: ws, response: { opcode: 1, payloadData: '{"subscribe":"prices"}' } });
    for (let i = 0; i < 4; i++) {
      await sleep(60);
      emit('Network.webSocketFrameReceived', { requestId: ws, response: { opcode: 1, payloadData: JSON.stringify({ price: 100 + i }) } });
    }
  }
  window.__simulate = () => (attached.size ? simulate() : Promise.resolve('aucun onglet attaché'));

  // ---------- chrome.* ----------
  const store = {};
  window.chrome = {
    runtime,
    sidePanel: { setPanelBehavior: async () => {} },
    action: { setBadgeText: async ({ text }) => void (window.__badge = text), setBadgeBackgroundColor: async () => {} },
    storage: {
      local: {
        get: async (k) => (typeof k === 'string' ? { [k]: store[k] } : { ...store }),
        set: async (o) => void Object.assign(store, JSON.parse(JSON.stringify(o))),
        remove: async (k) => void delete store[k],
      },
    },
    debugger: {
      onEvent: { addListener: (f) => dbgEvent.add(f) },
      onDetach: { addListener() {} },
      attach: async (t) => void attached.add(t.tabId),
      detach: async (t) => void attached.delete(t.tabId),
      sendCommand: async (t, method, params) => {
        if (method === 'Network.enable') setTimeout(simulate, 400);
        if (method === 'Network.getResponseBody') {
          if (!BODIES[params.requestId]) throw new Error('No resource with given identifier found');
          return BODIES[params.requestId];
        }
        return {};
      },
    },
    tabs: {
      query: async () => [tabNow()],
      get: async () => tabNow(),
      update: async (_id, props) => {
        fire({ status: 'loading' });
        frame().src = props.url;
        return { id: 1 };
      },
      onUpdated: { addListener: (f) => updated.add(f), removeListener: (f) => updated.delete(f) },
      onActivated: { addListener() {}, removeListener() {} },
      onCreated: { addListener() {} },
      onRemoved: { addListener() {} },
    },
    scripting: {
      executeScript: async ({ files, func, args }) => {
        const w = frame().contentWindow;
        if (files) {
          for (const f of files) {
            const code = await (await fetch('/extension/' + f)).text();
            w.eval(code);
          }
          return [{ result: undefined }];
        }
        const fn = new w.Function('return (' + func.toString() + ')')();
        const result = await fn(...(args || []));
        return [{ result: result === undefined ? undefined : JSON.parse(JSON.stringify(result)) }];
      },
    },
  };
})();

// ---------- Réseau simulé pour le module Réseau (aucun service externe n'est contacté) ----------
(function () {
  const realFetch = window.fetch.bind(window);
  const j = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json' } });
  const A = (name, type, data, TTL = 300) => ({ name: name + '.', type, TTL, data });
  const zone = {
    'example.com|A': [A('example.com', 1, '93.184.216.34')],
    'example.com|AAAA': [A('example.com', 28, '2606:2800:21f:cb07:6820:80da:af6b:8b2c')],
    'example.com|MX': [A('example.com', 15, '10 mx1.mail.example.com.'), A('example.com', 15, '20 mx2.mail.example.com.')],
    'example.com|NS': [A('example.com', 2, 'a.iana-servers.net.'), A('example.com', 2, 'b.iana-servers.net.')],
    'example.com|TXT': [A('example.com', 16, '"v=spf1 include:_spf.example.net +all"'), A('example.com', 16, '"site-verification=abc123"')],
    'example.com|SOA': [A('example.com', 6, 'ns.icann.org. noc.dns.icann.org. 2024010101 7200 3600 1209600 3600')],
    'example.com|CAA': [A('example.com', 257, '\# 22 000569737375656c657473656e63727970742e6f7267')],
    '_dmarc.example.com|TXT': [A('_dmarc.example.com', 16, '"v=DMARC1; p=none"')],
    '34.216.184.93.origin.asn.cymru.com|TXT': [A('x', 16, '"15133 | 93.184.216.0/24 | US | ripencc | 2008-06-02"')],
    'AS15133.asn.cymru.com|TXT': [A('x', 16, '"15133 | US | arin | 2008-06-02 | EDGECAST, US"')],
    '34.216.184.93.in-addr.arpa|PTR': [A('x', 12, 'edge.example.net.')],
  };
  const subs = ['example.com', 'www.example.com', 'api.example.com', 'mail.example.com', 'staging.example.com', 'old.example.com'];
  const certs = [
    { id: 9001, issuer_name: "C=US, O=Let's Encrypt, CN=R11", common_name: 'example.com', name_value: subs.slice(0, 5).join('\n'), not_before: '2026-11-20T00:00:00', not_after: '2026-12-21T00:00:00' },
    { id: 9000, issuer_name: "C=US, O=Let's Encrypt, CN=R10", common_name: '*.example.com', name_value: '*.example.com\nold.example.com', not_before: '2025-01-01T00:00:00', not_after: '2025-04-01T00:00:00' },
  ];
  window.fetch = async (url, opts) => {
    let u;
    try { u = new URL(url); } catch { return realFetch(url, opts); }
    await new Promise((r) => setTimeout(r, 60));
    if (u.host === 'cloudflare-dns.com' || u.host === 'dns.google') {
      const name = u.searchParams.get('name');
      const type = u.searchParams.get('type');
      const key = name + '|' + type;
      if (!/example\.com$|cymru\.com$|arpa$/.test(name)) return j({ Status: 3 });
      if (/^(old|staging)\./.test(name)) return j({ Status: 3 });
      if (/^(www|api|mail)\.example\.com$/.test(name) && type === 'A') return j({ Status: 0, Answer: [A(name, 1, '93.184.216.34')] });
      return j({ Status: 0, AD: name === 'example.com', Answer: zone[key] });
    }
    if (u.host === 'recherche-entreprises.api.gouv.fr') {
      return j({ results: [{ siren: '552032534', nom_complet: 'EXEMPLE CONSEIL', nature_juridique: '5710', activite_principale: '70.22Z', date_creation: '2015-03-02', date_fermeture: null, etat_administratif: 'A', tranche_effectif_salarie: '12', categorie_entreprise: 'PME', nombre_etablissements: 2, nombre_etablissements_ouverts: 1, siege: { siret: '55203253400703', adresse: '12 RUE DE LA PAIX 75002 PARIS', etat_administratif: 'A' }, dirigeants: [{ nom: 'DUPONT', prenoms: 'JEAN', qualite: 'Président', type_dirigeant: 'personne physique' }], finances: { 2024: { ca: 4200000, resultat_net: 310000 } }, complements: { est_ess: false } }] });
    }
    if (u.host === 'crt.sh') return j(certs);
    if (u.host === 'rdap.org') {
      return j({ ldhName: 'EXAMPLE.COM', status: ['client delete prohibited'], secureDNS: { delegationSigned: true }, events: [{ eventAction: 'registration', eventDate: '1995-08-14T04:00:00Z' }, { eventAction: 'expiration', eventDate: '2027-01-02T04:00:00Z' }, { eventAction: 'last changed', eventDate: '2024-08-14T07:01:34Z' }], entities: [{ roles: ['registrar'], vcardArray: ['vcard', [['fn', {}, 'text', 'Registrar de démonstration']]] }], nameservers: [{ ldhName: 'A.IANA-SERVERS.NET' }] });
    }
    return realFetch(url, opts);
  };
})();

// ---------- API ajoutées pour les nouveaux modules (cookies, téléchargements, alarmes, captures…) ----------
(function () {
  const c = window.chrome;
  const frame = () => window.parent.document.getElementById('target');
  // Événements de stockage
  const storageListeners = new Set();
  const rawSet = c.storage.local.set;
  const rawGet = c.storage.local.get;
  c.storage.local.get = async (k) => (k == null ? rawGet() : rawGet(k));
  c.storage.local.set = async (o) => {
    const before = await rawGet();
    await rawSet(o);
    const changes = Object.fromEntries(Object.keys(o).map((k) => [k, { oldValue: before[k], newValue: JSON.parse(JSON.stringify(o[k])) }]));
    storageListeners.forEach((f) => f(changes, 'local'));
  };
  c.storage.local.clear = async () => { const all = await rawGet(); for (const k of Object.keys(all)) await c.storage.local.remove(k); };
  c.storage.onChanged = { addListener: (f) => storageListeners.add(f), removeListener: (f) => storageListeners.delete(f) };
  c.runtime.getURL = (p) => '/extension/' + p;
  c.runtime.getContexts = async () => (window.__offscreen ? [{ contextType: 'OFFSCREEN_DOCUMENT' }] : []);
  c.offscreen = { createDocument: async () => { await import('/extension/src/offscreen/offscreen.js'); window.__offscreen = true; } };
  c.alarms = { create: async (n, o) => void ((window.__alarms ||= {})[n] = o), clear: async (n) => delete (window.__alarms || {})[n], onAlarm: { addListener() {} } };
  c.notifications = { create: (id, o, cb) => { (window.__notifs ||= []).push(o); cb && cb(id); }, clear() {}, onClicked: { addListener() {} } };
  c.downloads = { download: async (o) => void (window.__downloads ||= []).push(o) };
  c.tabs.create = async (o) => void (window.__opened ||= []).push(o.url);

  // Cookies : bocal en mémoire, rempli pour l'hôte de la page cible.
  const host = () => { try { return frame().contentWindow.location.hostname; } catch { return 'localhost'; } };
  const day = 86400, now = () => Math.floor(Date.now() / 1000);
  let jar = null;
  const seed = () => (jar ||= [
    { name: 'session', value: 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiI0MiIsIm5hbWUiOiJBZGEifQ.sig', domain: host(), path: '/', secure: false, httpOnly: false, sameSite: 'unspecified', session: true, hostOnly: true, storeId: '0' },
    { name: '_ga', value: 'GA1.1.123.456', domain: '.' + host(), path: '/', secure: true, httpOnly: false, sameSite: 'lax', session: false, expirationDate: now() + 500 * day, hostOnly: false, storeId: '0' },
    { name: 'csrf_token', value: 'x9y8z7', domain: host(), path: '/', secure: true, httpOnly: true, sameSite: 'strict', session: false, expirationDate: now() + 7 * day, hostOnly: true, storeId: '0' },
    { name: 'lang', value: 'fr', domain: host(), path: '/', secure: false, httpOnly: false, sameSite: 'lax', session: false, expirationDate: now() + 30 * day, hostOnly: true, storeId: '0' },
    { name: '_fbp', value: 'fb.1.123', domain: '.facebook.com', path: '/', secure: true, httpOnly: false, sameSite: 'no_restriction', session: false, expirationDate: now() + 90 * day, hostOnly: false, storeId: '0' },
  ]);
  const cookieListeners = new Set();
  const match = (ck, d) => { const dom = ck.domain.replace(/^\./, ''); return d === dom || d.endsWith('.' + dom) || dom.endsWith('.' + d); };
  c.cookies = {
    getAll: async (q) => {
      if (q.partitionKey) return [];
      const d = q.url ? new URL(q.url).hostname : q.domain;
      return seed().filter((ck) => match(ck, d)).map((x) => ({ ...x }));
    },
    set: async (d) => {
      const domain = d.domain || new URL(d.url).hostname;
      const ck = { name: d.name, value: d.value, domain, path: d.path || '/', secure: !!d.secure, httpOnly: !!d.httpOnly, sameSite: d.sameSite || 'unspecified', session: d.expirationDate == null, expirationDate: d.expirationDate, hostOnly: !d.domain, storeId: '0' };
      jar = seed().filter((x) => !(x.name === ck.name && x.domain === ck.domain && x.path === ck.path));
      jar.push(ck);
      cookieListeners.forEach((f) => f({ cookie: ck, removed: false }));
      return ck;
    },
    remove: async (d) => {
      const h = new URL(d.url).hostname;
      const before = seed().length;
      jar = seed().filter((x) => !(x.name === d.name && x.domain.replace(/^\./, '') === h));
      cookieListeners.forEach((f) => f({ removed: true }));
      return before !== jar.length ? { name: d.name } : null;
    },
    onChanged: { addListener: (f) => cookieListeners.add(f), removeListener: (f) => cookieListeners.delete(f) },
  };

  // Images : capture d'écran simulée (dessin de la page cible sur un canevas).
  const fakeShot = (w = 900, h = 1400) => {
    const cv = document.createElement('canvas');
    cv.width = w; cv.height = h;
    const g = cv.getContext('2d');
    g.fillStyle = '#ffffff'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#111'; g.font = '600 32px system-ui'; g.fillText('Capture simulée : ' + (frame().contentWindow.document.title || 'page'), 30, 60);
    g.font = '18px system-ui';
    for (let i = 0; i < 30; i++) { g.fillStyle = i % 2 ? '#ddd' : '#eee'; g.fillRect(30, 100 + i * 42, w - 60, 30); g.fillStyle = '#333'; g.fillText('Ligne de contenu ' + (i + 1), 40, 121 + i * 42); }
    return cv.toDataURL('image/png');
  };
  c.tabs.captureVisibleTab = async () => fakeShot(900, 600);
  const rawSend = c.debugger.sendCommand;
  c.debugger.sendCommand = async (t, method, params) => {
    if (method === 'Page.getLayoutMetrics') return { cssContentSize: { width: 900, height: 1400 }, cssLayoutViewport: { clientWidth: 900, clientHeight: 600, pageX: 0, pageY: 0 } };
    if (method === 'Page.captureScreenshot') return { data: fakeShot(Math.round(params.clip.width), Math.round(params.clip.height)).split(',')[1] };
    if (method.startsWith('Fetch.')) return (window.__fetchCmds ||= []).push([method, params]), {};
    if (method === 'Runtime.evaluate') { try { const v = await frame().contentWindow.eval(params.expression); return { result: { value: v } }; } catch (e) { return { exceptionDetails: { text: String(e && e.message || e) } }; } }
    return rawSend(t, method, params);
  };
  window.__pauseRequest = (url) => {
    const ev = window.__dbgEvents;
    ev && ev.forEach((f) => f({ tabId: 1 }, 'Fetch.requestPaused', { requestId: 'p' + Date.now(), request: { url, method: 'GET', headers: {} }, resourceType: 'Fetch' }));
  };
  const rawOn = c.debugger.onEvent.addListener;
  c.debugger.onEvent.addListener = (f) => { (window.__dbgEvents ||= new Set()).add(f); rawOn(f); };
})();
