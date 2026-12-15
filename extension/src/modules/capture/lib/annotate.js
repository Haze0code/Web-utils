// Éditeur d'annotations sur une capture : crayon, rectangle, flèche, texte, floutage. Rendu sur <canvas>.
export const TOOLS = [['rect', 'Cadre'], ['arrow', 'Flèche'], ['pen', 'Crayon'], ['text', 'Texte'], ['blur', 'Masquer']];
export const COLORS = [['#e5484d', 'Rouge'], ['#111111', 'Noir'], ['#ffffff', 'Blanc']];

export function createEditor(canvas, image, onChange = () => {}) {
  const ctx = canvas.getContext('2d');
  canvas.width = image.naturalWidth || image.width;
  canvas.height = image.naturalHeight || image.height;
  const st = { tool: 'rect', color: COLORS[0][0], width: Math.max(3, Math.round(canvas.width / 400)), shapes: [], draft: null };
  const pt = (e) => { const r = canvas.getBoundingClientRect(); return [((e.clientX - r.left) / r.width) * canvas.width, ((e.clientY - r.top) / r.height) * canvas.height]; };

  function drawShape(s) {
    ctx.save();
    ctx.strokeStyle = ctx.fillStyle = s.color;
    ctx.lineWidth = s.width;
    ctx.lineCap = ctx.lineJoin = 'round';
    const [x1, y1] = s.a, [x2, y2] = s.b || s.a;
    if (s.tool === 'rect') ctx.strokeRect(Math.min(x1, x2), Math.min(y1, y2), Math.abs(x2 - x1), Math.abs(y2 - y1));
    else if (s.tool === 'arrow') {
      ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
      const ang = Math.atan2(y2 - y1, x2 - x1), len = s.width * 5;
      ctx.beginPath(); ctx.moveTo(x2, y2); ctx.lineTo(x2 - len * Math.cos(ang - 0.45), y2 - len * Math.sin(ang - 0.45)); ctx.lineTo(x2 - len * Math.cos(ang + 0.45), y2 - len * Math.sin(ang + 0.45)); ctx.closePath(); ctx.fill();
    } else if (s.tool === 'pen') { ctx.beginPath(); s.points.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.stroke(); }
    else if (s.tool === 'text') { ctx.font = `600 ${s.width * 6}px system-ui, sans-serif`; ctx.textBaseline = 'top'; ctx.fillText(s.text, x1, y1); }
    else if (s.tool === 'blur') {
      // Pixellisation irréversible dans l'image exportée (gros blocs).
      const x = Math.round(Math.min(x1, x2)), y = Math.round(Math.min(y1, y2)), w = Math.round(Math.abs(x2 - x1)), h = Math.round(Math.abs(y2 - y1));
      if (w > 2 && h > 2) {
        const block = Math.max(8, Math.round(Math.min(w, h) / 6));
        const data = ctx.getImageData(x, y, w, h);
        for (let by = 0; by < h; by += block) for (let bx = 0; bx < w; bx += block) {
          const i = (by * w + bx) * 4;
          ctx.fillStyle = `rgb(${data.data[i]},${data.data[i + 1]},${data.data[i + 2]})`;
          ctx.fillRect(x + bx, y + by, Math.min(block, w - bx), Math.min(block, h - by));
        }
      }
    }
    ctx.restore();
  }

  function redraw() {
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
    for (const s of st.shapes) drawShape(s);
    if (st.draft) drawShape(st.draft);
  }

  canvas.addEventListener('pointerdown', (e) => {
    const p = pt(e);
    if (st.tool === 'text') {
      const text = prompt('Texte à ajouter :');
      if (text) st.shapes.push({ tool: 'text', a: p, color: st.color, width: st.width, text });
      redraw();
      return onChange();
    }
    canvas.setPointerCapture(e.pointerId);
    st.draft = { tool: st.tool, a: p, b: p, points: [p], color: st.color, width: st.width };
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!st.draft) return;
    const p = pt(e);
    st.draft.b = p;
    if (st.draft.tool === 'pen') st.draft.points.push(p);
    redraw();
  });
  canvas.addEventListener('pointerup', () => {
    if (!st.draft) return;
    const d = st.draft;
    st.draft = null;
    if (d.tool === 'pen' ? d.points.length > 1 : Math.hypot(d.b[0] - d.a[0], d.b[1] - d.a[1]) > 4) st.shapes.push(d);
    redraw();
    onChange();
  });
  redraw();

  return {
    set(k, v) { st[k] = v; },
    get: (k) => st[k],
    canvas,
    undo() { st.shapes.pop(); redraw(); onChange(); },
    clear() { st.shapes = []; redraw(); onChange(); },
    toBlob: () => new Promise((ok) => canvas.toBlob(ok, 'image/png')),
    toDataUrl: () => canvas.toDataURL('image/png'),
  };
}

/** Découpe une image (dataURL) selon un rectangle en pixels CSS, avec le facteur d'échelle de l'écran. */
export async function cropDataUrl(dataUrl, rect, scale = 1) {
  const img = await loadImage(dataUrl);
  const c = document.createElement('canvas');
  c.width = Math.round(rect.width * scale);
  c.height = Math.round(rect.height * scale);
  c.getContext('2d').drawImage(img, rect.x * scale, rect.y * scale, rect.width * scale, rect.height * scale, 0, 0, c.width, c.height);
  return c.toDataURL('image/png');
}

export const loadImage = (src) => new Promise((ok, ko) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => ko(new Error('image illisible')); i.src = src; });
