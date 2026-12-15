// Analyse du stockage : repère les jetons et données personnelles laissés lisibles par JavaScript.
const SECRET_KEY = /token|jwt|auth|session|secret|password|passwd|api[-_]?key|bearer|refresh|credential/i;
const JWT = /eyJ[\w-]{8,}\.eyJ[\w-]{8,}\.[\w-]*/;
const EMAIL = /[\w.+-]+@[\w-]+\.[\w.-]+/;

export function inspectEntry(e) {
  const out = [];
  if (JWT.test(e.value)) out.push({ sev: 'warn', text: 'Contient un JWT : lisible par tout script de la page (exposé en cas de XSS).' });
  else if (SECRET_KEY.test(e.key)) out.push({ sev: 'warn', text: 'Le nom évoque un secret ou un jeton.' });
  if (EMAIL.test(e.value)) out.push({ sev: 'info', text: 'Contient une adresse e-mail.' });
  if (e.size > 1_000_000) out.push({ sev: 'info', text: 'Entrée de plus de 1 Mo.' });
  return out;
}

/** Formate une valeur JSON si possible. */
export function pretty(v) {
  try { const o = JSON.parse(v); if (o && typeof o === 'object') return JSON.stringify(o, null, 2); } catch { /* texte brut */ }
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
