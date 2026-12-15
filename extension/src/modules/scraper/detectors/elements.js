// Detectors of single elements: links, images, emails, phone numbers, social networks, headings, files.
(function () {
  const WU = globalThis.__WU;
  const SOCIAL = [
    ['LinkedIn', /(^|\.)linkedin\.com$/],
    ['X / Twitter', /(^|\.)(twitter|x)\.com$/],
    ['Facebook', /(^|\.)facebook\.com$/],
    ['Instagram', /(^|\.)instagram\.com$/],
    ['YouTube', /(^|\.)youtube\.com$/],
    ['GitHub', /(^|\.)github\.com$/],
    ['TikTok', /(^|\.)tiktok\.com$/],
    ['Pinterest', /(^|\.)pinterest\.[a-z.]+$/],
  ];
  const FILE_EXT = /\.(csv|xlsx?|json|pdf|zip|docx?|pptx?|xml|txt)(\?|#|$)/i;
  const RE_EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g;

  const visibleLinks = () => [...document.querySelectorAll('a[href]')].filter((a) => !/^(javascript:|#|mailto:|tel:)/i.test(a.getAttribute('href')));
  const hostOf = (u) => {
    try {
      return new URL(u).hostname.replace(/^www\./, '');
    } catch (e) {
      return '';
    }
  };

  function dedupe(rows, key) {
    const seen = new Set();
    return rows.filter((r) => {
      const k = r[key];
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
  }

  function links() {
    const build = () =>
      dedupe(
        visibleLinks().map((a) => {
          const url = WU.absUrl(a.getAttribute('href'));
          const internal = hostOf(url) === hostOf(location.href);
          return { text: WU.fullText(a) || a.getAttribute('aria-label') || a.getAttribute('title') || '', url, type: internal ? 'internal' : 'external' };
        }),
        'url',
      );
    const rows = build();
    if (!rows.length) return [];
    const ext = rows.filter((r) => r.type === 'external').length;
    return [WU.makeSource({ kind: 'links', label: 'Links · ' + rows.length + ' (' + ext + ' external)', confidence: 28, hint: 'a[href]', signature: 'links', rows, getRows: build, elements: () => visibleLinks() })];
  }

  // Elements likely to carry a background image: inline style, data-bg, or a telling class.
  const bgCandidates = () => [...document.querySelectorAll('[style*="url("],[data-bg],[data-background],[data-background-image],[class*="image" i],[class*="img" i],[class*="photo" i],[class*="cover" i],[class*="thumb" i],[class*="media" i],[class*="banner" i],[class*="hero" i],[class*="bg" i],[class*="background" i],[class*="picture" i],[class*="visual" i]')].slice(0, 1500);

  function images() {
    const build = () => {
      const rows = [];
      for (const i of document.querySelectorAll('img')) {
        const url = WU.imgSrc(i);
        if (url) rows.push({ url, alt: i.getAttribute('alt') || '', width: i.getAttribute('width') || '', height: i.getAttribute('height') || '', type: 'img' });
      }
      for (const v of document.querySelectorAll('video[poster]')) rows.push({ url: WU.absUrl(v.getAttribute('poster')), alt: '', width: '', height: '', type: 'video poster' });
      for (const el of bgCandidates()) {
        if (WU.tag(el) === 'img') continue;
        const url = WU.bgUrl(el);
        if (url) rows.push({ url, alt: el.getAttribute('aria-label') || el.getAttribute('title') || '', width: '', height: '', type: 'CSS background' });
      }
      return dedupe(rows, 'url');
    };
    const rows = build();
    if (!rows.length) return [];
    const bg = rows.filter((r) => r.type === 'CSS background').length;
    return [WU.makeSource({ kind: 'images', label: 'Images · ' + rows.length + (bg ? ' (including ' + bg + ' as CSS background)' : ''), confidence: 28, hint: 'img, picture, background-image', signature: 'images', rows, getRows: build, elements: () => [...document.querySelectorAll('img')] })];
  }

  function emails() {
    const build = () => {
      const found = new Map();
      for (const a of document.querySelectorAll('a[href^="mailto:"]')) {
        const m = decodeURIComponent(a.getAttribute('href').slice(7).split('?')[0]).trim().toLowerCase();
        if (m) found.set(m, 'mailto link');
      }
      const text = document.body ? (document.body.innerText || document.body.textContent || '').slice(0, 300000) : '';
      for (const m of text.match(RE_EMAIL) || []) if (!found.has(m.toLowerCase())) found.set(m.toLowerCase(), 'text');
      return [...found].map(([email, source]) => ({ email, source }));
    };
    const rows = build();
    if (!rows.length) return [];
    return [WU.makeSource({ kind: 'emails', label: 'Email addresses · ' + rows.length, confidence: 55, hint: 'mailto: + text', signature: 'emails', rows, getRows: build })];
  }

  function phones() {
    const build = () => dedupe([...document.querySelectorAll('a[href^="tel:"]')].map((a) => ({ phone: decodeURIComponent(a.getAttribute('href').slice(4)).trim(), text: WU.fullText(a) })), 'phone');
    const rows = build();
    if (!rows.length) return [];
    return [WU.makeSource({ kind: 'phones', label: 'Phone numbers · ' + rows.length, confidence: 50, hint: 'a[href^="tel:"]', signature: 'phones', rows, getRows: build })];
  }

  function social() {
    const build = () => {
      const rows = [];
      for (const a of visibleLinks()) {
        const url = WU.absUrl(a.getAttribute('href'));
        const h = hostOf(url);
        const hit = SOCIAL.find(([, re]) => re.test(h));
        if (hit && new URL(url).pathname.length > 1) rows.push({ network: hit[0], url });
      }
      return dedupe(rows, 'url');
    };
    const rows = build();
    if (!rows.length) return [];
    return [WU.makeSource({ kind: 'social', label: 'Social networks · ' + rows.length, confidence: 45, hint: 'links to social networks', signature: 'social', rows, getRows: build })];
  }

  function files() {
    const build = () => dedupe(visibleLinks().filter((a) => FILE_EXT.test(a.getAttribute('href'))).map((a) => ({ url: WU.absUrl(a.getAttribute('href')), extension: (a.getAttribute('href').match(FILE_EXT) || [])[1].toLowerCase(), text: WU.fullText(a) })), 'url');
    const rows = build();
    if (!rows.length) return [];
    return [WU.makeSource({ kind: 'files', label: 'Files to download · ' + rows.length, confidence: 42, hint: 'csv, xlsx, pdf, zip…', signature: 'files', rows, getRows: build })];
  }

  function headings() {
    const build = () => [...document.querySelectorAll('h1,h2,h3,h4,h5,h6')].filter((h) => WU.fullText(h)).map((h) => ({ level: WU.tag(h).toUpperCase(), text: WU.fullText(h) }));
    const rows = build();
    if (rows.length < 2) return [];
    return [WU.makeSource({ kind: 'headings', label: 'Headings · ' + rows.length, confidence: 25, hint: 'h1 to h6', signature: 'headings', rows, getRows: build, elements: () => [...document.querySelectorAll('h1,h2,h3,h4,h5,h6')] })];
  }

  WU.detectElements = () => {
    const out = [];
    for (const fn of [emails, phones, social, files, links, images, headings]) {
      try {
        out.push(...fn());
      } catch (e) {
        WU.fail('elements', e);
      }
    }
    return out;
  };
  return true;
})();
