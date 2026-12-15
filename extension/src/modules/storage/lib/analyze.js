// Storage analysis: spots tokens and personal data left readable by JavaScript.
const SECRET_KEY = /token|jwt|auth|session|secret|password|passwd|api[-_]?key|bearer|refresh|credential/i;
const JWT = /eyJ[\w-]{8,}\.eyJ[\w-]{8,}\.[\w-]*/;
const EMAIL = /[\w.+-]+@[\w-]+\.[\w.-]+/;

export function inspectEntry(e) {
  const out = [];
  if (JWT.test(e.value)) out.push({ sev: 'warn', text: 'Contains a JWT: readable by any script on the page (exposed in case of XSS).' });
  else if (SECRET_KEY.test(e.key)) out.push({ sev: 'warn', text: 'The name suggests a secret or a token.' });
  if (EMAIL.test(e.value)) out.push({ sev: 'info', text: 'Contains an email address.' });
  if (e.size > 1_000_000) out.push({ sev: 'info', text: 'Entry over 1 MB.' });
  return out;
}

/** Formats a JSON value if possible. */
export function pretty(v) {
  try { const o = JSON.parse(v); if (o && typeof o === 'object') return JSON.stringify(o, null, 2); } catch { /* raw text */ }
  return v;
}

export function summarize(data) {
  const all = [...data.local, ...data.session];
  return {
    local: data.local.length,
    session: data.session.length,
    idb: data.idb.length,
    records: data.idb.reduce((n, d) => n + d.stores.reduce((m, s) => m + (s.count || 0), 0), 0),
    caches: data.caches.length,
    workers: data.workers.length,
    bytes: all.reduce((n, e) => n + e.size * 2, 0),
    flagged: all.filter((e) => inspectEntry(e).some((f) => f.sev === 'warn')).length,
  };
}

export function toExport(data) {
  return { origin: data.origin, exportedAt: new Date().toISOString(), local: Object.fromEntries(data.local.map((e) => [e.key, e.value])), session: Object.fromEntries(data.session.map((e) => [e.key, e.value])), indexedDB: data.idb, caches: data.caches, serviceWorkers: data.workers };
}
