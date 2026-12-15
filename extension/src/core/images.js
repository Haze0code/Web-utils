// Images : reconnaissance d'adresses, noms de fichiers, version d'origine, lecture des octets. Sans interface.
import { runInPage } from './ui.js';
import { makeZip } from './zip.js';

const IMG_EXT = /\.(png|jpe?g|jfif|gif|webp|avif|svg|bmp|ico)(?=$|[?#&])/i;
const MIME_EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/gif': 'gif', 'image/webp': 'webp', 'image/avif': 'avif', 'image/svg+xml': 'svg', 'image/bmp': 'bmp', 'image/x-icon': 'ico', 'image/vnd.microsoft.icon': 'ico' };

export const isHttp = (u) => /^https?:\/\//i.test(String(u || ''));
export const isDataImage = (u) => /^data:image\//i.test(String(u || ''));
/** L'adresse désigne-t-elle une image à coup sûr (extension ou data URI) ? */
export function looksLikeImage(u) {
  if (isDataImage(u)) return true;
  if (!isHttp(u)) return false;
  try { return IMG_EXT.test(new URL(u).pathname); } catch { return false; }
}

/** Colonnes d'un résultat de scraping qui contiennent des images : type « image », ou valeurs qui en sont presque toutes. */
export function imageColumns(rows, columns) {
  return columns.filter((c) => {
    const vals = rows.slice(0, 200).map((r) => r[c.key]).filter(Boolean).map(String);
    if (!vals.length) return false;
    if (c.type === 'image') return vals.some((v) => isHttp(v) || isDataImage(v));
    return vals.filter(looksLikeImage).length / vals.length >= 0.6;
  });
}

/** Colonne la plus parlante pour nommer une ligne (titre, nom, texte court). */
export function titleColumn(rows, columns) {
  const texts = columns.filter((c) => (!c.type || c.type === 'text') && rows.some((r) => r[c.key] && !isHttp(r[c.key])));
  return texts.find((c) => /titre|nom|title|name|alt|produit|libell/i.test(c.name || c.key)) || texts[0] || null;
}

/**
 * Images d'un résultat, sans doublon : [{ url, title, link, row, rows, column }].
 * link : page liée à la ligne (fiche produit, article), pour pouvoir y aller depuis la photo.
 */
export function imagesOfRows(rows, columns) {
  const cols = imageColumns(rows, columns);
  const keys = new Set(cols.map((c) => c.key));
  const title = titleColumn(rows, columns);
  const linkCol = columns.find((c) => !keys.has(c.key) && rows.some((r) => isHttp(r[c.key]) && !looksLikeImage(r[c.key])));
  const seen = new Map();
  rows.forEach((r, i) => {
    for (const c of cols) {
      const url = String(r[c.key] || '');
      if (!isHttp(url) && !isDataImage(url)) continue;
      const known = seen.get(url);
      if (known) { known.rows.push(i); continue; }
      seen.set(url, { url, title: title ? String(r[title.key] || '') : '', link: linkCol && isHttp(r[linkCol.key]) ? r[linkCol.key] : '', row: i, rows: [i], column: c.key });
    }
  });
  return [...seen.values()];
}

/**
 * Adresses possibles de l'image d'origine, de la plus probable à la moins probable (sans l'adresse de départ).
 * Beaucoup de sites servent une vignette dont la taille est écrite dans l'adresse.
 */
export function originalCandidates(url) {
  if (!isHttp(url)) return [];
  const out = new Set();
  let u;
  try { u = new URL(url); } catch { return []; }
  const put = (v) => v && v !== url && out.add(v);
  const path = (p) => { const v = new URL(u); v.pathname = p; return v; };
  // WordPress : photo-300x200.jpg
  if (/-\d{2,4}x\d{2,4}(?=\.\w+$)/.test(u.pathname)) put(path(u.pathname.replace(/-\d{2,4}x\d{2,4}(?=\.\w+$)/, '')).href);
  // Shopify : photo_300x.jpg, photo_300x300_crop_center.jpg
  if (/_(\d{2,4}x\d{0,4}|x\d{2,4})(_crop_\w+)?(@\dx)?(?=\.\w+$)/.test(u.pathname)) put(path(u.pathname.replace(/_(\d{2,4}x\d{0,4}|x\d{2,4})(_crop_\w+)?(@\dx)?(?=\.\w+$)/, '')).href);
  // Cloudinary : /upload/w_300,h_200,c_fill/…
  if (/\/upload\/(?:[a-z]{1,3}_[^/]+\/)+/.test(u.pathname)) put(path(u.pathname.replace(/(\/upload\/)(?:[a-z]{1,3}_[^/]+\/)+/, '$1')).href);
  // Wikimedia : /thumb/a/ab/Nom.jpg/300px-Nom.jpg
  const wiki = /^(.*)\/thumb(\/.+\.\w+)\/\d+px-[^/]+$/.exec(u.pathname);
  if (wiki) put(path(wiki[1] + wiki[2]).href);
  // Next.js : /_next/image?url=…&w=640
  if (/\/_next\/image/.test(u.pathname) && u.searchParams.get('url')) { try { put(new URL(u.searchParams.get('url'), u.origin).href); } catch { /* adresse illisible */ } }
  // Paramètres de taille
  const v = new URL(u);
  let removed = 0;
  for (const k of [...v.searchParams.keys()]) if (/^(w|h|width|height|size|resize|fit|crop|quality|q|dpr|imwidth|imheight|sw|sh)$/i.test(k)) { v.searchParams.delete(k); removed++; }
  // Une adresse signée (jeton, signature) cesse de fonctionner dès qu'on y touche.
  if (removed && !/[?&](s|sig|signature|token|hmac|x-amz-signature)=/i.test(u.search)) put(v.href);
  return [...out];
}

export const clean = (s, max = 80) => String(s || '').normalize('NFC').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max).replace(/[. ]+$/, '').replace(/^[. ]+/, '');

/** Extension du fichier : le type réel prime, sinon l'adresse. */
export function extFor(url, mime = '') {
  const m = String(mime).split(';')[0].trim().toLowerCase();
  if (MIME_EXT[m]) return MIME_EXT[m];
  if (isDataImage(url)) return MIME_EXT[/^data:([^;,]+)/i.exec(url)[1].toLowerCase()] || 'png';
  try { const e = IMG_EXT.exec(new URL(url).pathname); if (e) return e[1].toLowerCase().replace(/jpeg|jfif/, 'jpg'); } catch { /* adresse illisible */ }
  return 'jpg';
}

/** Nom sans extension. mode : 'title' (texte de la ligne), 'file' (nom d'origine), 'number'. */
export function baseName(item, i, mode = 'title', total = 100) {
  const num = String(i + 1).padStart(String(total).length, '0');
  if (mode === 'number') return num;
  if (mode === 'title' && clean(item.title)) return clean(item.title);
  if (!isDataImage(item.url)) {
    try { const b = clean(decodeURIComponent(new URL(item.url).pathname.split('/').filter(Boolean).pop() || '').replace(IMG_EXT, '')); if (b) return b; } catch { /* nom illisible */ }
  }
  return 'image-' + num;
}

/** Noms uniques sans tenir compte de la casse (Windows ne la distingue pas). */
export function dedupeNames(names) {
  const seen = new Set();
  return names.map((n) => {
    const [, base, ext] = /^(.*?)(\.[^./]+)?$/.exec(n);
    let out = n;
    for (let k = 2; seen.has(out.toLowerCase()); k++) out = `${base}-${k}${ext || ''}`;
    seen.add(out.toLowerCase());
    return out;
  });
}

/** Type d'image d'après les premiers octets (l'adresse et l'en-tête du serveur mentent parfois). */
export function sniff(b) {
  const at = (i, s) => [...s].every((c, k) => b[i + k] === c.charCodeAt(0));
  if (b[0] === 0xff && b[1] === 0xd8) return 'image/jpeg';
  if (b[0] === 0x89 && at(1, 'PNG')) return 'image/png';
  if (at(0, 'GIF8')) return 'image/gif';
  if (at(0, 'RIFF') && at(8, 'WEBP')) return 'image/webp';
  if (at(4, 'ftypavi')) return 'image/avif';
  if (at(0, 'BM')) return 'image/bmp';
  if (b[0] === 0 && b[1] === 0 && b[2] === 1 && b[3] === 0) return 'image/x-icon';
  const head = new TextDecoder().decode(b.slice(0, 600)).trimStart();
  if (/^(<\?xml[^>]*>\s*)?(<!--[\s\S]*?-->\s*)*(<!DOCTYPE svg[^>]*>\s*)?<svg[\s>]/i.test(head)) return 'image/svg+xml';
  return '';
}

/** Lecture dans la page (fonction autonome) : certains sites refusent les images demandées d'ailleurs que chez eux. */
export async function readInPage(url) {
  try {
    const r = await fetch(url, { credentials: 'include' });
    if (!r.ok) return { __error: 'HTTP ' + r.status };
    const buf = new Uint8Array(await r.arrayBuffer());
    let s = '';
    for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000));
    return { b64: btoa(s) };
  } catch (e) {
    return { __error: String((e && e.message) || e) };
  }
}

