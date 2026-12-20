// Notes per site: site key, search, Markdown export. Pure functions.
export const NOTES_KEY = 'notes:all';

export function hostKey(url) {
  try { const u = new URL(url); return /^https?:/.test(u.protocol) ? u.hostname.replace(/^www\./, '') : ''; } catch { return ''; }
}

const norm = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/** Sites whose name, notes or bookmarks contain the search, with an excerpt. */
export function searchNotes(all, q) {
  const words = norm(q).split(/\s+/).filter(Boolean);
  return Object.entries(all)
    .filter(([, n]) => n && (n.text || n.versions?.length || (n.links || []).length))
    .map(([host, note]) => {
      const hay = norm(host + ' ' + note.text + ' ' + (note.versions || []).join(' ') + ' ' + (note.links || []).map((l) => l.title + ' ' + l.url).join(' '));
      if (words.length && !words.every((w) => hay.includes(w))) return null;
      let excerpt = (note.text || '').replace(/\s+/g, ' ').trim();
      if (words.length) { const i = norm(excerpt).indexOf(words[0]); if (i > 40) excerpt = '…' + excerpt.slice(i - 30); }
      return { host, note, excerpt: excerpt.slice(0, 140) };
    })
    .filter(Boolean)
    .sort((a, b) => (b.note.updated || 0) - (a.note.updated || 0));
}

export function toMarkdown(all) {
  return Object.entries(all).filter(([, n]) => n && (n.text || n.versions?.length || (n.links || []).length)).map(([host, n]) => [`## ${host}`, n.text ? n.text.trim() : '', ...(n.versions || []).map((text) => '---\n' + text), (n.links || []).length ? '### Bookmarks\n' + n.links.map((l) => `- [${(l.title || l.url).replace(/[[\]]/g, '')}](${l.url})`).join('\n') : ''].filter(Boolean).join('\n\n')).join('\n\n') + '\n';
}
