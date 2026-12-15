// WebSocket / SSE : mise en forme des trames capturées par le module Trafic. Fonctions pures.

export const isSocket = (r) => r.resourceType === 'WebSocket' || /^wss?:/i.test(r.url) || r.sse || /text\/event-stream/i.test(r.mimeType || '');
export const kindOf = (r) => (r.resourceType === 'WebSocket' || /^wss?:/i.test(r.url) ? 'ws' : 'sse');

export function tryJson(s) {
  const t = String(s || '').trim();
  if (!/^[[{]/.test(t)) return null;
  try { return JSON.parse(t); } catch { return null; }
}

/** Libellé court d'un message : type/event/op/action/method courant dans les protocoles JSON. */
export function msgType(payload) {
  const o = tryJson(payload);
  if (o && !Array.isArray(o)) for (const k of ['type', 'event', 'op', 'action', 'method', 'cmd', 'channel', 't']) if (typeof o[k] === 'string' || typeof o[k] === 'number') return k + '=' + o[k];
  if (Array.isArray(o) && typeof o[0] === 'string') return o[0];
  const sio = /^(\d+)(\[["']([^"']+))?/.exec(String(payload));
  if (sio && /^4[0-6]/.test(sio[1])) return 'socket.io ' + sio[1] + (sio[3] ? ' ' + sio[3] : '');
  return '';
}

/** Statistiques d'une connexion. */
export function socketStats(frames) {
  const sent = frames.filter((f) => f.dir === 'sent'), recv = frames.filter((f) => f.dir === 'received');
  const types = {};
  for (const f of frames) { const t = msgType(f.payload) || (f.opcode === 'sse' ? 'event=' + (f.event || 'message') : ''); if (t) types[t] = (types[t] || 0) + 1; }
  const dur = frames.length > 1 ? frames[frames.length - 1].time - frames[0].time : 0;
  return { sent: sent.length, received: recv.length, bytes: frames.reduce((n, f) => n + (f.length || 0), 0), types: Object.entries(types).sort((a, b) => b[1] - a[1]), rate: dur > 0 ? (frames.length / (dur / 1000)).toFixed(1) : null };
}

export function framesToJson(rec, frames) {
  return JSON.stringify({ url: rec.url, kind: kindOf(rec), frames: frames.map((f) => ({ n: f.n, time: new Date(f.time).toISOString(), dir: f.dir, event: f.event, payload: tryJson(f.payload) ?? f.payload })) }, null, 2);
}

/** Protocole probable d'après l'URL, les en-têtes et les premiers messages. */
export function guessProtocol(rec, frames) {
  const proto = Object.entries(rec.requestHeaders || {}).find(([k]) => k.toLowerCase() === 'sec-websocket-protocol');
  if (proto) return proto[1];
  if (/socket\.io/i.test(rec.url)) return 'Socket.IO';
  if (/graphql/i.test(rec.url) || frames.some((f) => /connection_init|"type"\s*:\s*"(subscribe|start)"/.test(f.payload || ''))) return 'GraphQL (subscriptions)';
  if (frames.some((f) => /^\["?(CONNECT|SUBSCRIBE|SEND)/.test(f.payload || '') || /^CONNECT\n/.test(f.payload || ''))) return 'STOMP';
  if (/pusher/i.test(rec.url)) return 'Pusher';
  if (/signalr/i.test(rec.url)) return 'SignalR';
  if (/phoenix|\/socket\/websocket/i.test(rec.url)) return 'Phoenix Channels';
  if (kindOf(rec) === 'sse') return 'Server-Sent Events';
  return '';
}
