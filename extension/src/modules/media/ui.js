import { trUi } from '../../core/locale.js';
import { saveFile } from '../../core/downloads.js';
// Media module: images, videos, audio, icons, fonts and SVG of the page, with preview and batch download.
import { h, clear } from '../../core/dom.js';
import { hostOf } from '../../core/page.js';
import { download, downloadCsv, fileStem } from '../../core/export.js';
import { add, card, stat, statsRow, notice, small, btn, seg, copy, runInPage, pageTool, trunc, fmtBytes } from '../../core/ui.js';
import { KIND_LABELS, collectMedia, fileNameFor, uniqueNames } from './lib/media.js';
import { mediaPlayer } from './player.js';
import { gallery } from '../../core/gallery.js';

export async function peek() { return null; }

export function mount(root, ctx) {
  // Player at the top of the module: video or music of the page, picture-in-picture.
  const player = mediaPlayer(ctx);
  root.append(player.el);
  const ui = { kind: 'image', sel: new Set(), filter: '', minW: 0, noVariants: true, gallery: {} };
  const tool = pageTool(root, ctx, {
    cls: 'media',
    label: trUi('List media', "Lister les médias"),
    collect: async (tab) => ({ ...(await runInPage(tab.id, collectMedia, [3000])), host: hostOf(tab.url) }),
    render(body, d) {
      const all = [...d.items, ...d.svgs];
      const count = (k) => all.filter((x) => x.kind === k).length;
      add(body, statsRow(stat(count('image'), 'images'), stat(count('video') + count('audio'), trUi('videos / audio', "vidéos / audio")), stat(count('svg'), 'SVG'), stat(fmtBytes(d.items.reduce((n, x) => n + (x.bytes || 0), 0)), trUi('measured', "mesurés"))));
      add(body, seg(Object.keys(KIND_LABELS).map((k) => [k, KIND_LABELS[k], count(k)]), ui.kind, (v) => ((ui.kind = v), ui.sel.clear(), tool.api.redraw())));
      const grid = h('div', { class: 'media-grid' });
      const bar = h('div', { class: 'row wrap' });
      add(body, h('div', { class: 'row filters' }, h('input', { type: 'search', placeholder: trUi('Filter by URL or alt text…', "Filtrer par URL ou texte alternatif…"), value: ui.filter, oninput: (e) => ((ui.filter = e.target.value.toLowerCase()), draw()) }),
        ui.kind === 'image' ? h('select', { onchange: (e) => ((ui.minW = +e.target.value), draw()) }, [[0, trUi('All sizes', "Toutes tailles")], [100, '≥ 100 px'], [300, '≥ 300 px'], [800, '≥ 800 px']].map(([v, l]) => h('option', { value: v, selected: ui.minW === v }, l))) : null,
        ui.kind === 'image' ? h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: ui.noVariants, onchange: (e) => ((ui.noVariants = e.target.checked), draw()) }), trUi('Hide srcset variants', "Masquer les variantes srcset")) : null), bar, grid);
      const list = () => all.filter((x) => x.kind === ui.kind && (!ui.filter || (x.url + ' ' + (x.alt || x.label || '')).toLowerCase().includes(ui.filter)) && (!ui.minW || (x.w || 0) >= ui.minW) && !(ui.noVariants && x.variant));
      const csvBtn = (items) => btn(trUi('CSV list', "Liste CSV"), () => downloadCsv(fileStem(d.host, 'media'), items.map((x) => ({ Type: x.kind, URL: x.url.startsWith('data:') ? '(data URI)' : x.url, Width: x.w || '', Height: x.h || '', Weight: x.bytes || '', Alt: x.alt || '' }))), { ic: 'download' });
      function draw() {
        const items = list();
        clear(grid);
        clear(bar);
        add(bar, h('span', { class: 'stats grow' }, items.length + trUi(' item(s) · ', " élément(s) · ") + ui.sel.size + trUi(' selected', " sélectionné(s)")),
          btn(trUi('Select all', "Tout sélectionner"), () => { items.forEach((x) => ui.sel.add(x.url)); draw(); }),
          btn(trUi('Download selection', "Télécharger la sélection"), () => dl(items.filter((x) => ui.sel.has(x.url))), { kind: 'primary', ic: 'download', disabled: !ui.sel.size }),
          csvBtn(items));
        if (ui.kind === 'video') add(bar, btn(trUi('Videos tool', "Outil Vidéos"), () => ctx.open('videos'), { ic: 'video', title: trUi('Qualities, segmented streams, sound only', "Qualités, flux découpés, son seul") }));
        // Images, icons and SVG: shared gallery (large preview, selection, ZIP, editing).
        const pictures = ['image', 'icon', 'svg'].includes(ui.kind);
        grid.className = pictures ? 'stack' : 'media-grid';
        if (pictures) {
          clear(bar);
          add(bar, h('span', { class: 'stats grow' }, items.length + trUi(' item(s)', " élément(s)")), csvBtn(items));
          const pics = items.map((x) => (x.kind === 'svg' ? { url: 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(x.svg), svg: x.svg, title: x.label || '', w: x.w, h: x.h } : { url: x.url, title: x.alt || '', w: x.w, h: x.h, bytes: x.bytes }));
          return add(grid, items.length ? gallery(pics, ctx, { host: d.host, state: (ui.gallery[ui.kind] ||= { naming: 'file' }) }) : notice(trUi('No items.', "Aucun élément.")));
        }
        if (!items.length) return add(grid, notice(trUi('No items.', "Aucun élément.")));
        for (const x of items.slice(0, 400)) {
          const on = ui.sel.has(x.url);
          const thumb = x.kind === 'font' ? h('span', { class: 'media-ph' }, 'Aa') : h('span', { class: 'media-ph' }, x.kind === 'video' ? trUi('Video', "Vidéo") : 'Audio');
          add(grid, h('div', { class: 'media-item' + (on ? ' on' : '') },
            h('button', { class: 'media-thumb', title: x.url.startsWith('data:') ? 'data URI' : x.url, onclick: () => (on ? ui.sel.delete(x.url) : ui.sel.add(x.url), draw()) }, thumb),
            h('div', { class: 'media-meta' }, h('small', { class: 'mono' }, x.w ? x.w + '×' + x.h : ''), h('small', null, x.bytes ? fmtBytes(x.bytes) : ''), x.css ? h('small', null, 'CSS') : null),
            h('div', { class: 'media-actions' }, x.kind !== 'svg' ? h('a', { href: x.url, target: '_blank', rel: 'noopener noreferrer', class: 'link-btn' }, trUi('Open', "Ouvrir")) : null, h('button', { class: 'link-btn', onclick: () => (x.kind === 'svg' ? copy(ctx, x.svg, trUi('SVG copied', "SVG copié")) : copy(ctx, x.url, trUi('URL copied', "URL copiée"))) }, x.kind === 'svg' ? trUi('Copy', "Copier") : 'URL'))));
        }
        if (items.length > 400) add(grid, small(trUi('Display limited to 400 items; the download takes the whole selection.', "Affichage limité à 400 éléments ; le téléchargement prend toute la sélection.")));
      }
      async function dl(items) {
        const names = uniqueNames(items.map((x, i) => (x.kind === 'svg' ? `web-utils/${d.host}/svg-${i + 1}.svg` : fileNameFor(x, d.host, i))));
        let ok = 0;
        for (let i = 0; i < items.length; i++) {
          const x = items[i];
          try {
            if (x.kind === 'svg') download(names[i].split('/').pop(), x.svg, 'image/svg+xml');
            else await saveFile({ url: x.url, filename: names[i], conflictAction: 'uniquify' });
            ok++;
          } catch { /* URL refused */ }
        }
        ctx.toast(ok + trUi(' download(s) started in Downloads/web-utils/', " téléchargement(s) lancé(s) dans Téléchargements/web-utils/") + d.host);
      }
      draw();
    },
    foot: trUi('Files are downloaded from their original address, into the Downloads/web-utils folder. Respect the copyright of the content.', "Les fichiers sont téléchargés depuis leur adresse d'origine, dans le dossier Téléchargements/web-utils. Respecte les droits d'auteur des contenus."),
  });
  return { unmount() { player.stop(); tool.unmount(); } };
}
