// Lecture d'une commande cURL (copiée depuis les DevTools, la doc d'une API, Postman…) en brouillon de requête.
import { blankDraft, splitQuery } from './draft.js';

/** Découpe une ligne de commande façon shell : guillemets simples/doubles, $'…', \ de continuation. */
export function tokenize(src) {
  const s = src.replace(/\\\r?\n/g, ' ').replace(/\^\r?\n/g, ' ').trim();
  const out = [];
  let cur = '';
  let has = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === "'" || (c === '$' && s[i + 1] === "'" && (i++, true))) {
      const ansi = s[i - 1] === '$';
      i++;
      for (; i < s.length && s[i] !== "'"; i++) {
        if (ansi && s[i] === '\\' && i + 1 < s.length) {
          const n = s[++i];
          cur += n === 'n' ? '\n' : n === 't' ? '\t' : n === 'r' ? '\r' : n;
        } else cur += s[i];
      }
      has = true;
    } else if (c === '"') {
      i++;
      for (; i < s.length && s[i] !== '"'; i++) {
        if (s[i] === '\\' && /["\\$`]/.test(s[i + 1] || '')) i++;
        cur += s[i];
      }
      has = true;
    } else if (/\s/.test(c)) {
      if (has || cur) out.push(cur);
      cur = '';
      has = false;
    } else if (c === '\\' && i + 1 < s.length) {
      cur += s[++i];
      has = true;
    } else {
      cur += c;
      has = true;
    }
  }
  if (has || cur) out.push(cur);
  return out;
}

const DATA_FLAGS = new Set(['-d', '--data', '--data-raw', '--data-binary', '--data-ascii', '--data-urlencode']);
const IGNORED_WITH_VALUE = new Set(['-o', '--output', '--max-time', '-m', '--connect-timeout', '-A', '--user-agent', '-e', '--referer', '--proxy', '-x', '--cacert', '--cert', '--key', '-w', '--write-out', '--retry']);

/** Renvoie { draft, notes } ; lève une erreur si aucune URL n'est trouvée. */
export function parseCurl(src) {
  const toks = tokenize(src);
  if (!toks.length || !/^curl(\.exe)?$/i.test(toks[0])) throw new Error('La commande doit commencer par « curl ».');
  const d = blankDraft();
  const notes = [];
  let method = '';
  let url = '';
  const data = [];
  let formParts = 0;
  let head = false;

  for (let i = 1; i < toks.length; i++) {
    const t = toks[i];
    const next = () => toks[++i] ?? '';
    if (t === '-X' || t === '--request') method = next().toUpperCase();
    else if (t.startsWith('-X') && t.length > 2) method = t.slice(2).toUpperCase();
    else if (t === '-H' || t === '--header') {
      const h = next();
      const k = h.indexOf(':');
      if (k > 0) d.headers.push({ on: true, k: h.slice(0, k).trim(), v: h.slice(k + 1).trim() });
    } else if (DATA_FLAGS.has(t)) data.push(next());
    else if (t.startsWith('--data-raw=') || t.startsWith('--data=')) data.push(t.slice(t.indexOf('=') + 1));
    else if (t === '-u' || t === '--user') {
      const [user, ...rest] = next().split(':');
      d.auth = { type: 'basic', user, pass: rest.join(':'), token: '', name: '', value: '' };
    } else if (t === '-b' || t === '--cookie') d.headers.push({ on: true, k: 'Cookie', v: next() });
    else if (t === '-I' || t === '--head') head = true;
    else if (t === '-F' || t === '--form') (formParts++, next());
    else if (t === '--url') url = next();
    else if (t === '-G' || t === '--get') notes.push('-G ignoré : les données restent dans le corps.');
    else if (IGNORED_WITH_VALUE.has(t)) next();
    else if (t.startsWith('-')) continue; // --compressed, -s, -L, -k, -v… sans effet ici
    else if (!url) url = t;
  }

  if (!url) throw new Error('Aucune URL trouvée dans la commande.');
  if (formParts) notes.push('Formulaire multipart (-F) non pris en charge : les champs ont été ignorés.');
  if (/^data:/i.test(url)) throw new Error('URL non prise en charge.');
  if (!/^https?:\/\//i.test(url)) url = 'https://' + url;

  const { base, params } = splitQuery(url);
  d.url = base;
  d.params = params;
  d.method = method || (head ? 'HEAD' : data.length ? 'POST' : 'GET');

  if (data.length) {
    const body = data.join('&');
    const ct = (d.headers.find((h) => h.k.toLowerCase() === 'content-type') || {}).v || '';
    if (/x-www-form-urlencoded/i.test(ct) || (!ct && /^[^{[\s][^=\n]*=/.test(body) && !/^\s*[{[]/.test(body))) {
      d.bodyType = 'form';
      d.form = body.split('&').filter(Boolean).map((p) => {
        const [k, ...v] = p.split('=');
        const dec = (x) => {
          try {
            return decodeURIComponent(x.replace(/\+/g, ' '));
          } catch {
            return x;
          }
        };
        return { on: true, k: dec(k), v: dec(v.join('=')) };
      });
      d.headers = d.headers.filter((h) => h.k.toLowerCase() !== 'content-type');
    } else {
      d.bodyType = /json/i.test(ct) || /^\s*[{[]/.test(body) ? 'json' : 'text';
      d.body = body;
      if (d.bodyType === 'json' && /json/i.test(ct)) d.headers = d.headers.filter((h) => h.k.toLowerCase() !== 'content-type');
    }
  }
  const auth = d.headers.find((h) => h.k.toLowerCase() === 'authorization');
  if (auth && d.auth.type === 'none') {
    const m = /^Bearer\s+(.+)$/i.exec(auth.v);
    if (m) {
      d.auth = { type: 'bearer', token: m[1], user: '', pass: '', name: '', value: '' };
      d.headers = d.headers.filter((h) => h !== auth);
    }
  }
  d.name = d.method + ' ' + (() => { try { return new URL(d.url).pathname; } catch { return d.url; } })();
  return { draft: d, notes };
}
