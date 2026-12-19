import { french as uiFrench, trUi } from '../../core/locale.js';
import { download as saveExport } from '../../core/export.js';
// Interface of the Toolbox: 100% local utilities (no network request, no data sent).
import { h, clear, icon } from '../../core/dom.js';
import { b64decode, b64encode, parseUrl, urlDecode, urlEncode } from './lib/codec.js';
import { decodeJwt, verifyHmac } from './lib/jwt.js';
import { formatJson, parseJson, queryJsonPath } from './lib/json.js';
import { FLAGS, runRegexSafe } from './lib/regex.js';
import { ALGOS, digest, digestBytes, hexToB64, hmac } from './lib/hash.js';
import { moreTools } from './more.js';
import { take } from '../../core/handoff.js';
import { fmtBytes } from '../../core/ui.js';
import { ZONES, describe, parseTime } from './lib/time.js';
import { password, token, uuidV4, uuidV7 } from './lib/gen.js';
import { lineDiff } from './lib/diff.js';
import { parseCidr } from './lib/cidr.js';
import { parseUA } from './lib/ua.js';
import { makeQr, qrSvg } from './lib/qr.js';
import { getActiveTab } from '../../core/page.js';

const LAST_KEY = 'toolbox:last';
const add = (parent, ...nodes) => (parent.append(...nodes.flat().filter(Boolean)), parent);
const debounce = (fn, ms) => {
  let t;
  return (...a) => (clearTimeout(t), (t = setTimeout(() => fn(...a), ms)));
};
const GROUPS = [
  ['data', trUi('Data', "Données"), [['json', 'JSON'], ['convert', trUi('Convert', "Convertir")], ['format', trUi('Format', "Mettre en forme")], ['diff', trUi('Compare', "Comparer")], ['regex', 'Regex'], ['base64', 'Base64'], ['url', 'URL'], ['entities', trUi('Escaping', "Échappements")]]],
  ['text', trUi('Text', "Texte"), [['text', trUi('Text', "Texte")], ['links', trUi('Clean links', "Nettoyer les URL")], ['mock', trUi('Test data', "Données de test")], ['qr', 'QR code']]],
  ['sec', trUi('Security', "Sécurité"), [['jwt', trUi('Read a JWT', "Lire un JWT")], ['jwtgen', trUi('Create a JWT', "Créer un JWT")], ['gen', trUi('Passwords, UUID', "Mots de passe, UUID")], ['hash', trUi('Hashes', "Empreintes")], ['totp', trUi('2FA code', "Code 2FA")], ['aes', trUi('Encrypt', "Chiffrer")], ['keys', trUi('SSH and RSA keys', "Clés SSH et RSA")]]],
  ['sys', trUi('Server', "Serveur"), [['cron', 'Cron'], ['time', 'Dates'], ['http', trUi('HTTP codes', "Codes HTTP")], ['chmod', trUi('Permissions', "Droits")], ['cidr', trUi('IP network', "Réseau IP")], ['ua', 'User-Agent']]],
];
const groupOf = (id) => (GROUPS.find(([, , l]) => l.some(([x]) => x === id)) || GROUPS[0])[0];

export async function peek() {
  return null;
}

