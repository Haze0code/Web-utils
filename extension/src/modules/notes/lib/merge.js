// Shared between live editing and backup import. Each edit supplies the
// original snapshot, so stale views cannot discard an unrelated change.
export function combineNote(current = {}, incoming = {}, base, now = Date.now()) {
  const bookmarks = (n) => new Map((n?.links || []).map((l) => [l.url, l]));
  const links = bookmarks(current), edited = bookmarks(incoming);
  if (base) {
    for (const [url, old] of bookmarks(base)) {
      if (!edited.has(url) && links.get(url)?.at === old.at) links.delete(url);
      if (edited.has(url)) edited.delete(url);
    }
  }
  for (const [url, entry] of edited) links.set(url, entry);
  const existing = current.text || '', next = incoming.text || '';
  const changed = base ? next !== (base.text || '') : !!next;
  const text = changed && (base || !existing) ? next : existing;
  const versions = new Set([...(current.versions || []), ...(incoming.versions || [])]);
  if (changed && existing && next !== existing && (!base || existing !== (base.text || ''))) {
    versions.add(base ? existing : next);
  }
  versions.delete(text);
  return { text, links: [...links.values()].sort((a, b) => b.at - a.at), updated: now,
    ...(versions.size ? { versions: [...versions] } : {}) };
}
