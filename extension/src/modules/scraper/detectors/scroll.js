// Chargement complet par défilement : scroll infini, listes virtualisées, zones à défilement interne,
// carrousels, boutons « charger plus ». Lit les lignes à chaque étape, car une liste virtualisée
// supprime du DOM ce qui sort de l'écran.
(function () {
  const WU = globalThis.__WU;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const st = (WU._harvest = { stop: false, rows: 0, rounds: 0, clicks: 0, phase: '' });

  const root = () => document.scrollingElement || document.documentElement;
  const isScroller = (el) => {
    if (el === document.body || el === document.documentElement) return false;
    let cs;
    try {
      cs = getComputedStyle(el);
    } catch (e) {
      return false;
    }
    const y = /(auto|scroll)/.test(cs.overflowY) && el.scrollHeight > el.clientHeight + 30 && el.clientHeight >= 60;
    const x = /(auto|scroll)/.test(cs.overflowX) && el.scrollWidth > el.clientWidth + 30 && el.clientWidth >= 60;
    return y || x;
  };
  const findScrollers = () => {
    const out = [];
    for (const el of document.querySelectorAll('body *')) {
      if (out.length >= 8) break;
      if (isScroller(el)) out.push(el);
    }
    return out;
  };

  // Attend que le DOM se calme (plus de mutation pendant quiet ms), au plus max ms.
  function settle(quiet, max) {
    return new Promise((resolve) => {
      let t = setTimeout(done, quiet);
      const started = Date.now();
      const mo = new MutationObserver(() => {
        clearTimeout(t);
        t = setTimeout(done, Date.now() - started > max ? 0 : quiet);
      });
      mo.observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['src', 'style', 'class'] });
      const cap = setTimeout(done, max);
      function done() {
        clearTimeout(t);
        clearTimeout(cap);
        mo.disconnect();
        resolve();
      }
    });
  }

  const posOf = (t) => (t === window ? [root().scrollLeft, root().scrollTop] : [t.scrollLeft, t.scrollTop]);
  const sizeOf = (t) => (t === window ? { h: root().scrollHeight, w: root().scrollWidth, ch: window.innerHeight, cw: window.innerWidth } : { h: t.scrollHeight, w: t.scrollWidth, ch: t.clientHeight, cw: t.clientWidth });
  const atEnd = (t) => {
    const [x, y] = posOf(t);
    const s = sizeOf(t);
    return y + s.ch >= s.h - 2 && x + s.cw >= s.w - 2;
  };
  const step = (t) => {
    const s = sizeOf(t);
    const by = (v) => (t === window ? window.scrollBy(v.x, v.y) : t.scrollBy(v.x, v.y));
    by({ x: 0, y: Math.max(120, Math.round(s.ch * 0.85)) });
    if (s.w > s.cw + 30) by({ x: Math.max(120, Math.round(s.cw * 0.85)), y: 0 });
  };

  const key = (r) => JSON.stringify(r);

  /**
   * opts : { maxMs, pause, maxClicks }
   * Renvoie { rows, rounds, clicks, reason }.
   */
  WU.harvest = async (id, opts) => {
    const o = Object.assign({ maxMs: 60000, pause: 500, maxClicks: 200 }, opts || {});
    const s = WU.sources.get(id);
    if (!s) return { error: 'source-inconnue' };
    st.stop = false;
    st.rows = 0;
    st.rounds = 0;
    st.clicks = 0;
    st.phase = 'défilement';

    const start = Date.now();
    const origin = [window.scrollX, window.scrollY];
    let scrollers = findScrollers();
    const origins = new Map(scrollers.map((e) => [e, posOf(e)]));
    const seen = new Map();
    const read = () => {
      let added = 0;
      for (const r of s.getRows()) {
        const k = key(r);
        if (!seen.has(k)) (seen.set(k, r), added++);
      }
      st.rows = seen.size;
      return added;
    };

    read();
    let reason = 'tout chargé';
    let calm = 0;
    let lastHeight = sizeOf(window).h;
    while (true) {
      if (st.stop) {
        reason = 'arrêté';
        break;
      }
      if (Date.now() - start > o.maxMs) {
        reason = 'durée maximale atteinte';
        break;
      }
      if (st.rounds % 6 === 5) {
        scrollers = findScrollers();
        for (const e of scrollers) if (!origins.has(e)) origins.set(e, posOf(e));
      }
      const targets = [window, ...scrollers];
      const before = targets.map((t) => posOf(t).join(','));
      for (const t of targets) if (!atEnd(t)) step(t);
      await sleep(o.pause);
      await settle(Math.min(250, o.pause * 0.6), o.pause * 3);
      st.rounds++;
      const added = read();
      const h = sizeOf(window).h;
      const moved = targets.some((t, i) => posOf(t).join(',') !== before[i]);
      const grew = h > lastHeight;
      lastHeight = h;
      if (added || grew) {
        calm = 0;
        continue;
      }
      if (moved && !targets.every(atEnd)) continue;
      // Tout est au bout et plus rien ne pousse : on essaie un bouton « charger plus ».
      if (++calm >= 2) {
        const pag = WU.detectPagination();
        if (pag && pag.type === 'load-more' && st.clicks < o.maxClicks && WU.click(pag.selector)) {
          st.clicks++;
          st.phase = 'bouton « charger plus »';
          await sleep(Math.max(800, o.pause * 2));
          await settle(300, 2500);
          if (read() || sizeOf(window).h > lastHeight) {
            calm = 0;
            continue;
          }
        }
        break;
      }
    }

    // On remet la page où elle était.
    for (const [e, p] of origins) {
      try {
        e.scrollTo(p[0], p[1]);
      } catch (err) {
        /* élément retiré */
      }
    }
    window.scrollTo(origin[0], origin[1]);
    await sleep(120);

    // Liste classique : la lecture finale est la plus fidèle (images chargées). Liste virtualisée : on garde le cumul.
    const final = s.getRows();
    const rows = final.length >= seen.size ? final : [...seen.values()];
    st.phase = '';
    return { rows, rounds: st.rounds, clicks: st.clicks, reason, virtualized: final.length < seen.size };
  };

  WU.harvestStatus = () => ({ rows: st.rows, rounds: st.rounds, clicks: st.clicks, phase: st.phase });
  WU.stopHarvest = () => ((st.stop = true), true);
  return true;
})();
