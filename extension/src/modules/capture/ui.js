import { trUi } from '../../core/locale.js';
// Capture module: visible part, full page or element, then annotation (frame, arrow, text, masking) and export.
import { h, clear } from '../../core/dom.js';
import { getActiveTab, hostOf, isInjectable } from '../../core/page.js';
import { fileStem } from '../../core/export.js';
import { add, card, notice, small, btn, runInPage, seg } from '../../core/ui.js';
import { download } from '../../core/export.js';
import { sendTo } from '../../core/handoff.js';
import { encodeCanvas as toBlob } from '../../core/images.js';
import { pickElement } from '../../core/picker.js';
import { bgCommand } from '../../core/bg.js';
import { COLORS, TOOLS, createEditor, cropDataUrl, loadImage } from './lib/annotate.js';
import { BACKGROUNDS, DECOR, FRAMES, compose, isPlain, makePdf } from './lib/decor.js';
import { isRecording, videoRecorder } from './video.js';

export async function peek() { return isRecording() ? { badge: 'REC' } : null; }

export function mount(root, ctx) {
  const st = { busy: '', shot: null, editor: null, error: '', decor: { ...DECOR }, format: 'png' };
  const el = h('div', { class: 'stack' });
  const video = videoRecorder(ctx);
  const tabs = h('div');
  add(root, h('div', { class: 'capture stack' }, tabs, el, video.el));
  function show(mode) {
    clear(tabs);
    add(tabs, seg([['image', 'Image'], ['video', trUi('Video', "Vidéo")]], mode, show));
    el.hidden = mode !== 'image';
    video.el.hidden = mode === 'image';
  }
  show(isRecording() ? 'video' : 'image');

  async function take(mode) {
    const tab = await getActiveTab();
    if (!tab || !isInjectable(tab.url)) return ctx.toast(trUi('Open an ordinary web page', "Ouvre une page web ordinaire"), 'error');
    st.error = '';
    st.busy = mode;
    render();
    try {
      let dataUrl, note = '';
      if (mode === 'visible') dataUrl = await chrome.tabs.captureVisibleTab(tab.windowId, { format: 'png' });
      else if (mode === 'full') {
        const r = await bgCommand('capture:shot', { tabId: tab.id, full: true });
        dataUrl = r.dataUrl;
        if (r.truncated) note = trUi('Very long page: capture limited to the first 16,000 pixels.', "Page très longue : capture limitée aux 16 000 premiers pixels.");
      } else {
        ctx.toast(trUi('Click the element to capture on the page', "Clique sur l'élément à capturer dans la page"));
        const pick = await runInPage(tab.id, pickElement, [trUi('Click the element to capture · Esc to cancel', "Clique sur l'élément à capturer · Échap pour annuler")]);
        if (!pick) { st.busy = ''; return render(); }
        const r = await bgCommand('capture:shot', { tabId: tab.id, clip: pick.rect }).catch(() => null);
        if (r && r.dataUrl) dataUrl = r.dataUrl;
        else {
          // Fallback without the debugger: cropped visible capture (the element must be on screen).
          const vis = await chrome.tabs.captureVisibleTab(tab.windowId, { format: 'png' });
          const off = await runInPage(tab.id, () => [scrollX, scrollY, devicePixelRatio]);
          dataUrl = await cropDataUrl(vis, { x: pick.rect.x - off[0], y: pick.rect.y - off[1], width: pick.rect.width, height: pick.rect.height }, off[2]);
          note = trUi('Debugger unavailable: element cropped from the visible area.', "Débogueur indisponible : élément recadré depuis la partie visible.");
        }
      }
      st.shot = { dataUrl, url: tab.url, host: hostOf(tab.url), title: tab.title, note, at: new Date() };
    } catch (e) {
      st.error = trUi('Capture failed: ', "Capture impossible : ") + ((e && e.message) || e);
    }
    st.busy = '';
    render();
  }

  function render() {
    clear(el);
    add(el, card(trUi('New capture', "Nouvelle capture"), null, h('div', { class: 'row wrap' },
      btn(st.busy === 'visible' ? trUi('Capturing…', "Capture…") : trUi('Visible area', "Partie visible"), () => take('visible'), { kind: 'primary', disabled: !!st.busy }),
      btn(st.busy === 'full' ? trUi('Capturing…', "Capture…") : trUi('Full page', "Page entière"), () => take('full'), { disabled: !!st.busy }),
      btn(st.busy === 'element' ? trUi('Pick an element…', "Choisis un élément…") : trUi('One element', "Un élément"), () => take('element'), { ic: 'target', disabled: !!st.busy })),
      small(trUi('"Full page" and "One element" use Chrome\'s debugger: a banner shows during the capture.', "« Page entière » et « Un élément » utilisent le débogueur de Chrome : une bannière apparaît le temps de la capture."))));
    if (st.error) add(el, notice(st.error, 'error'));
    if (!st.shot) return;
    const canvas = h('canvas', { class: 'shot-canvas' });
    const toolbar = h('div', { class: 'row wrap shot-tools' });
    add(el, card(trUi('Annotate', "Annoter"), st.shot.at.toLocaleTimeString(trUi('en-GB', "fr-FR")), st.shot.note ? small(st.shot.note) : null, toolbar, h('div', { class: 'shot-wrap' }, canvas),
      decorPanel(),
      h('div', { class: 'row wrap' }, btn(trUi('Download', "Télécharger"), save, { kind: 'primary', ic: 'download' }),
        h('select', { class: 'fit', 'aria-label': 'Format', onchange: (e) => (st.format = e.target.value) }, [['png', 'PNG'], ['webp', trUi('WebP (small)', "WebP (léger)")], ['jpg', 'JPG'], ['pdf', 'PDF']].map(([v, l]) => h('option', { value: v, selected: st.format === v }, l))),
        btn(trUi('Copy image', "Copier l'image"), copyImg, { ic: 'copy' }), btn(trUi('Edit', "Retoucher"), async () => sendTo(ctx, 'studio', { files: [new File([await toBlob(finalCanvas(), 'image/png')], fileStem(st.shot.host, 'capture') + '.png', { type: 'image/png' })] }), { ic: 'studio' }), btn(trUi('Undo last addition', "Annuler le dernier ajout"), () => st.editor && st.editor.undo()), btn(trUi('Clear all', "Tout effacer"), () => st.editor && st.editor.clear()), btn(trUi('Close', "Fermer"), () => ((st.shot = null), render())))));
    loadImage(st.shot.dataUrl).then((img) => {
      st.editor = createEditor(canvas, img, () => st.redecorate && st.redecorate());
      st.redecorate();
      const drawTools = () => {
        clear(toolbar);
        add(toolbar, TOOLS.map(([id, l]) => h('button', { class: 'chip-btn', 'aria-pressed': String(st.editor.get('tool') === id), onclick: () => (st.editor.set('tool', id), drawTools()) }, l)),
          COLORS.map(([c, l]) => h('button', { class: 'color-btn', title: l, 'aria-label': l, 'aria-pressed': String(st.editor.get('color') === c), style: 'background:' + c, onclick: () => (st.editor.set('color', c), drawTools()) })));
      };
      drawTools();
    });
  }

  /** Annotated capture, dressed up if a frame or a background is chosen. */
  const finalCanvas = () => (isPlain(st.decor) ? st.editor.canvas : compose(st.editor.canvas, st.decor, { url: st.shot.url || st.shot.host }));

  function decorPanel() {
    const d = st.decor, prev = h('div', { class: 'decor-preview', hidden: true });
    const draw = () => { if (!st.editor) return; prev.hidden = isPlain(d); clear(prev); if (!isPlain(d)) { const c = finalCanvas(); add(prev, h('img', { alt: trUi('Preview of the styled capture', "Aperçu de la capture habillée"), src: c.toDataURL('image/webp', 0.8) })); } };
    const set = (k, n) => (e) => { d[k] = n ? +e.target.value : e.target.value; draw(); };
    const sel = (label, list, k) => h('label', null, label, h('select', { onchange: set(k) }, list.map(([v, l]) => h('option', { value: v, selected: d[k] === v }, l))));
    const rng = (label, k, max) => h('label', null, label, h('input', { type: 'range', min: 0, max, value: d[k], onchange: set(k, true) }));
    const box = h('details', { class: 'foot', open: !isPlain(d), ontoggle: draw }, h('summary', null, trUi('Style it: frame, background, rounded corners', "Habiller : cadre, fond, coins arrondis")),
      h('div', { class: 'opts' }, sel(trUi('Frame', "Cadre"), FRAMES, 'frame'), sel(trUi('Background', "Fond"), BACKGROUNDS, 'bg'), rng(trUi('Margin', "Marge"), 'pad', 20), rng(trUi('Rounding', "Arrondi"), 'radius', 30),
        h('label', { class: 'check wide' }, h('input', { type: 'checkbox', checked: d.shadow, onchange: (e) => { d.shadow = e.target.checked; draw(); } }), trUi('Drop shadow (with a background)', "Ombre portée (avec un fond)"))), prev);
    st.redecorate = draw;
    return box;
  }

  async function save() {
    try {
      const c = finalCanvas(), name = fileStem(st.shot.host, 'capture') + '.' + st.format;
      if (st.format === 'png') return download(name, await toBlob(c, 'image/png'), 'image/png');
      if (st.format === 'webp') return download(name, await toBlob(c, 'image/webp', 0.9), 'image/webp');
      // JPG and PDF have no transparency: white background behind the rounded corners.
      const f = h('canvas');
      f.width = c.width; f.height = c.height;
      const g = f.getContext('2d');
      g.fillStyle = '#ffffff'; g.fillRect(0, 0, f.width, f.height); g.drawImage(c, 0, 0);
      const jpg = await toBlob(f, 'image/jpeg', 0.92);
      if (st.format === 'jpg') return download(name, jpg, 'image/jpeg');
      download(name, makePdf([{ jpeg: new Uint8Array(await jpg.arrayBuffer()), w: f.width, h: f.height }], st.shot.title || ''), 'application/pdf');
    } catch (e) { ctx.toast(trUi('Export failed: ', "Export impossible : ") + e.message, 'error'); }
  }

  async function copyImg() {
    try {
      const blob = await toBlob(finalCanvas(), 'image/png');
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
      ctx.toast(trUi('Image copied', "Image copiée"));
    } catch (e) { ctx.toast(trUi('Copy refused: ', "Copie refusée : ") + e.message, 'error'); }
  }

  render();
  // Capture made from the "Capture this element" context menu.
  chrome.storage.local.get('capture:pending').then(async (r) => {
    const p = r['capture:pending'];
    if (!p) return;
    await chrome.storage.local.remove('capture:pending');
    if (Date.now() - p.at > 60000) return;
    st.shot = { dataUrl: p.dataUrl, url: p.url, host: hostOf(p.url), title: p.title, note: trUi('Element captured from the right-click menu.', "Élément capturé depuis le menu clic droit."), at: new Date(p.at) };
    render();
  });
  return { unmount: video.stop };
}
