// Page en Markdown : choix du contenu principal et conversion HTML -> Markdown. Fonctions pures (DOM).

const NOISE = 'script,style,noscript,template,iframe,svg,canvas,form,button,input,select,textarea,nav,aside,footer,header,[role=navigation],[role=banner],[role=contentinfo],[aria-hidden=true],[hidden],.cookie,.cookies,[class*=cookie-banner],[class*=newsletter],[class*=share],[class*=social],[class*=related],[class*=comment],[class*=advert],[class*=promo],[id*=cookie]';

/** Élément qui porte le contenu principal (article, main, ou bloc le plus dense en texte). */
export function mainContent(doc) {
  const pick = doc.querySelector('article') || doc.querySelector('main, [role=main]');
  if (pick && pick.textContent.trim().length > 200) return pick;
  let best = doc.body, bestScore = 0;
  for (const el of doc.body ? doc.body.querySelectorAll('div, section') : []) {
    const ps = el.querySelectorAll(':scope > p, :scope > div > p').length;
    const txt = el.textContent.replace(/\s+/g, ' ').length;
    const links = [...el.querySelectorAll('a')].reduce((n, a) => n + a.textContent.length, 0);
    const score = ps * 120 + txt * 0.2 - links * 0.6;
    if (score > bestScore) { best = el; bestScore = score; }
  }
  return best || doc.body;
}

