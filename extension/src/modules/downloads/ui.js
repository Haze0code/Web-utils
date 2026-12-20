import { outcome, advice } from '../videos/status.js';
import { h, clear } from '../../core/dom.js';
import { add, btn, card, fmtBytes, small } from '../../core/ui.js';
import { bgCommand } from '../../core/bg.js';
import { downloadCsv } from '../../core/export.js';
import { organizeEnabled, SORT_KEY } from '../../core/downloads.js';
import { active, fileRow, mergeRows, filterRows, snapshot } from './model.js';
import { labels as l } from './labels.js';

const size = (n) => n >= 1024 ** 3 ? (n / 1024 ** 3).toFixed(2) + ' ' + l.gb : fmtBytes(Math.round(n));
const status = (row) => outcome(row) === 'done' ? l.complete : l[outcome(row)];
const availability = (row) => row.available == null ? l.unknown : row.available ? l.confirmed : l.missing;
const join = (...values) => values.filter(Boolean).join(' · ');
const option = (value, label) => h('option', { value }, label);
const select = (name, choices = []) => h('select', { 'aria-label': name },
  option('', name), choices.map((key) => option(key, l[key])));
const duration = (s) => s > 3600 ? Math.floor(s / 3600) + ' h ' + Math.floor(s / 60) % 60 + ' min'
  : s >= 60 ? Math.floor(s / 60) + ' min ' + s % 60 + ' s' : s + ' s';
const meter = (value) => h('progress', { max: '100', value: value == null ? null : String(Math.round(100 * value)),
  'aria-label': l.active });

let verifier;
export const checksumStatus = () => verifier?.status.textContent || '';
function verification(ctx) {
  const input = h('input', { type: 'file', multiple: true, 'aria-label': l.hash });
  const expected = h('input', { placeholder: l.expect, 'aria-label': l.expect, spellcheck: 'false' });
  const warning = h('span', { class: 'danger-text', role: 'alert', hidden: true }, l.invalid);
  const output = h('div', { class: 'stack tight' });
  const status = h('span', { class: 'stats', role: 'status' });
  const bar = h('progress', { max: '1', value: '0', 'aria-label': l.hash, hidden: true });
  const run = btn(l.check, start, { disabled: true, kind: 'primary' });
  const cancel = btn(l.cancelCheck, () => stop(l.checkStopped));
  const wanted = () => expected.value.trim().toLowerCase();
  const seen = new Map();
  let worker = null;

  function validate() {
    const ref = wanted();
    const invalid = ref && !/^[a-f0-9]{64}$/.test(ref);
    warning.hidden = !invalid;
    expected.setAttribute('aria-invalid', String(!!invalid));
    run.disabled = !!worker || !input.files.length || !!invalid;
    for (const result of output.querySelectorAll('[data-digest]')) {
      const match = result.dataset.digest === ref;
      result.hidden = !ref || !!invalid;
      result.className = match ? '' : 'danger-text';
      result.textContent = match ? l.match : l.mismatch;
    }
  }

  function reset() {
    clear(output);
    status.textContent = '';
    seen.clear();
    validate();
  }

  function stop(message = '') {
    worker?.terminate();
    worker = null;
    status.textContent = message;
    input.disabled = expected.disabled = false;
    bar.hidden = cancel.hidden = true;
    run.hidden = false;
    validate();
  }

  function addResult(file, digest) {
    const row = h('div', { class: 'dl-digest stack tight' },
      h('b', null, file.name), small(size(file.size)));
    output.append(row);
    if (!digest) return row.append(small(l.unavailable));
    const copy = btn(l.copyDigest, async () => {
      try {
        await navigator.clipboard.writeText(digest);
        ctx.toast(l.copied);
      } catch { ctx.toast(l.copyError, 'error'); }
    }, { ic: 'copy' });
    const ref = wanted();
    row.append(h('code', null, digest),
      h('div', { class: 'row wrap' }, copy,
        h('span', { dataset: { digest }, hidden: !ref, class: ref === digest ? '' : 'danger-text' },
          ref === digest ? l.match : l.mismatch)));
    if (seen.has(digest)) row.append(small(l.same + ' ' + seen.get(digest)));
    else seen.set(digest, file.name);
  }

  function start() {
    if (run.disabled) return;
    reset();
    const files = Array.from(input.files);
    let index = 0;
    function update(bytes) {
      const file = files[index];
      bar.value = file.size ? bytes / file.size : 0;
      status.textContent = join((index + 1) + '/' + files.length, file.name,
        Math.floor(100 * bar.value) + '%', size(bytes) + ' / ' + size(file.size));
    }
    function next() {
      if (index === files.length) return stop();
      update(0);
      try { worker.postMessage(files[index]); }
      catch { stop(l.checkError); }
    }
    try {
      worker = new Worker(new URL('./checksum-worker.js', import.meta.url), { type: 'module' });
    } catch { return stop(l.checkError); }
    const current = worker;
    worker.onerror = worker.onmessageerror = () => {
      if (worker === current) stop(l.checkError);
    };
    worker.onmessage = ({ data }) => {
      if (worker !== current) return;
      if (data.bytes != null) return update(data.bytes);
      addResult(files[index], data.digest);
      index++;
      next();
    };
    run.hidden = input.disabled = expected.disabled = true;
    bar.hidden = cancel.hidden = false;
    next();
  }

  input.onchange = reset;
  expected.oninput = validate;
  cancel.hidden = true;
  const node = h('details', { class: 'foot dl-verify' }, h('summary', null, l.hash),
    h('div', { class: 'stack tight' }, small(l.local), input, expected, warning, run, status, bar, cancel, output,
      btn(l.clearCheck, () => { stop(); input.value = expected.value = ''; reset(); })));
  return { node, status, dispose: () => stop() };
}

