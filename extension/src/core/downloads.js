export const SORT_KEY = 'downloads:organize';
const groups = {
  video: 'mp4 mkv webm mov ts avi m4v flv mpg ogv mpeg wmv 3gp',
  audio: 'mp3 flac wav m4a aac ogg opus wma',
  image: 'jpg jpeg png svg gif avif webp bmp tif tiff ico heic',
  archive: 'zip rar 7z tar gz bz2 xz',
  subtitle: 'vtt srt ass ssa ttml dfxp smi sbv',
  document: 'pdf csv tsv json txt html htm md xml doc docx xlsx xls pptx js css har graphql yaml yml'
};
const extensions = new Map(Object.entries(groups).flatMap(([group, list]) =>
  list.split(' ').map((ext) => [ext, group])));
const folders = { video: 'Videos', audio: 'Audio', image: 'Images', document: 'Documents',
  archive: 'Archives', subtitle: 'Subtitles', other: 'Other' };

export const extensionOf = (name) => /\.([a-z0-9]{1,12})$/i.exec(name || '')?.[1].toLowerCase() || '';
export const category = (name) => extensions.get(extensionOf(name)) || 'other';

export function organizedName(filename, group) {
  const relative = filename.replaceAll('\\', '/').replace(/^web-utils\//i, '');
  if (relative.split('/').some((part) => !part || part === '.' || part === '..' || part.includes(':'))) {
    throw new Error('Invalid download path');
  }
  return 'Web-utils/' + folders[group || category(relative)] + '/' + relative;
}

export async function organizeEnabled() {
  const saved = await chrome.storage.local.get(SORT_KEY);
  return saved[SORT_KEY] === true;
}

export async function saveFile(options, group) {
  const filename = await organizeEnabled() ? organizedName(options.filename, group) : options.filename;
  return chrome.downloads.download({ conflictAction: 'uniquify', ...options, filename });
}

export async function saveContent(filename, content, mime) {
  const blob = content instanceof Blob && !mime ? content : new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  try { return await saveFile({ url, filename }); }
  finally { setTimeout(() => URL.revokeObjectURL(url), 60000); }
}
