// Génération d'extraits de code pour rejouer une requête : cURL, fetch, Python (requests).
import { headerEntries } from './format.js';

const SKIP_HEADERS = /^(host|content-length|connection|accept-encoding|:authority|:method|:path|:scheme)$/i;

const keptHeaders = (rec) => headerEntries(rec.requestHeaders).filter(([k]) => !SKIP_HEADERS.test(k));
const sq = (s) => "'" + String(s).replace(/'/g, "'\\''") + "'";

export function toCurl(rec, body) {
  const parts = ['curl ' + sq(rec.url)];
  if (rec.method !== 'GET') parts.push('-X ' + rec.method);
  for (const [k, v] of keptHeaders(rec)) parts.push('-H ' + sq(`${k}: ${v}`));
  if (body) parts.push('--data-raw ' + sq(body));
  parts.push('--compressed');
  return parts.join(' \\\n  ');
}

export function toFetch(rec, body) {
  const init = { method: rec.method, headers: Object.fromEntries(keptHeaders(rec)) };
  if (body) init.body = body;
  return `fetch(${JSON.stringify(rec.url)}, ${JSON.stringify(init, null, 2)})\n  .then((r) => r.text())\n  .then(console.log);`;
}

export function toPython(rec, body) {
  const headers = JSON.stringify(Object.fromEntries(keptHeaders(rec)), null, 4);
  const lines = ['import requests', '', `response = requests.request(`, `    ${JSON.stringify(rec.method)},`, `    ${JSON.stringify(rec.url)},`, `    headers=${headers.replace(/\n/g, '\n    ')},`];
  if (body) lines.push(`    data=${JSON.stringify(body)},`);
  lines.push(')', 'print(response.status_code)', 'print(response.text)');
  return lines.join('\n');
}