export async function peek() { return null; }

export function mount(root, ctx) {
  let closed = false, busy = false, dirty = false, timer, limit = 30;
  let privateWindow = false, rows = [], visible = [], samples = new Map(), current = new Map();
  const api = chrome.downloads;
  if (!verifier) {
    verifier = verification(ctx);
    window.addEventListener('pagehide', () => { verifier?.dispose(); verifier = null; }, { once: true });
  }
  const fail = (error) => { if (!closed) ctx.toast(error?.message || l.unavailable, 'error'); };
  const command = (name, id) => bgCommand('videos:' + name, { incognito: privateWindow, id });
  const top = h('div', { class: 'dl-summary' });
  const saved = h('div', { class: 'row wrap dl-total' });
  const list = h('div', { class: 'dl-list' });
  const search = h('input', { type: 'search', placeholder: l.search, 'aria-label': l.search });
  const kind = select(l.types, ['video', 'audio', 'image', 'document', 'archive', 'subtitle', 'other']);
  const state = select(l.all, ['active', 'done', 'incomplete', 'subtitles', 'warning', 'failed', 'duplicate']);
  const domain = select(l.sites), format = select(l.formats);
  const since = h('input', { type: 'date' }), minimum = h('input', { type: 'number', min: '0', step: 'any', placeholder: '0' });
  const filters = [search, kind, state, domain, format, since, minimum];
  for (const field of filters) field.oninput = () => { limit = 30; render(); };
  const reset = btn(l.reset, () => { for (const field of filters) field.value = ''; limit = 30; render(); });
  const organize = h('input', { type: 'checkbox', disabled: true, onchange: async () => {
    organize.disabled = true;
    try { await chrome.storage.local.set({ [SORT_KEY]: organize.checked }); }
    catch (e) { organize.checked = !organize.checked; fail(e); }
    finally { organize.disabled = false; }
  } });
  const more = btn(l.more, () => { limit += 30; render(); });
  const csv = btn(l.csv, () => downloadCsv('web-utils-downloads', visible.map((r) => ({
    [l.name]: r.name, [l.type]: l[r.kind], [l.domain]: r.site, [l.state]: status(r),
    [l.availability]: r.state === 'done' ? availability(r) : '', [l.segments]: r.missingSegments || '',
    [l.subtitles]: r.missingSubtitles || '', [l.details]: r.error || r.warn || '',
    [l.size]: r.size || '', [l.time]: r.date ? new Date(r.date).toISOString() : ''
  }))));
  const help = small('');
  const summary = h('summary', null, l.filters);
  const details = h('details', { class: 'foot' }, summary,
    h('div', { class: 'dl-grid' }, domain, format,
      h('label', { class: 'field' }, l.date, since), h('label', { class: 'field' }, l.min, minimum)));
  root.append(h('div', { class: 'stack dl-manager' },
    top,
    h('div', { class: 'stack tight' }, search, h('div', { class: 'dl-grid' }, state, kind), details),
    saved, list, more,
    h('div', { class: 'row wrap' }, csv, btn(l.start, () => ctx.open('videos'))),
    h('details', { class: 'foot' }, h('summary', null, l.organize),
      h('label', { class: 'check' }, organize, l.folder), small(l.folderHint)),
    verifier.node, help));

  async function act(row, name) {
    if (row.jobId && name !== 'show') return command(name, row.jobId);
    const [file] = await api.search({ id: row.downloadId });
    if (!file || !fileRow(file, chrome.runtime.id, privateWindow)) throw new Error(l.unavailable);
    if (name === 'show') return api.show(file.id);
    if (name === 'pause') return api.pause(file.id);
    if (name === 'resume') return api.resume(file.id);
    if (name === 'stop') return api.cancel(file.id);
  }

  function drawRow(row) {
    const actions = h('div', { class: 'row wrap tight' });
    function action(text, name, danger = false) {
      actions.append(btn(text, async (event) => {
        const el = event.currentTarget;
        el.disabled = true;
        try { await act(row, name); }
        catch (e) { fail(e); }
        finally { el.disabled = false; schedule(); }
      }, { kind: danger ? 'danger' : '' }));
    }
    const running = active(row);
    if (row.canRedownload) action(l.again, 'redownload');
    if (row.canRetryTracks) action(l.tracks, 'tracks');
    if (row.position > 1) action(l.priority, 'first');
    if (row.state === 'run' && row.pausable) action(l.pause, 'pause');
    if (row.state === 'paused' || (!row.jobId && row.canResume && !running)) action(l.resume, 'resume');
    if (running && row.state !== 'save') action(l.cancel, 'stop', true);
    if (!running && row.state !== 'done' && row.jobId) {
      action(row.restart ? l.restart : l.again, 'retry');
      action(l.remove, 'forget');
    }
    if (row.state === 'done' && row.downloadId != null && row.exists) action(l.show, 'show');
    const fraction = row.fraction ?? (row.size ? row.received / row.size : null);
    const progress = fraction == null ? null : Math.min(1, Math.max(0, fraction));
    const text = join(status(row), row.position ? '#' + row.position : '',
      running && progress != null ? Math.round(progress * 100) + ' %' : '',
      row.size ? size(row.size) : row.received ? size(row.received) : '',
      row.heights?.map((v) => v + 'p').join(', '));
    const rate = samples.get(row.key)?.speed;
    const caption = join(row.native ? 'yt-dlp' : '', row.site,
      row.date && new Date(row.date).toLocaleString(undefined, { dateStyle: 'short', timeStyle: 'short' }));
    return h('article', { class: 'dl-row', dataset: { key: row.key } },
      h('div', { class: 'row' }, h('b', { class: 'grow' }, row.name || row.title || l[row.kind]),
        h('span', { class: 'dl-type' }, row.ext?.toUpperCase() || l[row.kind])),
      caption && small(caption),
      h('div', { class: 'row wrap' }, h('span', { class: 'grow' }, text), rate ? small(size(rate) + '/s') : null),
      running && row.state !== 'queued' ? meter(progress) : null,
      row.subtitleFiles?.length ? small(l.subtitle + ' · ' + row.subtitleFiles.join(', ')) : null,
      advice(row) ? small(advice(row)) : null,
      row.duplicate ? h('span', { title: l.duplicateHelp, class: 'stats' }, l.duplicate) : null,
      row.state === 'done' && !row.available ? small(availability(row)) : null,
      row.state === 'error' && row.error ? h('details', null, h('summary', null, l.details), small(row.error)) : null,
      actions.childElementCount ? actions : null);
  }

  function render() {
    visible = filterRows(rows, { query: search.value, kind: kind.value, state: state.value,
      site: domain.value, format: format.value, min: Math.max(0, Number(minimum.value)) * 1048576,
      since: since.value ? new Date(since.value + 'T00:00:00').getTime() : 0 });
    const extra = [domain, format, since, minimum].filter((el) => el.value).length;
    summary.textContent = join(l.filters, extra ? String(extra) : '');
    const completed = visible.filter((r) => r.state === 'done');
    clear(saved).append(h('strong', { class: 'grow' }, visible.length + ' / ' + rows.length + ' · ' +
      size(completed.reduce((n, r) => n + r.size, 0)) + ' ' + l.volume.toLowerCase()), reset);
    if (completed.length) saved.append(small(join(
      l.confirmed + ' · ' + size(completed.reduce((n, r) => n + (r.available ? r.size : 0), 0)),
      l.unknown + ' · ' + completed.filter(r => r.available == null).length)));
    if (state.value === 'duplicate') saved.append(small(l.duplicateHelp));
    const shown = visible.slice(0, limit);
    const next = new Map();
    for (const row of shown) {
      const signature = JSON.stringify([row, samples.get(row.key)?.speed]);
      const prev = current.get(row.key);
      const el = prev?.signature === signature ? prev.el : drawRow(row);
      next.set(row.key, { signature, el });
    }
    for (const [key, { el }] of current) if (next.get(key)?.el !== el) el.remove();
    if (!next.size) clear(list).append(small(rows.length ? l.nothing : l.empty));
    else {
      if (!current.size) clear(list);
      let i = 0;
      for (const { el } of next.values()) {
        if (list.children[i] !== el) list.insertBefore(el, list.children[i] || null);
        i++;
      }
    }
    current = next;
    more.hidden = limit >= visible.length;
    csv.disabled = !visible.length;
  }

  function choices(select, field) {
    const previous = select.value;
    const values = new Set(rows.map((r) => r[field]).filter(Boolean));
    if (previous) values.add(previous);
    const names = [...values].sort();
    if (select.dataset.options === JSON.stringify(names)) return;
    select.dataset.options = JSON.stringify(names);
    select.replaceChildren(select.options[0], ...names.map((name) => option(name, name)));
    select.value = previous;
  }

  let known = new Map(), reload = true;
  const changedIds = new Set();
  async function readFiles() {
    const ids = new Set(changedIds);
    changedIds.clear();
    if (reload) {
      reload = false;
      const records = await api.search({ orderBy: ['-startTime'], limit: 500 });
      const files = records.map((f) => fileRow(f, chrome.runtime.id, privateWindow)).filter(Boolean);
      known = new Map(files.map((file) => [file.downloadId, file]));
    }
    for (const file of known.values()) if (active(file)) ids.add(file.downloadId);
    await Promise.all([...ids].map(async (id) => {
      const [record] = await api.search({ id });
      const row = record && fileRow(record, chrome.runtime.id, privateWindow);
      if (row) known.set(id, row);
      else known.delete(id);
    }));
    return [...known.values()];
  }
  function schedule() {
    if (closed) return;
    if (busy) { dirty = true; return; }
    if (dirty) return;
    dirty = true;
    clearTimeout(timer);
    timer = setTimeout(refresh, 170);
  }
  async function refresh() {
    if (closed || busy) return;
    busy = true;
    dirty = false;
    try {
      const [{ jobs }, files] = await Promise.all([command('list'), readFiles()]);
      if (closed) return;
      rows = mergeRows(files, jobs).filter((row) => !privateWindow || active(row));
      const stats = snapshot(rows, samples);
      samples = stats.samples;
      choices(domain, 'site');
      choices(format, 'ext');
      clear(top).append(card(stats.running ? stats.running + ' · ' + l.active : l.idle, btn(l.load, () => { reload = true; schedule(); }),
        stats.running ? meter(stats.total && !stats.unknown ? stats.received / stats.total : null) : null,
        stats.running ? small(join(stats.total ? size(stats.received) + ' / ' + size(stats.total) : '',
          stats.unknown ? l.partial : '', stats.rate ? size(stats.rate) + '/s' : '',
          stats.seconds ? l.eta + ' ≈ ' + duration(stats.seconds) : '')) : null));
      render();
    } catch (e) { reload = true; fail(e); }
    finally {
      busy = false;
      if (!closed && (dirty || rows.some(active))) timer = setTimeout(refresh, dirty ? 160 : 1000);
      dirty = false;
    }
  }

  function mark(id) {
    changedIds.add(id);
    schedule();
  }
  // Chrome can emit onCreated before byExtensionId is available. Resolve the
  // ID again when the filename arrives and verify ownership in fileRow.
  const created = (file) => { if (!file.byExtensionId || file.byExtensionId === chrome.runtime.id) mark(file.id); };
  const changed = (change) => { if (known.has(change.id) || change.filename || change.state) mark(change.id); };
  const erased = (id) => { if (known.has(id)) mark(id); };
  const video = (msg) => { if (msg?.type === 'videos:changed') schedule(); };
  Promise.all([chrome.windows.getCurrent(), organizeEnabled()]).then(([win, enabled]) => {
    if (closed) return;
    privateWindow = !!(win.incognito || chrome.extension?.inIncognitoContext);
    organize.checked = enabled;
    organize.disabled = privateWindow;
    help.textContent = privateWindow ? l.private : l.hint;
    api.onCreated.addListener(created);
    api.onChanged.addListener(changed);
    api.onErased.addListener(erased);
    chrome.runtime.onMessage.addListener(video);
    refresh();
  }).catch(fail);
  return { unmount() {
    closed = true;
    clearTimeout(timer);
    api.onCreated.removeListener(created);
    api.onChanged.removeListener(changed);
    api.onErased.removeListener(erased);
    chrome.runtime.onMessage.removeListener(video);
  } };
}
