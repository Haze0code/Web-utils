// Utilitaires partagés par les détecteurs du scraper.
// Ces fichiers sont injectés tels quels dans la page (scripts classiques, monde isolé) :
// ils s'attachent à globalThis.__WU et ne doivent rien exposer d'autre.
(function () {
  const WU = (globalThis.__WU = globalThis.__WU || {});
  WU.version = '0.1.0';
  WU.sources = new Map();
  WU.errors = [];

  const SKIP = new Set(['script', 'style', 'noscript', 'template', 'link', 'meta', 'head', 'title', 'base']);
  WU.SKIP = SKIP;

  WU.tag = (el) => el.tagName.toLowerCase();
  WU.clean = (s) => (s || '').replace(/\s+/g, ' ').trim();
  WU.fullText = (el) => WU.clean(el.textContent);
  WU.ownText = (el) => {
    let s = '';
    for (const n of el.childNodes) if (n.nodeType === 3) s += n.nodeValue + ' ';
    return WU.clean(s);
  };

  WU.isHidden = (el) => {
    if (el.hidden) return true;
    if (typeof el.checkVisibility === 'function') {
      try {
        return !el.checkVisibility({ visibilityProperty: true });
      } catch (e) {
        /* repli ci-dessous */
      }
    }
    const w = el.ownerDocument.defaultView;
    if (!w) return false;
    try {
      const cs = w.getComputedStyle(el);
      return cs.display === 'none' || cs.visibility === 'hidden';
    } catch (e) {
      return false;
    }
  };

  WU.absUrl = (href) => {
    try {
      return new URL(href, document.baseURI).href;
    } catch (e) {
      return href;
    }
  };

  WU.esc = (s) => (globalThis.CSS && CSS.escape ? CSS.escape(s) : String(s).replace(/[^\w-]/g, (c) => '\\' + c));

  // --- Classes : stables (utilisables dans un sélecteur) ou générées (hash, CSS-in-JS) ---
  const STATE_CLASS = /^(active|selected|current|open|opened|show|shown|hidden|disabled|odd|even|first|last|hover|focus|is-.+|has-.+|js-.+)$/i;
  WU.isStableClass = (c) => {
    if (!c || c.length < 2 || c.length > 30) return false;
    if (/^(css|sc|jss|jsx|svelte|emotion|styled)-/i.test(c)) return false;
    if (/\d{3,}/.test(c)) return false;
    if (/^[a-z0-9]{6,}$/i.test(c) && /\d/.test(c) && /[a-z]/i.test(c)) return false;
    if (/__[A-Za-z0-9_-]{4,8}$/.test(c) && /[A-Z0-9]/.test(c.slice(-5))) return false; // CSS modules
    if (STATE_CLASS.test(c)) return false;
    return true;
  };
  WU.stableClasses = (el) => [...(el.classList || [])].filter(WU.isStableClass);
  WU.firstClass = (el) => WU.stableClasses(el)[0] || '';

  // Nom lisible déduit d'une classe (BEM, CSS modules) : « product-card__title » -> « title ».
  WU.nameClass = (el) => {
    for (const raw of el.classList || []) {
      const c = raw.replace(/__[A-Za-z0-9_-]{4,8}$/, (m) => (/[A-Z0-9]/.test(m.slice(-5)) ? '' : m));
      if (!c || c.length < 2 || /\d{3,}/.test(c) || STATE_CLASS.test(c)) continue;
      if (/^(css|sc|jss|jsx|svelte|emotion|styled)-/i.test(c)) continue;
      if (/^[a-z0-9]{6,}$/i.test(c) && /\d/.test(c) && /[a-z]/i.test(c)) continue;
      const bem = c.split('__');
      return bem[bem.length - 1];
    }
    return '';
  };

  // --- Sélecteur CSS le plus court qui retrouve l'élément de façon unique ---
  WU.selectorFor = (el) => {
    const parts = [];
    let cur = el;
    while (cur && cur.nodeType === 1 && cur !== document.documentElement) {
      let seg = WU.tag(cur);
      if (cur.id && /^[A-Za-z][\w-]{1,30}$/.test(cur.id) && !/\d{3,}/.test(cur.id) && document.querySelectorAll('#' + WU.esc(cur.id)).length === 1) {
        parts.unshift('#' + WU.esc(cur.id));
        break;
      }
      const cls = WU.stableClasses(cur).slice(0, 2);
      if (cls.length) seg += cls.map((c) => '.' + WU.esc(c)).join('');
      const parent = cur.parentElement;
      if (parent) {
        const same = [...parent.children].filter((s) => s.matches(seg));
        if (same.length > 1) {
          const sameTag = [...parent.children].filter((s) => s.tagName === cur.tagName);
          seg = WU.tag(cur) + ':nth-of-type(' + (sameTag.indexOf(cur) + 1) + ')';
        }
      }
      parts.unshift(seg);
      try {
        const found = document.querySelectorAll(parts.join(' > '));
        if (found.length === 1 && found[0] === el) break;
      } catch (e) {
        /* sélecteur invalide, on continue à remonter */
      }
      cur = parent;
    }
    return parts.join(' > ');
  };

  WU.resolve = (selector, el) => {
    if (el && el.isConnected) return el;
    try {
      return document.querySelector(selector);
    } catch (e) {
      return null;
    }
  };

  // --- Types de colonnes ---
  const RE_EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
  const RE_PRICE = /[€$£¥]|\b(eur|usd|gbp|chf|cad)\b/i;
  const RE_NUMBER = /^[-+]?\d[\d\s.,'’]*%?$/;
  const RE_DATE = /^\d{4}-\d{2}-\d{2}([T\s]\d{2}:\d{2})?|^\d{1,2}[\/.-]\d{1,2}[\/.-]\d{2,4}$/;

  // Dates écrites en toutes lettres (« 10 au 28 décembre 2026 », « 06 & 07 janv. 2027 », « March 3, 2026 »).
  const MONTH = '(?:janvier|janv|f[ée]vrier|f[ée]vr|f[ée]v|mars|avril|avr|mai|juin|juillet|juil|ao[uû]t|septembre|sept|octobre|oct|novembre|nov|d[ée]cembre|d[ée]c|january|jan|february|feb|march|mar|april|apr|may|june|jun|july|jul|august|aug|september|sep|october|november|december|dec)\\.?(?![\\p{L}])';
  const RE_DATE_TEXT = new RegExp('(?<![\\d\\p{L}])\\d{1,2}(?:er)?\\s*(?:(?:au|à|to|&|et|-|–|—|/)\\s*\\d{1,2}(?:er)?\\s*)?' + MONTH + '|(?<![\\p{L}])' + MONTH + '\\s*\\d{1,2}(?:st|nd|rd|th)?\\b', 'iu');
  const RE_TIME = /^\d{1,2}\s?[h:]\s?\d{0,2}$/i;
  const RE_PHONE = /^(\+|00|0)\d[\d\s.()-]{7,16}$/;
  const RE_RATING = /(^|\s)\d(?:[.,]\d)?\s*(\/|sur|out of)\s*(5|10)\b|[★⭐]|\b(étoiles?|stars?)\b/i;
  const RE_STOCK = /\b(en stock|in stock|[ée]puis[ée]e?|sold out|out of stock|rupture|indisponible|disponible|complet|dernières places|dernieres places|sur commande|few left|bient[ôo]t|coming soon|available)\b/i;
  WU.isDateText = (x) => x.length <= 50 && RE_DATE_TEXT.test(x);

  WU.guessType = (values, attr) => {
    if (attr === 'href') return 'url';
    if (attr === 'src' || attr === 'bg') return 'image';
    const v = values.filter((x) => x !== '' && x != null).map(String).slice(0, 50);
    if (!v.length) return 'text';
    const share = (fn) => v.filter(fn).length / v.length;
    if (share((x) => RE_EMAIL.test(x)) >= 0.7) return 'email';
    if (share((x) => /^https?:\/\//i.test(x)) >= 0.7) return 'url';
    if (share((x) => RE_PRICE.test(x) && /\d/.test(x) && x.length < 28) >= 0.7) return 'price';
    if (share((x) => RE_PHONE.test(x) && x.replace(/\D/g, '').length >= 9) >= 0.7) return 'phone';
    if (share((x) => RE_NUMBER.test(x)) >= 0.7) return 'number';
    if (share((x) => RE_DATE.test(x) || WU.isDateText(x)) >= 0.7) return 'date';
    if (share((x) => RE_TIME.test(x)) >= 0.7) return 'time';
    if (share((x) => x.length < 40 && RE_RATING.test(x)) >= 0.7) return 'rating';
    if (share((x) => x.length < 40 && RE_STOCK.test(x)) >= 0.7) return 'availability';
    return 'text';
  };

  // Type de contenu "fort" d'un texte court (prix, nombre, date, e-mail), sinon ''.
  // Sert à aligner les colonnes quand les classes sont générées et qu'un élément optionnel décale les rangs.
  WU.strongKind = (txt) => {
    if (!txt || txt.length > 30) return '';
    if (RE_EMAIL.test(txt)) return 'email';
    if (RE_PRICE.test(txt) && /\d/.test(txt)) return 'price';
    if (RE_DATE.test(txt) || WU.isDateText(txt)) return 'date';
    if (RE_NUMBER.test(txt)) return 'num';
    return '';
  };

  // --- Images : <img> (lazy-load, srcset), <picture>, fonds CSS (background-image), data-bg ---
  const BLANK = /^data:|(^|\/)(blank|spacer|pixel|transparent|placeholder)[\w.-]*\.(gif|png)(\?|$)/i;
  const bestOfSrcset = (set) => {
    let best = '';
    let bestW = -1;
    for (const part of String(set).split(',')) {
      const [u, d] = part.trim().split(/\s+/);
      if (!u) continue;
      const w = d ? parseFloat(d) || 1 : 1;
      if (w > bestW) (best = u), (bestW = w);
    }
    return best;
  };
  WU.imgSrc = (img) => {
    const cands = [img.currentSrc, img.getAttribute('src'), img.getAttribute('data-src'), img.getAttribute('data-lazy-src'), img.getAttribute('data-original'), img.getAttribute('data-lazy')];
    for (const c of cands) if (c && !BLANK.test(c)) return WU.absUrl(c);
    const set = img.getAttribute('srcset') || img.getAttribute('data-srcset') || (img.parentElement && img.parentElement.tagName === 'PICTURE' && (img.parentElement.querySelector('source[srcset]') || {}).srcset);
    return set ? WU.absUrl(bestOfSrcset(set)) : '';
  };
  const CSS_URL = /url\(\s*(['"]?)(.*?)\1\s*\)/i;
  const IMG_CLASS = /(image|img|photo|picture|cover|thumb|media|visual|banner|poster|avatar|bg|background|hero)/i;
  WU.IMG_CLASS = IMG_CLASS;
  WU.bgUrl = (el) => {
    for (const a of ['data-bg', 'data-background', 'data-background-image', 'data-bg-src']) {
      const v = el.getAttribute(a);
      const m = v && (CSS_URL.exec(v) || [null, '', v.trim()]);
      if (m && m[2] && !BLANK.test(m[2]) && !/\s/.test(m[2])) return WU.absUrl(m[2]);
    }
    let m = /background/i.test(el.getAttribute('style') || '') ? CSS_URL.exec(el.getAttribute('style')) : null;
    if (!m) {
      const w = el.ownerDocument.defaultView;
      try {
        const bi = w && w.getComputedStyle(el).backgroundImage;
        if (bi && bi !== 'none') m = CSS_URL.exec(bi);
      } catch (e) {
        /* élément détaché : pas de fond lisible */
      }
    }
    return m && m[2] && !BLANK.test(m[2]) ? WU.absUrl(m[2]) : '';
  };

  // --- Noms de colonnes parlants (selon le contenu, le contexte ou des synonymes courants) ---
  const SYN = [
    [/^(title|label|name|heading|headline|nom|libelle|intitule)$/, 'titre'],
    [/^(period|dates?|when|day|jour|quand)$/, 'date'],
    [/^(price|amount|cost|tarif|prix)$/, 'prix'],
    [/^(img|image|photo|picture|thumbnail|thumb|cover|media|visual|poster)$/, 'image'],
    [/^(desc|description|summary|excerpt|teaser|subtitle|sous_titre|chapo|resume)$/, 'description'],
    [/^(category|cat|categorie|genre|type)$/, 'categorie'],
    [/^(location|venue|place|lieu|salle|city|ville)$/, 'lieu'],
    [/^(cta|button|btn|bouton)$/, 'bouton'],
  ];
  WU.canonName = (n) => {
    for (const [re, to] of SYN) if (re.test(n)) return to;
    return n;
  };
  const GENERIC = /^(champ|texte|text|lien|lien_url|element|image|image_url|titre|bouton|link|item|div|span|a|p|li)(_\d+)?$/;
  const OLD_PRICE = /(old|was|before|original|regular|compare|strike|cross|previous|barre|ancien|initial)/i;
  const NEW_PRICE = /(sale|promo|special|now|current|reduced|solde)/i;

  /** Nom du premier ancêtre (jusqu'à 4 niveaux, sans sortir de l'élément répété) qui porte une classe parlante. */
  WU.ctxName = (el, stop) => {
    let cur = el.parentElement;
    for (let i = 0; cur && i < 4 && !(stop && stop.has(cur)); i++, cur = cur.parentElement) {
      const n = WU.nameClass(cur);
      if (n) return n;
    }
    return '';
  };

  /**
   * Nom final d'une colonne : le contenu prime pour les types reconnaissables (prix, date, e-mail…),
   * puis la classe de l'élément ou de son contexte, puis la balise.
   */
  WU.semName = (col, values, current) => {
    const v = values.filter((x) => x !== '' && x != null).map(String).slice(0, 40);
    const el = col.el;
    const cls = el && el.className && typeof el.className === 'string' ? el.className : '';
    if (col.attr === 'href') {
      const t = WU.clean(el.textContent || el.getAttribute('aria-label') || el.getAttribute('title') || '');
      if (/r[ée]serv|billet|ticket|book/i.test(t)) return 'reservation_url';
      if (/achet|buy|panier|cart|command|order/i.test(t)) return 'achat_url';
      if (/inscri|register|sign ?up/i.test(t)) return 'inscription_url';
      return WU.canonName(current.replace(/_url$/, '')) === 'titre' ? 'lien_url' : current;
    }
    if (col.attr === 'src' || col.attr === 'bg') return GENERIC.test(current.replace(/_(url|src)$/, '')) || /^image/.test(current) ? 'image_url' : current;
    if (col.attr !== 'text') return current;
    const type = WU.guessType(v, col.attr);
    const struck = el && (/^(del|s|strike)$/.test(WU.tag(el)) || OLD_PRICE.test(cls) || (el.parentElement && /^(del|s|strike)$/.test(WU.tag(el.parentElement))));
    if (type === 'price') return struck || OLD_PRICE.test(current) ? 'prix_barre' : NEW_PRICE.test(current) ? 'prix_promo' : 'prix';
    if (type === 'date') return 'date';
    if (type === 'time') return 'heure';
    if (type === 'email') return 'email';
    if (type === 'phone') return 'telephone';
    if (type === 'rating') return 'note';
    if (type === 'availability') return 'disponibilite';
    if (v.length && v.filter((x) => /^[-−–]\s?\d{1,3}\s?%$/.test(x)).length / v.length >= 0.7) return 'remise';
    return WU.canonName(current);
  };
  WU.isGenericName = (n) => GENERIC.test(n);

  WU.guessName = (el, attr, stop) => {
    const t = WU.tag(el);
    const prop = el.getAttribute('itemprop') || el.getAttribute('data-testid') || el.getAttribute('data-test') || '';
    let base = prop || WU.nameClass(el) || (/^(img|span|div|a|p|li|strong|em|small|b|i)$/.test(t) || attr === 'bg' ? WU.ctxName(el, stop) : '');
    if (!base) {
      const byTag = { h1: 'titre', h2: 'titre', h3: 'titre', h4: 'titre', h5: 'titre', h6: 'titre', a: 'lien', img: 'image', time: 'date', p: 'texte', button: 'bouton', li: 'element', span: 'texte', div: 'texte' };
      base = byTag[t] || 'champ';
    }
    base = base
      .replace(/([a-z])([A-Z])/g, '$1_$2')
      .replace(/[^\p{L}\p{N}]+/gu, '_')
      .replace(/^_+|_+$/g, '')
      .toLowerCase();
    if (!base) base = 'champ';
    if (attr === 'href') return base === 'lien' ? 'lien_url' : base + '_url';
    if (attr === 'src' || attr === 'bg') return base === 'image' ? 'image_url' : base + '_image';
    if (attr === 'alt') return base + '_alt';
    if (attr === 'datetime') return base + '_datetime';
    return base;
  };

  WU.uniqueNames = (names) => {
    const seen = new Map();
    return names.map((n) => {
      const k = (seen.get(n) || 0) + 1;
      seen.set(n, k);
      return k > 1 ? n + '_' + k : n;
    });
  };

  // --- Aplatit un objet JSON en { 'a.b': valeur } ---
  WU.flatten = (obj, maxDepth = 2, prefix = '', out = {}) => {
    if (obj == null) return out;
    if (typeof obj !== 'object') {
      out[prefix || 'value'] = obj;
      return out;
    }
    if (Array.isArray(obj)) {
      if (obj.every((x) => x == null || typeof x !== 'object')) out[prefix] = obj.join(' | ');
      else out[prefix] = JSON.stringify(obj).slice(0, 300);
      return out;
    }
    for (const [k, v] of Object.entries(obj)) {
      if (k.startsWith('@') && k !== '@type') continue;
      const key = prefix ? prefix + '.' + k : k;
      if (v == null) continue;
      if (typeof v === 'object' && !Array.isArray(v) && maxDepth > 0) WU.flatten(v, maxDepth - 1, key, out);
      else if (typeof v === 'object') WU.flatten(v, 0, key, out);
      else out[key] = v;
    }
    return out;
  };

  /**
   * Crée et enregistre une source de données.
   * opts : { kind, label, confidence, hint, signature, rows (initiales, éventuellement un échantillon),
   *          count, columns? [{key,name,type?,attr?}], getRows (relecture complète à la demande),
   *          elements? () => Element[] (pour le surlignage) }
   * Les lignes sont des objets indexés par la clé de colonne.
   */
  let counter = 0;
  WU.makeSource = (opts) => {
    const rows = opts.rows || [];
    let columns = opts.columns;
    if (!columns) {
      const keys = [];
      const seen = new Set();
      for (const r of rows) for (const k of Object.keys(r)) if (!seen.has(k)) (seen.add(k), keys.push(k));
      columns = keys.slice(0, 30).map((k) => ({ key: k, name: k }));
    }
    const names = WU.uniqueNames(columns.map((c) => c.name));
    const cols = columns.map((c, i) => {
      const values = rows.map((r) => r[c.key]).filter((v) => v !== '' && v != null);
      const distinct = new Set(values.map(String));
      const constant = rows.length > 2 && distinct.size === 1;
      return {
        key: c.key,
        name: names[i],
        type: c.type || WU.guessType(values, c.attr),
        coverage: rows.length ? Math.round((values.length / rows.length) * 100) / 100 : 0,
        constant,
        note: c.note || '',
        selected: !constant && !c.off,
      };
    });
    if (cols.length && !cols.some((c) => c.selected)) cols[0].selected = true;

    const id = opts.kind + '-' + ++counter;
    const source = {
      id,
      kind: opts.kind,
      label: opts.label,
      confidence: Math.max(0, Math.min(100, Math.round(opts.confidence))),
      count: opts.count != null ? opts.count : rows.length,
      hint: opts.hint || '',
      signature: opts.signature || opts.kind + ':' + cols.map((c) => c.key).join('|'),
      columns: cols,
      preview: rows.slice(0, 5).map((r) => Object.fromEntries(cols.map((c) => [c.key, r[c.key] == null ? '' : String(r[c.key])]))),
      getRows: opts.getRows || (() => rows),
      elements: opts.elements || null,
    };
    WU.sources.set(id, source);
    return source;
  };

  WU.publicView = (s) => ({
    id: s.id,
    kind: s.kind,
    label: s.label,
    confidence: s.confidence,
    count: s.count,
    hint: s.hint,
    signature: s.signature,
    columns: s.columns,
    preview: s.preview,
    highlightable: !!s.elements,
  });

  WU.fail = (where, e) => WU.errors.push(where + ': ' + (e && e.message ? e.message : String(e)));

  return true;
})();
