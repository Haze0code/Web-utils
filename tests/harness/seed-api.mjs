// Injects into IndexedDB (the Traffic module's database) the simulated traffic of tests/fixtures/api-traffic.mjs.
import * as db from '../../extension/src/background/traffic/db.js';
import { fixture } from '../fixtures/api-traffic.mjs';

export async function seed() {
  const { recs, bodies } = fixture();
  const sessionId = 'seed-session';
  await db.put('sessions', { id: sessionId, startedAt: Date.now() - 60000, endedAt: Date.now(), tabId: 1, active: false });
  await db.putMany('requests', recs.map((r) => ({ ...r, sessionId, tabId: 1, bodyState: bodies.has(r.id) ? 'stored' : 'none' })));
  const rows = [];
  for (const [id, b] of bodies) {
    if (b.request) rows.push({ id: id + ':req', requestId: id, kind: 'request', mimeType: '', text: b.request.text, truncated: false, size: b.request.text.length });
    if (b.response) rows.push({ id: id + ':res', requestId: id, kind: 'response', mimeType: 'application/json', text: b.response.text, truncated: false, size: b.response.text.length });
  }
  await db.putMany('bodies', rows);
  return { requests: recs.length, bodies: rows.length };
}
