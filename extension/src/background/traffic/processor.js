// Transforme les événements CDP « Network.* » en enregistrements de requêtes.
// Différences voulues avec Trace : redirections correctes, en-têtes réels (cookies) via les ExtraInfo,
// corps limités par taille et par type, mémoire libérée dès qu'une requête est terminée.

const TEXT_MIME = /json|xml|text\/|javascript|ecmascript|html|css|x-www-form-urlencoded|graphql|svg|yaml|csv/i;
const SKIP_URL = /^(data:|blob:|about:|chrome:|chrome-extension:|devtools:)/i;
const MAX_BODY_FETCHES = 4;
const MAX_FRAMES_STORED = 2000;
const FRAME_PREVIEW = 4096;

let seq = 0;
/** Les ids commencent par l'heure : trier les ids revient à trier par date. */
export function newId(ts) {
  return 'r' + ts.toString(36).padStart(9, '0') + (seq++ % 1679616).toString(36).padStart(4, '0');
}

export function domainOf(url) {
  try {
    return new URL(url).hostname;
  } catch {
    return '';
  }
}

function summarizeInitiator(init) {
  if (!init) return { type: '', url: '' };
  const frame = init.stack && init.stack.callFrames && init.stack.callFrames[0];
  return { type: init.type || '', url: init.url || (frame && frame.url) || '' };
}

function timingOf(t) {
  if (!t) return null;
  const seg = (a, b) => (a >= 0 && b >= 0 ? Math.max(0, b - a) : null);
  return { dns: seg(t.dnsStart, t.dnsEnd), connect: seg(t.connectStart, t.connectEnd), ssl: seg(t.sslStart, t.sslEnd), send: seg(t.sendStart, t.sendEnd), wait: seg(t.sendEnd, t.receiveHeadersEnd), ttfb: t.receiveHeadersEnd >= 0 ? t.receiveHeadersEnd : null };
}

function b64ToText(b64) {
  try {
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder('utf-8').decode(bytes);
  } catch {
    return '';
  }
}

const headerOf = (headers, name) => {
  const lower = name.toLowerCase();
  for (const k of Object.keys(headers || {})) if (k.toLowerCase() === lower) return headers[k];
  return '';
};

export class NetworkProcessor {
  /**
   * store : { request(rec), body(b), frame(f) }
   * send(debuggee, method, params) : exécute une commande CDP
   */
  constructor({ store, send, getSessionId, getConfig, now = Date.now }) {
    this.store = store;
    this.send = send;
    this.getSessionId = getSessionId;
    this.getConfig = getConfig;
    this.now = now;
    this.live = new Map();
    this.extra = new Map();
    this.bodyQueue = [];
    this.bodyActive = 0;
    this.generation = 0;
  }

  /** ctx : { key, debuggee, tabId, topUrl } */
  handle(ctx, method, p) {
    const sid = this.getSessionId();
    if (!sid || !p || p.requestId == null) return;
    const key = ctx.key + '|' + p.requestId;
    switch (method) {
      case 'Network.requestWillBeSent':
        return this.onRequest(ctx, key, p, sid);
      case 'Network.requestWillBeSentExtraInfo':
        return this.onRequestExtra(key, p);
      case 'Network.responseReceived':
        return this.onResponse(key, p);
      case 'Network.responseReceivedExtraInfo':
        return this.onResponseExtra(key, p);
      case 'Network.requestServedFromCache': {
        const rec = this.live.get(key);
        if (rec) rec.fromMemoryCache = true;
        return;
      }
      case 'Network.dataReceived': {
        const rec = this.live.get(key);
        if (rec) rec.decodedLength = (rec.decodedLength || 0) + (p.dataLength || 0);
        return;
      }
      case 'Network.loadingFinished':
        return this.onFinished(ctx, key, p);
      case 'Network.loadingFailed':
        return this.onFailed(key, p);
      case 'Network.webSocketCreated':
        return this.onSocketCreated(ctx, key, p, sid);
      case 'Network.webSocketWillSendHandshakeRequest':
        return this.mergeHeaders(key, 'requestHeaders', p.request && p.request.headers);
      case 'Network.webSocketHandshakeResponseReceived':
        return this.onSocketHandshake(key, p);
      case 'Network.webSocketFrameSent':
      case 'Network.webSocketFrameReceived':
        return this.onFrame(key, method.endsWith('Sent') ? 'sent' : 'received', p);
      case 'Network.webSocketFrameError': {
        const rec = this.live.get(key);
        if (rec) (rec.failureText = p.errorMessage || 'erreur WebSocket'), this.store.request(rec);
        return;
      }
      case 'Network.eventSourceMessageReceived':
        return this.onSse(key, p);
      case 'Network.webSocketClosed':
        return this.onSocketClosed(key);
    }
  }

