// Module Vidéos : repère les vidéos de la page (fichiers et flux), propose les qualités, télécharge en un seul fichier.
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
const weight = (n) => (n >= 1e9 ? (n / 1024 ** 3).toFixed(1).replace('.', ',') + ' Go' : n >= 1e6 ? Math.round(n / 1024 ** 2) + ' Mo' : fmtBytes(n));
const langName = (l) => { try { return new Intl.DisplayNames(['fr'], { type: 'language' }).of(l); } catch { return l; } };

/** Rapport : cause, solutions, puis détails repliés. */
function report(d, ctx, { retry = null } = {}) {
  const v = d.verdict;
  return h('div', { class: 'diag stack', role: 'status' },
    h('div', { class: 'diag-head' }, icon(v.blocked ? 'alert' : 'check', 18), h('b', null, v.title)), h('p', null, v.why),
    v.todo.length ? h('div', { class: 'stack tight' }, h('b', null, v.blocked ? 'Que faire' : 'Conseil'), h('ul', { class: 'diag-todo' }, v.todo.map((t) => h('li', null, t)))) : null,
    h('details', { class: 'foot' }, h('summary', null, 'Détails du diagnostic'), kv(facts(d)), d.url ? h('p', { class: 'mono' }, safeUrl(d.url)) : null),
    h('div', { class: 'row wrap' }, v.code === 'live' ? btn('Ouvrir Captures', () => ctx.open('capture'), { ic: 'capture' }) : null, retry ? btn('Réessayer', retry, { ic: 'refresh' }) : null, btn('Copier le rapport', () => copy(ctx, toText(d), 'Rapport copié, sans jeton ni adresse complète'), { ic: 'copy' })));
}
/** Verdict sans requête : service fermé, lecteur verrouillé. */
const quick = (o) => { const f = { url: '', service: '', pageLocked: false, format: '', protection: { level: 'none', systems: [], schemes: [], methods: [] }, probes: [], at: Date.now(), ...o }; return { ...f, verdict: explain(f) }; };

