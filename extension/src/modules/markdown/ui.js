// Module Markdown : contenu principal de la page (ou la page entière, ou une sélection) en Markdown propre.
import { h } from '../../core/dom.js';
import { hostOf } from '../../core/page.js';
import { parseHtml } from '../../core/parse.js';
import { download, fileStem } from '../../core/export.js';
import { add, card, stat, statsRow, small, btn, seg, copy, runInPage, pageTool } from '../../core/ui.js';
import { docMeta, frontMatter, htmlToMarkdown, mainContent, wordCount } from './lib/markdown.js';

export async function peek() { return null; }

export function mount(root, ctx) {
  const ui = { scope: 'main', images: true, links: true, front: true, view: 'md' };
  const tool = pageTool(root, ctx, {
    cls: 'markdown',
    label: 'Convertir la page',
    collect: async (tab) => runInPage(tab.id, () => {
      const sel = getSelection && getSelection().rangeCount && !getSelection().isCollapsed ? (() => { const d = document.createElement('div'); d.append(getSelection().getRangeAt(0).cloneContents()); return d.innerHTML; })() : '';
      return { html: document.documentElement.outerHTML.slice(0, 8_000_000), url: location.href, selection: sel };
    }),
    render(body, d) {
      const doc = parseHtml(d.html);
      const meta = docMeta(doc);
      const rootEl = ui.scope === 'selection' && d.selection ? parseHtml('<body>' + d.selection + '</body>').body : ui.scope === 'page' ? doc.body : mainContent(doc);
      const md = (ui.front ? frontMatter({ ...meta, url: d.url }) : '') + htmlToMarkdown(rootEl, d.url, { images: ui.images, links: ui.links, clean: ui.scope !== 'selection' });
      add(body, statsRow(stat(wordCount(md), 'mots'), stat(md.length, 'caractères'), stat((md.match(/^#{1,6} /gm) || []).length, 'titres'), stat(Math.max(1, Math.round(wordCount(md) / 230)) + ' min', 'lecture')));
      add(body, seg([['main', 'Contenu principal'], ['page', 'Page entière'], ['selection', 'Sélection' + (d.selection ? '' : ' (aucune)')]], ui.scope, (v) => ((ui.scope = v), tool.api.redraw())));
      const opt = (k, l) => h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: ui[k], onchange: (e) => ((ui[k] = e.target.checked), tool.api.redraw()) }), l);
      add(body, h('div', { class: 'row wrap' }, opt('images', 'Images'), opt('links', 'Liens'), opt('front', 'En-tête (titre, source, date)')));
      add(body, card(meta.title || hostOf(d.url), null, h('pre', { class: 'code md-out' }, md.slice(0, 200000)),
        h('div', { class: 'row wrap' }, btn('Copier', () => copy(ctx, md, 'Markdown copié'), { kind: 'primary', ic: 'copy' }), btn('Télécharger (.md)', () => download(fileStem(hostOf(d.url), 'page') + '.md', md, 'text/markdown'), { ic: 'download' }))));
      add(body, small('Pratique pour la documentation, une prise de notes (Obsidian, Notion) ou pour donner la page à une IA. Pour une partie précise, sélectionne-la dans la page puis relance.'));
    },
    foot: 'Conversion faite dans l\'extension, rien n\'est envoyé.',
  });
  return { unmount: tool.unmount };
}