  extraFor(key) {
    let e = this.extra.get(key);
    if (!e) {
      if (this.extra.size > 3000) this.extra.clear();
      e = { req: null, res: null };
      this.extra.set(key, e);
    }
    return e;
  }

  mergeHeaders(key, field, headers) {
    const rec = this.live.get(key);
    if (rec && headers) rec[field] = { ...rec[field], ...headers };
  }

  elapsed(rec, ts) {
    return ts != null && rec.ts0 != null ? Math.max(0, Math.round((ts - rec.ts0) * 1000)) : null;
  }

  // ---------- HTTP ----------
  onRequest(ctx, key, p, sid) {
    const req = p.request;
    if (!req || SKIP_URL.test(req.url)) return;

    let redirectFrom = null;
    const prev = this.live.get(key);
    if (prev && p.redirectResponse) {
      this.applyResponse(prev, p.redirectResponse);
      prev.completedAt = this.now();
      prev.durationMs = this.elapsed(prev, p.timestamp);
      prev.bodyState = 'none';
      prev.redirectTo = req.url;
      this.store.request(prev);
      this.live.delete(key);
      redirectFrom = prev.id;
    }

    const startedAt = p.wallTime ? Math.round(p.wallTime * 1000) : this.now();
    const rec = {
      id: newId(startedAt),
      sessionId: sid,
      tabId: ctx.tabId,
      cdpRequestId: p.requestId,
      startedAt,
      ts0: p.timestamp,
      url: req.url,
      domain: domainOf(req.url),
      method: req.method,
      resourceType: p.type || 'Other',
      documentUrl: p.documentURL || '',
      topUrl: ctx.topUrl || '',
      initiator: summarizeInitiator(p.initiator),
      requestHeaders: { ...req.headers },
      responseHeaders: {},
      status: null,
      bodyState: 'none',
      redirectFrom,
    };
    this.live.set(key, rec);

    const extra = this.extra.get(key);
    if (extra && extra.req) rec.requestHeaders = { ...rec.requestHeaders, ...extra.req };

    this.store.request(rec);

    if (req.postData) this.storePostData(rec, req.postData);
    else if (req.hasPostData) this.fetchPostData(ctx, rec);
  }

  onRequestExtra(key, p) {
    const rec = this.live.get(key);
    if (rec) rec.requestHeaders = { ...rec.requestHeaders, ...p.headers };
    else this.extraFor(key).req = { ...(this.extraFor(key).req || {}), ...p.headers };
  }

  onResponse(key, p) {
    const rec = this.live.get(key);
    if (!rec || !p.response) return;
    if (p.type) rec.resourceType = p.type;
    this.applyResponse(rec, p.response);
    const extra = this.extra.get(key);
    if (extra && extra.res) rec.responseHeaders = { ...rec.responseHeaders, ...extra.res };
    this.store.request(rec);
  }

  onResponseExtra(key, p) {
    const rec = this.live.get(key);
    if (rec && rec.status != null) rec.responseHeaders = { ...rec.responseHeaders, ...p.headers };
    else this.extraFor(key).res = { ...(this.extraFor(key).res || {}), ...p.headers };
  }