export function mount(root, ctx) {
  const manual = h('div', { class: 'stack' });
  const queue = h('div', { class: 'stack' });
  const list = h('div');
  add(root, h('div', { class: 'videos stack' }, queue, list));

  /** Lance l'examen d'une adresse et affiche le rapport dans box. */
  async function examine(box, item, tabId, opts = {}) {
    clear(box);
    add(box, small('Diagnostic en cours…'));
    const d = await diagnose(item, makeNet({ tabId, frameId: item.frameId, tries: 0 }), { service: closedService(item.url), pageLocked: !!item.pageLocked }).catch((e) => quick({ url: item.url, probes: [{ what: 'diagnostic', url: item.url, status: 0, error: e.message, life: null }] }));
    clear(box);
    add(box, report(d, ctx, opts));
    return d;
  }

  // ---------- Téléchargements ----------
  const drawJobs = () => {
    clear(queue);
    for (const j of jobs) {
      const p = j.total ? Math.round((j.done / j.total) * 100) : 0, sec = (Date.now() - j.t0) / 1000;
      const left = j.done > 2 ? ((j.total - j.done) * sec) / j.done : 0;
      const run = j.state === 'run' || j.state === 'save';
      const line = j.state === 'run' ? j.note || (j.total ? `${p} % · ${weight(j.bytes)}${left > 5 ? ' · encore ' + (left > 90 ? Math.round(left / 60) + ' min' : Math.round(left) + ' s') : ''}` : 'Préparation…')
        : j.state === 'save' ? 'Enregistrement du fichier…' : j.state === 'done' ? (j.handed ? 'Confié à Chrome : voir ses téléchargements.' : `Terminé · ${weight(j.size)} · Téléchargements/web-utils/videos`) : j.state === 'stopped' ? 'Arrêté.' : j.error;
      add(queue, h('section', { class: 'card job' },
        h('div', { class: 'row' }, h('b', { class: 'grow' }, trunc(j.title, 70), j.label ? h('small', null, ' · ' + j.label) : null),
          run ? btn('Arrêter', j.stop, { kind: 'danger', ic: 'stop', disabled: j.state === 'save' }) : h('button', { class: 'icon-btn', title: 'Retirer de la liste', 'aria-label': 'Retirer de la liste', onclick: () => forget(j) }, icon('close', 14))),
        run ? h('div', { class: 'progress-bar' }, h('i', null, h('b', { style: `width:${j.state === 'save' ? 100 : p}%` }))) : null,
        h('small', { class: j.state === 'error' ? 'danger-text' : '', role: 'status' }, line), j.warn ? h('small', null, j.warn) : null,
        j.state === 'error' ? (j.diag ||= h('div', null, btn('Pourquoi ?', () => examine(j.diag, j.item, j.tabId), { ic: 'search' }))) : null));
    }
    if (activeJobs()) add(queue, small('Garde le panneau ouvert jusqu\'à la fin. Tu peux changer d\'outil ou d\'onglet.'));
  };
  const off = onJobs(drawJobs);
  drawJobs();

  // ---------- Une vidéo ----------
  function videoCard(item, tabId) {
    const box = h('section', { class: 'card video-card' });
    const head = (x, info) => h('div', { class: 'video-top' }, x.poster ? h('img', { class: 'video-poster', src: x.poster, alt: '', onerror: (e) => e.target.remove() }) : h('div', { class: 'video-poster empty' }, icon('media', 22)),
      h('div', { class: 'grow' }, h('b', null, trunc(x.title || 'Vidéo', 90)), h('small', null, info)));
    const links = (x) => h('details', { class: 'foot' }, h('summary', null, 'Adresse'), h('p', { class: 'mono' }, trunc(x.url, 300)), h('div', { class: 'row wrap' }, btn('Copier', () => copy(ctx, x.url, 'Adresse copiée'), { ic: 'copy' }), x.kind === 'file' ? btn('Ouvrir', () => openUrl(x.url), { ic: 'external' }) : null,
      btn('Diagnostiquer', (e) => { const b = e.target.closest('button'), out = h('div'); b.closest('details').append(out); b.remove(); examine(out, x, tabId); }, { ic: 'search' })));
    add(box, head(item, 'Lecture des qualités…'));
    const net = makeNet({ tabId, frameId: item.frameId, tries: 0 });
    const ready = inspect(item, net).then((x) => {
      const state = { q: 0, lang: x.langs && x.langs[0] ? x.langs[0].id : '' };
      const kind = x.kind === 'file' ? 'Fichier' : 'Flux ' + (x.kind === 'hls' ? 'HLS' : 'DASH');
      const base = [x.duration ? fmtTime(x.duration) : '', kind].filter(Boolean).join(' · ');
      const draw = () => {
        clear(box);
        if (x.locked || x.live) { const out = h('div'); add(box, head(x, x.live ? 'En direct' : base), out); return void examine(out, x, tabId); }
        const q = x.qualities && x.qualities[state.q];
        // La qualité est lue au moment du clic : elle a pu changer depuis l'affichage.
        const go = (mode) => { const now = x.qualities && x.qualities[state.q], q = mode === 'audio' ? soundSource(x, now) : now; startJob({ item: x, quality: q, lang: state.lang, mode, tabId, label: mode === 'audio' ? 'son' : q ? qualityLabel(q) : '' }); root.scrollIntoView({ block: 'start' }); };
        const size = x.kind === 'file' ? x.size : 0;
        add(box, head(x, [base, size ? weight(size) : '', x.kind === 'file' && x.height ? x.height + 'p' : ''].filter(Boolean).join(' · ')));
        if (q && (x.qualities.length > 1 || x.langs.length > 1)) add(box, h('div', { class: 'opts' },
          x.qualities.length > 1 ? h('label', { class: x.langs.length > 1 ? '' : 'wide' }, 'Qualité', h('select', { onchange: (e) => { state.q = +e.target.value; } }, x.qualities.map((v, i) => { const s = estimate(x, v); return h('option', { value: i, selected: i === state.q }, qualityLabel(v) + (s ? ' · env. ' + weight(s) : '')); }))) : null,
          x.langs.length > 1 ? h('label', null, 'Son', h('select', { onchange: (e) => (state.lang = e.target.value) }, x.langs.map((l) => h('option', { value: l.id, selected: l.id === state.lang }, [l.lang ? langName(l.lang) : '', l.name || (l.role && l.role !== 'main' ? l.role : '')].filter(Boolean).join(' · ') || 'Piste son')))) : null));
        add(box, h('div', { class: 'row wrap' }, btn(x.soundOnly ? 'Télécharger le son' : 'Télécharger', () => go('video'), { kind: 'primary', ic: 'download' }), q && !x.soundOnly ? btn('Son seulement', () => go('audio'), { ic: 'sound', title: 'Fichier M4A' }) : null), links(x));
      };
      draw();
      return x;
    }, () => {
      // Échec : la cause est cherchée tout de suite, avec la possibilité de réessayer sur place.
      const out = h('div');
      clear(box);
      add(box, head(item, 'Illisible'), out);
      examine(out, item, tabId, { retry: () => { const n = videoCard(item, tabId); box.replaceWith(n.box); } });
      return null;
    });
    return { box, ready };
  }

  // ---------- Page ----------
  const tool = pageTool(list, ctx, {
    label: 'Chercher les vidéos',
    collect: async (tab) => {
      const frames = await inFrames(tab.id), service = closedService(tab.url);
      return { tabId: tab.id, service, items: service ? [] : sortFound(frames), players: frames.flatMap((f) => f.data.players), subs: frames.flatMap((f) => f.data.subs), embed: service ? '' : frames.map((f) => closedService(f.data.page)).find(Boolean) || '' };
    },
    render(body, d) {
      if (d.service) return void add(body, h('section', { class: 'card' }, report(quick({ service: d.service }), ctx)));
      if (d.embed) add(body, small(`Cette page contient aussi un lecteur ${d.embed}, qui ne permet pas le téléchargement.`));
      if (!d.items.length) {
        const play = d.players.some((p) => p.stream);
        if (d.players.some((p) => p.locked)) return void add(body, h('section', { class: 'card' }, report(quick({ pageLocked: true }), ctx)));
        return void add(body, notice(play || d.players.length ? 'Un lecteur est là, mais son flux n\'a pas encore été repéré. Lance la lecture quelques secondes, puis relance la recherche.' : 'Aucune vidéo trouvée. Si elle apparaît après un clic, lance-la puis relance la recherche.'));
      }
      const cards = d.items.slice(0, 20).map((it) => videoCard(it, d.tabId));
      const shown = h('div', { class: 'stack' }, cards.map((c) => c.box));
      const rest = h('details', { class: 'foot', hidden: true });
      add(body, shown, d.items.length > 20 ? small(`${d.items.length - 20} autre(s) adresse(s) non affichée(s).`) : null, rest);
      Promise.all(cards.map((c) => c.ready)).then((done) => {
        // Les listes d'une seule qualité font doublon avec le flux complet.
        const kids = new Set(done.filter(Boolean).flatMap((x) => x.children || []));
        cards.forEach((c, i) => { if (done[i] && kids.has(done[i].url)) c.box.remove(); });
        const dead = cards.filter((c, i) => !done[i]);
        if (dead.length && dead.length < cards.length) { add(rest, h('summary', null, `${dead.length} adresse(s) illisible(s)`), dead.map((c) => c.box)); rest.hidden = false; }
      });
      if (d.subs.length) add(body, card('Sous-titres', d.subs.length, h('ul', { class: 'plain' }, d.subs.map((s) => h('li', null, h('button', { class: 'link-btn', onclick: () => chrome.downloads.download({ url: s.url, filename: 'web-utils/videos/sous-titres' + (s.lang ? '-' + s.lang.replace(/[^\w-]/g, '') : '') + '.vtt', conflictAction: 'uniquify' }).then(() => ctx.toast('Sous-titres téléchargés'), (e) => ctx.toast(e.message, 'error')) }, s.label))))));
    },
    foot: 'Télécharge seulement les vidéos que tu as le droit de garder. Les vidéos protégées (DRM, chiffrées) et les services qui l\'interdisent ne sont pas pris en charge.',
  });

  // ---------- Adresse donnée à la main ----------
  const found = h('div', { class: 'stack' });
  async function fromUrl(url) {
    url = url.trim();
    if (!/^https?:\/\/\S+$/i.test(url)) return ctx.toast('Adresse invalide', 'error');
    clear(found);
    const s = closedService(url);
    if (s) return void add(found, h('section', { class: 'card' }, report(quick({ url, service: s }), ctx)));
    const t = await getActiveTab();
    let title = 'video';
    try { title = decodeURIComponent(new URL(url).pathname.split('/').filter(Boolean).pop() || 'video').replace(/\.\w+$/, ''); } catch { /* nom illisible */ }
    add(found, videoCard({ url, kind: kindOf(url), frameId: 0, title, poster: '', duration: 0 }, t && isInjectable(t.url) ? t.id : null).box);
  }
  const inp = h('input', { type: 'text', class: 'mono', placeholder: 'https://…/video.m3u8, .mpd ou .mp4', 'aria-label': 'Adresse de la vidéo', onkeydown: (e) => e.key === 'Enter' && fromUrl(inp.value) });
  const det = h('details', { class: 'foot' }, h('summary', null, 'J\'ai l\'adresse de la vidéo'), h('div', { class: 'row' }, h('div', { class: 'grow' }, inp), btn('Lire', () => fromUrl(inp.value), { ic: 'play' })), found);
  add(manual, det);
  root.firstChild.append(manual);
  const sent = take('videos');
  if (sent && sent.url) { det.open = true; inp.value = sent.url; fromUrl(sent.url); }

  return { unmount() { off(); tool.unmount(); } };
}
