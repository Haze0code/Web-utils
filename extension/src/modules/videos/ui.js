// Videos module: finds the page's videos (files and streams), offers the qualities, downloads to a single file.
import { h, clear, icon } from '../../core/dom.js';
import { getActiveTab, isInjectable } from '../../core/page.js';
import { add, btn, card, copy, fmtBytes, kv, notice, pageTool, small, trunc } from '../../core/ui.js';
import { openUrl } from '../../core/gallery.js';
import { take } from '../../core/handoff.js';
import { closedService, collectVideos, estimate, inspect, kindOf, sortFound, soundSource } from './lib/find.js';
import { qualityLabel } from './lib/manifest.js';
import { fmtTime } from '../media/lib/player.js';
import { activeJobs, forget, jobs, onJobs, startJob } from './jobs.js';
import { makeNet } from './net.js';
import { diagnose, explain, facts, safeUrl, toText } from './lib/diagnose.js';

export async function peek() { const n = activeJobs(); return n ? { badge: '↓' + n } : null; }

const inFrames = async (tabId) => (await chrome.scripting.executeScript({ target: { tabId, allFrames: true }, func: collectVideos }).catch(() => chrome.scripting.executeScript({ target: { tabId }, func: collectVideos }))).map((r) => ({ frameId: r.frameId || 0, data: r.result })).filter((f) => f.data);
const weight = (n) => (n >= 1e9 ? (n / 1024 ** 3).toFixed(1) + ' GB' : n >= 1e6 ? Math.round(n / 1024 ** 2) + ' MB' : fmtBytes(n));
const langName = (l) => { try { return new Intl.DisplayNames(['en'], { type: 'language' }).of(l); } catch { return l; } };

/** Report: cause, solutions, then folded details. */
function report(d, ctx, { retry = null } = {}) {
  const v = d.verdict;
  return h('div', { class: 'diag stack', role: 'status' },
    h('div', { class: 'diag-head' }, icon(v.blocked ? 'alert' : 'check', 18), h('b', null, v.title)), h('p', null, v.why),
    v.todo.length ? h('div', { class: 'stack tight' }, h('b', null, v.blocked ? 'What to do' : 'Advice'), h('ul', { class: 'diag-todo' }, v.todo.map((t) => h('li', null, t)))) : null,
    h('details', { class: 'foot' }, h('summary', null, 'Diagnosis details'), kv(facts(d)), d.url ? h('p', { class: 'mono' }, safeUrl(d.url)) : null),
    h('div', { class: 'row wrap' }, v.code === 'live' ? btn('Open Capture', () => ctx.open('capture'), { ic: 'capture' }) : null, retry ? btn('Try again', retry, { ic: 'refresh' }) : null, btn('Copy report', () => copy(ctx, toText(d), 'Report copied, without tokens or the full address'), { ic: 'copy' })));
}
/** Verdict without any request: closed service, locked player. */
const quick = (o) => { const f = { url: '', service: '', pageLocked: false, format: '', protection: { level: 'none', systems: [], schemes: [], methods: [] }, probes: [], at: Date.now(), ...o }; return { ...f, verdict: explain(f) }; };

