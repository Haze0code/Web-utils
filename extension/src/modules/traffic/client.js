// Panel side: talks to the service worker (commands) and reads the IndexedDB database (data).
import * as db from '../../background/traffic/db.js';
import { bgCommand } from '../../core/bg.js';

export const command = (type, payload = {}) => bgCommand(type, payload);

/** Last session (active or finished) and its requests. */
export async function loadLatest() {
  const sessions = (await db.getAll('sessions')).sort((a, b) => b.startedAt - a.startedAt);
  const session = sessions[0] || null;
  const recs = session ? await db.getAllByIndex('requests', 'bySession', session.id) : [];
  recs.sort((a, b) => b.startedAt - a.startedAt || (a.id < b.id ? 1 : -1));
  return { session, recs };
}

export async function loadBodies(recId) {
  const [request, response] = await Promise.all([db.get('bodies', recId + ':req'), db.get('bodies', recId + ':res')]);
  return { request: request || null, response: response || null };
}

export async function loadFrames(recId) {
  return (await db.getAllByIndex('frames', 'byRequest', recId)).sort((a, b) => a.n - b.n);
}

/** Bodies of all the given requests, in batches (for exports). */
export async function loadBodiesFor(recs) {
  const map = new Map();
  for (let i = 0; i < recs.length; i += 200) {
    const chunk = recs.slice(i, i + 200);
    const results = await Promise.all(chunk.map((r) => loadBodies(r.id)));
    chunk.forEach((r, k) => {
      const b = results[k];
      if (b.request || b.response) map.set(r.id, { request: b.request || undefined, response: b.response || undefined });
    });
  }
  return map;
}

export function onChanged(cb) {
  const listener = (msg) => {
    if (msg && msg.type === 'traffic:changed') cb();
    return false;
  };
  chrome.runtime.onMessage.addListener(listener);
  return () => chrome.runtime.onMessage.removeListener(listener);
}
