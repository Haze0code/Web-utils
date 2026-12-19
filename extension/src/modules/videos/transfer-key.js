// Match only the same source and export choices, without keeping the link in history.
export async function transferKey({ item, quality, mode, lang, subtitles }) {
  const identity = JSON.stringify([
    item.url, item.engine, mode, item.maxHeight, item.container, quality?.id,
    quality?.height, quality?.bandwidth, lang,
    [...(item.subtitleLanguages || [])].sort(), (subtitles || []).map((s) => s.url).sort()
  ]);
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(identity));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
