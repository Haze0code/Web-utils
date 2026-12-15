// Export HAR 1.2 et JSON, avec masquage optionnel des secrets (cookies, jetons, clés d'API).
import { getHeader, queryOf } from './format.js';

const SENSITIVE = /^(authorization|proxy-authorization|cookie|set-cookie|x-api-key|x-auth-token|x-csrf-token|x-xsrf-token|api-key|apikey|x-access-token)$/i;
export const MASK = '[masqué]';

export function redactHeaders(headers) {
  const out = {};
  for (const [k, v] of Object.entries(headers || {})) out[k] = SENSITIVE.test(k) ? MASK : v;
  return out;
}

function cookiesOfRequest(headers) {
  const raw = getHeader(headers, 'cookie');
  if (!raw || raw === MASK) return [];
  return raw
    .split(/;\s*/)
    .map((p) => {
      const i = p.indexOf('=');
      return i > 0 ? { name: p.slice(0, i), value: p.slice(i + 1) } : null;
    })
    .filter(Boolean);
}

function cookiesOfResponse(headers) {
  const raw = getHeader(headers, 'set-cookie');
  if (!raw || raw === MASK) return [];
  return raw
    .split('\n')
    .map((line) => {
      const first = line.split(';')[0];
      const i = first.indexOf('=');
      return i > 0 ? { name: first.slice(0, i).trim(), value: first.slice(i + 1) } : null;
    })
    .filter(Boolean);
}

const toList = (headers) => Object.entries(headers || {}).filter(([k]) => !k.startsWith(':')).flatMap(([name, value]) => String(value).split('\n').map((v) => ({ name, value: v })));

function httpVersion(protocol) {
  if (/h3/i.test(protocol)) return 'HTTP/3.0';
  if (/h2/i.test(protocol)) return 'HTTP/2.0';
  if (/1\.0/.test(protocol)) return 'HTTP/1.0';
  return 'HTTP/1.1';
}

function timings(rec) {
  const t = rec.timing || {};
  const n = (v) => (v == null ? -1 : v);
  const time = rec.durationMs ?? 0;
  const known = (t.dns || 0) + (t.connect || 0) + (t.send || 0) + (t.wait || 0);
  return { blocked: -1, dns: n(t.dns), connect: n(t.connect), ssl: n(t.ssl), send: n(t.send), wait: n(t.wait), receive: Math.max(0, Math.round(time - known)) };
}

/**
 * recs : requêtes ; bodies : Map(requestId -> { request?: {text, mimeType}, response?: {text, mimeType, truncated} }).
 * opts : { redact } — par défaut les secrets sont masqués.
 */
export function buildHar(recs, bodies = new Map(), { redact = true } = {}) {
  const hide = (h) => (redact ? redactHeaders(h) : h);
  const entries = [...recs]
    .sort((a, b) => a.startedAt - b.startedAt)
    .map((r) => {
      const body = bodies.get(r.id) || {};
      const reqHeaders = hide(r.requestHeaders);
      const resHeaders = hide(r.responseHeaders);
      const entry = {
        startedDateTime: new Date(r.startedAt).toISOString(),
        time: r.durationMs ?? 0,
        request: {
          method: r.method,
          url: r.url,
          httpVersion: httpVersion(r.protocol || ''),
          cookies: cookiesOfRequest(reqHeaders),
          headers: toList(reqHeaders),
          queryString: queryOf(r.url),
          headersSize: -1,
          bodySize: body.request ? body.request.text.length : 0,
        },
        response: {
          status: r.status ?? 0,
          statusText: r.statusText || '',
          httpVersion: httpVersion(r.protocol || ''),
          cookies: cookiesOfResponse(resHeaders),
          headers: toList(resHeaders),
          content: { size: r.decodedLength ?? r.encodedLength ?? 0, mimeType: r.mimeType || '' },
          redirectURL: r.redirectTo || '',
          headersSize: -1,
          bodySize: r.encodedLength ?? -1,
        },
        cache: {},
        timings: timings(r),
        serverIPAddress: r.remoteIP || '',
        _resourceType: r.resourceType,
        _initiator: r.initiator && r.initiator.url ? r.initiator.url : '',
      };
      if (body.request) entry.request.postData = { mimeType: body.request.mimeType || '', text: body.request.text };
      if (body.response) {
        entry.response.content.text = body.response.text;
        if (body.response.truncated) entry.response.content.comment = 'Corps tronqué à la capture (limite de taille).';
      }
      if (r.failureText) entry._error = r.failureText;
      return entry;
    });
  return { log: { version: '1.2', creator: { name: 'Web-utils', version: '0.2.0' }, entries } };
}

/** Export JSON « maison » : requêtes + corps. */
export function buildJson(recs, bodies = new Map(), { redact = true } = {}) {
  return recs.map((r) => {
    const { ts0, targetKey, ...rest } = r;
    const body = bodies.get(r.id) || {};
    return {
      ...rest,
      requestHeaders: redact ? redactHeaders(r.requestHeaders) : r.requestHeaders,
      responseHeaders: redact ? redactHeaders(r.responseHeaders) : r.responseHeaders,
      requestBody: body.request ? body.request.text : undefined,
      responseBody: body.response ? body.response.text : undefined,
    };
  });
}
