// Détecteur de tableaux : <table> natifs et grilles ARIA (role=table / grid).
(function () {
  const WU = globalThis.__WU;

  function cellsOf(row, selector) {
    return [...row.querySelectorAll(selector)].filter((c) => c.closest('tr, [role=row]') === row);
  }

  // Lit un tableau en { headers, rows } où chaque ligne est un tableau de cellules {text, href}.
  function readHtmlTable(table) {
    const trs = [...table.rows].filter((r) => r.closest('table') === table);
    const grid = [];
    let headerCells = null;
    for (const tr of trs) {
      const cells = [...tr.cells];
      if (!cells.length) continue;
      const allTh = cells.every((c) => c.tagName === 'TH');
      const inHead = tr.parentElement && tr.parentElement.tagName === 'THEAD';
      if ((allTh || inHead) && !headerCells && !grid.length) {
        headerCells = cells;
        continue;
      }
      if ((allTh || inHead) && headerCells) continue; // second en-tête : ignoré
      const row = [];
      for (const c of cells) {
        const a = c.querySelector('a[href]');
        row.push({ text: WU.fullText(c), href: a && !/^(javascript:|#)/i.test(a.getAttribute('href')) ? WU.absUrl(a.getAttribute('href')) : '' });
        const span = Math.min(parseInt(c.getAttribute('colspan') || '1', 10) || 1, 20);
        for (let i = 1; i < span; i++) row.push({ text: '', href: '' });
      }
      grid.push(row);
    }
    let headers = null;
    if (headerCells) {
      headers = [];
      for (const c of headerCells) {
        headers.push(WU.fullText(c));
        const span = Math.min(parseInt(c.getAttribute('colspan') || '1', 10) || 1, 20);
        for (let i = 1; i < span; i++) headers.push('');
      }
    }
    return { headers, grid };
  }

  function readAriaTable(el) {
    const rows = [...el.querySelectorAll('[role=row]')];
    const grid = [];
    let headers = null;
    for (const r of rows) {
      const head = cellsOf(r, '[role=columnheader]');
      if (head.length && !headers) {
        headers = head.map((c) => WU.fullText(c));
        continue;
      }
      const cells = cellsOf(r, '[role=cell],[role=gridcell],[role=rowheader]');
      if (!cells.length) continue;
      grid.push(
        cells.map((c) => {
          const a = c.querySelector('a[href]');
          return { text: WU.fullText(c), href: a ? WU.absUrl(a.getAttribute('href')) : '' };
        }),
      );
    }
    return { headers, grid };
  }

  function toColumns(headers, grid) {
    const width = Math.max(headers ? headers.length : 0, ...grid.map((r) => r.length));
    const cols = [];
    const rawNames = [];
    for (let i = 0; i < width; i++) rawNames.push(headers && headers[i] ? headers[i] : 'colonne_' + (i + 1));
    const names = WU.uniqueNames(rawNames);
    for (let i = 0; i < width; i++) {
      cols.push({ key: 'c' + i, name: names[i] });
      const withLink = grid.filter((r) => r[i] && r[i].href).length;
      if (grid.length && withLink / grid.length >= 0.7) cols.push({ key: 'c' + i + '@href', name: names[i] + '_url', attr: 'href' });
    }
    return cols;
  }

  function toRows(grid, cols) {
    return grid.map((r) => {
      const row = {};
      for (const c of cols) {
        const i = parseInt(c.key.slice(1), 10);
        const cell = r[i];
        row[c.key] = cell ? (c.attr === 'href' ? cell.href : cell.text) : '';
      }
      return row;
    });
  }

  WU.detectTables = () => {
    const out = [];
    const nodes = [...document.querySelectorAll('table, [role=table], [role=grid]')];
    for (const el of nodes) {
      try {
        if (WU.isHidden(el)) continue;
        const isNative = WU.tag(el) === 'table';
        if (isNative && el.querySelector('table')) continue; // tableau de mise en page
        const { headers, grid } = isNative ? readHtmlTable(el) : readAriaTable(el);
        const width = Math.max(headers ? headers.length : 0, ...grid.map((r) => r.length), 0);
        if (grid.length < 2 || width < 2) continue;
        const filled = grid.flat().filter((c) => c.text).length / (grid.length * width);
        if (filled < 0.3) continue;

        const cols = toColumns(headers, grid);
        const sel = WU.selectorFor(el);
        const reread = () => {
          const t = WU.resolve(sel, el);
          if (!t) return [];
          const r = isNative ? readHtmlTable(t) : readAriaTable(t);
          return toRows(r.grid, cols);
        };
        let conf = 55 + Math.min(grid.length, 20) + (headers ? 12 : 0) + Math.min(width, 6) * 2;
        if (el.closest('nav,footer')) conf -= 25;
        const caption = el.querySelector('caption');
        out.push(
          WU.makeSource({
            kind: 'table',
            label: 'Tableau' + (caption ? ' « ' + WU.fullText(caption).slice(0, 40) + ' »' : '') + ' · ' + grid.length + ' lignes · ' + width + ' colonnes',
            confidence: conf,
            hint: sel,
            signature: 'table:' + (headers ? headers.join('|') : width + 'c'),
            rows: toRows(grid, cols),
            columns: cols,
            getRows: reread,
            elements: () => [WU.resolve(sel, el)].filter(Boolean),
          }),
        );
      } catch (e) {
        WU.fail('tables', e);
      }
    }
    return out.sort((a, b) => b.confidence - a.confidence).slice(0, 4);
  };
  return true;
})();