export function mount(root, ctx) {
  const manual = h('div', { class: 'stack' });
  const queue = h('div', { class: 'stack' });
  const list = h('div');
  add(root, h('div', { class: 'videos stack' }, queue, list));

  /** Starts the examination of an address and shows the report in box. */
  async function examine(box, item, tabId, opts = {}) {
    clear(box);
    add(box, small('Diagnosing…'));
    const d = await diagnose(item, makeNet({ tabId, frameId: item.frameId, tries: 0 }), { service: closedService(item.url), pageLocked: !!item.pageLocked }).catch((e) => quick({ url: item.url, probes: [{ what: 'diagnosis', url: item.url, status: 0, error: e.message, life: null }] }));
    clear(box);
    add(box, report(d, ctx, opts));
    return d;
  }

  // ---------- Downloads ----------
  const drawJobs = () => {
    clear(queue);
    for (const j of jobs) {
      const p = j.total ? Math.round((j.done / j.total) * 100) : 0, sec = (Date.now() - j.t0) / 1000;
      const left = j.done > 2 ? ((j.total - j.done) * sec) / j.done : 0;
      const run = j.state === 'run' || j.state === 'save';
      const line = j.state === 'run' ? j.note || (j.total ? `${p}% · ${weight(j.bytes)}${left > 5 ? ' · about ' + (left > 90 ? Math.round(left / 60) + ' min' : Math.round(left) + ' s') : ''}` : 'Preparing…')
        : j.state === 'save' ? 'Saving the file…' : j.state === 'done' ? (j.handed ? 'Handed over to Chrome: see its downloads.' : `Done · ${weight(j.size)} · Downloads/web-utils/videos`) : j.state === 'stopped' ? 'Stopped.' : j.error;
      add(queue, h('section', { class: 'card job' },
        h('div', { class: 'row' }, h('b', { class: 'grow' }, trunc(j.title, 70), j.label ? h('small', null, ' · ' + j.label) : null),
          run ? btn('Stop', j.stop, { kind: 'danger', ic: 'stop', disabled: j.state === 'save' }) : h('button', { class: 'icon-btn', title: 'Remove from list', 'aria-label': 'Remove from list', onclick: () => forget(j) }, icon('close', 14))),
        run ? h('div', { class: 'progress-bar' }, h('i', null, h('b', { style: `width:${j.state === 'save' ? 100 : p}%` }))) : null,
        h('small', { class: j.state === 'error' ? 'danger-text' : '', role: 'status' }, line), j.warn ? h('small', null, j.warn) : null,
        j.state === 'error' ? (j.diag ||= h('div', null, btn('Why?', () => examine(j.diag, j.item, j.tabId), { ic: 'search' }))) : null));
    }
    if (activeJobs()) add(queue, small('Keep the panel open until the end. You can switch tools or tabs.'));
  };
  const off = onJobs(drawJobs);
  drawJobs();

  // ---------- One video ----------
  function videoCard(item, tabId) {
    const box = h('section', { class: 'card video-card' });
    const head = (x, info) => h('div', { class: 'video-top' }, x.poster ? h('img', { class: 'video-poster', src: x.poster, alt: '', onerror: (e) => e.target.remove() }) : h('div', { class: 'video-poster empty' }, icon('media', 22)),
      h('div', { class: 'grow' }, h('b', null, trunc(x.title || 'Video', 90)), h('small', null, info)));
    const links = (x) => h('details', { class: 'foot' }, h('summary', null, 'Address'), h('p', { class: 'mono' }, trunc(x.url, 300)), h('div', { class: 'row wrap' }, btn('Copy', () => copy(ctx, x.url, 'Address copied'), { ic: 'copy' }), x.kind === 'file' ? btn('Open', () => openUrl(x.url), { ic: 'external' }) : null,
      btn('Diagnose', (e) => { const b = e.target.closest('button'), out = h('div'); b.closest('details').append(out); b.remove(); examine(out, x, tabId); }, { ic: 'search' })));
    add(box, head(item, 'Reading qualities…'));
    const net = makeNet({ tabId, frameId: item.frameId, tries: 0 });
    const ready = inspect(item, net).then((x) => {
      const state = { q: 0, lang: x.langs && x.langs[0] ? x.langs[0].id : '' };
      const kind = x.kind === 'file' ? 'File' : 'Stream ' + (x.kind === 'hls' ? 'HLS' : 'DASH');
      const base = [x.duration ? fmtTime(x.duration) : '', kind].filter(Boolean).join(' · ');
      const draw = () => {
        clear(box);
        if (x.locked || x.live) { const out = h('div'); add(box, head(x, x.live ? 'Live' : base), out); return void examine(out, x, tabId); }
        const q = x.qualities && x.qualities[state.q];
        // The quality is read at click time: it may have changed since it was displayed.
        const go = (mode) => { const now = x.qualities && x.qualities[state.q], q = mode === 'audio' ? soundSource(x, now) : now; startJob({ item: x, quality: q, lang: state.lang, mode, tabId, label: mode === 'audio' ? 'sound' : q ? qualityLabel(q) : '' }); root.scrollIntoView({ block: 'start' }); };
        const size = x.kind === 'file' ? x.size : 0;
        add(box, head(x, [base, size ? weight(size) : '', x.kind === 'file' && x.height ? x.height + 'p' : ''].filter(Boolean).join(' · ')));
        if (q && (x.qualities.length > 1 || x.langs.length > 1)) add(box, h('div', { class: 'opts' },
          x.qualities.length > 1 ? h('label', { class: x.langs.length > 1 ? '' : 'wide' }, 'Quality', h('select', { onchange: (e) => { state.q = +e.target.value; } }, x.qualities.map((v, i) => { const s = estimate(x, v); return h('option', { value: i, selected: i === state.q }, qualityLabel(v) + (s ? ' · approx. ' + weight(s) : '')); }))) : null,
          x.langs.length > 1 ? h('label', null, 'Sound', h('select', { onchange: (e) => (state.lang = e.target.value) }, x.langs.map((l) => h('option', { value: l.id, selected: l.id === state.lang }, [l.lang ? langName(l.lang) : '', l.name || (l.role && l.role !== 'main' ? l.role : '')].filter(Boolean).join(' · ') || 'Audio track')))) : null));
        add(box, h('div', { class: 'row wrap' }, btn(x.soundOnly ? 'Download sound' : 'Download', () => go('video'), { kind: 'primary', ic: 'download' }), q && !x.soundOnly ? btn('Sound only', () => go('audio'), { ic: 'sound', title: 'M4A file' }) : null), links(x));
      };
      draw();
      return x;
    }, () => {
      // Failure: the cause is looked for right away, with the option to retry on the spot.
      const out = h('div');
      clear(box);
      add(box, head(item, 'Unreadable'), out);
      examine(out, item, tabId, { retry: () => { const n = videoCard(item, tabId); box.replaceWith(n.box); } });
      return null;
    });
    return { box, ready };
  }

  // ---------- Page ----------
  const tool = pageTool(list, ctx, {
    label: 'Find videos',
    collect: async (tab) => {
      const frames = await inFrames(tab.id), service = closedService(tab.url);
      return { tabId: tab.id, service, items: service ? [] : sortFound(frames), players: frames.flatMap((f) => f.data.players), subs: frames.flatMap((f) => f.data.subs), embed: service ? '' : frames.map((f) => closedService(f.data.page)).find(Boolean) || '' };
    },
    render(body, d) {
      if (d.service) return void add(body, h('section', { class: 'card' }, report(quick({ service: d.service }), ctx)));
      if (d.embed) add(body, small(`This page also contains a ${d.embed} player, which does not allow downloads.`));
      if (!d.items.length) {
        const play = d.players.some((p) => p.stream);
        if (d.players.some((p) => p.locked)) return void add(body, h('section', { class: 'card' }, report(quick({ pageLocked: true }), ctx)));
        return void add(body, notice(play || d.players.length ? 'There is a player, but its stream has not been found yet. Start playback for a few seconds, then search again.' : 'No video found. If it appears after a click, start it, then search again.'));
      }
      const cards = d.items.slice(0, 20).map((it) => videoCard(it, d.tabId));
      const shown = h('div', { class: 'stack' }, cards.map((c) => c.box));
      const rest = h('details', { class: 'foot', hidden: true });
      add(body, shown, d.items.length > 20 ? small(`${d.items.length - 20} more address(es) not shown.`) : null, rest);
      Promise.all(cards.map((c) => c.ready)).then((done) => {
        // The lists of a single quality duplicate the full stream.
        const kids = new Set(done.filter(Boolean).flatMap((x) => x.children || []));
        cards.forEach((c, i) => { if (done[i] && kids.has(done[i].url)) c.box.remove(); });
        const dead = cards.filter((c, i) => !done[i]);
        if (dead.length && dead.length < cards.length) { add(rest, h('summary', null, `${dead.length} unreadable address(es)`), dead.map((c) => c.box)); rest.hidden = false; }
      });
      if (d.subs.length) add(body, card('Subtitles', d.subs.length, h('ul', { class: 'plain' }, d.subs.map((s) => h('li', null, h('button', { class: 'link-btn', onclick: () => chrome.downloads.download({ url: s.url, filename: 'web-utils/videos/subtitles' + (s.lang ? '-' + s.lang.replace(/[^\w-]/g, '') : '') + '.vtt', conflictAction: 'uniquify' }).then(() => ctx.toast('Subtitles downloaded'), (e) => ctx.toast(e.message, 'error')) }, s.label))))));
    },
    foot: 'Only download videos you have the right to keep. Protected videos (DRM, encrypted) and services that forbid it are not supported.',
  });

  // ---------- Address given by hand ----------
  const found = h('div', { class: 'stack' });
  async function fromUrl(url) {
    url = url.trim();
    if (!/^https?:\/\/\S+$/i.test(url)) return ctx.toast('Invalid address', 'error');
    clear(found);
    const s = closedService(url);
    if (s) return void add(found, h('section', { class: 'card' }, report(quick({ url, service: s }), ctx)));
    const t = await getActiveTab();
    let title = 'video';
    try { title = decodeURIComponent(new URL(url).pathname.split('/').filter(Boolean).pop() || 'video').replace(/\.\w+$/, ''); } catch { /* unreadable name */ }
    add(found, videoCard({ url, kind: kindOf(url), frameId: 0, title, poster: '', duration: 0 }, t && isInjectable(t.url) ? t.id : null).box);
  }
  const inp = h('input', { type: 'text', class: 'mono', placeholder: 'https://…/video.m3u8, .mpd or .mp4', 'aria-label': 'Video address', onkeydown: (e) => e.key === 'Enter' && fromUrl(inp.value) });
  const det = h('details', { class: 'foot' }, h('summary', null, 'I have the video\'s address'), h('div', { class: 'row' }, h('div', { class: 'grow' }, inp), btn('Read', () => fromUrl(inp.value), { ic: 'play' })), found);
  add(manual, det);
  root.firstChild.append(manual);
  const sent = take('videos');
  if (sent && sent.url) { det.open = true; inp.value = sent.url; fromUrl(sent.url); }

  return { unmount() { off(); tool.unmount(); } };
}