const esc = (t) => t.replace(/([\\`*_[\]#|])/g, '\\$1');
const inlineText = (t) => t.replace(/\s+/g, ' ');

export function htmlToMarkdown(root, baseUrl = '', { images = true, links = true, clean = true } = {}) {
  const node = root.cloneNode(true);
  if (clean) node.querySelectorAll(NOISE).forEach((e) => { if (e !== node) e.remove(); });
  const abs = (u) => { try { return new URL(u, baseUrl).href; } catch { return u || ''; } };

  const inline = (n) => {
    let out = '';
    for (const c of n.childNodes) {
      if (c.nodeType === 3) { out += esc(inlineText(c.textContent)); continue; }
      if (c.nodeType !== 1) continue;
      const tag = c.tagName.toLowerCase();
      const inner = inline(c);
      if (tag === 'strong' || tag === 'b') out += inner.trim() ? `**${inner.trim()}**` : '';
      else if (tag === 'em' || tag === 'i') out += inner.trim() ? `*${inner.trim()}*` : '';
      else if (tag === 'code') out += '`' + c.textContent.replace(/`/g, '\\`') + '`';
      else if (tag === 'a') { const href = c.getAttribute('href'); out += links && href && !href.startsWith('javascript:') && inner.trim() ? `[${inner.trim()}](${abs(href)})` : inner; }
      else if (tag === 'img') { const src = c.getAttribute('src') || c.getAttribute('data-src'); if (images && src) out += `![${esc(c.getAttribute('alt') || '')}](${abs(src)})`; }
      else if (tag === 'br') out += '  \n';
      else if (tag === 'sup') out += '^' + inner;
      else if (tag === 'del' || tag === 's') out += `~~${inner}~~`;
      else out += inner;
    }
    return out;
  };

  const blocks = [];
  const walk = (n, depth = 0) => {
    for (const c of n.childNodes) {
      if (c.nodeType === 3) { const t = inlineText(c.textContent).trim(); if (t) blocks.push(esc(t)); continue; }
      if (c.nodeType !== 1) continue;
      const tag = c.tagName.toLowerCase();
      if (/^h[1-6]$/.test(tag)) { const t = inline(c).trim(); if (t) blocks.push('#'.repeat(+tag[1]) + ' ' + t); }
      else if (tag === 'p') { const t = inline(c).trim(); if (t) blocks.push(t); }
      else if (tag === 'ul' || tag === 'ol') blocks.push(list(c, depth));
      else if (tag === 'pre') { const code = c.querySelector('code'); const lang = ((code || c).className.match(/language-(\w+)/) || [])[1] || ''; blocks.push('```' + lang + '\n' + c.textContent.replace(/\n$/, '') + '\n```'); }
      else if (tag === 'blockquote') { const inner = htmlToMarkdown(c, baseUrl, { images, links, clean: false }); blocks.push(inner.split('\n').map((l) => '> ' + l).join('\n')); }
      else if (tag === 'table') blocks.push(table(c));
      else if (tag === 'hr') blocks.push('---');
      else if (tag === 'img' || tag === 'figure' || tag === 'picture') {
        const img = tag === 'img' ? c : c.querySelector('img');
        if (images && img && (img.getAttribute('src') || img.getAttribute('data-src'))) blocks.push(`![${esc(img.getAttribute('alt') || '')}](${abs(img.getAttribute('src') || img.getAttribute('data-src'))})`);
        const cap = c.querySelector && c.querySelector('figcaption');
        if (cap) blocks.push('*' + inline(cap).trim() + '*');
      } else if (tag === 'dl') { for (const d of c.children) blocks.push(d.tagName === 'DT' ? '**' + inline(d).trim() + '**' : ': ' + inline(d).trim()); }
      else if (/^(div|section|article|main|span|header|figcaption|details|summary|center|font)$/.test(tag)) walk(c, depth);
      else { const t = inline(c).trim(); if (t) blocks.push(t); }
    }
  };
  const list = (el, depth) => {
    const ordered = el.tagName === 'OL';
    let i = +(el.getAttribute('start') || 1);
    const lines = [];
    for (const li of el.children) {
      if (li.tagName !== 'LI') continue;
      const nested = [...li.children].filter((x) => x.tagName === 'UL' || x.tagName === 'OL');
      const clone = li.cloneNode(true);
      clone.querySelectorAll(':scope > ul, :scope > ol').forEach((x) => x.remove());
      lines.push('  '.repeat(depth) + (ordered ? i++ + '. ' : '- ') + inline(clone).trim());
      for (const n of nested) lines.push(list(n, depth + 1));
    }
    return lines.join('\n');
  };
  const table = (t) => {
    const rows = [...t.rows].map((r) => [...r.cells].map((c) => inline(c).trim().replace(/\n/g, ' ')));
    if (!rows.length) return '';
    const w = Math.max(...rows.map((r) => r.length));
    const pad = (r) => [...r, ...Array(w - r.length).fill('')];
    return ['| ' + pad(rows[0]).join(' | ') + ' |', '|' + ' --- |'.repeat(w), ...rows.slice(1).map((r) => '| ' + pad(r).join(' | ') + ' |')].join('\n');
  };
  walk(node);
  return blocks.filter(Boolean).join('\n\n').replace(/\n{3,}/g, '\n\n').trim();
}

/** En-tête YAML (titre, adresse, date) pour Obsidian, Notion, documentation. */
export function frontMatter({ title, url, author, date }) {
  const q = (s) => JSON.stringify(String(s || ''));
  return `---\ntitle: ${q(title)}\nsource: ${q(url)}\n${author ? 'author: ' + q(author) + '\n' : ''}${date ? 'published: ' + q(date) + '\n' : ''}captured: ${q(new Date().toISOString().slice(0, 10))}\n---\n\n`;
}

export function docMeta(doc) {
  const m = (s) => (doc.querySelector(s) || { getAttribute: () => '' }).getAttribute('content') || '';
  return { title: m('meta[property="og:title"]') || (doc.querySelector('title') || {}).textContent || '', author: m('meta[name="author"]'), date: m('meta[property="article:published_time"]') || ((doc.querySelector('time[datetime]') || { getAttribute: () => '' }).getAttribute('datetime') || '') };
}

export const wordCount = (md) => (md.replace(/[#*`>\-|[\]()!]/g, ' ').match(/\S+/g) || []).length;
