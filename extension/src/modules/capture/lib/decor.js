// Habillage d'une capture : fond, marge, cadre de navigateur ou de téléphone, coins arrondis, ombre. Et export en PDF.
export const BACKGROUNDS = [['none', 'Aucun'], ['#ffffff', 'Blanc'], ['#f1f1f1', 'Gris clair'], ['#0a0a0a', 'Noir'], ['soft', 'Dégradé clair'], ['dark', 'Dégradé sombre'], ['auto', 'Couleur de l\'image']];
export const FRAMES = [['none', 'Aucun'], ['browser', 'Navigateur'], ['phone', 'Téléphone']];
export const DECOR = { bg: 'none', pad: 6, frame: 'none', radius: 0, shadow: true };
export const isPlain = (o) => o.bg === 'none' && o.frame === 'none' && !o.radius;

/** Dimensions de l'ensemble. Tout est proportionnel à la largeur de la capture. */
export function layout(w, h, o) {
  const u = w / 100;
  const phone = o.frame === 'phone', bar = o.frame === 'browser' ? Math.round(Math.max(22, Math.min(u * 4, 72))) : 0;
  const bezel = phone ? Math.round(u * 3) : 0;
  const pad = o.bg === 'none' ? 0 : Math.round(u * o.pad);
  const fw = w + bezel * 2, fh = h + bezel * 2 + bar;
  const radius = phone ? Math.round(u * 10) : Math.round(u * o.radius * 0.12) || (bar ? Math.round(u * 0.9) : 0);
  return { w: fw + pad * 2, h: fh + pad * 2, fx: pad, fy: pad, fw, fh, ix: pad + bezel, iy: pad + bezel + bar, bar, bezel, radius, pad };
}

function average(src) {
  const c = document.createElement('canvas');
  c.width = c.height = 1;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(src, 0, 0, 1, 1);
  const [r, v, b] = g.getImageData(0, 0, 1, 1).data;
  return [r, v, b];
}

export function compose(src, o, { url = '' } = {}) {
  const L = layout(src.width, src.height, o);
  const c = document.createElement('canvas');
  c.width = L.w;
  c.height = L.h;
  const g = c.getContext('2d');
  if (o.bg !== 'none') {
    if (o.bg === 'soft' || o.bg === 'dark' || o.bg === 'auto') {
      const gr = g.createLinearGradient(0, 0, L.w, L.h);
      let a, b;
      if (o.bg === 'auto') { const m = average(src); const mix = (k, t) => `rgb(${m.map((x) => Math.round(x * (1 - k) + t * k)).join(' ')})`; a = mix(0.35, 255); b = mix(0.35, 0); } else [a, b] = o.bg === 'soft' ? ['#fafafa', '#cfcfcf'] : ['#3a3a3a', '#050505'];
      gr.addColorStop(0, a);
      gr.addColorStop(1, b);
      g.fillStyle = gr;
    } else g.fillStyle = o.bg;
    g.fillRect(0, 0, L.w, L.h);
  }
  const shape = (x, y, w, h, r) => { g.beginPath(); g.roundRect(x, y, w, h, r); };
  if (o.shadow && L.pad) {
    g.save();
    g.shadowColor = 'rgba(0,0,0,0.35)';
    g.shadowBlur = L.pad * 0.7;
    g.shadowOffsetY = L.pad * 0.22;
    g.fillStyle = o.frame === 'phone' ? '#0a0a0a' : '#ffffff';
    shape(L.fx, L.fy, L.fw, L.fh, L.radius);
    g.fill();
    g.restore();
  }
  g.save();
  shape(L.fx, L.fy, L.fw, L.fh, L.radius);
  g.clip();
  if (o.frame === 'phone') { g.fillStyle = '#0a0a0a'; g.fillRect(L.fx, L.fy, L.fw, L.fh); shape(L.ix, L.iy, src.width, src.height, Math.max(0, L.radius - L.bezel)); g.clip(); }
  if (L.bar) {
    g.fillStyle = '#ececec';
    g.fillRect(L.fx, L.fy, L.fw, L.bar);
    const r = L.bar * 0.16, cy = L.fy + L.bar / 2;
    g.fillStyle = '#b9b9b9';
    for (let i = 0; i < 3; i++) { g.beginPath(); g.arc(L.fx + L.bar * 0.5 + i * r * 3.2, cy, r, 0, 7); g.fill(); }
    const x = L.fx + L.bar * 0.5 + r * 11, w = L.fw - (x - L.fx) - L.bar * 0.5, hh = L.bar * 0.62;
    g.fillStyle = '#ffffff';
    shape(x, cy - hh / 2, w, hh, hh / 2);
    g.fill();
    g.save();
    g.clip();
    g.fillStyle = '#555555';
    g.font = `${Math.round(L.bar * 0.34)}px system-ui, sans-serif`;
    g.textBaseline = 'middle';
    g.fillText(url.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, ''), x + hh * 0.5, cy + 1);
    g.restore();
  }
  g.drawImage(src, L.ix, L.iy);
  g.restore();
  return c;
}

/**
 * PDF d'une ou plusieurs images JPG : [{ jpeg: Uint8Array, w, h }], une par page, à la taille de l'image.
 * maxH découpe visuellement une page très longue : le PDF limite une page à 14 400 points.
 */
export function makePdf(images, title = '') {
  const enc = new TextEncoder(), parts = [], offsets = [];
  let at = 0;
  const push = (x) => { const b = typeof x === 'string' ? enc.encode(x) : x; parts.push(b); at += b.length; };
  const obj = (n, body, stream) => { offsets[n] = at; push(`${n} 0 obj\n${body}\n`); if (stream) { push('stream\n'); push(stream); push('\nendstream\n'); } push('endobj\n'); };
  const hex = (s) => 'FEFF' + [...Array(s.length).keys()].map((i) => s.charCodeAt(i).toString(16).padStart(4, '0')).join('');
  push('%PDF-1.4\n%âã\n');
  const pages = images.map((_, i) => 4 + i * 3);
  obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
  obj(2, `<< /Type /Pages /Kids [${pages.map((p) => p + ' 0 R').join(' ')}] /Count ${pages.length} >>`);
  obj(3, `<< /Title <${hex(title)}> /Producer (Web-utils) >>`);
  images.forEach((im, i) => {
    const n = pages[i], k = Math.min(0.75, 14400 / Math.max(im.w, im.h)), w = +(im.w * k).toFixed(2), h = +(im.h * k).toFixed(2);
    const draw = enc.encode(`q ${w} 0 0 ${h} 0 0 cm /Im Do Q`);
    obj(n, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${w} ${h}] /Resources << /XObject << /Im ${n + 1} 0 R >> >> /Contents ${n + 2} 0 R >>`);
    obj(n + 1, `<< /Type /XObject /Subtype /Image /Width ${im.w} /Height ${im.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${im.jpeg.length} >>`, im.jpeg);
    obj(n + 2, `<< /Length ${draw.length} >>`, draw);
  });
  const xref = at, count = offsets.length;
  push(`xref\n0 ${count}\n0000000000 65535 f \n` + offsets.slice(1).map((o) => String(o).padStart(10, '0') + ' 00000 n \n').join('') + `trailer\n<< /Size ${count} /Root 1 0 R /Info 3 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  const out = new Uint8Array(at);
  let p = 0;
  for (const b of parts) { out.set(b, p); p += b.length; }
  return out;
}
