// Detector of lists of repeated blocks (cards, results, products, "div" rows).
// Principle: among the children of one parent, those with the same tag are grouped, then only
// those whose inner structure resembles the majority structure are kept (Dice similarity on the
// tag paths). This tolerates optional elements and state classes (odd/even, active).
(function () {
  const WU = globalThis.__WU;
  const MIN_ITEMS = 3;
  const MAX_ANALYZE = 200;
  const MAX_COLUMNS = 14;
  const MAX_SPARSE = 4;
  const BAD_PARENT = new Set(['table', 'thead', 'tbody', 'tfoot', 'tr', 'select', 'datalist', 'colgroup', 'head', 'html', 'svg', 'picture', 'video', 'audio', 'map']);
  const BAD_ITEM = new Set(['option', 'br', 'hr', 'source', 'track', 'col', 'path', 'circle', 'rect', 'line', 'g', 'use', 'svg', 'img', 'picture', 'b', 'i', 'em', 'strong', 'small', 'u', 'sup', 'sub', 'wbr', 'input', 'label', 'th', 'td']);
  const FORMAT = new Set(['b', 'strong', 'em', 'i', 'u', 'small', 'sup', 'sub', 'mark', 'code', 'br', 'abbr', 's', 'wbr']);

  function pathSet(item) {
    const set = new Set();
    let budget = 150;
    (function walk(el, prefix, depth) {
      if (depth > 4 || budget <= 0) return;
      for (const c of el.children) {
        const t = WU.tag(c);
        if (WU.SKIP.has(t)) continue;
        const p = prefix + '>' + t;
        set.add(p);
        budget--;
        walk(c, p, depth + 1);
      }
    })(item, '', 0);
    if (WU.ownText(item)) set.add('#text');
    return set;
  }

  function dice(a, b) {
    if (!a.size || !b.size) return 0;
    let inter = 0;
    for (const x of a) if (b.has(x)) inter++;
    return (2 * inter) / (a.size + b.size);
  }

  function buildTemplate(sets) {
    const freq = new Map();
    for (const s of sets) for (const p of s) freq.set(p, (freq.get(p) || 0) + 1);
    const template = new Set();
    for (const [p, n] of freq) if (n >= sets.length * 0.5) template.add(p);
    return template;
  }

  // Fields of an item element: Map key -> { attr, value, el }.
  // The key is a stable relative path: tag + first stable class, with a rank if repeated.
  function collectFields(item) {
    const out = new Map();
    let bgBudget = 40; // maximum number of computed styles per element (cost)
    // In "merge" mode (repeated siblings with a stable class, e.g. tags), the values of one column are joined.
    const emit = (key, attr, value, el, merge) => {
      if (value == null || value === '') return;
      const prev = out.get(key);
      if (!prev) out.set(key, { attr, value, el });
      else if (merge && !prev.value.split(' | ').includes(value)) prev.value += ' | ' + value;
    };
    const visit = (el, base, merge) => {
      const t = WU.tag(el);
      if (t === 'a') {
        const h = el.getAttribute('href');
        if (h && !/^(javascript:|#)/i.test(h)) emit(base + '@href', 'href', WU.absUrl(h), el, merge);
      }
      if (t === 'img') {
        const src = WU.imgSrc(el);
        if (src) emit(base + '@src', 'src', src, el, merge);
        const alt = el.getAttribute('alt');
        if (alt) emit(base + '@alt', 'alt', WU.clean(alt), el, merge);
        return;
      }
      if (t === 'video' && el.getAttribute('poster')) emit(base + '@src', 'src', WU.absUrl(el.getAttribute('poster')), el, merge);
      // Background image (background-image): very common on cards, invisible to a simple <img>.
      if (t !== 'a' && bgBudget > 0 && !WU.SKIP.has(t) && t !== 'svg' && (el.children.length === 0 || WU.IMG_CLASS.test(el.className || '') || /url\(/i.test(el.getAttribute('style') || ''))) {
        if (el.children.length === 0 ? WU.fullText(el).length < 2 : true) {
          bgBudget--;
          const bg = WU.bgUrl(el);
          if (bg) emit(base + '@bg', 'bg', bg, el, merge);
        }
      }
      if (t === 'time' && el.getAttribute('datetime')) emit(base + '@datetime', 'datetime', el.getAttribute('datetime'), el, merge);

      const inlineOnly = [...el.children].every((c) => FORMAT.has(WU.tag(c)));
      if (inlineOnly) {
        emit(base + '@text', 'text', WU.fullText(el), el, merge);
        return;
      }
      emit(base + '@text', 'text', WU.ownText(el), el, merge);

      // Segment of each child: tag + first stable class (+ strong content type if there is no class).
      const kids = [];
      const totals = new Map();
      for (const c of el.children) {
        const ct = WU.tag(c);
        if (WU.SKIP.has(ct) || ct === 'svg') continue;
        const cls = WU.firstClass(c);
        let seg = ct + (cls ? '.' + cls : '');
        if (!cls && c.children.length === 0) {
          const kind = WU.strongKind(WU.fullText(c));
          if (kind) seg += '~' + kind;
        }
        kids.push({ c, seg, cls });
        totals.set(seg, (totals.get(seg) || 0) + 1);
      }
      const counts = new Map();
      for (const { c, seg, cls } of kids) {
        const n = (counts.get(seg) || 0) + 1;
        counts.set(seg, n);
        if (WU.isHidden(c)) continue;
        const group = !!cls && totals.get(seg) > 1; // repeated siblings with a stable class: a single column
        visit(c, base + '/' + seg + (!group && n > 1 ? '#' + n : ''), merge || group);
      }
    };
    visit(item, '', false);
    return out;
  }

  function mapToRow(map) {
    const row = {};
    for (const [k, f] of map) row[k] = f.value;
    return row;
  }

  function navLike(parent, items, avgLen) {
    if (parent.closest('nav,[role=navigation],footer,[role=contentinfo]')) return 'nav';
    if (avgLen < 30) {
      const linkOnly =
        items.filter((el) => {
          const a = WU.tag(el) === 'a' ? el : el.querySelector('a');
          return a && WU.fullText(a).length >= 0.8 * WU.fullText(el).length;
        }).length / items.length;
      if (linkOnly > 0.8) return 'links';
    }
    return null;
  }

  function analyze(parent, items, bodyLen) {
    const sample = items.slice(0, MAX_ANALYZE);
    const sets = sample.map(pathSet);
    const template = buildTemplate(sets);
    if (!template.size) return null;

    const keep = [];
    sample.forEach((el, i) => {
      if (dice(sets[i], template) >= 0.5 && !WU.isHidden(el)) keep.push(el);
    });
    if (keep.length < MIN_ITEMS) return null;

    const maps = keep.map(collectFields);
    const n = maps.length;

    // Columns: keys present in at least 40% of the elements, in order of appearance.
    const stats = new Map();
    maps.forEach((m) => {
      for (const [key, f] of m) {
        let s = stats.get(key);
        if (!s) {
          s = { key, attr: f.attr, el: f.el, filled: 0, order: stats.size };
          stats.set(key, s);
        }
        s.filled++;
      }
    });
    const all = [...stats.values()];
    let cols = all.filter((s) => s.filled / n >= 0.4).sort((a, b) => a.order - b.order);
    if (!cols.length) return null;
    // If there are too many columns, keep the fullest ones.
    if (cols.length > MAX_COLUMNS) {
      cols = cols
        .sort((a, b) => b.filled - a.filled || a.order - b.order)
        .slice(0, MAX_COLUMNS)
        .sort((a, b) => a.order - b.order);
    }
    // Rare columns (present on a few elements only: badge, Spotify link…): offered but unchecked.
    const sparse = all
      .filter((s) => !cols.includes(s))
      .sort((a, b) => b.filled - a.filled || a.order - b.order)
      .slice(0, MAX_SPARSE);
    sparse.forEach((s) => (s.sparse = true));
    cols = [...cols, ...sparse].sort((a, b) => a.order - b.order);

    const stop = new Set(keep);
    const valuesOf = (c) => maps.map((m) => (m.has(c.key) ? m.get(c.key).value : ''));
    let names = cols.map((c) => WU.semName(c, valuesOf(c), WU.guessName(c.el, c.attr, stop)));

    // Columns whose values are all identical to an earlier column (same link on the image, the title…): the first is kept.
    const dupOf = new Map();
    const seenVals = new Map();
    cols.forEach((c, i) => {
      const sig = valuesOf(c).join('\u0001');
      if (!sig.replace(/\u0001/g, '')) return;
      if (seenVals.has(sig)) dupOf.set(i, seenVals.get(sig));
      else seenVals.set(sig, i);
    });
    // A link shared by several elements of the card is "the" link of the item.
    for (const first of new Set(dupOf.values())) if (cols[first].attr === 'href') names[first] = 'link_url';
    names = WU.uniqueNames(names);
    const columns = cols.map((c, i) => ({
      key: c.key,
      name: names[i],
      attr: c.attr,
      off: dupOf.has(i) || !!c.sparse,
      note: dupOf.has(i) ? 'same as ' + names[dupOf.get(i)] : c.sparse ? 'filled on ' + c.filled + ' item' + (c.filled > 1 ? 's' : '') + ' of ' + n : '',
    }));

    // Quality measurements.
    const texts = keep.map((el) => WU.fullText(el));
    const avgLen = texts.reduce((s, t) => s + t.length, 0) / n;
    if (avgLen < 2) return null;
    const distinct = new Set(texts).size / n;
    if (distinct < 0.4) return null;
    const core = cols.filter((c) => !c.sparse);
    const fill = core.reduce((s, c) => s + c.filled / n, 0) / core.length;
    const share = bodyLen ? Math.min(texts.reduce((s, t) => s + t.length, 0) / bodyLen, 1) : 0;
    const total = items.length * (keep.length / sample.length);

    if (core.length < 2 && avgLen < 15) return null;

    let score =
      25 * Math.min(total, 30) / 30 +
      20 * Math.min(core.length, 6) / 6 +
      10 * fill +
      10 * Math.min(avgLen, 80) / 80 +
      10 * distinct +
      25 * Math.min(share * 1.5, 1);

    const nav = navLike(parent, keep, avgLen);
    if (nav === 'nav') score -= 35;
    else if (nav === 'links') score -= 25;

    return { parent, items: keep, columns, ncore: core.length, template, score, count: Math.round(total), avgLen, nav, itemTag: WU.tag(keep[0]) };
  }

  WU.detectLists = () => {
    const bodyLen = document.body ? WU.fullText(document.body).length : 0;
    const candidates = [];

    for (const parent of document.querySelectorAll('body, body *')) {
      const pt = WU.tag(parent);
      if (WU.SKIP.has(pt) || BAD_PARENT.has(pt)) continue;
      if (parent.children.length < MIN_ITEMS) continue;
      const byTag = new Map();
      for (const c of parent.children) {
        const t = WU.tag(c);
        if (WU.SKIP.has(t) || BAD_ITEM.has(t)) continue;
        if (!byTag.has(t)) byTag.set(t, []);
        byTag.get(t).push(c);
      }
      for (const items of byTag.values()) {
        if (items.length < MIN_ITEMS) continue;
        try {
          const cand = analyze(parent, items, bodyLen);
          if (cand && cand.score >= 30) candidates.push(cand);
        } catch (e) {
          WU.fail('lists', e);
        }
      }
    }

    candidates.sort((a, b) => b.score - a.score);

    // Deduplication: sub-lists of an element of a better list are discarded.
    const accepted = [];
    for (const c of candidates) {
      const nested = accepted.some((a) => a.items.some((it) => it !== c.parent && it.contains(c.parent)));
      if (nested) continue;
      accepted.push(c);
      if (accepted.length >= 4) break;
    }

    return accepted.map((c) => {
      const parentSel = WU.selectorFor(c.parent);
      const itemSel = parentSel + ' > ' + c.itemTag;
      const classes = WU.stableClasses(c.items[0]).filter((cl) => c.items.every((it) => it.classList.contains(cl)));
      const itemShort = c.itemTag + classes.slice(0, 2).map((cl) => '.' + WU.esc(cl)).join('');
      const liveItems = () => {
        const parent = WU.resolve(parentSel, c.parent);
        if (!parent) return [];
        return [...parent.children].filter((el) => {
          if (WU.tag(el) !== c.itemTag || WU.SKIP.has(c.itemTag)) return false;
          if (WU.isHidden(el)) return false;
          return dice(pathSet(el), c.template) >= 0.5;
        });
      };
      const rowsOf = (els) => els.map((el) => mapToRow(collectFields(el)));
      const conf = c.score;
      return WU.makeSource({
        kind: 'dom-list',
        label: 'List · ' + c.count + ' items · ' + c.ncore + ' colonnes',
        confidence: conf,
        hint: itemShort,
        signature: 'dom-list:' + itemSel + ':' + c.columns.filter((x) => !x.off || !/^rempli/.test(x.note)).map((x) => x.key).join('|'),
        rows: rowsOf(c.items.slice(0, 20)),
        count: c.count,
        columns: c.columns,
        getRows: () => rowsOf(liveItems()),
        elements: () => liveItems(),
      });
    });
  };

  WU._lists = { pathSet, dice, collectFields };
  return true;
})();