async function direct(url) {
  const r = await fetch(url, { credentials: 'include', signal: AbortSignal.timeout(30000) });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  const bytes = new Uint8Array(await r.arrayBuffer());
  const type = sniff(bytes);
  if (!type) throw new Error('ce n\'est pas une image');
  return { bytes, type, url };
}

/** Octets d'une image : { bytes, type, url }. original : tente d'abord la version non réduite. */
export async function loadImageBytes(url, { tabId = null, original = false } = {}) {
  if (original) for (const c of originalCandidates(url)) { try { return { ...(await direct(c)), upgraded: true }; } catch { /* on essaie la suivante */ } }
  let why;
  try { return await direct(url); } catch (e) { why = e; }
  if (tabId != null && isHttp(url)) {
    try {
      const r = await runInPage(tabId, readInPage, [url]);
      const bytes = Uint8Array.from(atob(r.b64), (c) => c.charCodeAt(0));
      const type = sniff(bytes);
      if (type) return { bytes, type, url };
    } catch { /* la page n'y arrive pas non plus */ }
  }
  throw new Error('Image illisible : ' + why.message);
}

export const toBlob = (r) => new Blob([r.bytes], { type: r.type });

/** Exécute fn sur chaque élément, n à la fois. */
export async function pool(items, n, fn) {
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => { while (next < items.length) { const i = next++; await fn(items[i], i); } }));
}

