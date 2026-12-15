// Détecteur de pagination : lien « suivant », pages numérotées, bouton « charger plus ».
(function () {
  const WU = globalThis.__WU;
  const RE_NEXT = /^[\W_]*(next|suivante?|page suivante|next page|plus ancien|older|continuer|continue)[\W_]*$/i;
  const RE_ARROW = /^[›»>→▶❯]+$/;
  const RE_MORE = /(load|show|see|view|voir|charger|afficher|plus de)\s+(more|plus|older|résultats|results)|^(more|plus)$/i;

  const isDisabled = (el) => el.disabled || el.getAttribute('aria-disabled') === 'true' || /(^|\s)disabled(\s|$)/.test(el.className || '') || !!el.closest('.disabled,[disabled]');

  function label(el) {
    return WU.clean(el.getAttribute('aria-label') || el.getAttribute('title') || WU.fullText(el));
  }

  function pageFromUrl(url) {
    const u = new URL(url);
    for (const k of ['page', 'p', 'pg', 'pageNumber', 'paged']) {
      const v = u.searchParams.get(k);
      if (v && /^\d+$/.test(v)) return parseInt(v, 10);
    }
    const m = u.pathname.match(/\/(?:page|p)[/-]?(\d+)\/?$/i);
    return m ? parseInt(m[1], 10) : 1;
  }

  WU.detectPagination = () => {
    const res = { type: 'none' };
    try {
      // 1. rel=next (le plus fiable)
      const rel = document.querySelector('a[rel~=next][href], link[rel~=next][href]');
      if (rel && !isDisabled(rel)) {
        const el = rel.tagName === 'A' ? rel : null;
        return { type: 'next-link', via: 'rel=next', href: WU.absUrl(rel.getAttribute('href')), selector: el ? WU.selectorFor(el) : '', label: el ? label(el) : 'rel=next' };
      }

      // 2. libellé « suivant »
      const clickable = [...document.querySelectorAll('a[href], button, [role=button]')].filter((el) => !WU.isHidden(el));
      const next = clickable.find((el) => {
        const t = label(el);
        return (RE_NEXT.test(t) || RE_ARROW.test(t)) && !isDisabled(el);
      });
      if (next) {
        const href = next.tagName === 'A' ? next.getAttribute('href') : '';
        if (href && !/^(javascript:|#)/i.test(href)) return { type: 'next-link', via: 'libellé', href: WU.absUrl(href), selector: WU.selectorFor(next), label: label(next) };
        return { type: 'next-button', selector: WU.selectorFor(next), label: label(next) };
      }

      // 3. pages numérotées : on prend le numéro courant + 1
      const nums = [...document.querySelectorAll('a[href]')].filter((a) => /^\d{1,4}$/.test(WU.clean(a.textContent)) && !WU.isHidden(a));
      const groups = new Map();
      for (const a of nums) {
        const root = a.closest('ul,ol,nav') || a.parentElement;
        if (!groups.has(root)) groups.set(root, []);
        groups.get(root).push(a);
      }
      const best = [...groups.values()].sort((x, y) => y.length - x.length)[0];
      if (best && best.length >= 3) {
        const cur = pageFromUrl(location.href);
        const nextA = best.find((a) => parseInt(WU.clean(a.textContent), 10) === cur + 1);
        if (nextA) return { type: 'next-link', via: 'pages numérotées', href: WU.absUrl(nextA.getAttribute('href')), selector: WU.selectorFor(nextA), label: 'page ' + (cur + 1) };
      }

      // 4. « charger plus »
      const more = clickable.find((el) => RE_MORE.test(label(el)) && !isDisabled(el));
      if (more) return { type: 'load-more', selector: WU.selectorFor(more), label: label(more) };
    } catch (e) {
      WU.fail('pagination', e);
    }
    return res;
  };

  // Clic piloté par le panneau (boutons « suivant » / « charger plus »).
  WU.click = (selector) => {
    const el = document.querySelector(selector);
    if (!el || isDisabled(el)) return false;
    if (el.scrollIntoView) el.scrollIntoView({ block: 'center' });
    el.click();
    return true;
  };
  return true;
})();
