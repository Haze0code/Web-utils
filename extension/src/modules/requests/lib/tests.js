// Tests de réponse, une assertion par ligne :
//   status == 200          time < 800           size < 50000
//   body contains "ok"     header content-type contains json
//   json $.data[0].id exists        json $.total > 10        json $.status == "active"
import { queryJsonPath } from '../../toolbox/lib/json.js';

const OPS = ['==', '!=', '>=', '<=', '>', '<', 'contains', '!contains', 'matches', 'exists', '!exists'];

export const TESTS_HELP = 'status == 200 · time < 800 · size < 50000 · body contains "ok" · header content-type contains json · json $.data[0].id exists · json $.total > 10';

function unquote(s) {
  const t = String(s || '').trim();
  return /^".*"$|^'.*'$/.test(t) ? t.slice(1, -1) : t;
}

/** Analyse une ligne ; renvoie { subject, arg, op, expected } ou { error }. */
export function parseLine(line) {
  const t = line.trim();
  const m = /^(status|time|size|body|header|json)\b\s*(.*)$/i.exec(t);
  if (!m) return { error: 'Sujet inconnu (status, time, size, body, header, json)' };
  const subject = m[1].toLowerCase();
  let rest = m[2];
  let arg = '';
  if (subject === 'header' || subject === 'json') {
    const a = /^(\S+)\s*(.*)$/.exec(rest);
    if (!a) return { error: 'Nom d\'en-tête ou chemin JSON manquant' };
    arg = a[1];
    rest = a[2];
  }
  const o = new RegExp('^(' + OPS.map((x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|') + ')\\s*(.*)$', 'i').exec(rest.trim());
  if (!o) return { error: 'Opérateur manquant (==, !=, <, >, contains, matches, exists)' };
  return { subject, arg, op: o[1].toLowerCase(), expected: unquote(o[2]) };
}

function compare(actual, op, expected) {
  const num = (v) => (typeof v === 'number' ? v : Number(v));
  switch (op) {
    case 'exists': return actual !== undefined;
    case '!exists': return actual === undefined;
    case '==': return typeof actual === 'number' || /^-?\d+(\.\d+)?$/.test(expected) ? num(actual) === num(expected) : String(actual) === expected || (expected === 'true' && actual === true) || (expected === 'false' && actual === false) || (expected === 'null' && actual === null);
    case '!=': return !compare(actual, '==', expected);
    case '>': return num(actual) > num(expected);
    case '<': return num(actual) < num(expected);
    case '>=': return num(actual) >= num(expected);
    case '<=': return num(actual) <= num(expected);
    case 'contains': return String(typeof actual === 'object' ? JSON.stringify(actual) : actual ?? '').toLowerCase().includes(expected.toLowerCase());
    case '!contains': return !compare(actual, 'contains', expected);
    case 'matches': try { return new RegExp(expected).test(String(actual ?? '')); } catch { return false; }
    default: return false;
  }
}

/** res : { status, ms, size, text, headers: [[k, v]] }. Renvoie [{ line, pass, actual, error }]. */
export function runTests(src, res) {
  const out = [];
  let json;
  for (const raw of String(src || '').split('\n')) {
    const line = raw.trim();
    if (!line || line.startsWith('#') || line.startsWith('//')) continue;
    const p = parseLine(line);
    if (p.error) { out.push({ line, pass: false, error: p.error }); continue; }
    let actual;
    if (p.subject === 'status') actual = res.status;
    else if (p.subject === 'time') actual = Math.round(res.ms);
    else if (p.subject === 'size') actual = res.size;
    else if (p.subject === 'body') actual = res.text ?? '';
    else if (p.subject === 'header') { const hd = (res.headers || []).find(([k]) => k.toLowerCase() === p.arg.toLowerCase()); actual = hd ? hd[1] : undefined; }
    else {
      if (json === undefined) { try { json = JSON.parse(res.text); } catch { json = null; } }
      if (json === null) { out.push({ line, pass: false, error: 'La réponse n\'est pas du JSON' }); continue; }
      try { const r = queryJsonPath(json, p.arg); const vals = (r.results || r).map((x) => x.value); actual = vals.length === 0 ? undefined : vals.length === 1 ? vals[0] : vals; }
      catch (e) { out.push({ line, pass: false, error: 'Chemin JSON invalide : ' + e.message }); continue; }
    }
    out.push({ line, pass: compare(actual, p.op, p.expected), actual: typeof actual === 'object' ? JSON.stringify(actual)?.slice(0, 120) : actual });
  }
  return out;
}