/** Enregistre un Blob dans Téléchargements, sous-dossiers compris. */
export async function saveBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  try { await chrome.downloads.download({ url, filename, conflictAction: 'uniquify' }); } finally { setTimeout(() => URL.revokeObjectURL(url), 60000); }
}

/**
 * Télécharge un lot d'images.
 * opts : { host, naming, original, as: 'files' | 'zip', tabId, extra: [{ name, content }], onProgress, stopped, zipName }
 * extra : fichiers joints à l'archive, ou fonction qui reçoit la table adresse -> nom de fichier.
 * Renvoie { ok, failed: [{ url, error }], files: Map(adresse -> nom) }.
 */
export async function downloadImages(items, opts = {}) {
  const { host = 'images', naming = 'title', original = false, as = 'files', tabId = null, extra = null, onProgress = () => {}, stopped = () => false, zipName = '' } = opts;
  const folder = 'web-utils/' + (clean(host) || 'images');
  const failed = [], got = new Array(items.length);
  let done = 0, size = 0;
  const taken = [];
  await pool(items, 5, async (it, i) => {
    if (stopped()) return;
    try {
      const r = await loadImageBytes(it.url, { tabId, original });
      // Le nom est fixé à l'arrivée : l'extension dépend du type réel du fichier.
      const name = baseName(it, i, naming, items.length) + '.' + extFor(it.url, r.type);
      taken.push(name);
      const unique = dedupeNames(taken).pop();
      taken[taken.length - 1] = unique;
      if (as === 'zip') { got[i] = { name: unique, content: r.bytes }; size += r.bytes.length; } else { await saveBlob(toBlob(r), folder + '/' + unique); got[i] = { name: unique }; }
    } catch (e) { failed.push({ url: it.url, error: e.message }); }
    onProgress(++done, items.length, size);
  });
  const files = new Map(items.map((it, i) => [it.url, got[i] && got[i].name]).filter(([, n]) => n));
  if (as === 'zip' && files.size) {
    const joined = typeof extra === 'function' ? extra(files) : extra || [];
    const zip = makeZip([...joined, ...got.filter(Boolean).map((f) => ({ name: 'images/' + f.name, content: f.content }))]);
    await saveBlob(new Blob([zip], { type: 'application/zip' }), 'web-utils/' + (clean(zipName) || clean(host) + '_images') + '.zip');
  }
  return { ok: files.size, failed, files };
}

/** Copie une image dans le presse-papiers (Chrome n'y accepte que le PNG). */
export async function copyImage(blob) {
  let png = blob;
  if (blob.type !== 'image/png') {
    const { canvas } = await drawBlob(blob);
    png = await encodeCanvas(canvas);
  }
  await navigator.clipboard.write([new ClipboardItem({ 'image/png': png })]);
}

/**
 * Encode un canevas. Chrome reporte toBlob() aux moments d'inactivité (jusqu'à une seconde par image) :
 * les images petites ou moyennes passent par toDataURL(), immédiat.
 */
export async function encodeCanvas(canvas, type = 'image/png', quality) {
  if (canvas.width * canvas.height <= 1_500_000) {
    const url = canvas.toDataURL(type, quality);
    const cut = url.indexOf(',');
    if (cut > 0 && url.length > 10) return new Blob([Uint8Array.from(atob(url.slice(cut + 1)), (c) => c.charCodeAt(0))], { type: /^data:([^;,]+)/.exec(url)[1] });
  }
  return new Promise((ok, ko) => canvas.toBlob((b) => (b ? ok(b) : ko(new Error('encodage impossible (image trop grande ?)'))), type, quality));
}

/** Dessine un Blob (SVG compris) sur un canevas à sa taille réelle. */
export async function drawBlob(blob) {
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    await new Promise((ok, ko) => { img.onload = ok; img.onerror = () => ko(new Error('image illisible')); img.src = url; });
    const canvas = document.createElement('canvas');
    canvas.width = img.naturalWidth || 512;
    canvas.height = img.naturalHeight || 512;
    canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
    return { canvas, img };
  } finally { URL.revokeObjectURL(url); }
}
