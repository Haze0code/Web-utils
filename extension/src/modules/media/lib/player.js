// Player: state and commands of the page's videos and sounds (injected, self-contained functions).

/** Lists the page's <video> and <audio> elements (including in open shadow DOMs) with their state. */
export function listPlayers() {
  const found = [];
  const walk = (root) => { for (const el of root.querySelectorAll('video, audio')) found.push(el); for (const host of root.querySelectorAll('*')) if (host.shadowRoot) walk(host.shadowRoot); };
  walk(document);
  const meta = navigator.mediaSession && navigator.mediaSession.metadata;
  const ms = meta ? { title: meta.title || '', artist: meta.artist || '', album: meta.album || '', artwork: (meta.artwork || []).map((a) => a.src).filter(Boolean).pop() || '' } : null;
  const og = (document.querySelector('meta[property="og:image"]') || {}).content || '';
  window.__wuMedia = found;
  return {
    title: document.title,
    session: ms,
    image: og,
    pip: !!document.pictureInPictureElement,
    pipEnabled: document.pictureInPictureEnabled !== false,
    players: found.map((el, i) => {
      const r = el.getBoundingClientRect();
      return {
        i, kind: el.tagName.toLowerCase(), src: el.currentSrc || el.src || '', paused: el.paused, ended: el.ended, currentTime: el.currentTime, duration: isFinite(el.duration) ? el.duration : null,
        volume: el.volume, muted: el.muted, rate: el.playbackRate, loop: el.loop, w: el.videoWidth || 0, h: el.videoHeight || 0, visible: r.width > 40 && r.height > 30,
        pip: document.pictureInPictureElement === el, pipBlocked: el.disablePictureInPicture === true, live: el.duration === Infinity, poster: el.poster || '',
      };
    }),
  };
}

/** Command on player number i. Returns the updated state or { error }. */
export async function mediaCommand(i, action, value) {
  const el = (window.__wuMedia || [])[i] || document.querySelectorAll('video, audio')[i];
  if (!el && !/^(next|prev)$/.test(action)) return { error: 'Player not found (did the page change?)' };
  const clickFirst = (sels, re) => {
    for (const s of sels) { const b = document.querySelector(s); if (b && b.offsetParent !== null) { b.click(); return true; } }
    const b = [...document.querySelectorAll('button,[role=button],a')].find((x) => re.test((x.getAttribute('aria-label') || x.getAttribute('title') || x.textContent || '').trim()) && x.offsetParent !== null);
    if (b) { b.click(); return true; }
    return false;
  };
  try {
    switch (action) {
      case 'play': await el.play(); break;
      case 'pause': el.pause(); break;
      case 'toggle': if (el.paused) await el.play(); else el.pause(); break;
      case 'seek': el.currentTime = Math.max(0, +value || 0); break;
      case 'skip': el.currentTime = Math.max(0, el.currentTime + (+value || 0)); break;
      case 'volume': el.volume = Math.min(1, Math.max(0, +value)); if (el.volume > 0) el.muted = false; break;
      case 'mute': el.muted = !el.muted; break;
      case 'rate': el.playbackRate = +value || 1; break;
      case 'loop': el.loop = !el.loop; break;
      case 'exitPip': if (document.pictureInPictureElement) await document.exitPictureInPicture(); break;
      case 'focus': el.scrollIntoView({ block: 'center', behavior: 'smooth' }); break;
      case 'next':
        if (!clickFirst(['.ytp-next-button', '[data-testid="control-button-skip-forward"]', '[data-testid="next-button"]', 'button.next', '.player-controls__next'], /^(next|suivant|piste suivante|skip forward|titre suivant)/i) && el) el.currentTime = el.duration || el.currentTime;
        break;
      case 'prev':
        if (!clickFirst(['.ytp-prev-button', '[data-testid="control-button-skip-back"]', '[data-testid="previous-button"]', 'button.prev', '.player-controls__prev'], /^(previous|précédent|piste précédente|skip back|titre précédent)/i) && el) el.currentTime = 0;
        break;
      default: return { error: 'unknown command' };
    }
  } catch (e) {
    return { error: /user didn't interact|play\(\) failed|NotAllowed/i.test(String(e && e.message)) ? 'The browser is blocking playback: click once on the page, then try again.' : String((e && e.message) || e) };
  }
  return { ok: true };
}

/** Expression evaluated by the debugger with a simulated user gesture (required by picture-in-picture). */
export function pipExpression(i) {
  return `(async () => {
    const list = window.__wuMediaMain || (window.__wuMediaMain = []);
    const all = []; const walk = (r) => { for (const e of r.querySelectorAll('video')) all.push(e); for (const h of r.querySelectorAll('*')) if (h.shadowRoot) walk(h.shadowRoot); }; walk(document);
    const media = []; const walk2 = (r) => { for (const e of r.querySelectorAll('video, audio')) media.push(e); for (const h of r.querySelectorAll('*')) if (h.shadowRoot) walk2(h.shadowRoot); }; walk2(document);
    let v = media[${Number(i) | 0}];
    if (!v || v.tagName !== 'VIDEO') v = all.find((x) => !x.paused) || all.sort((a, b) => b.clientWidth * b.clientHeight - a.clientWidth * a.clientHeight)[0];
    if (!v) return 'no video';
    if (!document.pictureInPictureEnabled) return 'unavailable';
    if (document.pictureInPictureElement === v) { await document.exitPictureInPicture(); return 'closed'; }
    v.disablePictureInPicture = false;
    v.removeAttribute('disablepictureinpicture');
    await v.requestPictureInPicture();
    if (v.paused) v.play().catch(() => {});
    return 'ok';
  })()`;
}

export const fmtTime = (s) => {
  if (s == null || !isFinite(s)) return '–:––';
  s = Math.max(0, Math.floor(s));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(sec).padStart(2, '0');
};

/** Main player: the one playing, otherwise the largest visible one, otherwise the first. */
export function mainPlayer(players) {
  return players.find((p) => !p.paused && !p.ended) || players.filter((p) => p.kind === 'video' && p.visible).sort((a, b) => b.w * b.h - a.w * a.h)[0] || players.find((p) => p.duration) || players[0] || null;
}

/** Frame currently shown by video i: { dataUrl } or { rect } if the site forbids reading the pixels. Self-contained. */
export function grabFrame(i) {
  const v = (window.__wuMedia || [])[i];
  if (!v || v.tagName !== 'VIDEO') return { error: 'no video' };
  if (!v.videoWidth) return { error: 'The video is not loaded yet: play it for a second.' };
  const t = v.currentTime;
  try {
    const c = document.createElement('canvas');
    c.width = v.videoWidth;
    c.height = v.videoHeight;
    c.getContext('2d').drawImage(v, 0, 0);
    return { dataUrl: c.toDataURL('image/png'), t };
  } catch {
    v.scrollIntoView({ block: 'center', behavior: 'instant' });
    const r = v.getBoundingClientRect();
    return { rect: { x: r.x + scrollX, y: r.y + scrollY, width: r.width, height: r.height }, t };
  }
}