  applyResponse(rec, r) {
    rec.status = r.status;
    rec.statusText = r.statusText || '';
    rec.mimeType = r.mimeType || '';
    rec.protocol = r.protocol || '';
    rec.remoteIP = r.remoteIPAddress || '';
    rec.fromDiskCache = !!r.fromDiskCache;
    rec.fromServiceWorker = !!r.fromServiceWorker;
    rec.responseHeaders = { ...rec.responseHeaders, ...r.headers };
    rec.timing = timingOf(r.timing);
    if (r.encodedDataLength != null) rec.encodedLength = r.encodedDataLength;
  }

  onFinished(ctx, key, p) {
    const rec = this.live.get(key);
    if (!rec) return;
    rec.completedAt = this.now();
    rec.durationMs = this.elapsed(rec, p.timestamp);
    if (p.encodedDataLength != null) rec.encodedLength = p.encodedDataLength;
    this.scheduleBody(ctx, key, rec);
  }

  onFailed(key, p) {
    const rec = this.live.get(key);
    if (!rec) return;
    rec.failureText = p.errorText || 'échec';
    rec.canceled = !!p.canceled;
    rec.blockedReason = p.blockedReason || '';
    rec.completedAt = this.now();
    rec.durationMs = this.elapsed(rec, p.timestamp);
    rec.bodyState = 'none';
    this.store.request(rec);
    this.release(key);
  }

  release(key) {
    this.live.delete(key);
    this.extra.delete(key);
  }

  // ---------- Corps ----------
  async fetchPostData(ctx, rec) {
    const gen = this.generation;
    try {
      const r = await this.send(ctx.debuggee, 'Network.getRequestPostData', { requestId: rec.cdpRequestId });
      if (gen === this.generation && r && r.postData) {
        this.storePostData(rec, r.postData);
        this.store.request(rec);
      }
    } catch {
      /* corps indisponible (binaire, trop gros) */
    }
  }

  storePostData(rec, text) {
    const cap = this.getConfig().maxBodyBytes;
    this.store.body({ id: rec.id + ':req', requestId: rec.id, kind: 'request', mimeType: headerOf(rec.requestHeaders, 'content-type'), text: text.slice(0, cap), truncated: text.length > cap, size: text.length });
    rec.hasRequestBody = true;
  }

  scheduleBody(ctx, key, rec) {
    const cfg = this.getConfig();
    const noBody = rec.status == null || rec.status === 204 || rec.status === 304 || (rec.status >= 300 && rec.status < 400) || rec.method === 'HEAD';
    if (noBody) rec.bodyState = 'none';
    else if (!cfg.captureBodies || !TEXT_MIME.test(rec.mimeType || '')) rec.bodyState = 'skipped';
    else if ((rec.encodedLength || 0) > cfg.maxBodyBytes * 20) rec.bodyState = 'too-large';
    else {
      rec.bodyState = 'pending';
      this.store.request(rec);
      this.bodyQueue.push({ ctx, key, rec, gen: this.generation });
      this.pump();
      return;
    }
    this.store.request(rec);
    this.release(key);
  }

  pump() {
    while (this.bodyActive < MAX_BODY_FETCHES && this.bodyQueue.length) {
      const task = this.bodyQueue.shift();
      this.bodyActive++;
      this.fetchBody(task).finally(() => {
        this.bodyActive--;
        this.pump();
      });
    }
  }

  async fetchBody({ ctx, key, rec, gen }) {
    const cap = this.getConfig().maxBodyBytes;
    try {
      const r = await this.send(ctx.debuggee, 'Network.getResponseBody', { requestId: rec.cdpRequestId });
      if (gen !== this.generation) return;
      const text = r.base64Encoded ? b64ToText(r.body) : r.body || '';
      const truncated = text.length > cap;
      this.store.body({ id: rec.id + ':res', requestId: rec.id, kind: 'response', mimeType: rec.mimeType, text: truncated ? text.slice(0, cap) : text, truncated, size: text.length });
      rec.bodyState = truncated ? 'truncated' : 'stored';
    } catch (e) {
      if (gen !== this.generation) return;
      rec.bodyState = 'failed';
      rec.bodyError = String((e && e.message) || e).slice(0, 200);
    }
    this.store.request(rec);
    this.release(key);
  }

