// Capture, "Video" part: records a tab, a window or the screen with Chrome's picker (no extra permission).
import { h, clear } from '../../core/dom.js';
import { download } from '../../core/export.js';
import { sendTo } from '../../core/handoff.js';
import { add, btn, card, fmtBytes, notice, small } from '../../core/ui.js';

// The recording survives a change of tool: it lives with the panel, not with the view.
const rec = { state: 'idle', recorder: null, stream: null, chunks: [], size: 0, start: 0, spent: 0, since: 0, blob: null, url: '', error: '', listeners: new Set() };
const emit = () => rec.listeners.forEach((f) => f());
const TYPES = ['video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'video/webm;codecs=vp9,opus', 'video/webm'];
export const bestType = (ok = (t) => MediaRecorder.isTypeSupported(t)) => TYPES.find(ok) || '';
export const clock = (ms) => { const s = Math.max(0, Math.floor(ms / 1000)); return String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0'); };
const elapsed = () => rec.spent + (rec.state === 'recording' ? Date.now() - rec.since : 0);

export async function startRecording({ audio = true, fps = 30 } = {}) {
  if (rec.state !== 'idle' && rec.state !== 'done') return;
  rec.error = '';
  let stream;
  try {
    stream = await navigator.mediaDevices.getDisplayMedia({ video: { displaySurface: 'browser', frameRate: fps }, audio: audio ? { suppressLocalAudioPlayback: false } : false, selfBrowserSurface: 'exclude', surfaceSwitching: 'include', systemAudio: 'exclude' });
  } catch (e) {
    rec.error = e.name === 'NotAllowedError' ? 'Recording cancelled, or refused by the system.' : 'Recording failed: ' + e.message;
    return emit();
  }
  if (rec.url) URL.revokeObjectURL(rec.url);
  const type = bestType();
  Object.assign(rec, { stream, chunks: [], size: 0, spent: 0, since: Date.now(), blob: null, url: '', state: 'recording' });
  const r = (rec.recorder = new MediaRecorder(stream, { ...(type ? { mimeType: type } : {}), videoBitsPerSecond: 6_000_000 }));
  r.ondataavailable = (e) => { if (e.data.size) { rec.chunks.push(e.data); rec.size += e.data.size; emit(); } };
  r.onerror = (e) => { rec.error = 'Error while recording: ' + ((e.error && e.error.message) || 'unknown'); stopRecording(); };
  r.onstop = () => {
    stream.getTracks().forEach((t) => t.stop());
    rec.blob = new Blob(rec.chunks, { type: (r.mimeType || 'video/webm').split(';')[0] });
    rec.chunks = [];
    rec.url = rec.blob.size ? URL.createObjectURL(rec.blob) : '';
    rec.state = rec.blob.size ? 'done' : 'idle';
    emit();
  };
  // Chrome's "Stop sharing" button, or tab closed.
  stream.getVideoTracks()[0].addEventListener('ended', stopRecording);
  r.start(1000);
  emit();
}
export function stopRecording() {
  if (rec.state === 'recording') rec.spent += Date.now() - rec.since;
  if (rec.recorder && rec.recorder.state !== 'inactive') { rec.state = 'saving'; rec.recorder.stop(); emit(); }
}
function togglePause() {
  if (rec.state === 'recording') { rec.recorder.pause(); rec.spent += Date.now() - rec.since; rec.state = 'paused'; } else if (rec.state === 'paused') { rec.recorder.resume(); rec.since = Date.now(); rec.state = 'recording'; }
  emit();
}

export function videoRecorder(ctx) {
  const opt = { audio: true, fps: 30 };
  const el = h('div', { class: 'stack' });
  const time = h('span', { class: 'mono', role: 'timer' });
  const size = h('span', { class: 'stats' });
  let shown = '', timer = null;
  const tick = () => { time.textContent = clock(elapsed()); size.textContent = fmtBytes(rec.size); };
  function update() {
    tick();
    const key = rec.state + rec.error + rec.url;
    if (key === shown) return;
    shown = key;
    clearInterval(timer);
    clear(el);
    if (rec.error) add(el, notice(rec.error, 'error'));
    if (rec.state === 'recording' || rec.state === 'paused') {
      timer = setInterval(tick, 500);
      const on = rec.state === 'recording';
      return void add(el, h('section', { class: 'card' }, h('div', { class: 'rec-line' }, h('span', { class: 'dot ' + (on ? 'active' : 'paused') }), h('b', null, on ? 'Registration' : 'Paused'), time, size),
        h('div', { class: 'row' }, btn('Stop', stopRecording, { kind: 'danger solid', ic: 'stop' }), btn(on ? 'Pause' : 'Resume', togglePause, { ic: on ? 'pause' : 'play' })), small('Keep this panel open: closing it stops the recording and loses the video. You can switch tools.')));
    }
    if (rec.state === 'saving') return void add(el, notice('Preparing the video…'));
    if (rec.state === 'done') {
      const ext = rec.blob.type.includes('mp4') ? 'mp4' : 'webm', name = 'recording_' + new Date().toISOString().slice(0, 16).replace(/[T:]/g, '-');
      add(el, card('Video ready', clock(rec.spent) + ' · ' + fmtBytes(rec.blob.size), h('video', { class: 'studio-video', src: rec.url, controls: true }),
        h('div', { class: 'row wrap' }, btn('Download (' + ext.toUpperCase() + ')', () => download(name + '.' + ext, rec.blob, rec.blob.type), { kind: 'primary', ic: 'download' }), btn('Extract images from it', () => sendTo(ctx, 'studio', { view: 'video', files: [new File([rec.blob], name + '.' + ext, { type: rec.blob.type })] }), { ic: 'studio' }))));
    }
    add(el, card(rec.state === 'done' ? 'New recording' : 'Record a video', null,
      h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: opt.audio, onchange: (e) => (opt.audio = e.target.checked) }), 'With the tab\'s sound'),
      h('label', { class: 'field' }, 'Smoothness', h('select', { onchange: (e) => (opt.fps = +e.target.value) }, [[15, '15 fps (small file)'], [30, '30 fps'], [60, '60 fps (smooth)']].map(([v, l]) => h('option', { value: v, selected: v === opt.fps }, l)))),
      btn('Choose what to record', () => startRecording(opt), { kind: 'primary', ic: 'record' }),
      small('Chrome asks which tab, window or screen to record. The video stays on your computer.')));
  }
  rec.listeners.add(update);
  update();
  return { el, recording: () => ['recording', 'paused'].includes(rec.state), stop() { clearInterval(timer); rec.listeners.delete(update); } };
}
export const isRecording = () => ['recording', 'paused', 'saving'].includes(rec.state);
