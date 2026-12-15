// Studio image : calculs de cadrage et de taille (purs), puis conversion par canevas.
import { drawBlob, encodeCanvas as encode } from '../../../core/images.js';

export const FORMATS = [['keep', 'Comme l\'original'], ['image/webp', 'WebP'], ['image/jpeg', 'JPG'], ['image/png', 'PNG']];
export const RATIOS = [['', 'Aucun recadrage'], ['1:1', 'Carré (1:1)'], ['4:3', '4:3'], ['3:2', '3:2'], ['16:9', '16:9'], ['9:16', '9:16 (story)'], ['4:5', '4:5 (portrait)'], ['1.91:1', '1,91:1 (partage)']];
export const EXT = { 'image/webp': 'webp', 'image/jpeg': 'jpg', 'image/png': 'png' };

/** Plus grand rectangle centré de la proportion demandée. */
export function ratioCrop(w, h, ratio) {
  const [a, b] = String(ratio || '').split(':').map(Number);
  if (!a || !b) return { x: 0, y: 0, w, h };
  const r = a / b;
  const cw = Math.min(w, Math.round(h * r)), ch = Math.min(h, Math.round(w / r));
  return { x: Math.round((w - cw) / 2), y: Math.round((h - ch) / 2), w: cw, h: ch };
}

/**
 * Plan de conversion. crop : rectangle en fractions { x, y, w, h } (recadrage à la main), prioritaire sur ratio.
 * rotate : 0, 90, 180, 270. maxW / maxH : 0 = libre ; l'image n'est jamais agrandie.
 */
export function plan(w, h, { ratio = '', crop = null, maxW = 0, maxH = 0, rotate = 0 } = {}) {
  const c = crop ? { x: Math.round(crop.x * w), y: Math.round(crop.y * h), w: Math.max(1, Math.round(crop.w * w)), h: Math.max(1, Math.round(crop.h * h)) } : null;
  const side = rotate % 180 !== 0;
  // La proportion demandée est celle du résultat : on l'inverse si l'image est couchée.
  const s = c || ratioCrop(w, h, side && ratio ? ratio.split(':').reverse().join(':') : ratio);
  const [rw, rh] = side ? [s.h, s.w] : [s.w, s.h];
  const k = Math.min(1, maxW ? maxW / rw : 1, maxH ? maxH / rh : 1);
  return { sx: s.x, sy: s.y, sw: s.w, sh: s.h, w: Math.max(1, Math.round(rw * k)), h: Math.max(1, Math.round(rh * k)), rotate };
}

export const targetType = (format, srcType) => (format !== 'keep' ? format : EXT[srcType] ? srcType : srcType === 'image/svg+xml' || srcType === 'image/gif' || srcType === 'image/x-icon' ? 'image/png' : 'image/webp');

/** Convertit un Blob. opts : celles de plan(), plus format, quality (0 à 1), maxKo, background. */
export async function convert(blob, opts = {}) {
  const { canvas: src } = await drawBlob(blob);
  const p = plan(src.width, src.height, opts);
  const type = targetType(opts.format || 'keep', blob.type);
  const render = (k) => {
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(p.w * k));
    c.height = Math.max(1, Math.round(p.h * k));
    const g = c.getContext('2d');
    g.imageSmoothingQuality = 'high';
    // Le JPG ne connaît pas la transparence : sans fond, elle deviendrait noire.
    if (type === 'image/jpeg' || opts.background) { g.fillStyle = opts.background || '#ffffff'; g.fillRect(0, 0, c.width, c.height); }
    g.translate(c.width / 2, c.height / 2);
    g.rotate((p.rotate * Math.PI) / 180);
    const [dw, dh] = p.rotate % 180 ? [c.height, c.width] : [c.width, c.height];
    g.drawImage(src, p.sx, p.sy, p.sw, p.sh, -dw / 2, -dh / 2, dw, dh);
    return c;
  };
  let canvas = render(1), q = opts.quality ?? 0.82;
  let out = await encode(canvas, type, q);
  const max = (opts.maxKo || 0) * 1024;
  if (max && out.size > max) {
    // D'abord la qualité (sans effet sur le PNG), puis les dimensions.
    if (type !== 'image/png') {
      let lo = 0.3, hi = q, best = null;
      for (let i = 0; i < 6; i++) { const mid = (lo + hi) / 2; const b = await encode(canvas, type, mid); if (b.size <= max) { best = [b, mid]; lo = mid; } else hi = mid; }
      if (best) [out, q] = best; else { q = 0.3; out = await encode(canvas, type, q); }
    }
    for (let k = 0.85; out.size > max && k > 0.05; k *= 0.85) { canvas = render(k); out = await encode(canvas, type, q); }
  }
  // Réencoder sans rien changer peut alourdir : dans ce cas l'original reste le meilleur choix.
  const same = p.w === src.width && p.h === src.height && !p.rotate && type === blob.type;
  if (same && out.size >= blob.size && (!max || blob.size <= max)) return { blob, w: src.width, h: src.height, type, kept: true };
  return { blob: out, w: canvas.width, h: canvas.height, type, quality: q };
}
