import { french as uiFrench, trUi } from '../../core/locale.js';
import { createUrlCleaner } from '../url-cleaner/ui.js';
// Toolbox, second part: data, code, security and text. Each function receives the shared building blocks of ui.js.
// A tool can expose node.receive(files) for files dropped on the home screen.
import { h, clear, icon } from '../../core/dom.js';
import { download } from '../../core/export.js';
import { fmtBytes } from '../../core/ui.js';
import { convertData, guessFormat } from './lib/data.js';
import { formatCode, guessLanguage } from './lib/format.js';
import { ESCAPES, HTTP, chmodOctal, chmodText, chmodWarnings, explainCron, hiddenChars, nextRuns, parseChmod, parseCron, searchHttp } from './lib/dev.js';
import { KEY_TYPES, decryptBytes, decryptText, encryptBytes, encryptText, isEncrypted, makeKeys, packFile, parseOtp, signJwt, totp, unpackFile } from './lib/secure.js';
import { MOCK_FIELDS, TRANSFORMS, mockRows, stats, toSql, transform } from './lib/text.js';

const debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };

export function moreTools({ ctx, area, line, seg, toggle, result, kv, hint, tool, copy }) {
  const button = (label, onclick, kind = '', ic = null) => h('button', { class: 'btn' + (kind ? ' ' + kind : ''), onclick }, ic ? icon(ic, 14) : null, label);
  const choice = (label, list, value, on) => h('label', { class: 'field' }, label, h('select', { onchange: (e) => on(e.target.value) }, list.map(([v, l]) => h('option', { value: v, selected: v === value }, l))));
  const textOut = (out, t, name, mime) => out.nodes(h('pre', { class: 'code' }, t.length > 200000 ? t.slice(0, 200000) + '\n…' : t), h('div', { class: 'row' }, button(trUi('Copy', "Copier"), () => copy(t), '', 'copy'), button(trUi('Download', "Télécharger"), () => download(name, t, mime), '', 'download')));

  // ---------- Data ----------
  function convertTool() {
    const st = { from: 'auto', to: 'json', sep: ';', typed: true };
    const out = result(), note = h('p', { class: 'stats' });
    const inp = area(trUi('Data', "Données"), { rows: 8, placeholder: trUi('Paste JSON, YAML or CSV: the format is recognized automatically.', "Colle du JSON, du YAML ou du CSV : le format est reconnu tout seul."), onInput: debounce(() => run(), 150) });
    const pick = h('div');
    const NAMES = { json: 'JSON', yaml: 'YAML', csv: 'CSV' };
    function run() {
      const t = inp.el.value;
      note.textContent = '';
      if (!t.trim()) return out.nodes();
      const from = st.from === 'auto' ? guessFormat(t) : st.from;
      if (from === st.to) { st.to = from === 'json' ? 'yaml' : 'json'; drawTo(); }
      note.textContent = `${NAMES[from]} → ${NAMES[st.to]}`;
      try { textOut(out, convertData(t, from, st.to, st), trUi('data.', "donnees.") + st.to, { json: 'application/json', yaml: 'application/yaml', csv: 'text/csv' }[st.to]); } catch (e) { out.error(e.message); }
    }
    const drawTo = () => { clear(pick); pick.append(h('label', { class: 'field' }, trUi('Convert to', "Convertir en"), seg([['json', 'JSON'], ['yaml', 'YAML'], ['csv', 'CSV']], st.to, (v) => { st.to = v; run(); }))); };
    drawTo();
    return tool(inp.node, pick, note, out.node, h('details', { class: 'foot' }, h('summary', null, 'Options'),
      choice(trUi('Source format', "Format de départ"), [['auto', trUi('Detect', "Reconnaître")], ['json', 'JSON'], ['yaml', 'YAML'], ['csv', 'CSV']], st.from, (v) => { st.from = v; run(); }),
      choice(trUi('Separator of the created CSV', "Séparateur du CSV créé"), [[';', trUi('Semicolon (European Excel)', "Point-virgule (Excel français)")], [',', trUi('Comma', "Virgule")], ['\t', trUi('Tab', "Tabulation")]], st.sep, (v) => { st.sep = v; run(); }),
      toggle(trUi('Read numbers in the CSV as numbers', "Lire les nombres du CSV comme des nombres"), true, (v) => { st.typed = v; run(); })));
  }

  function formatTool() {
    const st = { lang: 'auto', mode: 'format' };
    const out = result();
    const inp = area('Code', { rows: 8, placeholder: trUi('SQL, HTML, XML or CSS', "SQL, HTML, XML ou CSS"), onInput: debounce(() => run(), 150) });
    const run = () => {
      const t = inp.el.value;
      if (!t.trim()) return out.nodes();
      const lang = st.lang === 'auto' ? guessLanguage(t) : st.lang;
      try { const r = formatCode(t, lang, { minify: st.mode === 'minify' }); textOut(out, r, 'code.' + lang, 'text/plain'); out.node.prepend(hint(`${lang.toUpperCase()} · ${fmtBytes(new Blob([t]).size)} → ${fmtBytes(new Blob([r]).size)}`)); } catch (e) { out.error(e.message); }
    };
    return tool(inp.node, seg([['format', trUi('Format', "Mettre en forme")], ['minify', trUi('Minify', "Réduire")]], st.mode, (v) => { st.mode = v; run(); }),
      choice(trUi('Language', "Langage"), [['auto', trUi('Detect', "Reconnaître")], ['sql', 'SQL'], ['html', 'HTML'], ['xml', 'XML / SVG'], ['css', 'CSS']], st.lang, (v) => { st.lang = v; run(); }), out.node, hint(trUi('For JSON, use the JSON tab. Strings and comments are not changed.', "Pour le JSON, utilise l'onglet JSON. Les chaînes et les commentaires ne sont pas modifiés.")));
  }

  function entitiesTool() {
    const st = { kind: 'html', mode: 'encode' };
    const out = result();
    const inp = area(trUi('Text', "Texte"), { rows: 5, onInput: () => run() });
    const run = () => {
      const t = inp.el.value;
      if (!t) return out.nodes();
      try { out.text(ESCAPES[st.kind][st.mode === 'encode' ? 'enc' : 'dec'](t)); } catch (e) { out.error(e.message === 'The encoded data was not valid.' || e instanceof TypeError ? trUi('These bytes do not form UTF-8 text.', "Ces octets ne forment pas un texte UTF-8.") : e.message); }
      const bad = hiddenChars(t);
      if (bad.length) out.node.append(h('p', { class: 'notice' }, icon('alert'), h('span', null, trUi('Invisible characters: ', "Caractères invisibles : ") + bad.map((b) => `${b.name} (${b.code}) × ${b.count}`).join(', ') + '.')));
    };
    return tool(inp.node, seg([['encode', trUi('Encode', "Encoder")], ['decode', trUi('Decode', "Décoder")]], st.mode, (v) => { st.mode = v; run(); }), choice(trUi('For', "Pour"), Object.entries(ESCAPES).map(([k, v]) => [k, v.label]), st.kind, (v) => { st.kind = v; run(); }), out.node);
  }

  // ---------- System ----------
  function cronTool() {
    const out = result();
    const inp = line('Expression', { placeholder: '*/15 8-18 * * 1-5', onInput: () => run() });
    const run = () => {
      const t = inp.el.value;
      if (!t.trim()) return out.nodes();
      try {
        const c = parseCron(t), next = nextRuns(c, 5);
        out.nodes(h('p', { class: 'big-line' }, explainCron(c)), next.length ? h('div', { class: 'stack' }, h('b', null, trUi('Next runs (this computer\'s time)', "Prochaines fois (heure de cet ordinateur)")), h('ul', { class: 'plain' }, next.map((d) => h('li', null, d.toLocaleString(trUi('en-GB', "fr-FR"), { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' }))))) : c.reboot ? null : h('p', { class: 'notice' }, trUi('This date never happens.', "Cette date n'arrive jamais.")));
      } catch (e) { out.error(e.message); }
    };
    const ex = [['*/5 * * * *', trUi('Every 5 min', "Toutes les 5 min")], ['0 * * * *', trUi('Every hour', "Chaque heure")], ['0 3 * * *', trUi('Every night at 3 am', "Chaque nuit à 3 h")], ['0 9 * * 1-5', trUi('Weekdays at 9 am', "En semaine à 9 h")], ['0 8 * * 1', trUi('Mondays at 8 am', "Le lundi à 8 h")], ['0 0 1 * *', trUi('1st of the month', "Le 1er du mois")]];
    return tool(inp.node, h('div', { class: 'row wrap' }, ex.map(([v, l]) => h('button', { class: 'chip-btn', title: v, onclick: () => { inp.el.value = v; run(); } }, l))), out.node, hint(trUi('Many hosts (Vercel, GitHub Actions) run tasks in UTC, not in your local time.', "Beaucoup d'hébergeurs (Vercel, GitHub Actions) exécutent les tâches à l'heure UTC, pas à l'heure française.")));
  }

  function httpTool() {
    const box = h('div', { class: 'stack' });
    const inp = line(trUi('Code or word', "Code ou mot"), { placeholder: trUi('404, 5xx, redirect…', "404, 5xx, redirection…"), onInput: () => run() });
    const FAM = { 1: 'Information', 2: trUi('Success', "Succès"), 3: trUi('Redirect', "Redirection"), 4: trUi('Client error', "Erreur côté client"), 5: trUi('Server error', "Erreur côté serveur") };
    const run = () => {
      const list = inp.el.value.trim() ? searchHttp(inp.el.value) : HTTP;
      clear(box);
      if (!list.length) return box.append(h('p', { class: 'notice' }, trUi('No matching code.', "Aucun code ne correspond.")));
      for (const f of [1, 2, 3, 4, 5]) { const l = list.filter((x) => Math.floor(x.code / 100) === f); if (l.length) box.append(h('b', null, FAM[f]), h('div', { class: 'kv' }, l.map((x) => h('div', { class: 'kv-row' }, h('span', { class: 'k' }, h('b', null, String(x.code)), ' ' + x.name), h('span', { class: 'v' }, x.why))))); }
    };
    run();
    return tool(inp.node, box);
  }

  function chmodTool() {
    let n = 0o644;
    const out = h('div', { class: 'stack' });
    const inp = line(trUi('Permissions', "Droits"), { placeholder: trUi('755 or rwxr-xr-x', "755 ou rwxr-xr-x"), value: '644', onInput: (v) => { try { n = parseChmod(v); draw(); } catch { clear(out); if (v.trim().length > 2) out.append(h('p', { class: 'notice error' }, icon('alert'), h('span', null, trUi('Write 755, 4755 or rwxr-xr-x.', "Écris 755, 4755 ou rwxr-xr-x.")))); } } });
    const draw = () => {
      clear(out);
      const bit = (b, label) => h('td', null, h('input', { type: 'checkbox', checked: !!(n & b), 'aria-label': label, onchange: () => { n ^= b; inp.el.value = chmodOctal(n); draw(); } }));
      out.append(h('div', { class: 'tbl-wrap' }, h('table', null, h('thead', null, h('tr', null, ['', trUi('Read', "Lire"), trUi('Write', "Écrire"), trUi('Execute', "Exécuter")].map((x) => h('th', null, x)))), h('tbody', null, [[trUi('Owner', "Propriétaire"), 6], [trUi('Group', "Groupe"), 3], [trUi('Everyone', "Tout le monde"), 0]].map(([l, s]) => h('tr', null, h('td', null, l), bit(4 << s, l + trUi(': read', " : lire")), bit(2 << s, l + trUi(': write', " : écrire")), bit(1 << s, l + trUi(': execute', " : exécuter"))))))),
        kv([['Octal', chmodOctal(n)], [trUi('Symbolic', "Symbolique"), chmodText(n)], [trUi('Command', "Commande"), (uiFrench ? `chmod ${chmodOctal(n)} fichier` : `chmod ${chmodOctal(n)} file`)]], true), ...chmodWarnings(n).map((w) => h('p', { class: 'notice' }, icon('alert'), h('span', null, w))));
    };
    draw();
    return tool(inp.node, h('div', { class: 'row wrap' }, [['644', trUi('File', "Fichier")], ['755', trUi('Folder or script', "Dossier ou script")], ['600', trUi('Private key, .env', "Clé privée, .env")], ['700', trUi('Private folder', "Dossier privé")]].map(([v, l]) => h('button', { class: 'chip-btn', onclick: () => { inp.el.value = v; n = parseChmod(v); draw(); } }, v + ' · ' + l))), out);
  }

  // ---------- Security ----------
  function totpTool() {
    const out = result();
    let o = null, timer = null;
    const inp = line(trUi('Secret key or otpauth:// address', "Clé secrète ou adresse otpauth://"), { placeholder: 'JBSW Y3DP EHPK 3PXP', type: 'password', onInput: () => start() });
    inp.el.autocomplete = 'off';
    const tick = async () => {
      // The tool was closed: nothing left to refresh.
      if (!o || (!out.node.isConnected && timer)) { clearInterval(timer); timer = null; return; }
      try {
        const r = await totp(o), next = await totp(o, Date.now() + o.period * 1000);
        out.nodes(h('div', { class: 'otp' }, h('button', { class: 'otp-code', title: trUi('Copy', "Copier"), onclick: () => copy(r.code) }, r.code.replace(/^(\d{3})(\d{3})$/, '$1 $2')), h('span', { class: 'stats' }, (uiFrench ? `${r.left} s · ensuite ${next.code}` : `${r.left} s left · next ${next.code}`))), o.issuer || o.label ? hint([o.issuer, o.label].filter(Boolean).join(' · ')) : null);
      } catch (e) { clearInterval(timer); out.error(e.message); }
    };
    function start() {
      clearInterval(timer);
      timer = null;
      if (!inp.el.value.trim()) { o = null; return out.nodes(); }
      try { o = parseOtp(inp.el.value); } catch (e) { o = null; return out.error(e.message); }
      tick().then(() => { if (o && !timer) timer = setInterval(tick, 1000); });
    }
    const node = tool(inp.node, toggle(trUi('Show key', "Afficher la clé"), false, (v) => (inp.el.type = v ? 'text' : 'password')), out.node, hint(trUi('To test a site\'s two-factor authentication. The key is not saved: keep your real accounts in a dedicated app.', "Pour tester la double authentification d'un site. La clé n'est pas enregistrée : garde tes vrais comptes dans une application dédiée.")));
    node.resume = () => { if (o && !timer) start(); };
    return node;
  }

  function jwtGenTool() {
    const st = { alg: 'HS256' };
    const out = result();
    const now = () => Math.floor(Date.now() / 1000);
    const pay = area(trUi('Payload (JSON)', "Charge utile (JSON)"), { rows: 7, value: JSON.stringify({ sub: '42', name: trUi('Jane Doe', "Camille Martin"), iat: now(), exp: now() + 3600 }, null, 2), onInput: () => run() });
    const sec = line('Secret', { placeholder: trUi('test secret', "secret de test"), onInput: () => run() });
    async function run() {
      if (!sec.el.value) return out.nodes(hint(trUi('Enter a secret to sign the token.', "Indique un secret pour signer le jeton.")));
      let p;
      try { p = JSON.parse(pay.el.value); } catch (e) { return out.error(trUi('Invalid JSON: ', "JSON invalide : ") + e.message); }
      try { out.text(await signJwt(p, sec.el.value, st.alg)); if (new TextEncoder().encode(sec.el.value).length < 32) out.node.append(hint(trUi('Short secret: in production, use at least 32 random bytes (Generators tab).', "Secret court : en production, prends au moins 32 octets aléatoires (onglet Générateurs)."))); } catch (e) { out.error(e.message); }
    }
    const exp = (s) => { try { const p = JSON.parse(pay.el.value); Object.assign(p, { iat: now(), exp: now() + s }); pay.el.value = JSON.stringify(p, null, 2); run(); } catch { ctx.toast(trUi('Fix the JSON first', "Corrige d'abord le JSON"), 'error'); } };
    run();
    return tool(pay.node, h('div', { class: 'row wrap' }, [[trUi('Expired', "Expiré"), -3600], ['1 h', 3600], ['24 h', 86400], [trUi('30 days', "30 jours"), 2592000]].map(([l, s]) => h('button', { class: 'chip-btn', onclick: () => exp(s) }, l))), sec.node, seg([['HS256', 'HS256'], ['HS384', 'HS384'], ['HS512', 'HS512']], st.alg, (v) => { st.alg = v; run(); }), out.node);
  }

  function keysTool() {
    let type = 'ed25519';
    const out = h('div', { class: 'stack' });
    const com = line(trUi('Key name (optional)', "Nom de la clé (facultatif)"), { placeholder: trUi('laptop, server…', "portable, serveur…") });
    const make = async () => {
      clear(out);
      out.append(h('p', { class: 'notice' }, trUi('Creating…', "Création en cours…")));
      try {
        const k = await makeKeys(type, com.el.value);
        clear(out);
        const reveal = h('pre', { class: 'code', hidden: true }, k.private);
        out.append(h('b', null, trUi('Public key (to share)', "Clé publique (à partager)")), h('pre', { class: 'code' }, k.public), h('div', { class: 'row wrap' }, button(trUi('Copy', "Copier"), () => copy(k.public.trim()), '', 'copy'), button(k.files[0], () => download(k.files[0], k.public, 'application/octet-stream'), '', 'download')),
          h('b', null, trUi('Private key (keep it to yourself)', "Clé privée (à garder pour toi)")), reveal, h('div', { class: 'row wrap' }, button(k.files[1], () => download(k.files[1], k.private, 'application/octet-stream'), 'primary', 'download'), button(trUi('Show', "Afficher"), (e) => { reveal.hidden = !reveal.hidden; e.target.textContent = reveal.hidden ? trUi('Show', "Afficher") : trUi('Hide', "Masquer"); }), button(trUi('Copy', "Copier"), () => copy(k.private), '', 'copy')),
          k.fingerprint ? hint(trUi('Fingerprint: ', "Empreinte : ") + k.fingerprint) : '', /ssh|ed/.test(type) ? hint(trUi('Store the private key in ~/.ssh with 600 permissions. It has no passphrase: "ssh-keygen -p -f ', "Range la clé privée dans ~/.ssh avec les droits 600. Elle n'a pas de phrase secrète : « ssh-keygen -p -f ") + k.files[1] + trUi(' " adds one.', " » en ajoute une.")) : '');
      } catch (e) { clear(out); out.append(h('p', { class: 'notice error' }, icon('alert'), h('span', null, e.message))); }
    };
    return tool(choice('Type', KEY_TYPES, type, (v) => (type = v)), com.node, button(trUi('Create key pair', "Créer la paire de clés"), make, 'primary'), out, hint(trUi('Created in the extension and never saved: download it before leaving.', "Créée dans l'extension et jamais enregistrée : télécharge-la avant de quitter.")));
  }

  function aesTool() {
    const st = { mode: 'encrypt', file: null, busy: false };
    const out = result();
    const inp = area(trUi('Text', "Texte"), { rows: 5 });
    const pass = line(trUi('Password', "Mot de passe"), { type: 'password' });
    pass.el.autocomplete = 'new-password';
    const name = h('span', { class: 'stats grow' });
    const file = h('input', { type: 'file', hidden: true, onchange: () => { if (file.files[0]) setFile(file.files[0]); file.value = ''; } });
    const tabs = h('div');
    const drawTabs = () => { clear(tabs); tabs.append(seg([['encrypt', trUi('Encrypt', "Chiffrer")], ['decrypt', trUi('Decrypt', "Déchiffrer")]], st.mode, (v) => { st.mode = v; out.nodes(); })); };
    async function setFile(f) {
      st.file = f;
      inp.node.hidden = !!f;
      drop.hidden = !f;
      name.textContent = f ? f.name + ' · ' + fmtBytes(f.size) : '';
      if (f && isEncrypted(new Uint8Array(await f.slice(0, 64).arrayBuffer()))) { st.mode = 'decrypt'; drawTabs(); }
    }
    const drop = button(trUi('Back to text', "Revenir au texte"), () => setFile(null));
    drop.hidden = true;
    const go = async () => {
      if (st.busy) return;
      st.busy = true;
      out.nodes(h('p', { class: 'notice' }, st.mode === 'encrypt' ? trUi('Encrypting…', "Chiffrement…") : trUi('Decrypting…', "Déchiffrement…")));
      const enc = st.mode === 'encrypt', p = pass.el.value;
      try {
        if (st.file) {
          if (st.file.size > 500 * 1048576) throw new Error(trUi('File too large (500 MB at most).', "Fichier trop gros (500 Mo au plus)."));
          const b = new Uint8Array(await st.file.arrayBuffer());
          if (enc) download(st.file.name + '.wuenc', await encryptBytes(packFile(st.file.name, b), p), 'application/octet-stream');
          else { const f = unpackFile(await decryptBytes(b, p)); download(f.name, f.bytes, 'application/octet-stream'); }
          out.nodes(h('p', { class: 'notice' }, icon('check'), h('span', null, enc ? trUi('Encrypted file downloaded. The original is not deleted.', "Fichier chiffré téléchargé. L'original n'est pas effacé.") : trUi('Decrypted file downloaded.', "Fichier déchiffré téléchargé."))));
        } else {
          if (!inp.el.value) throw new Error(trUi('Write or paste a text, or choose a file.', "Écris ou colle un texte, ou choisis un fichier."));
          let t = inp.el.value;
          if (!enc) { try { t = await decryptText(t, p); } catch (e) { throw new Error(/Base64/.test(e.message) ? trUi('This text was not encrypted by Web-utils.', "Ce texte n'a pas été chiffré par Web-utils.") : e.message); } } else t = await encryptText(t, p);
          out.text(t);
        }
      } catch (e) { out.error(e.message); }
      st.busy = false;
    };
    pass.el.addEventListener('keydown', (e) => e.key === 'Enter' && go());
    drawTabs();
    const node = tool(tabs, inp.node, h('div', { class: 'row wrap' }, button(trUi('Choose a file', "Choisir un fichier"), () => file.click(), '', 'upload'), name, drop), file, pass.node, button(trUi('Run', "Lancer"), go, 'primary'), out.node, hint(trUi('AES-256. Without the password, the content is lost for good: there is no way to recover it.', "AES-256. Sans le mot de passe, le contenu est perdu pour de bon : il n'existe aucun moyen de le retrouver.")));
    node.receive = (files) => setFile(files[0]);
    return node;
  }

  // ---------- Text ----------
  function textTool() {
    const info = h('div', { class: 'stack' }), past = [];
    const inp = area(trUi('Text', "Texte"), { rows: 9, mono: false, onInput: () => count() });
    const undo = button(trUi('Cancel', "Annuler"), () => { if (past.length) { inp.el.value = past.pop(); count(); } });
    const count = () => {
      clear(info);
      undo.disabled = !past.length;
      const t = inp.el.value;
      if (!t) return;
      const s = stats(t);
      info.append(h('div', { class: 'stats-row' }, [[s.words, trUi('words', "mots")], [s.chars, trUi('characters', "caractères")], [s.noSpaces, trUi('without spaces', "sans espaces")], [s.lines, trUi('lines', "lignes")], [s.minutes < 1 ? '< 1 min' : Math.round(s.minutes) + ' min', trUi('read', "lecture")]].map(([v, l]) => h('div', { class: 'stat' }, h('b', null, String(v)), h('span', null, l)))),
        hint((uiFrench ? `${s.sentences} phrase(s) · ${s.paragraphs} paragraphe(s) · ${fmtBytes(s.bytes)} · ${Math.ceil(s.chars / 160)} SMS` : `${s.sentences} sentence(s) · ${s.paragraphs} paragraph(s) · ${fmtBytes(s.bytes)} · ${Math.ceil(s.chars / 160)} SMS`) + (s.top.length ? trUi(' · frequent words: ', " · mots fréquents : ") + s.top.map(([w, n]) => w + ' (' + n + ')').join(', ') : '')));
    };
    const apply = (id) => { const b = inp.el.value; if (!b) return; const a = transform(id, b); if (a === b) return ctx.toast(trUi('Nothing to change', "Rien à changer")); past.push(b); if (past.length > 30) past.shift(); inp.el.value = a; count(); };
    count();
    return tool(inp.node, h('div', { class: 'row' }, button(trUi('Copy', "Copier"), () => copy(inp.el.value), 'primary', 'copy'), undo), info,
      TRANSFORMS.map(([g, l]) => h('div', { class: 'stack tight' }, h('span', { class: 'stats' }, g), h('div', { class: 'row wrap' }, l.map(([id, label]) => h('button', { class: 'chip-btn', onclick: () => apply(id) }, label))))));
  }

  function mockTool() {
    const st = { fields: new Set(['id', trUi('first_name', "prenom"), trUi('last_name', "nom"), 'email', trUi('city', "ville")]), n: 10, as: 'json' };
    const out = result();
    let rows = [];
    const show = () => { const keep = rows.map((r) => r); const t = st.as === 'json' ? JSON.stringify(keep, null, 2) : st.as === 'sql' ? toSql(keep) : convertData(JSON.stringify(keep), 'json', 'csv', { sep: ';' }); if (keep.length) textOut(out, t, trUi('test-data.', "donnees-test.") + st.as, 'text/plain'); else out.nodes(); };
    const make = () => { rows = st.fields.size ? mockRows(MOCK_FIELDS.map(([k]) => k).filter((k) => st.fields.has(k)), st.n) : []; show(); };
    make();
    return tool(h('div', { class: 'row wrap' }, MOCK_FIELDS.map(([k, l]) => h('button', { class: 'chip-btn', 'aria-pressed': String(st.fields.has(k)), onclick: (e) => { const on = !st.fields.has(k); if (on) st.fields.add(k); else st.fields.delete(k); e.target.setAttribute('aria-pressed', String(on)); make(); } }, l))),
      h('div', { class: 'row' }, h('label', { class: 'field' }, trUi('Lines', "Lignes"), h('input', { type: 'number', min: 1, max: 5000, value: st.n, oninput: (e) => { st.n = Math.min(5000, Math.max(1, +e.target.value || 1)); make(); } })), h('div', { class: 'grow' }, seg([['json', 'JSON'], ['csv', 'CSV'], ['sql', 'SQL']], st.as, (v) => { st.as = v; show(); })), button(trUi('Other data', "Autres données"), make, '', 'refresh')), out.node,
      hint(trUi('Made-up people. Emails (example.com) and phone numbers (reserved for fiction) reach nobody.', "Personnes inventées. Les e-mails (example.com) et les téléphones (numéros réservés à la fiction) ne joignent personne.")));
  }

  return { convert: convertTool, format: formatTool, entities: entitiesTool, cron: cronTool, http: httpTool, chmod: chmodTool, totp: totpTool, jwtgen: jwtGenTool, keys: keysTool, aes: aesTool, text: textTool, links: () => createUrlCleaner(ctx), mock: mockTool };
}
