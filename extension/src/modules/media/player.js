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
      if (r.result === 'no video') ctx.toast('No video on this page', 'error');
      if (r.result === 'unavailable') ctx.toast('Picture-in-picture is disabled in this browser (or by your organization\'s policy).', 'error');
    } catch (e) { ctx.toast(/another debugger|already attached/i.test(e.message) ? 'DevTools is open on this tab: close it to use picture-in-picture.' : 'Picture-in-picture refused: ' + e.message, 'error'); }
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
    } catch (e) { ctx.toast('Could not capture the frame: ' + e.message, 'error'); }
  };

  function render() {
    clear(el);
    if (!st.on) return add(el, card('Player', null, small('Controls the page\'s video or music from the panel, or plays the video in picture-in-picture.'), btn('Show player', start, { kind: 'primary', ic: 'play' })));
    if (st.err) return add(el, card('Player', null, small('Player unavailable: ' + st.err)));
    const d = st.data;
    if (!d || !d.players.length) return add(el, card('Player', 'none', small('No video or sound on this page for now. Start playback on the page: the player will appear here.')));
    const p = d.players[st.sel] || d.players[0];
    const s = d.session;
    const title = (s && s.title) || d.title || 'Playback';
    const sub = s ? [s.artist, s.album].filter(Boolean).join(' · ') : (p.kind === 'video' ? 'Video' : 'Audio') + (p.w ? ' · ' + p.w + '×' + p.h : '');
    const art = (s && s.artwork) || p.poster || d.image;
    const seek = h('input', { type: 'range', class: 'seek', min: 0, max: p.duration || 0, step: 0.1, value: p.currentTime, disabled: !p.duration,
      onpointerdown: () => (st.dragging = true), onchange: (e) => { st.dragging = false; cmd('seek', e.target.value); }, oninput: (e) => (cur.textContent = fmtTime(+e.target.value)) });
    const cur = h('span', { class: 'mono' }, fmtTime(p.currentTime));
    const ib = (label, title, action, value, extra = '') => h('button', { class: 'icon-btn player-btn' + extra, title, 'aria-label': title, onclick: () => (typeof action === 'function' ? action() : cmd(action, value)) }, label);
    add(el, h('section', { class: 'card player' },
      h('div', { class: 'player-top' }, art ? h('img', { class: 'player-art', src: art, alt: '' }) : h('div', { class: 'player-art empty' }, icon(p.kind === 'video' ? 'media' : 'sound', 26)),
        h('div', { class: 'player-meta' }, h('b', null, trunc(title, 80)), h('small', null, sub), p.live ? h('span', { class: 'kind' }, 'live') : null)),
      h('div', { class: 'player-seek' }, cur, seek, h('span', { class: 'mono' }, p.live ? 'live' : fmtTime(p.duration))),
      h('div', { class: 'player-controls' },
        ib(icon('prev', 16), 'Previous', 'prev'), ib(icon('rewind', 16), 'Back 10 s', 'skip', -10),
        ib(icon(p.paused ? 'play' : 'pause', 20), p.paused ? 'Playback' : 'Pause', 'toggle', null, ' main'),
        ib(icon('forward', 16), 'Forward 10 s', 'skip', 10), ib(icon('next', 16), 'Next', 'next')),
      h('div', { class: 'player-extra' },
        h('button', { class: 'icon-btn', title: p.muted ? 'Unmute' : 'Mute', 'aria-label': 'Sound', onclick: () => cmd('mute') }, icon(p.muted || p.volume === 0 ? 'mute' : 'sound', 16)),
        h('input', { type: 'range', class: 'vol', min: 0, max: 1, step: 0.05, value: p.muted ? 0 : p.volume, onpointerdown: () => (st.dragging = true), onchange: (e) => { st.dragging = false; cmd('volume', e.target.value); } }),
        h('select', { title: 'Speed', onchange: (e) => cmd('rate', e.target.value) }, [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2, 3].map((r) => h('option', { value: r, selected: Math.abs(p.rate - r) < 0.01 }, r + '×'))),
        h('button', { class: 'chip-btn', 'aria-pressed': String(p.loop), onclick: () => cmd('loop') }, 'Loop')),
      h('div', { class: 'row wrap' },
        p.kind === 'video' ? btn(p.pip ? 'Exit picture-in-picture' : 'Picture-in-picture', pip, { kind: p.pip ? '' : 'primary', ic: 'media', disabled: !d.pipEnabled, title: d.pipEnabled ? null : 'Disabled in this browser' }) : null,
        p.kind === 'video' ? btn('Current frame', grab, { ic: 'capture', title: 'Grabs the frame shown right now' }) : null,
        btn('Show on page', () => cmd('focus'), { ic: 'target' })),
      d.players.length > 1 ? h('label', null, 'Player', h('select', { onchange: (e) => { st.sel = +e.target.value; poll(); } }, d.players.map((x) => h('option', { value: x.i, selected: x.i === p.i }, `${x.kind === 'video' ? 'Video' : 'Audio'} ${x.i + 1}${x.paused ? '' : ' (playing)'}${x.w ? ' · ' + x.w + '×' + x.h : ''}`)))) : null,
      p.kind === 'video' ? small('Picture-in-picture goes through Chrome\'s debugger (banner shown for a second). It keeps playing when you switch tabs.') : null));
  }

  render();
  getActiveTab().then(async () => { if (await ctx.auto()) start(); });
  return { el, stop() { clearInterval(st.timer); } };
}
