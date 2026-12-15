// Boîte à outils, deuxième partie : données, code, sécurité et texte. Chaque fonction reçoit les briques communes de ui.js.
// Un outil peut exposer node.receive(files) pour les fichiers déposés sur l'accueil.
import { h, clear, icon } from '../../core/dom.js';
import { download } from '../../core/export.js';
import { fmtBytes } from '../../core/ui.js';
import { convertData, guessFormat } from './lib/data.js';
import { formatCode, guessLanguage } from './lib/format.js';
import { ESCAPES, HTTP, chmodOctal, chmodText, chmodWarnings, explainCron, hiddenChars, nextRuns, parseChmod, parseCron, searchHttp } from './lib/dev.js';
import { KEY_TYPES, decryptBytes, decryptText, encryptBytes, encryptText, isEncrypted, makeKeys, packFile, parseOtp, signJwt, totp, unpackFile } from './lib/secure.js';
import { MOCK_FIELDS, TRANSFORMS, cleanText, mockRows, stats, toSql, transform } from './lib/text.js';

const debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };

export function moreTools({ ctx, area, line, seg, toggle, result, kv, hint, tool, copy }) {
  const button = (label, onclick, kind = '', ic = null) => h('button', { class: 'btn' + (kind ? ' ' + kind : ''), onclick }, ic ? icon(ic, 14) : null, label);
  const choice = (label, list, value, on) => h('label', { class: 'field' }, label, h('select', { onchange: (e) => on(e.target.value) }, list.map(([v, l]) => h('option', { value: v, selected: v === value }, l))));
  const textOut = (out, t, name, mime) => out.nodes(h('pre', { class: 'code' }, t.length > 200000 ? t.slice(0, 200000) + '\n…' : t), h('div', { class: 'row' }, button('Copier', () => copy(t), '', 'copy'), button('Télécharger', () => download(name, t, mime), '', 'download')));

  // ---------- Données ----------
  function convertTool() {
    const st = { from: 'auto', to: 'json', sep: ';', typed: true };
    const out = result(), note = h('p', { class: 'stats' });
    const inp = area('Données', { rows: 8, placeholder: 'Colle du JSON, du YAML ou du CSV : le format est reconnu tout seul.', onInput: debounce(() => run(), 150) });
    const pick = h('div');
    const NAMES = { json: 'JSON', yaml: 'YAML', csv: 'CSV' };
    function run() {
      const t = inp.el.value;
      note.textContent = '';
      if (!t.trim()) return out.nodes();
      const from = st.from === 'auto' ? guessFormat(t) : st.from;
      if (from === st.to) { st.to = from === 'json' ? 'yaml' : 'json'; drawTo(); }
      note.textContent = `${NAMES[from]} → ${NAMES[st.to]}`;
      try { textOut(out, convertData(t, from, st.to, st), 'donnees.' + st.to, { json: 'application/json', yaml: 'application/yaml', csv: 'text/csv' }[st.to]); } catch (e) { out.error(e.message); }
    }
    const drawTo = () => { clear(pick); pick.append(h('label', { class: 'field' }, 'Convertir en', seg([['json', 'JSON'], ['yaml', 'YAML'], ['csv', 'CSV']], st.to, (v) => { st.to = v; run(); }))); };
    drawTo();
    return tool(inp.node, pick, note, out.node, h('details', { class: 'foot' }, h('summary', null, 'Options'),
      choice('Format de départ', [['auto', 'Reconnaître'], ['json', 'JSON'], ['yaml', 'YAML'], ['csv', 'CSV']], st.from, (v) => { st.from = v; run(); }),
      choice('Séparateur du CSV créé', [[';', 'Point-virgule (Excel français)'], [',', 'Virgule'], ['\t', 'Tabulation']], st.sep, (v) => { st.sep = v; run(); }),
      toggle('Lire les nombres du CSV comme des nombres', true, (v) => { st.typed = v; run(); })));
  }

  function formatTool() {
    const st = { lang: 'auto', mode: 'format' };
    const out = result();
    const inp = area('Code', { rows: 8, placeholder: 'SQL, HTML, XML ou CSS', onInput: debounce(() => run(), 150) });
    const run = () => {
      const t = inp.el.value;
      if (!t.trim()) return out.nodes();
      const lang = st.lang === 'auto' ? guessLanguage(t) : st.lang;
      try { const r = formatCode(t, lang, { minify: st.mode === 'minify' }); textOut(out, r, 'code.' + lang, 'text/plain'); out.node.prepend(hint(`${lang.toUpperCase()} · ${fmtBytes(new Blob([t]).size)} → ${fmtBytes(new Blob([r]).size)}`)); } catch (e) { out.error(e.message); }
    };
    return tool(inp.node, seg([['format', 'Mettre en forme'], ['minify', 'Réduire']], st.mode, (v) => { st.mode = v; run(); }),
      choice('Langage', [['auto', 'Reconnaître'], ['sql', 'SQL'], ['html', 'HTML'], ['xml', 'XML / SVG'], ['css', 'CSS']], st.lang, (v) => { st.lang = v; run(); }), out.node, hint('Pour le JSON, utilise l\'onglet JSON. Les chaînes et les commentaires ne sont pas modifiés.'));
  }

  function entitiesTool() {
    const st = { kind: 'html', mode: 'encode' };
    const out = result();
    const inp = area('Texte', { rows: 5, onInput: () => run() });
    const run = () => {
      const t = inp.el.value;
      if (!t) return out.nodes();
      try { out.text(ESCAPES[st.kind][st.mode === 'encode' ? 'enc' : 'dec'](t)); } catch (e) { out.error(e.message === 'The encoded data was not valid.' || e instanceof TypeError ? 'Ces octets ne forment pas un texte UTF-8.' : e.message); }
      const bad = hiddenChars(t);
      if (bad.length) out.node.append(h('p', { class: 'notice' }, icon('alert'), h('span', null, 'Caractères invisibles : ' + bad.map((b) => `${b.name} (${b.code}) × ${b.count}`).join(', ') + '.')));
    };
    return tool(inp.node, seg([['encode', 'Encoder'], ['decode', 'Décoder']], st.mode, (v) => { st.mode = v; run(); }), choice('Pour', Object.entries(ESCAPES).map(([k, v]) => [k, v.label]), st.kind, (v) => { st.kind = v; run(); }), out.node);
  }

  // ---------- Système ----------
  function cronTool() {
    const out = result();
    const inp = line('Expression', { placeholder: '*/15 8-18 * * 1-5', onInput: () => run() });
    const run = () => {
      const t = inp.el.value;
      if (!t.trim()) return out.nodes();
      try {
        const c = parseCron(t), next = nextRuns(c, 5);
        out.nodes(h('p', { class: 'big-line' }, explainCron(c)), next.length ? h('div', { class: 'stack' }, h('b', null, 'Prochaines fois (heure de cet ordinateur)'), h('ul', { class: 'plain' }, next.map((d) => h('li', null, d.toLocaleString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' }))))) : c.reboot ? null : h('p', { class: 'notice' }, 'Cette date n\'arrive jamais.'));
      } catch (e) { out.error(e.message); }
    };
    const ex = [['*/5 * * * *', 'Toutes les 5 min'], ['0 * * * *', 'Chaque heure'], ['0 3 * * *', 'Chaque nuit à 3 h'], ['0 9 * * 1-5', 'En semaine à 9 h'], ['0 8 * * 1', 'Le lundi à 8 h'], ['0 0 1 * *', 'Le 1er du mois']];
    return tool(inp.node, h('div', { class: 'row wrap' }, ex.map(([v, l]) => h('button', { class: 'chip-btn', title: v, onclick: () => { inp.el.value = v; run(); } }, l))), out.node, hint('Beaucoup d\'hébergeurs (Vercel, GitHub Actions) exécutent les tâches à l\'heure UTC, pas à l\'heure française.'));
  }

  function httpTool() {
    const box = h('div', { class: 'stack' });
    const inp = line('Code ou mot', { placeholder: '404, 5xx, redirection…', onInput: () => run() });
    const FAM = { 1: 'Information', 2: 'Succès', 3: 'Redirection', 4: 'Erreur côté client', 5: 'Erreur côté serveur' };
    const run = () => {
      const list = inp.el.value.trim() ? searchHttp(inp.el.value) : HTTP;
      clear(box);
      if (!list.length) return box.append(h('p', { class: 'notice' }, 'Aucun code ne correspond.'));
      for (const f of [1, 2, 3, 4, 5]) { const l = list.filter((x) => Math.floor(x.code / 100) === f); if (l.length) box.append(h('b', null, FAM[f]), h('div', { class: 'kv' }, l.map((x) => h('div', { class: 'kv-row' }, h('span', { class: 'k' }, h('b', null, String(x.code)), ' ' + x.name), h('span', { class: 'v' }, x.why))))); }
    };
    run();
    return tool(inp.node, box);
  }

  function chmodTool() {
    let n = 0o644;
    const out = h('div', { class: 'stack' });
    const inp = line('Droits', { placeholder: '755 ou rwxr-xr-x', value: '644', onInput: (v) => { try { n = parseChmod(v); draw(); } catch { clear(out); if (v.trim().length > 2) out.append(h('p', { class: 'notice error' }, icon('alert'), h('span', null, 'Écris 755, 4755 ou rwxr-xr-x.'))); } } });
    const draw = () => {
      clear(out);
      const bit = (b, label) => h('td', null, h('input', { type: 'checkbox', checked: !!(n & b), 'aria-label': label, onchange: () => { n ^= b; inp.el.value = chmodOctal(n); draw(); } }));
      out.append(h('div', { class: 'tbl-wrap' }, h('table', null, h('thead', null, h('tr', null, ['', 'Lire', 'Écrire', 'Exécuter'].map((x) => h('th', null, x)))), h('tbody', null, [['Propriétaire', 6], ['Groupe', 3], ['Tout le monde', 0]].map(([l, s]) => h('tr', null, h('td', null, l), bit(4 << s, l + ' : lire'), bit(2 << s, l + ' : écrire'), bit(1 << s, l + ' : exécuter')))))),
        kv([['Octal', chmodOctal(n)], ['Symbolique', chmodText(n)], ['Commande', `chmod ${chmodOctal(n)} fichier`]], true), ...chmodWarnings(n).map((w) => h('p', { class: 'notice' }, icon('alert'), h('span', null, w))));
    };
    draw();
    return tool(inp.node, h('div', { class: 'row wrap' }, [['644', 'Fichier'], ['755', 'Dossier ou script'], ['600', 'Clé privée, .env'], ['700', 'Dossier privé']].map(([v, l]) => h('button', { class: 'chip-btn', onclick: () => { inp.el.value = v; n = parseChmod(v); draw(); } }, v + ' · ' + l))), out);
  }

  // ---------- Sécurité ----------
  function totpTool() {
    const out = result();
    let o = null, timer = null;
    const inp = line('Clé secrète ou adresse otpauth://', { placeholder: 'JBSW Y3DP EHPK 3PXP', type: 'password', onInput: () => start() });
    inp.el.autocomplete = 'off';
    const tick = async () => {
      // L'outil a été fermé : plus rien à rafraîchir.
      if (!o || (!out.node.isConnected && timer)) { clearInterval(timer); timer = null; return; }
      try {
        const r = await totp(o), next = await totp(o, Date.now() + o.period * 1000);
        out.nodes(h('div', { class: 'otp' }, h('button', { class: 'otp-code', title: 'Copier', onclick: () => copy(r.code) }, r.code.replace(/^(\d{3})(\d{3})$/, '$1 $2')), h('span', { class: 'stats' }, `encore ${r.left} s · ensuite ${next.code}`)), o.issuer || o.label ? hint([o.issuer, o.label].filter(Boolean).join(' · ')) : null);
      } catch (e) { clearInterval(timer); out.error(e.message); }
    };
    function start() {
      clearInterval(timer);
      timer = null;
      if (!inp.el.value.trim()) { o = null; return out.nodes(); }
      try { o = parseOtp(inp.el.value); } catch (e) { o = null; return out.error(e.message); }
      tick().then(() => { if (o && !timer) timer = setInterval(tick, 1000); });
    }
    const node = tool(inp.node, toggle('Afficher la clé', false, (v) => (inp.el.type = v ? 'text' : 'password')), out.node, hint('Pour tester la double authentification d\'un site. La clé n\'est pas enregistrée : garde tes vrais comptes dans une application dédiée.'));
    node.resume = () => { if (o && !timer) start(); };
    return node;
  }

  function jwtGenTool() {
    const st = { alg: 'HS256' };
    const out = result();
    const now = () => Math.floor(Date.now() / 1000);
    const pay = area('Charge utile (JSON)', { rows: 7, value: JSON.stringify({ sub: '42', name: 'Camille Martin', iat: now(), exp: now() + 3600 }, null, 2), onInput: () => run() });
    const sec = line('Secret', { placeholder: 'secret de test', onInput: () => run() });
    async function run() {
      if (!sec.el.value) return out.nodes(hint('Indique un secret pour signer le jeton.'));
      let p;
      try { p = JSON.parse(pay.el.value); } catch (e) { return out.error('JSON invalide : ' + e.message); }
      try { out.text(await signJwt(p, sec.el.value, st.alg)); if (new TextEncoder().encode(sec.el.value).length < 32) out.node.append(hint('Secret court : en production, prends au moins 32 octets aléatoires (onglet Générateurs).')); } catch (e) { out.error(e.message); }
    }
    const exp = (s) => { try { const p = JSON.parse(pay.el.value); Object.assign(p, { iat: now(), exp: now() + s }); pay.el.value = JSON.stringify(p, null, 2); run(); } catch { ctx.toast('Corrige d\'abord le JSON', 'error'); } };
    run();
    return tool(pay.node, h('div', { class: 'row wrap' }, [['Expiré', -3600], ['1 h', 3600], ['24 h', 86400], ['30 jours', 2592000]].map(([l, s]) => h('button', { class: 'chip-btn', onclick: () => exp(s) }, l))), sec.node, seg([['HS256', 'HS256'], ['HS384', 'HS384'], ['HS512', 'HS512']], st.alg, (v) => { st.alg = v; run(); }), out.node);
  }

  function keysTool() {
    let type = 'ed25519';
    const out = h('div', { class: 'stack' });
    const com = line('Nom de la clé (facultatif)', { placeholder: 'portable, serveur…' });
    const make = async () => {
      clear(out);
      out.append(h('p', { class: 'notice' }, 'Création en cours…'));
      try {
        const k = await makeKeys(type, com.el.value);
        clear(out);
        const reveal = h('pre', { class: 'code', hidden: true }, k.private);
        out.append(h('b', null, 'Clé publique (à partager)'), h('pre', { class: 'code' }, k.public), h('div', { class: 'row wrap' }, button('Copier', () => copy(k.public.trim()), '', 'copy'), button(k.files[0], () => download(k.files[0], k.public, 'application/octet-stream'), '', 'download')),
          h('b', null, 'Clé privée (à garder pour toi)'), reveal, h('div', { class: 'row wrap' }, button(k.files[1], () => download(k.files[1], k.private, 'application/octet-stream'), 'primary', 'download'), button('Afficher', (e) => { reveal.hidden = !reveal.hidden; e.target.textContent = reveal.hidden ? 'Afficher' : 'Masquer'; }), button('Copier', () => copy(k.private), '', 'copy')),
          k.fingerprint ? hint('Empreinte : ' + k.fingerprint) : '', /ssh|ed/.test(type) ? hint('Range la clé privée dans ~/.ssh avec les droits 600. Elle n\'a pas de phrase secrète : « ssh-keygen -p -f ' + k.files[1] + ' » en ajoute une.') : '');
      } catch (e) { clear(out); out.append(h('p', { class: 'notice error' }, icon('alert'), h('span', null, e.message))); }
    };
    return tool(choice('Type', KEY_TYPES, type, (v) => (type = v)), com.node, button('Créer la paire de clés', make, 'primary'), out, hint('Créée dans l\'extension et jamais enregistrée : télécharge-la avant de quitter.'));
  }

  function aesTool() {
    const st = { mode: 'encrypt', file: null, busy: false };
    const out = result();
    const inp = area('Texte', { rows: 5 });
    const pass = line('Mot de passe', { type: 'password' });
    pass.el.autocomplete = 'new-password';
    const name = h('span', { class: 'stats grow' });
    const file = h('input', { type: 'file', hidden: true, onchange: () => { if (file.files[0]) setFile(file.files[0]); file.value = ''; } });
    const tabs = h('div');
    const drawTabs = () => { clear(tabs); tabs.append(seg([['encrypt', 'Chiffrer'], ['decrypt', 'Déchiffrer']], st.mode, (v) => { st.mode = v; out.nodes(); })); };
    async function setFile(f) {
      st.file = f;
      inp.node.hidden = !!f;
      drop.hidden = !f;
      name.textContent = f ? f.name + ' · ' + fmtBytes(f.size) : '';
      if (f && isEncrypted(new Uint8Array(await f.slice(0, 64).arrayBuffer()))) { st.mode = 'decrypt'; drawTabs(); }
    }
    const drop = button('Revenir au texte', () => setFile(null));
    drop.hidden = true;
    const go = async () => {
      if (st.busy) return;
      st.busy = true;
      out.nodes(h('p', { class: 'notice' }, st.mode === 'encrypt' ? 'Chiffrement…' : 'Déchiffrement…'));
      const enc = st.mode === 'encrypt', p = pass.el.value;
      try {
        if (st.file) {
          if (st.file.size > 500 * 1048576) throw new Error('Fichier trop gros (500 Mo au plus).');
          const b = new Uint8Array(await st.file.arrayBuffer());
          if (enc) download(st.file.name + '.wuenc', await encryptBytes(packFile(st.file.name, b), p), 'application/octet-stream');
          else { const f = unpackFile(await decryptBytes(b, p)); download(f.name, f.bytes, 'application/octet-stream'); }
          out.nodes(h('p', { class: 'notice' }, icon('check'), h('span', null, enc ? 'Fichier chiffré téléchargé. L\'original n\'est pas effacé.' : 'Fichier déchiffré téléchargé.')));
        } else {
          if (!inp.el.value) throw new Error('Écris ou colle un texte, ou choisis un fichier.');
          let t = inp.el.value;
          if (!enc) { try { t = await decryptText(t, p); } catch (e) { throw new Error(/Base64/.test(e.message) ? 'Ce texte n\'a pas été chiffré par Web-utils.' : e.message); } } else t = await encryptText(t, p);
          out.text(t);
        }
      } catch (e) { out.error(e.message); }
      st.busy = false;
    };
    pass.el.addEventListener('keydown', (e) => e.key === 'Enter' && go());
    drawTabs();
    const node = tool(tabs, inp.node, h('div', { class: 'row wrap' }, button('Choisir un fichier', () => file.click(), '', 'upload'), name, drop), file, pass.node, button('Lancer', go, 'primary'), out.node, hint('AES-256. Sans le mot de passe, le contenu est perdu pour de bon : il n\'existe aucun moyen de le retrouver.'));
    node.receive = (files) => setFile(files[0]);
    return node;
  }

  // ---------- Texte ----------
  function textTool() {
    const info = h('div', { class: 'stack' }), past = [];
    const inp = area('Texte', { rows: 9, mono: false, onInput: () => count() });
    const undo = button('Annuler', () => { if (past.length) { inp.el.value = past.pop(); count(); } });
    const count = () => {
      clear(info);
      undo.disabled = !past.length;
      const t = inp.el.value;
      if (!t) return;
      const s = stats(t);
      info.append(h('div', { class: 'stats-row' }, [[s.words, 'mots'], [s.chars, 'caractères'], [s.noSpaces, 'sans espaces'], [s.lines, 'lignes'], [s.minutes < 1 ? '< 1 min' : Math.round(s.minutes) + ' min', 'lecture']].map(([v, l]) => h('div', { class: 'stat' }, h('b', null, String(v)), h('span', null, l)))),
        hint(`${s.sentences} phrase(s) · ${s.paragraphs} paragraphe(s) · ${fmtBytes(s.bytes)} · ${Math.ceil(s.chars / 160)} SMS` + (s.top.length ? ' · mots fréquents : ' + s.top.map(([w, n]) => w + ' (' + n + ')').join(', ') : '')));
    };
    const apply = (id) => { const b = inp.el.value; if (!b) return; const a = transform(id, b); if (a === b) return ctx.toast('Rien à changer'); past.push(b); if (past.length > 30) past.shift(); inp.el.value = a; count(); };
    count();
    return tool(inp.node, h('div', { class: 'row' }, button('Copier', () => copy(inp.el.value), 'primary', 'copy'), undo), info,
      TRANSFORMS.map(([g, l]) => h('div', { class: 'stack tight' }, h('span', { class: 'stats' }, g), h('div', { class: 'row wrap' }, l.map(([id, label]) => h('button', { class: 'chip-btn', onclick: () => apply(id) }, label))))));
  }

  function linksTool() {
    const out = result();
    const inp = area('Lien, ou texte qui contient des liens', { rows: 5, placeholder: 'https://exemple.fr/page?utm_source=…', onInput: () => run() });
    const run = () => {
      const t = inp.el.value;
      if (!t.trim()) return out.nodes();
      const r = cleanText(t), hit = r.links.filter((l) => l.removed.length || l.unwrapped);
      if (!r.links.length) return out.nodes(hint('Aucun lien dans ce texte.'));
      if (!hit.length) return out.nodes(h('p', { class: 'notice' }, icon('check'), h('span', null, 'Aucun pisteur connu.')));
      out.text(r.text);
      out.node.append(h('ul', { class: 'plain' }, hit.slice(0, 50).map((l) => h('li', null, [l.unwrapped ? 'vraie adresse retrouvée' : '', l.removed.length ? 'retiré : ' + [...new Set(l.removed)].join(', ') : ''].filter(Boolean).join(' · ')))));
    };
    return tool(inp.node, out.node, hint('Retire les paramètres de suivi (utm_, fbclid, gclid…) et retrouve l\'adresse cachée derrière Google ou Facebook. Le reste du lien est gardé.'));
  }

  function mockTool() {
    const st = { fields: new Set(['id', 'prenom', 'nom', 'email', 'ville']), n: 10, as: 'json' };
    const out = result();
    let rows = [];
    const show = () => { const keep = rows.map((r) => r); const t = st.as === 'json' ? JSON.stringify(keep, null, 2) : st.as === 'sql' ? toSql(keep) : convertData(JSON.stringify(keep), 'json', 'csv', { sep: ';' }); if (keep.length) textOut(out, t, 'donnees-test.' + st.as, 'text/plain'); else out.nodes(); };
    const make = () => { rows = st.fields.size ? mockRows(MOCK_FIELDS.map(([k]) => k).filter((k) => st.fields.has(k)), st.n) : []; show(); };
    make();
    return tool(h('div', { class: 'row wrap' }, MOCK_FIELDS.map(([k, l]) => h('button', { class: 'chip-btn', 'aria-pressed': String(st.fields.has(k)), onclick: (e) => { const on = !st.fields.has(k); if (on) st.fields.add(k); else st.fields.delete(k); e.target.setAttribute('aria-pressed', String(on)); make(); } }, l))),
      h('div', { class: 'row' }, h('label', { class: 'field' }, 'Lignes', h('input', { type: 'number', min: 1, max: 5000, value: st.n, oninput: (e) => { st.n = Math.min(5000, Math.max(1, +e.target.value || 1)); make(); } })), h('div', { class: 'grow' }, seg([['json', 'JSON'], ['csv', 'CSV'], ['sql', 'SQL']], st.as, (v) => { st.as = v; show(); })), button('Autres données', make, '', 'refresh')), out.node,
      hint('Personnes inventées. Les e-mails (example.com) et les téléphones (numéros réservés à la fiction) ne joignent personne.'));
  }

  return { convert: convertTool, format: formatTool, entities: entitiesTool, cron: cronTool, http: httpTool, chmod: chmodTool, totp: totpTool, jwtgen: jwtGenTool, keys: keysTool, aes: aesTool, text: textTool, links: linksTool, mock: mockTool };
}
