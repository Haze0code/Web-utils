// Exports : CSV (avec BOM pour Excel), JSON, TSV pour le presse-papiers.

/** Noms finaux (uniques) des colonnes sélectionnées. */
export function columnNames(columns) {
  return uniqueNames(columns.filter((c) => c.selected).map((c) => (c.name || c.key).trim() || c.key));
}

/** Applique le choix de colonnes : [{key, name, selected}] -> lignes { nom: valeur }. */
export function shapeRows(rows, columns) {
  const cols = columns.filter((c) => c.selected);
  const names = columnNames(columns);
  return rows.map((r) => Object.fromEntries(cols.map((c, i) => [names[i], r[c.key] == null ? '' : r[c.key]])));
}

function uniqueNames(names) {
  const seen = new Map();
  return names.map((n) => {
    const k = (seen.get(n) || 0) + 1;
    seen.set(n, k);
    return k > 1 ? `${n}_${k}` : n;
  });
}

function csvCell(v) {
  let s = String(v ?? '');
  // Neutralise les formules interprétées par Excel / Sheets (=, +, -, @) tout en gardant les nombres négatifs.
  if (/^[=+@]/.test(s) || /^-(?![\d.,])/.test(s)) s = "'" + s;
  return /[",\n\r;]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}

export function toCsv(rows) {
  if (!rows.length) return '';
  const headers = Object.keys(rows[0]);
  const lines = [headers.map(csvCell).join(',')];
  for (const r of rows) lines.push(headers.map((h) => csvCell(r[h])).join(','));
  return lines.join('\r\n');
}

export function toTsv(rows) {
  if (!rows.length) return '';
  const headers = Object.keys(rows[0]);
  const clean = (v) => String(v ?? '').replace(/[\t\r\n]+/g, ' ');
  return [headers.map(clean).join('\t'), ...rows.map((r) => headers.map((h) => clean(r[h])).join('\t'))].join('\n');
}

export function download(filename, content, mime) {
  const blob = new Blob([content], { type: mime });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

export const downloadCsv = (name, rows) => download(name + '.csv', '﻿' + toCsv(rows), 'text/csv;charset=utf-8');
export const downloadJson = (name, rows) => download(name + '.json', JSON.stringify(rows, null, 2), 'application/json');
export const copyTsv = (rows) => navigator.clipboard.writeText(toTsv(rows));

export function fileStem(host, kind) {
  const d = new Date().toISOString().slice(0, 10);
  return `${(host || 'page').replace(/[^\w.-]+/g, '_')}_${kind}_${d}`;
}