  // ---------- WebSocket ----------
  onSocketCreated(ctx, key, p, sid) {
    const startedAt = this.now();
    const rec = {
      id: newId(startedAt),
      sessionId: sid,
      tabId: ctx.tabId,
      cdpRequestId: p.requestId,
      startedAt,
      ts0: null,
      url: p.url,
      domain: domainOf(p.url),
      method: 'GET',
      resourceType: 'WebSocket',
      documentUrl: '',
      topUrl: ctx.topUrl || '',
      initiator: summarizeInitiator(p.initiator),
      requestHeaders: {},
      responseHeaders: {},
      status: null,
      bodyState: 'none',
      wsFrames: 0,
      wsBytes: 0,
    };
    this.live.set(key, rec);
    this.store.request(rec);
  }

  onSocketHandshake(key, p) {
    const rec = this.live.get(key);
    if (!rec || !p.response) return;
    rec.status = p.response.status;
    rec.statusText = p.response.statusText || '';
    rec.responseHeaders = { ...rec.responseHeaders, ...p.response.headers };
    this.store.request(rec);
  }

  onFrame(key, dir, p) {
    const rec = this.live.get(key);
    const f = p.response;
    if (!rec || !f) return;
    rec.wsFrames++;
    const payload = f.payloadData || '';
    rec.wsBytes += payload.length;
    if (rec.wsFrames <= MAX_FRAMES_STORED) {
      this.store.frame({ id: rec.id + ':f' + String(rec.wsFrames).padStart(6, '0'), requestId: rec.id, n: rec.wsFrames, time: this.now(), dir, opcode: f.opcode, length: payload.length, payload: f.opcode === 1 ? payload.slice(0, FRAME_PREVIEW) : '[binaire ' + payload.length + ' o]' });
    }
    this.store.request(rec);
  }

  /** Messages Server-Sent Events : rangés comme des trames reçues (opcode « sse »). */
  onSse(key, p) {
    const rec = this.live.get(key);
    if (!rec) return;
    rec.wsFrames = (rec.wsFrames || 0) + 1;
    rec.sse = true;
    const payload = String(p.data || '');
    rec.wsBytes = (rec.wsBytes || 0) + payload.length;
    if (rec.wsFrames <= MAX_FRAMES_STORED) this.store.frame({ id: rec.id + ':f' + String(rec.wsFrames).padStart(6, '0'), requestId: rec.id, n: rec.wsFrames, time: this.now(), dir: 'received', opcode: 'sse', event: p.eventName || 'message', eventId: p.eventId || '', length: payload.length, payload: payload.slice(0, FRAME_PREVIEW) });
    this.store.request(rec);
  }

  onSocketClosed(key) {
    const rec = this.live.get(key);
    if (!rec) return;
    rec.completedAt = this.now();
    this.store.request(rec);
    this.release(key);
  }

  // ---------- Cycle de vie ----------
  /** Attend (au plus `timeoutMs`) que les corps en cours de récupération soient écrits. */
  async drain(timeoutMs = 2000) {
    const t0 = Date.now();
    while ((this.bodyQueue.length || this.bodyActive) && Date.now() - t0 < timeoutMs) await new Promise((r) => setTimeout(r, 40));
  }

  /** À l'arrêt : les requêtes encore ouvertes sont marquées incomplètes. */
  finalize() {
    for (const rec of this.live.values()) {
      rec.incomplete = true;
      if (rec.bodyState === 'pending') rec.bodyState = 'failed';
      this.store.request(rec);
    }
    this.live.clear();
    this.extra.clear();
    this.bodyQueue.length = 0;
    this.generation++;
  }

  clear() {
    this.live.clear();
    this.extra.clear();
    this.bodyQueue.length = 0;
    this.generation++;
  }
}
