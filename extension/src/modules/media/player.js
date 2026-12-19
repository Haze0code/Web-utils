import { trUi } from '../../core/locale.js';
// Player of the Media module: control of the page's video or music, picture-in-picture.
import { h, clear, icon } from '../../core/dom.js';
import { getActiveTab, isInjectable } from '../../core/page.js';
import { bgCommand } from '../../core/bg.js';
import { add, card, small, btn, runInPage, trunc } from '../../core/ui.js';
import { fmtTime, grabFrame, listPlayers, mainPlayer, mediaCommand } from './lib/player.js';
import { lightbox } from '../../core/gallery.js';

export function mediaPlayer(ctx) {
  const st = { on: false, data: null, sel: null, err: '', dragging: false, timer: null, tab: null };
  const el = h('div', { class: 'player-wrap' });

  async function poll() {
    if (st.dragging) return;
    try {
      const tab = (st.tab = await getActiveTab());
      if (!tab || !isInjectable(tab.url)) { st.data = null; st.err = ''; return render(); }
      st.data = await runInPage(tab.id, listPlayers, [], 'MAIN');
      st.err = '';
      if (st.sel == null || !st.data.players[st.sel]) { const m = mainPlayer(st.data.players); st.sel = m ? m.i : null; }
    } catch (e) { st.err = e.message; }
    render();
  }
  function start() { st.on = true; poll(); clearInterval(st.timer); st.timer = setInterval(poll, 1000); }
  const cmd = async (action, value) => {
    try { const r = await runInPage(st.tab.id, mediaCommand, [st.sel, action, value], 'MAIN'); if (r && r.error) ctx.toast(r.error, 'error'); } catch (e) { ctx.toast(e.message, 'error'); }
    poll();
  };
  const pip = async () => {
    try {
      const p = st.data.players[st.sel];
      if (p && p.pip) { await cmd('exitPip'); return; }
      const r = await bgCommand('media:pip', { tabId: st.tab.id, index: st.sel });
      if (r.result === 'no video') ctx.toast(trUi('No video on this page', "Aucune vidéo dans cette page"), 'error');
      if (r.result === 'unavailable') ctx.toast(trUi('Picture-in-picture is disabled in this browser (or by your organization\'s policy).', "L'image dans l'image est désactivée dans ce navigateur (ou par une règle de l'organisation)."), 'error');
    } catch (e) { ctx.toast(/another debugger|already attached/i.test(e.message) ? trUi('DevTools is open on this tab: close it to use picture-in-picture.', "DevTools est ouvert sur cet onglet : ferme-le pour l'image dans l'image.") : trUi('Picture-in-picture refused: ', "Image dans l'image refusée : ") + e.message, 'error'); }
    setTimeout(poll, 400);
  };

  /** Current frame of the video, opened in the viewer (download, copy, edit). */
  const grab = async () => {
    try {
      const r = await runInPage(st.tab.id, grabFrame, [st.sel], 'MAIN');
      if (r.error) return ctx.toast(r.error, 'error');
      // Video from another domain: Chrome forbids reading its pixels, so the displayed area is captured.
      const url = r.dataUrl || (await bgCommand('capture:shot', { tabId: st.tab.id, clip: r.rect })).dataUrl;
      const name = ((st.data.session && st.data.session.title) || st.data.title || 'video') + ' ' + fmtTime(r.t).replace(/:/g, '-');
      lightbox([{ url, title: name }], 0, ctx, { host: 'videos' });
    } catch (e) { ctx.toast(trUi('Could not capture the frame: ', "Capture de l'image impossible : ") + e.message, 'error'); }
  };

  function render() {
    clear(el);
    if (!st.on) return add(el, card(trUi('Player', "Lecteur"), null, small(trUi('Controls the page\'s video or music from the panel, or plays the video in picture-in-picture.', "Contrôle la vidéo ou la musique de la page depuis le panneau, ou passe la vidéo en image dans l'image.")), btn(trUi('Show player', "Afficher le lecteur"), start, { kind: 'primary', ic: 'play' })));
    if (st.err) return add(el, card(trUi('Player', "Lecteur"), null, small(trUi('Player unavailable: ', "Lecteur indisponible : ") + st.err)));
    const d = st.data;
    if (!d || !d.players.length) return add(el, card(trUi('Player', "Lecteur"), trUi('none', "aucun"), small(trUi('No video or sound on this page for now. Start playback on the page: the player will appear here.', "Aucune vidéo ni aucun son dans cette page pour le moment. Lance une lecture dans la page : le lecteur apparaîtra ici."))));
    const p = d.players[st.sel] || d.players[0];
    const s = d.session;
    const title = (s && s.title) || d.title || trUi('Playback', "Lecture");
    const sub = s ? [s.artist, s.album].filter(Boolean).join(' · ') : (p.kind === 'video' ? trUi('Video', "Vidéo") : 'Audio') + (p.w ? ' · ' + p.w + '×' + p.h : '');
    const art = (s && s.artwork) || p.poster || d.image;
    const seek = h('input', { type: 'range', class: 'seek', min: 0, max: p.duration || 0, step: 0.1, value: p.currentTime, disabled: !p.duration,
      onpointerdown: () => (st.dragging = true), onchange: (e) => { st.dragging = false; cmd('seek', e.target.value); }, oninput: (e) => (cur.textContent = fmtTime(+e.target.value)) });
    const cur = h('span', { class: 'mono' }, fmtTime(p.currentTime));
    const ib = (label, title, action, value, extra = '') => h('button', { class: 'icon-btn player-btn' + extra, title, 'aria-label': title, onclick: () => (typeof action === 'function' ? action() : cmd(action, value)) }, label);
    add(el, h('section', { class: 'card player' },
      h('div', { class: 'player-top' }, art ? h('img', { class: 'player-art', src: art, alt: '' }) : h('div', { class: 'player-art empty' }, icon(p.kind === 'video' ? 'media' : 'sound', 26)),
        h('div', { class: 'player-meta' }, h('b', null, trunc(title, 80)), h('small', null, sub), p.live ? h('span', { class: 'kind' }, trUi('live', "direct")) : null)),
      h('div', { class: 'player-seek' }, cur, seek, h('span', { class: 'mono' }, p.live ? trUi('live', "direct") : fmtTime(p.duration))),
      h('div', { class: 'player-controls' },
        ib(icon('prev', 16), trUi('Previous', "Précédent"), 'prev'), ib(icon('rewind', 16), trUi('Back 10 s', "Reculer de 10 s"), 'skip', -10),
        ib(icon(p.paused ? 'play' : 'pause', 20), p.paused ? trUi('Playback', "Lecture") : 'Pause', 'toggle', null, ' main'),
        ib(icon('forward', 16), trUi('Forward 10 s', "Avancer de 10 s"), 'skip', 10), ib(icon('next', 16), trUi('Next', "Suivant"), 'next')),
      h('div', { class: 'player-extra' },
        h('button', { class: 'icon-btn', title: p.muted ? trUi('Unmute', "Rétablir le son") : trUi('Mute', "Couper le son"), 'aria-label': trUi('Sound', "Son"), onclick: () => cmd('mute') }, icon(p.muted || p.volume === 0 ? 'mute' : 'sound', 16)),
        h('input', { type: 'range', class: 'vol', min: 0, max: 1, step: 0.05, value: p.muted ? 0 : p.volume, onpointerdown: () => (st.dragging = true), onchange: (e) => { st.dragging = false; cmd('volume', e.target.value); } }),
        h('select', { title: trUi('Speed', "Vitesse"), onchange: (e) => cmd('rate', e.target.value) }, [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2, 3].map((r) => h('option', { value: r, selected: Math.abs(p.rate - r) < 0.01 }, r + '×'))),
        h('button', { class: 'chip-btn', 'aria-pressed': String(p.loop), onclick: () => cmd('loop') }, trUi('Loop', "Boucle"))),
      h('div', { class: 'row wrap' },
        p.kind === 'video' ? btn(p.pip ? trUi('Exit picture-in-picture', "Quitter l'image dans l'image") : trUi('Picture-in-picture', "Image dans l'image"), pip, { kind: p.pip ? '' : 'primary', ic: 'media', disabled: !d.pipEnabled, title: d.pipEnabled ? null : trUi('Disabled in this browser', "Désactivée dans ce navigateur") }) : null,
        p.kind === 'video' ? btn(trUi('Current frame', "Image actuelle"), grab, { ic: 'capture', title: trUi('Grabs the frame shown right now', "Récupère l'image affichée en ce moment") }) : null,
        btn(trUi('Show on page', "Montrer dans la page"), () => cmd('focus'), { ic: 'target' })),
      d.players.length > 1 ? h('label', null, trUi('Player', "Lecteur"), h('select', { onchange: (e) => { st.sel = +e.target.value; poll(); } }, d.players.map((x) => h('option', { value: x.i, selected: x.i === p.i }, `${x.kind === 'video' ? trUi('Video', "Vidéo") : 'Audio'} ${x.i + 1}${x.paused ? '' : trUi(' (playing)', " (en lecture)")}${x.w ? ' · ' + x.w + '×' + x.h : ''}`)))) : null,
      p.kind === 'video' ? small(trUi('Picture-in-picture goes through Chrome\'s debugger (banner shown for a second). It keeps playing when you switch tabs.', "L'image dans l'image passe par le débogueur de Chrome (bannière affichée une seconde). Elle continue quand tu changes d'onglet.")) : null));
  }

  render();
  getActiveTab().then(async () => { if (await ctx.auto()) start(); });
  return { el, stop() { clearInterval(st.timer); } };
}
