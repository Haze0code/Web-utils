import { trUi } from '../../core/locale.js';
// WebSocket / SSE module: real-time connections captured by Traffic, live messages, manual sending and replay.
import { h, clear } from '../../core/dom.js';
import { hostOf } from '../../core/page.js';
import { download, fileStem } from '../../core/export.js';
import { add, card, stat, statsRow, notice, small, btn, seg, copy, trunc, fmtBytes } from '../../core/ui.js';
import { command, loadFrames, loadLatest, onChanged } from '../traffic/client.js';
import { framesToJson, guessProtocol, isSocket, kindOf, msgType, socketStats, tryJson } from './lib/sockets.js';

export async function peek() { return null; }

export function mount(root, ctx) {
  const st = { recs: [], sel: null, frames: [], filter: '', dir: '', open: new Set(), status: 'idle', conn: null, connLog: [], connUrl: '', draft: '', follow: true };
  const el = h('div', { class: 'sockets stack' });
  add(root, el);

  async function load() {
    try {
      const s = await command('traffic:state');
      st.status = s.status;
      const { recs } = await loadLatest();
      st.recs = recs.filter(isSocket);
      if (st.sel) { st.sel = st.recs.find((r) => r.id === st.sel.id) || st.sel; st.frames = await loadFrames(st.sel.id); }
    } catch (e) { ctx.toast(e.message, 'error'); }
    render();
  }

  function render() {
    clear(el);
    const capturing = st.status === 'active';
    add(el, card('Capture', capturing ? trUi('in progress', "en cours") : trUi('stopped', "arrêtée"), h('p', null, capturing ? trUi('The page\'s WebSocket and SSE connections are recorded live.', "Les connexions WebSocket et SSE de la page sont enregistrées en direct.") : trUi('Messages are read by the Traffic module: start the capture, then reload the page.', "Les messages sont lus par le module Trafic : lance la capture puis recharge la page.")),
      h('div', { class: 'row wrap' }, capturing ? btn(trUi('Open Traffic', "Ouvrir Trafic"), () => ctx.open('traffic')) : btn(trUi('Start capture', "Démarrer la capture"), async () => { try { const tab = await ctx.getTab(); await command('traffic:start', { tabId: tab && tab.id }); ctx.toast(trUi('Capture started: reload the page', "Capture démarrée : recharge la page")); load(); } catch (e) { ctx.toast(e.message, 'error'); } }, { kind: 'primary', ic: 'record' }), btn(trUi('Refresh', "Actualiser"), load, { ic: 'refresh' }))));
    add(el, h('div', { class: 'reqs' }, st.recs.length ? st.recs.map((r) => h('button', { class: 'req' + (st.sel && st.sel.id === r.id ? ' on' : ''), onclick: async () => { st.sel = r; st.frames = await loadFrames(r.id); render(); } },
      h('span', { class: 'req-top' }, h('span', { class: 'method' }, kindOf(r) === 'ws' ? 'WS' : 'SSE'), h('b', { class: 'grow mono' }, trunc(r.url.replace(/^\w+:\/\//, ''), 70)), h('span', { class: 'stats' }, (r.wsFrames || 0) + ' msg')),
      h('span', { class: 'req-sub' }, (r.completedAt ? trUi('closed', "fermée") : trUi('open', "ouverte")) + (r.status ? ' · ' + r.status : '') + (r.failureText ? ' · ' + r.failureText : '') + ' · ' + new Date(r.startedAt).toLocaleTimeString(trUi('en-GB', "fr-FR"))))) : notice(trUi('No real-time connection in the last capture.', "Aucune connexion temps réel dans la dernière capture."))));
    if (st.sel) renderSocket();
    renderConsole();
  }

  function renderSocket() {
    const r = st.sel;
    const s = socketStats(st.frames);
    const proto = guessProtocol(r, st.frames);
    add(el, statsRow(stat(s.received, trUi('received', "reçus")), stat(s.sent, trUi('sent', "envoyés")), stat(fmtBytes(s.bytes), 'volume'), stat(s.rate ? s.rate + '/s' : '—', trUi('rate', "débit"))));
    if (proto) add(el, small(trUi('Probable protocol: ', "Protocole probable : ") + proto));
    if (s.types.length) add(el, h('div', { class: 'row wrap' }, s.types.slice(0, 12).map(([t, n]) => h('button', { class: 'chip-btn', 'aria-pressed': String(st.filter === t), onclick: () => ((st.filter = st.filter === t ? '' : t), render()) }, t + ' · ' + n))));
    const list = st.frames.filter((f) => (!st.dir || f.dir === st.dir) && (!st.filter || (msgType(f.payload) || (f.opcode === 'sse' ? 'event=' + (f.event || 'message') : '')) === st.filter || String(f.payload).toLowerCase().includes(st.filter.toLowerCase())));
    add(el, h('div', { class: 'row filters' }, h('input', { type: 'search', placeholder: trUi('Filter content…', "Filtrer le contenu…"), value: st.filter, onchange: (e) => ((st.filter = e.target.value), render()) }), seg([['', trUi('All', "Tous")], ['received', trUi('Received', "Reçus")], ['sent', trUi('Sent', "Envoyés")]], st.dir, (v) => ((st.dir = v), render()))));
    add(el, card('Messages', list.length, h('div', { class: 'frames' }, list.slice(-300).reverse().map((f) => {
      const k = f.n;
      const open = st.open.has(k);
      const json = tryJson(f.payload);
      return h('div', { class: 'frame ' + f.dir },
        h('button', { class: 'frame-head', onclick: () => (open ? st.open.delete(k) : st.open.add(k), render()) }, h('span', { class: 'frame-dir' }, f.dir === 'sent' ? '↑' : '↓'), h('span', { class: 'stats' }, new Date(f.time).toLocaleTimeString(trUi('en-GB', "fr-FR"))), f.event && f.event !== 'message' ? h('span', { class: 'kind' }, f.event) : null, h('span', { class: 'mono grow' }, trunc(f.payload, 110))),
        open ? h('div', { class: 'stack' }, h('pre', { class: 'code' }, json ? JSON.stringify(json, null, 2) : f.payload), h('div', { class: 'row' }, btn(trUi('Copy', "Copier"), () => copy(ctx, f.payload), { ic: 'copy' }), kindOf(r) === 'ws' && f.opcode === 1 ? btn(trUi('Replay from the panel', "Rejouer depuis le panneau"), () => { st.connUrl = r.url; st.draft = f.payload; render(); }) : null)) : null);
    })), list.length > 300 ? small(trUi('The last 300 messages are shown; the export contains everything.', "Les 300 derniers messages sont affichés ; l'export contient tout.")) : null),
      h('div', { class: 'row' }, btn(trUi('Export (JSON)', "Exporter (JSON)"), () => download(fileStem(hostOf(r.url), 'messages') + '.json', framesToJson(r, st.frames), 'application/json'), { ic: 'download' }), kindOf(r) === 'ws' ? btn(trUi('Open a test connection', "Ouvrir une connexion de test"), () => { st.connUrl = r.url; render(); }) : null));
  }

  function renderConsole() {
    const open = !!st.conn && st.conn.readyState <= 1;
    const url = h('input', { type: 'text', placeholder: 'wss://…', value: st.connUrl, oninput: (e) => (st.connUrl = e.target.value) });
    const msg = h('textarea', { rows: 3, placeholder: trUi('Message to send (text or JSON)', "Message à envoyer (texte ou JSON)"), oninput: (e) => (st.draft = e.target.value) }, st.draft);
    add(el, card(trUi('WebSocket console', "Console WebSocket"), open ? trUi('connected', "connectée") : trUi('disconnected', "déconnectée"),
      h('div', { class: 'row' }, url, open ? btn(trUi('Close', "Fermer"), () => st.conn.close(), { kind: 'danger' }) : btn(trUi('Connect', "Connecter"), connect, { kind: 'primary' })), msg,
      h('div', { class: 'row' }, btn(trUi('Send', "Envoyer"), () => { if (!open) return ctx.toast(trUi('No open connection', "Pas de connexion ouverte"), 'error'); st.conn.send(st.draft); logLine('sent', st.draft); }, { disabled: !open }), btn(trUi('Clear', "Vider"), () => ((st.connLog = []), render()))),
      st.connLog.length ? h('div', { class: 'frames' }, st.connLog.slice(-100).reverse().map((l) => h('div', { class: 'frame ' + l.dir }, h('div', { class: 'frame-head' }, h('span', { class: 'frame-dir' }, l.dir === 'sent' ? '↑' : l.dir === 'received' ? '↓' : '•'), h('span', { class: 'stats' }, l.time), h('span', { class: 'mono grow' }, trunc(l.text, 200)))))) : null,
      small(trUi('Connection opened from the extension, without the page\'s cookies: a server that checks the origin or the session may refuse it.', "Connexion ouverte depuis l'extension, sans les cookies de la page : un serveur qui vérifie l'origine ou la session peut la refuser."))));
  }

  function logLine(dir, text) { st.connLog.push({ dir, text: String(text), time: new Date().toLocaleTimeString(trUi('en-GB', "fr-FR")) }); render(); }
  function connect() {
    try {
      const ws = new WebSocket(st.connUrl);
      st.conn = ws;
      ws.onopen = () => logLine('info', trUi('Connected to ', "Connecté à ") + st.connUrl);
      ws.onmessage = (e) => logLine('received', typeof e.data === 'string' ? e.data : '[binaire]');
      ws.onclose = (e) => logLine('info', trUi('Closed (', "Fermé (") + e.code + (e.reason ? ' ' + e.reason : '') + ')');
      ws.onerror = () => logLine('info', trUi('Connection error', "Erreur de connexion"));
      render();
    } catch (e) { ctx.toast(trUi('Invalid address: ', "Adresse invalide : ") + e.message, 'error'); }
  }

  let timer;
  const offChanged = onChanged(() => { clearTimeout(timer); timer = setTimeout(load, 700); });
  load();
  return { unmount() { offChanged(); clearTimeout(timer); if (st.conn) st.conn.close(); } };
}