export function mount(root, ctx) {
  // ---------- Shared building blocks ----------
  const copy = (text) => navigator.clipboard.writeText(text).then(() => ctx.toast(trUi('Copied', "Copié")), () => ctx.toast(trUi('Copy refused by the browser', "Copie refusée par le navigateur"), 'error'));
  const area = (label, { rows = 4, placeholder = '', value = '', onInput, mono = true } = {}) => {
    const el = h('textarea', { rows, placeholder, spellcheck: 'false', autocomplete: 'off', class: mono ? 'mono' : '' });
    el.value = value;
    if (onInput) el.addEventListener('input', () => onInput(el.value));
    return { el, node: h('label', { class: 'field' }, label, el) };
  };
  const line = (label, { placeholder = '', value = '', onInput, type = 'text' } = {}) => {
    const el = h('input', { type, placeholder, spellcheck: 'false', autocomplete: 'off', class: 'mono' });
    el.value = value;
    if (onInput) el.addEventListener('input', () => onInput(el.value));
    return { el, node: h('label', { class: 'field' }, label, el) };
  };
  const seg = (options, value, onChange) => {
    const wrap = h('div', { class: 'seg', role: 'tablist' });
    const draw = (v) => options.forEach(([id], i) => wrap.children[i].setAttribute('aria-selected', String(id === v)));
    options.forEach(([id, label]) => wrap.append(h('button', { class: 'seg-btn', role: 'tab', onclick: () => (draw(id), onChange(id)) }, label)));
    draw(value);
    return wrap;
  };
  const toggle = (label, value, onChange) => {
    const el = h('input', { type: 'checkbox' });
    el.checked = value;
    el.addEventListener('change', () => onChange(el.checked));
    return h('label', { class: 'check' }, el, label);
  };
  /** Result area: copyable text or error message. */
  const result = () => {
    const box = h('div', { class: 'stack' });
    return {
      node: box,
      text(t, { label = trUi('Copy', "Copier") } = {}) {
        clear(box);
        if (t === '' || t == null) return;
        add(box, h('pre', { class: 'code' }, t), h('div', { class: 'row' }, h('button', { class: 'btn', onclick: () => copy(t) }, icon('copy'), label)));
      },
      error(msg) {
        clear(box);
        add(box, h('p', { class: 'notice error' }, icon('alert'), h('span', null, msg)));
      },
      nodes(...n) {
        clear(box);
        add(box, ...n);
      },
    };
  };
  const kv = (rows, copyable = false) =>
    h('div', { class: 'kv' }, rows.filter((r) => r && r[1] !== '' && r[1] != null).map(([k, v]) => h('div', { class: 'kv-row' }, h('span', { class: 'k' }, k), h('span', { class: 'v' }, copyable ? h('button', { class: 'link-btn', onclick: () => copy(String(v)) }, String(v)) : v))));
  const hint = (t) => h('p', { class: 'stats' }, t);
  const tool = (...n) => h('div', { class: 'stack' }, ...n);

  // ---------- JWT ----------
  function jwtTool() {
    const out = result();
    let decoded = null;
    const secret = line(trUi('HMAC secret (optional, to verify the signature)', "Secret HMAC (facultatif, pour vérifier la signature)"), { onInput: () => run(), type: 'password' });
    const verdict = h('div');
    const inp = area(trUi('Token', "Jeton"), { rows: 4, placeholder: 'eyJhbGciOiJIUzI1NiIs…', onInput: () => run() });
    async function run() {
      clear(verdict);
      const raw = inp.el.value.trim();
      if (!raw) return out.nodes();
      try {
        decoded = decodeJwt(raw);
      } catch (e) {
        return out.error(e.message);
      }
      const d = decoded;
      const exp = d.secondsLeft;
      const status = d.status + (exp != null ? (exp >= 0 ? (uiFrench ? ` (dans ${fmtSpan(exp)})` : ` (in ${fmtSpan(exp)})`) : (uiFrench ? ` (depuis ${fmtSpan(-exp)})` : ` (${fmtSpan(-exp)} ago)`)) : '');
      out.nodes(
        kv([[trUi('Algorithm', "Algorithme"), d.alg || '—'], [trUi('Status', "État"), status], ...d.claims.map((c) => [c.label, new Date(c.ms).toLocaleString(trUi('en-GB', "fr-FR"))])]),
        ...d.warnings.map((w) => h('p', { class: 'notice' }, icon('alert'), h('span', null, w))),
        h('b', null, trUi('Header', "En-tête")),
        h('pre', { class: 'code' }, JSON.stringify(d.header, null, 2)),
        h('div', { class: 'row' }, h('b', { class: 'grow' }, trUi('Payload', "Charge utile")), h('button', { class: 'btn', onclick: () => copy(JSON.stringify(d.payload, null, 2)) }, icon('copy'), trUi('Copy', "Copier"))),
        h('pre', { class: 'code' }, JSON.stringify(d.payload, null, 2)),
      );
      if (secret.el.value) {
        try {
          const ok = await verifyHmac(d, secret.el.value);
          add(verdict, h('p', { class: ok ? 'notice' : 'notice error' }, icon(ok ? 'check' : 'alert'), h('span', null, ok ? trUi('Valid signature for this secret.', "Signature valide pour ce secret.") : trUi('Invalid signature: the secret does not match, or the token was altered.', "Signature invalide : le secret ne correspond pas, ou le jeton a été modifié."))));
        } catch (e) {
          add(verdict, h('p', { class: 'notice error' }, icon('alert'), h('span', null, e.message)));
        }
      }
    }
    return tool(inp.node, secret.node, verdict, out.node, hint(trUi('The token is decoded here, in the panel: it is not sent anywhere. Decoding is not verifying: without the secret or the key, the content is not proven.', "Le jeton est décodé ici, dans le panneau : il n'est envoyé nulle part. Décoder n'est pas vérifier : sans le secret ou la clé, le contenu n'est pas prouvé.")));
  }
  const fmtSpan = (s) => {
    const m = Math.round(s / 60);
    if (s < 90) return s + ' s';
    if (m < 90) return m + ' min';
    const hh = Math.round(m / 60);
    return hh < 48 ? hh + ' h' : Math.round(hh / 24) + ' j';
  };

  // ---------- Base64 ----------
  function base64Tool() {
    const st = { mode: 'encode', urlSafe: false };
    const out = result();
    const inp = area(trUi('Text', "Texte"), { rows: 5, onInput: () => run() });
    function run() {
      const v = inp.el.value;
      if (!v) return out.nodes();
      try {
        if (st.mode === 'encode') return out.text(b64encode(v, { urlSafe: st.urlSafe, pad: !st.urlSafe }));
        const r = b64decode(v);
        if (r.binary) out.nodes(h('p', { class: 'notice' }, icon('alert'), h('span', null, (uiFrench ? `Contenu binaire (${r.size} octets), pas du texte UTF-8. Début en hexadécimal :` : `Binary content (${r.size} bytes), not UTF-8 text. First bytes in hexadecimal:`))), h('pre', { class: 'code' }, r.hex));
        else out.text(r.text);
      } catch (e) {
        out.error(e.message);
      }
    }
    return tool(seg([['encode', trUi('Encode', "Encoder")], ['decode', trUi('Decode', "Décoder")]], st.mode, (m) => ((st.mode = m), run())), toggle(trUi('URL-safe variant (- and _, without "=")', "Variante URL-safe (- et _, sans « = »)"), false, (v) => ((st.urlSafe = v), run())), inp.node, out.node);
  }

  // ---------- URL ----------
  function urlTool() {
    const st = { mode: 'encode', full: false };
    const out = result();
    const inp = area(trUi('Text or URL', "Texte ou URL"), { rows: 4, onInput: () => run() });
    function run() {
      const v = inp.el.value;
      if (!v.trim()) return out.nodes();
      try {
        if (st.mode === 'encode') return out.text(urlEncode(v, st.full ? 'full' : 'component'));
        if (st.mode === 'decode') return out.text(urlDecode(v));
        const u = parseUrl(v);
        out.nodes(kv(u.parts), u.params.length ? h('div', { class: 'stack' }, h('b', null, (uiFrench ? `Paramètres (${u.params.length})` : `Parameters (${u.params.length})`)), kv(u.params.map((p) => [p.name, p.value || trUi('(empty)', "(vide)")]), true)) : hint(trUi('No query parameters.', "Aucun paramètre de requête.")));
      } catch (e) {
        out.error(e.message);
      }
    }
    const opt = toggle(trUi('Keep URL characters (: / ? & =)', "Conserver les caractères d'URL (: / ? & =)"), false, (v) => ((st.full = v), run()));
    return tool(seg([['encode', trUi('Encode', "Encoder")], ['decode', trUi('Decode', "Décoder")], ['parse', trUi('Analyze', "Analyser")]], st.mode, (m) => ((st.mode = m), (opt.hidden = m !== 'encode'), run())), opt, inp.node, out.node);
  }

  // ---------- JSON ----------
  function jsonTool() {
    const st = { indent: 2 };
    const out = result();
    const pathOut = result();
    const inp = area('JSON', { rows: 8, placeholder: trUi('{"name": "value"}', "{\"nom\": \"valeur\"}"), onInput: () => (pathOut.nodes(), out.nodes(), check()) });
    const status = h('p', { class: 'stats' });
    const q = line('JSONPath', { placeholder: trUi('$.items[?(@.price < 10)].name', "$.items[?(@.prix < 10)].nom"), onInput: debounce(() => runPath(), 120) });
    function check() {
      const v = inp.el.value;
      if (!v.trim()) return void (status.textContent = '');
      const r = parseJson(v);
      status.textContent = r.ok ? trUi('Valid JSON.', "JSON valide.") : (uiFrench ? `Invalide${r.line ? ` — line ${r.line}, column ${r.col}` : ''} : ${r.error}` : `Invalid${r.line ? ` — line ${r.line}, column ${r.col}` : ''}: ${r.error}`);
      runPath();
    }
    const apply = (opts) => {
      const r = formatJson(inp.el.value, opts);
      if (!r.ok) return out.error((uiFrench ? `JSON invalide${r.line ? ` (line ${r.line}, column ${r.col})` : ''} : ${r.error}` : `Invalid JSON${r.line ? ` (line ${r.line}, column ${r.col})` : ''}: ${r.error}`));
      inp.el.value = r.text;
      out.nodes();
      check();
    };
    function runPath() {
      const expr = q.el.value.trim();
      if (!expr) return pathOut.nodes();
      const r = parseJson(inp.el.value);
      if (!r.ok) return pathOut.error(trUi('Fix the JSON above first.', "Corrige d'abord le JSON ci-dessus."));
      try {
        const res = queryJsonPath(r.value, expr);
        if (!res.length) return pathOut.nodes(hint(trUi('No results.', "Aucun résultat.")));
        const all = JSON.stringify(res.map((x) => x.value), null, 2);
        pathOut.nodes(
          h('div', { class: 'row' }, h('span', { class: 'stats grow' }, (uiFrench ? `${res.length} résultat${res.length > 1 ? 's' : ''}` : `${res.length} result${res.length > 1 ? 's' : ''}`)), h('button', { class: 'btn', onclick: () => copy(all) }, icon('copy'), trUi('Copy values', "Copier les valeurs"))),
          ...res.slice(0, 100).map((x) => h('div', { class: 'stack' }, h('button', { class: 'link-btn mono', onclick: () => copy(x.path) }, x.path), h('pre', { class: 'code' }, typeof x.value === 'string' ? JSON.stringify(x.value) : JSON.stringify(x.value, null, 2)))),
          res.length > 100 ? hint((uiFrench ? `${res.length - 100} résultats de plus non affichés (« Copier les valeurs » les contient tous).` : `${res.length - 100} more results not shown ("Copy values" includes them all).`)) : null,
        );
      } catch (e) {
        pathOut.error(e.message);
      }
    }
    return tool(
      inp.node,
      status,
      h('div', { class: 'row wrap' }, h('button', { class: 'btn grow', onclick: () => apply({ indent: st.indent }) }, trUi('Format', "Formater")), h('button', { class: 'btn grow', onclick: () => apply({ minify: true }) }, trUi('Minify', "Minifier")), h('button', { class: 'btn grow', onclick: () => apply({ sort: true, indent: st.indent }) }, trUi('Sort keys', "Trier les clés")), h('button', { class: 'btn', onclick: () => copy(inp.el.value) }, icon('copy'), trUi('Copy', "Copier"))),
      out.node,
      q.node,
      pathOut.node,
      hint(trUi('JSONPath: $ root, .name, [0], [-1], [1:3], [*], ..name (recursive), [?(@.price < 10 && @.stock)].', "JSONPath : $ racine, .nom, [0], [-1], [1:3], [*], ..nom (récursif), [?(@.prix < 10 && @.stock)].")),
    );
  }

  // ---------- Regex ----------
  function regexTool() {
    const st = { flags: new Set(['g']) };
    const out = result();
    let run_id = 0;
    const pat = line('Expression', { placeholder: trUi('(?<name>\\w+)@(\\w+)\\.com', "(?<nom>\\w+)@(\\w+)\\.fr"), onInput: () => go() });
    const txt = area(trUi('Text to test', "Texte à tester"), { rows: 6, onInput: () => go() });
    const rep = line(trUi('Replacement (optional: $1, $<name>)', "Remplacement (facultatif : $1, $<nom>)"), { onInput: () => go() });
    const flags = h('div', { class: 'row wrap' }, FLAGS.map(([f, label]) => toggle(`${f} — ${label}`, st.flags.has(f), (on) => (on ? st.flags.add(f) : st.flags.delete(f), go()))));
    async function go() {
      const id = ++run_id;
      if (!pat.el.value) return out.nodes();
      const r = await runRegexSafe({ pattern: pat.el.value, flags: [...st.flags].join(''), text: txt.el.value, replacement: rep.el.value || null });
      if (id !== run_id) return;
      if (!r.ok) return out.error(r.error);
      const text = txt.el.value;
      // Text with highlighted matches
      const hl = h('pre', { class: 'code regex-hl' });
      let pos = 0;
      for (const m of r.matches) {
        if (m.index < pos) continue;
        hl.append(text.slice(pos, m.index));
        hl.append(h('mark', null, text.slice(m.index, m.end) || '∅'));
        pos = m.end;
      }
      hl.append(text.slice(pos));
      out.nodes(
        h('p', { class: 'stats' }, r.matches.length ? `${r.matches.length} correspondance${r.matches.length > 1 ? 's' : ''}${r.truncated ? trUi(' (list truncated)', " (liste tronquée)") : ''}` : trUi('No matches.', "Aucune correspondance.")),
        r.matches.length ? hl : null,
        ...r.matches.slice(0, 50).map((m, i) => h('div', { class: 'kv' }, h('div', { class: 'kv-row' }, h('span', { class: 'k' }, '#' + (i + 1)), h('span', { class: 'v' }, (uiFrench ? `« ${m.text} » à ${m.index}` : `"${m.text}" at ${m.index}`))), ...m.groups.map((g, j) => h('div', { class: 'kv-row' }, h('span', { class: 'k' }, 'groupe ' + (j + 1)), h('span', { class: 'v' }, g === null ? trUi('(not participating)', "(non participant)") : g))), ...Object.entries(m.named).map(([k, v]) => h('div', { class: 'kv-row' }, h('span', { class: 'k' }, k), h('span', { class: 'v' }, v == null ? trUi('(not participating)', "(non participant)") : v))))),
        r.replaceError ? h('p', { class: 'notice error' }, icon('alert'), h('span', null, r.replaceError)) : null,
        r.replaced != null ? h('div', { class: 'stack' }, h('b', null, trUi('After replacement', "Après remplacement")), h('pre', { class: 'code' }, r.replaced), h('div', { class: 'row' }, h('button', { class: 'btn', onclick: () => copy(r.replaced) }, icon('copy'), trUi('Copy', "Copier")))) : null,
      );
    }
    return tool(pat.node, flags, txt.node, rep.node, out.node, hint(trUi('JavaScript engine. Execution is limited to 1.5 s: a pattern that loops (nested quantifiers) is interrupted without freezing the panel.', "Moteur JavaScript. L'exécution est limitée à 1,5 s : un motif qui boucle (quantificateurs imbriqués) est interrompu sans figer le panneau.")));
  }

  // ---------- Hashes ----------
  function hashTool() {
    const out = result();
    let run_id = 0;
    const inp = area(trUi('Text', "Texte"), { rows: 4, onInput: () => ((picked = null), go()) });
    let picked = null;
    const file = h('input', { type: 'file', hidden: true, onchange: () => { if (file.files[0]) load(file.files[0]); file.value = ''; } });
    const want = line(trUi('Expected hash (optional, to verify a download)', "Empreinte attendue (facultatif, pour vérifier un téléchargement)"), { onInput: () => go() });
    async function load(f) {
      if (f.size > 1024 ** 3) return out.error(trUi('File too large (1 GB at most).', "Fichier trop gros (1 Go au plus)."));
      out.nodes(hint(trUi('Reading ', "Lecture de ") + f.name + '…'));
      picked = { name: f.name, size: f.size, bytes: new Uint8Array(await f.arrayBuffer()) };
      inp.el.value = '';
      go();
    }
    const key = line(trUi('HMAC key (optional)', "Clé HMAC (facultatif)"), { onInput: () => go(), type: 'password' });
    const b64 = { v: false };
    async function go() {
      const id = ++run_id;
      const text = inp.el.value;
      if (!text && !picked) return out.nodes();
      const k = picked ? '' : key.el.value;
      const rows = [];
      for (const a of k ? ALGOS.filter((x) => x !== 'MD5') : ALGOS) rows.push([k ? `HMAC-${a}` : a, k ? await hmac(a, k, text) : picked ? await digestBytes(a, picked.bytes) : await digest(a, text)]);
      if (id !== run_id) return;
      const w = want.el.value.trim().toLowerCase().replace(/^sha\d+[:-]/, '').split(/\s+/)[0];
      const ok = w && rows.find(([, v]) => v === w);
      out.nodes(picked ? h('p', { class: 'stats' }, h('b', null, picked.name), ' · ' + fmtBytes(picked.size)) : null, w ? h('p', { class: 'notice' + (ok ? '' : ' error') }, icon(ok ? 'check' : 'alert'), h('span', null, ok ? trUi('Identical (', "Identique (") + ok[0] + ').' : trUi('No hash matches: the content is different.', "Aucune empreinte ne correspond : le contenu est différent."))) : null, kv(rows.map(([a, v]) => [a, b64.v ? hexToB64(v) : v]), true), hint(trUi('Click a value to copy it.', "Clique sur une valeur pour la copier.") + (k ? '' : trUi(' MD5 and SHA-1 are broken for security: keep them for compatibility only.', " MD5 et SHA-1 sont cassés pour la sécurité : à réserver à la compatibilité."))));
    }
    const node = tool(inp.node, h('div', { class: 'row' }, h('button', { class: 'btn', onclick: () => file.click() }, icon('upload', 14), trUi('Choose a file', "Choisir un fichier"))), file, want.node, key.node, toggle(trUi('Show as Base64 instead of hexadecimal', "Afficher en Base64 plutôt qu'en hexadécimal"), false, (v) => ((b64.v = v), go())), out.node);
    node.receive = (files) => load(files[0]);
    return node;
  }

  // ---------- Dates ----------
  function timeTool() {
    const out = result();
    let zone = 'Europe/Paris';
    const inp = line(trUi('Timestamp or date', "Horodatage ou date"), { placeholder: '1700000000, 1700000000000, 2024-05-17T10:30:00Z…', onInput: () => go() });
    const sel = h('select', { onchange: () => ((zone = sel.value), go()) }, ZONES.map((z) => h('option', { value: z, selected: z === zone }, z)));
    function go() {
      if (!inp.el.value.trim()) return out.nodes();
      try {
        const { date, unit } = parseTime(inp.el.value);
        const d = describe(date, zone);
        out.nodes(kv([[trUi('Interpreted as', "Interprété comme"), unit === 'date' ? 'date' : trUi('Unix timestamp in ', "horodatage Unix en ") + unit], ['ISO 8601', d.iso], [trUi('Unix (seconds)', "Unix (secondes)"), d.unixSeconds], ['Unix (ms)', d.unixMillis], ['UTC', d.utc], [zone, d.zoned], [trUi('Your time zone', "Ton fuseau"), d.local], [trUi('Relative', "Relatif"), d.relative], [trUi('ISO week', "Semaine ISO"), d.week]].map(([k, v]) => [k, String(v)]), true));
      } catch (e) {
        out.error(e.message);
      }
    }
    return tool(inp.node, h('div', { class: 'row' }, h('button', { class: 'btn', onclick: () => ((inp.el.value = String(Date.now())), go()) }, trUi('Now', "Maintenant")), h('label', { class: 'field grow' }, trUi('Time zone shown', "Fuseau affiché"), sel)), out.node);
  }

  // ---------- Generators ----------
  function genTool() {
    const out = result();
    const o = { length: 20, lower: true, upper: true, digits: true, symbols: true, noAmbiguous: false };
    const list = (items, note) => out.nodes(kv(items.map((v, i) => [String(i + 1), v]), true), note ? hint(note) : null, h('div', { class: 'row' }, h('button', { class: 'btn', onclick: () => copy(items.join('\n')) }, icon('copy'), trUi('Copy all', "Tout copier"))));
    const len = h('input', { type: 'number', min: 4, max: 256, value: 20, class: 'mono' });
    len.addEventListener('input', () => (o.length = Math.max(1, Math.min(256, parseInt(len.value, 10) || 20))));
    const count = h('input', { type: 'number', min: 1, max: 50, value: 1, class: 'mono' });
    const n = () => Math.max(1, Math.min(50, parseInt(count.value, 10) || 1));
    const safe = (fn) => {
      try {
        fn();
      } catch (e) {
        out.error(e.message);
      }
    };
    return tool(
      h('label', { class: 'field' }, trUi('Quantity', "Quantité"), count),
      h('div', { class: 'row wrap' }, h('button', { class: 'btn grow', onclick: () => list(Array.from({ length: n() }, uuidV4)) }, 'UUID v4'), h('button', { class: 'btn grow', onclick: () => list(Array.from({ length: n() }, () => uuidV7()), trUi('UUID v7 starts with the time: sorted by creation date.', "Les UUID v7 commencent par l'heure : triés par date de création.")) }, 'UUID v7')),
      h('div', { class: 'stack' }, h('b', null, trUi('Password', "Mot de passe")), h('label', { class: 'field' }, trUi('Length', "Longueur"), len), h('div', { class: 'row wrap' }, toggle('a-z', true, (v) => (o.lower = v)), toggle('A-Z', true, (v) => (o.upper = v)), toggle('0-9', true, (v) => (o.digits = v)), toggle(trUi('Symbols', "Symboles"), true, (v) => (o.symbols = v)), toggle(trUi('Without ambiguous characters (0 O l 1 I)', "Sans caractères ambigus (0 O l 1 I)"), false, (v) => (o.noAmbiguous = v))), h('button', { class: 'btn primary', onclick: () => safe(() => { const r = Array.from({ length: n() }, () => password(o)); list(r.map((x) => x.password), (uiFrench ? `Entropie ≈ ${r[0].bits} bits. Généré localement avec l'aléa cryptographique du navigateur.` : `Entropy ≈ ${r[0].bits} bits. Generated locally with the browser's cryptographic randomness.`)); }) }, trUi('Generate', "Générer"))),
      h('div', { class: 'stack' }, h('b', null, trUi('Random token (32 bytes)', "Jeton aléatoire (32 octets)")), h('div', { class: 'row wrap' }, ['hex', 'base64url', 'base64'].map((f) => h('button', { class: 'btn grow', onclick: () => list(Array.from({ length: n() }, () => token(32, f))) }, f)))),
      out.node,
    );
  }

  // ---------- Diff ----------
  function diffTool() {
    const st = { ws: false, case: false };
    const out = result();
    const a = area(trUi('Text A (original)', "Texte A (original)"), { rows: 5, onInput: () => go() });
    const b = area(trUi('Text B (changed)', "Texte B (modifié)"), { rows: 5, onInput: () => go() });
    const go = debounce(() => {
      if (!a.el.value && !b.el.value) return out.nodes();
      try {
        const r = lineDiff(a.el.value, b.el.value, { ignoreWhitespace: st.ws, ignoreCase: st.case });
        if (!r.added && !r.removed) return out.nodes(hint(trUi('The two texts are identical.', "Les deux textes sont identiques.")));
        out.nodes(
          h('p', { class: 'stats' }, `+${r.added} added, −${r.removed} removed`),
          h('div', { class: 'diff' }, r.ops.map((o) => h('div', { class: 'diff-line ' + o.type }, h('span', { class: 'diff-mark' }, o.type === 'add' ? '+' : o.type === 'del' ? '−' : ' '), h('span', { class: 'diff-text' }, o.text || ' ')))),
        );
      } catch (e) {
        out.error(e.message);
      }
    }, 150);
    return tool(a.node, b.node, h('div', { class: 'row wrap' }, toggle(trUi('Ignore spaces', "Ignorer les espaces"), false, (v) => ((st.ws = v), go())), toggle(trUi('Ignore case', "Ignorer la casse"), false, (v) => ((st.case = v), go()))), out.node);
  }

  // ---------- CIDR ----------
  function cidrTool() {
    const out = result();
    const inp = line(trUi('Address or range', "Adresse ou plage"), { placeholder: trUi('192.168.1.130/26 or 2001:db8::/32', "192.168.1.130/26 ou 2001:db8::/32"), onInput: () => go() });
    const test = line(trUi('Is this address in the range?', "Cette adresse est-elle dans la plage ?"), { placeholder: '192.168.1.150', onInput: () => go() });
    function go() {
      if (!inp.el.value.trim()) return out.nodes();
      try {
        const c = parseCidr(inp.el.value);
        const rows = [[trUi('Family', "Famille"), 'IPv' + c.family], [trUi('Prefix', "Préfixe"), '/' + c.prefix], [trUi('Network', "Réseau"), c.network], c.mask ? [trUi('Mask', "Masque"), c.mask] : null, c.wildcard ? [trUi('Wildcard mask', "Masque inverse"), c.wildcard] : null, c.broadcast ? [trUi('Broadcast', "Diffusion"), c.broadcast] : null, [trUi('First address', "Première adresse"), c.first], [trUi('Last address', "Dernière adresse"), c.last], [trUi('Addresses', "Adresses"), c.total], c.usable ? [trUi('Usable hosts', "Hôtes utilisables"), c.usable] : null, c.kind ? ['Type', c.kind] : null];
        const t = test.el.value.trim();
        out.nodes(kv(rows.filter(Boolean), true), t ? h('p', { class: c.contains(t) ? 'notice' : 'notice error' }, icon(c.contains(t) ? 'check' : 'alert'), h('span', null, c.contains(t) ? (uiFrench ? `${t} est dans cette plage.` : `${t} is in this range.`) : (uiFrench ? `${t} n'est pas dans cette plage (ou n'est pas une adresse valide).` : `${t} is not in this range (or is not a valid address).`))) : null);
      } catch (e) {
        out.error(e.message);
      }
    }
    return tool(inp.node, test.node, out.node);
  }

  function uaTool() {
    const out = result();
    const inp = area('User-Agent', { rows: 3, placeholder: 'Mozilla/5.0 (…)', value: navigator.userAgent, onInput: () => go() });
    function go() {
      const v = inp.el.value.trim();
      if (!v) return out.nodes();
      const u = parseUA(v);
      out.nodes(kv([[trUi('Browser', "Navigateur"), (u.browser + ' ' + u.version).trim() || trUi('unknown', "inconnu")], [trUi('Engine', "Moteur"), u.engine || '—'], [trUi('System', "Système"), (u.os.name + ' ' + u.os.version).trim() || trUi('unknown', "inconnu")], [trUi('Device', "Appareil"), u.device + (u.model ? ' · ' + u.model : '')], u.bot ? [trUi('Bot / tool', "Robot / outil"), u.bot] : null].filter(Boolean), true));
    }
    go();
    return tool(inp.node, h('button', { class: 'link-btn', onclick: () => ((inp.el.value = navigator.userAgent), go()) }, trUi('Use mine', "Utiliser le mien")), out.node, h('p', { class: 'stats' }, trUi('Recent browsers reduce the User-Agent (minor version and model hidden): it is a hint, not proof.', "Les navigateurs récents réduisent le User-Agent (version mineure et modèle masqués) : c'est une indication, pas une preuve.")));
  }

  function qrTool() {
    const out = h('div', { class: 'stack' });
    let level = 'M';
    const inp = area(trUi('Text or address', "Texte ou adresse"), { rows: 3, placeholder: 'https://…', onInput: () => go() });
    getActiveTab().then((t) => { if (t && /^https?:/.test(t.url || '') && !inp.el.value) { inp.el.value = t.url; go(); } });
    let svg = '';
    function go() {
      clear(out);
      const v = inp.el.value;
      if (!v) return;
      let q;
      try { q = makeQr(v, level); } catch (e) { return out.append(h('p', { class: 'notice error' }, icon('alert'), h('span', null, e.message))); }
      svg = qrSvg(q, { scale: 6 });
      out.append(h('div', { class: 'qr-box' }, h('img', { src: 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg), alt: 'QR code', width: 220, height: 220 })),
        h('p', { class: 'stats' }, 'Version ' + q.version + ' · ' + q.size + ' × ' + q.size + ' modules · correction ' + level),
        h('div', { class: 'row wrap' }, h('button', { class: 'btn', onclick: () => png().then((b) => saveExport('qr-code.png', b, 'image/png')) }, icon('download', 14), 'PNG'),
          h('button', { class: 'btn', onclick: () => saveExport('qr-code.svg', svg, 'image/svg+xml;charset=utf-8') }, icon('download', 14), 'SVG'),
          h('button', { class: 'btn', onclick: () => png().then((b) => navigator.clipboard.write([new ClipboardItem({ 'image/png': b })])).then(() => ctx.toast(trUi('Image copied', "Image copiée")), () => ctx.toast(trUi('Copy refused', "Copie refusée"), 'error')) }, icon('copy', 14), trUi('Copy image', "Copier l'image"))));
    }
    const png = () => new Promise((ok) => { const img = new Image(); img.onload = () => { const c = document.createElement('canvas'); c.width = c.height = 600; const g = c.getContext('2d'); g.imageSmoothingEnabled = false; g.drawImage(img, 0, 0, 600, 600); c.toBlob(ok, 'image/png'); }; img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg); });
    const levels = seg([['L', 'L (7 %)'], ['M', 'M (15 %)'], ['Q', 'Q (25 %)'], ['H', 'H (30 %)']], level, (v) => ((level = v), go()));
    return tool(inp.node, h('label', { class: 'field' }, trUi('Error correction', "Correction d'erreurs"), levels), out, h('p', { class: 'stats' }, trUi('Generated in the extension, nothing is sent. The stronger the correction, the better the code survives stains, but the denser it is.', "Généré dans l'extension, rien n'est envoyé. Plus la correction est forte, plus le code résiste aux taches, mais plus il est dense.")));
  }

  // ---------- Assembly ----------
  const builders = { jwt: jwtTool, base64: base64Tool, url: urlTool, json: jsonTool, regex: regexTool, hash: hashTool, time: timeTool, gen: genTool, diff: diffTool, cidr: cidrTool, ua: uaTool, qr: qrTool, ...moreTools({ ctx, area, line, seg, toggle, result, kv, hint, tool, copy }) };
  const built = {};
  const lastOf = {};
  let current = 'json';
  const nav = h('div', { class: 'stack tight toolbox-nav' });
  const panel = h('div', { class: 'toolbox-panel' });
  add(root, h('div', { class: 'toolbox stack' }, nav, panel));

  function show(id) {
    current = id;
    chrome.storage.local.set({ [LAST_KEY]: id });
    clear(nav);
    const g = groupOf(id);
    const list = GROUPS.find(([x]) => x === g)[2];
    add(nav, seg(GROUPS.map(([x, l]) => [x, l]), g, (v) => show(lastOf[v] || GROUPS.find(([x]) => x === v)[2][0][0])), h('div', { class: 'row wrap' }, list.map(([tid, label]) => h('button', { class: 'chip-btn', 'aria-pressed': String(tid === id), onclick: () => show(tid) }, label))));
    lastOf[g] = id;
    if (!built[id]) built[id] = builders[id]();
    clear(panel);
    panel.append(built[id]);
    if (built[id].resume) built[id].resume();
  }

  /** Text or file sent by the home screen: filled in as if it had been typed. */
  function fill(sent) {
    show(builders[sent.tool] ? sent.tool : 'text');
    const node = built[current];
    if (sent.files) return void (node.receive && node.receive(sent.files));
    const el = node.querySelector('textarea, input:not([type=checkbox]):not([type=file])');
    if (!el || sent.text == null) return;
    el.value = sent.text;
    el.dispatchEvent(new Event('input', { bubbles: true }));
  }

  const sent = take('toolbox');
  if (sent) fill(sent);
  else chrome.storage.local.get(LAST_KEY).then((r) => show(builders[r[LAST_KEY]] ? r[LAST_KEY] : current));
  return { unmount() {} };
}
