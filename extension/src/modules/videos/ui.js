// Videos module: finds the page's videos (files and streams), offers the qualities, downloads to a single file.
import { h, clear, icon } from '../../core/dom.js';
import { getActiveTab, isInjectable } from '../../core/page.js';
import { add, btn, card, copy, fmtBytes, kv, notice, pageTool, small, trunc } from '../../core/ui.js';
import { openUrl } from '../../core/gallery.js';
import { take } from '../../core/handoff.js';
import { closedService, collectVideos, estimate, httpUrl, inspect, kindOf, sortFound, soundSource } from './lib/find.js';
import { qualityLabel } from './lib/manifest.js';
import { fmtTime } from '../media/lib/player.js';
import { downloadSubtitle } from './jobs.js';
import { bgCommand } from '../../core/bg.js';
import { makeNet } from './net.js';
import { inspectWithYtDlp } from './native.js';
import { LIMITS, videoPreferences, preselect, preferredSubtitles } from './preferences.js';
import { observeVideoResponses } from './network-sources.js';
import { diagnose, explain, facts, safeUrl, toText } from './lib/diagnose.js';

async function command(action, data = {}) {
  const incognito = chrome.extension?.inIncognitoContext || (await chrome.windows.getCurrent()).incognito;
  return bgCommand('videos:' + action, { ...data, incognito });
}
const running = (j) => ['queued', 'run', 'paused', 'retrying', 'save'].includes(j.state);

export async function peek() {
  const { jobs } = await command('list');
  const n = jobs.filter(running).length;
  return n ? { badge: '↓' + n } : null;
}

const inFrames = async (tabId, quick) => (
  await chrome.scripting.executeScript({
    target: { tabId, allFrames: true },
    func: collectVideos,
    args: [quick]
  }).catch(() => chrome.scripting.executeScript({
    target: { tabId },
    func: collectVideos,
    args: [quick]
  }))
).map((r) => ({
  frameId: r.frameId || 0,
  documentId: r.documentId,
  data: r.result
})).filter((f) => f.data);

const weight = (n) => (
  n >= 1e9
    ? (n / 1024 ** 3).toFixed(1) + ' GB'
    : n >= 1e6
      ? Math.round(n / 1024 ** 2) + ' MB'
      : fmtBytes(n)
);

const langName = (l) => {
  try {
    return new Intl.DisplayNames(['en'], { type: 'language' }).of(l);
  } catch {
    return l;
  }
};

/** Report: cause, solutions, then folded details. */
function report(d, ctx, { retry = null } = {}) {
  const v = d.verdict;

  return h('div', { class: 'diag stack', role: 'status' },
    h('div', { class: 'diag-head' },
      icon(v.blocked ? 'alert' : 'check', 18),
      h('b', null, v.title)
    ),
    h('p', null, v.why),

    v.todo.length
      ? h('div', { class: 'stack tight' },
          h('b', null, v.blocked ? 'What to do' : 'Tip'),
          h('ul', { class: 'diag-todo' },
            v.todo.map((t) => h('li', null, t))
          )
        )
      : null,

    h('details', { class: 'foot' },
      h('summary', null, 'Diagnostic details'),
      kv(facts(d)),
      d.url ? h('p', { class: 'mono' }, safeUrl(d.url)) : null
    ),

    h('div', { class: 'row wrap' },
      v.code === 'live'
        ? btn('Open Capture', () => ctx.open('capture'), { ic: 'capture' })
        : null,
      retry ? btn('Retry', retry, { ic: 'refresh' }) : null,
      btn(
        'Copy report',
        () => copy(ctx, toText(d), 'Report copied with sensitive URL details removed'),
        { ic: 'copy' }
      )
    )
  );
}

/** Verdict for a locked player or an immediate error. */
const quick = (o) => {
  const f = {
    url: '',
    service: '',
    pageLocked: false,
    format: '',
    protection: {
      level: 'none',
      systems: [],
      schemes: [],
      methods: []
    },
    probes: [],
    at: Date.now(),
    ...o
  };

  return { ...f, verdict: explain(f) };
};



function videoHeading({ poster, title }, info) {
  const empty = () => h('div', { class: 'video-poster empty' }, icon('media', 22));
  return h('div', { class: 'video-top' },
    poster
      ? h('img', {
          class: 'video-poster',
          src: poster,
          alt: '',
          decoding: 'async',
          onerror: (e) => e.currentTarget.replaceWith(empty())
        })
      : empty(),
    h('div', { class: 'grow' },
      h('b', null, trunc(title || 'Video', 90)),
      info ? h('small', null, info) : null
    )
  );
}

function subtitleChoices(tracks, selected) {
  return h('details', { class: 'foot' },
    h('summary', null, 'Separate subtitle files'),
    h('div', { class: 'video-subtitles' },
      tracks.map(({ id, label }) => h('label', null,
        h('input', {
          type: 'checkbox',
          checked: selected.has(id),
          onchange: (e) => {
            if (e.target.checked) selected.add(id);
            else selected.delete(id);
          }
        }),
        label
      ))
    )
  );
}

export function mount(root, ctx) {
  const manual = h('div', { class: 'stack' });
  const queue = h('div', { class: 'stack' });
  const list = h('div');
  const nativeOptions = new Map();
  const defaults = videoPreferences(ctx, () => {
    for (const [key, controls] of nativeOptions) {
      controls.reset();
      if (key === 'adresse') controls.apply();
      else nativeOptions.delete(key);
    }
    tool.api.analyse();
  });
  let firstScan = true;
  let refreshTimer;
  let refreshGeneration = 0;
  const network = observeVideoResponses(() => {
    const { api } = tool;
    if (api.st.data && !api.st.loading && !api.st.data.items.length) {
      refreshIn(api.st.tab, api, 250);
    }
  });
  const stopWatching = ctx.onTabChange(() => {
    network.stop();
    clearTimeout(refreshTimer);
    for (const [key, controls] of nativeOptions) {
      controls.reset();
      if (key !== 'adresse') nativeOptions.delete(key);
    }
    firstScan = true;
  });

  const simultaneous = h('select', null, [1, 2, 3, 4].map((n) => h('option', null, n)));
  const retries = h('select', null, [0, 1, 2, 3].map((n) => h('option', null, n)));
  const notifications = h('input', { type: 'checkbox' });
  const preferences = h('fieldset', { class: 'stack tight', disabled: true },
    h('label', { class: 'row wrap' }, 'Simultaneous downloads', simultaneous),
    h('label', { class: 'row wrap' }, 'Retries after network errors', retries),
    h('label', { class: 'check' }, notifications, 'Notify me when a download finishes or fails'),
    small('Pausing frees a slot. Resume joins the queue when all slots are busy.'));
  let savingPreferences = false;
  preferences.onchange = async () => {
    savingPreferences = preferences.disabled = true;
    try {
      await command('configure', { settings: {
        simultaneous: Number(simultaneous.value), retries: Number(retries.value), notifications: notifications.checked
      } });
    } catch (error) {
      fail(error);
    } finally {
      savingPreferences = false;
      refreshJobs();
    }
  };

  add(root, h('div', { class: 'videos stack' },
    h('details', { class: 'foot' }, h('summary', null, 'Download settings'), preferences), queue, list,
    small('Save to Downloads')
  ));

  /** Starts the examination of an address and shows the report in box. */
  async function examine(box, item, tabId, opts = {}) {
    clear(box);
    add(box, small('Running diagnostics…'));

    const d = await diagnose(
      item,
      makeNet({ tabId, frameId: item.frameId, tries: 0 }),
      {
        service: closedService(item.url),
        pageLocked: !!item.pageLocked
      }
    ).catch((e) => quick({
      url: item.url,
      probes: [{
        what: 'diagnostic',
        url: item.url,
        status: 0,
        error: e.message,
        life: null
      }]
    }));

    clear(box);
    add(box, report(d, ctx, opts));

    return d;
  }

  // ---------- Downloads ----------
  const historyTitle = h('summary');
  const past = h('div', { class: 'stack' });
  const history = h('details', { class: 'foot video-history' }, historyTitle, past);
  const sources = new Map();
  const fail = (error) => ctx.toast(error.message, 'error');
  const warnings = h('div', { class: 'stack tight' });
  queue.before(warnings);
  async function startJob(options, force = false) {
    const { qualities, poster, children, sounds, subtitles, ...item } = options.item;
    try {
      const { id, duplicate } = await command('start', { options: { ...options, item }, checkDuplicate: true, force });
      if (duplicate === 'active') return ctx.toast('This video is already in the queue.');
      if (duplicate === 'done') {
        const warning = h('div', { class: 'stack tight' }, small('Already in history · ' + trunc(item.title, 80)),
          h('div', { class: 'row wrap' },
            btn('Download again', () => { warning.remove(); startJob(options, true); }),
            btn('Skip', () => warning.remove())));
        warnings.append(warning);
        return;
      }
      sources.set(id, { item, tabId: options.tabId });
      refreshJobs();
    } catch (error) { fail(error); }
  }

  const drawJobs = (jobs) => {
    clear(queue);
    clear(past);
    const completed = jobs.filter((job) => job.state === 'done');
    if (completed.length) {
      historyTitle.textContent = 'Download history (' + completed.length + ')';
      past.append(btn('Clear history', () => command('clear').catch(fail), { ic: 'trash' }));
    }

    const rank = { run: 0, save: 0, paused: 1, queued: 2, retrying: 3, stopped: 4, error: 4, done: 5 };
    jobs.sort((a, b) => rank[a.state] - rank[b.state] || (a.position || 0) - (b.position || 0));
    for (const j of jobs) {
      const p = j.total
        ? Math.round((j.done / j.total) * 100)
        : 0;

      const sec = (Date.now() - j.t0) / 1000;
      const left = j.done > 2
        ? ((j.total - j.done) * sec) / j.done
        : 0;

      const run = running(j);

      let line = j.state === 'run'
        ? j.note || (
            j.total
              ? `${p} % · ${weight(j.bytes)}${
                  left > 5
                    ? ' · about ' + (
                        left > 90
                          ? Math.round(left / 60) + ' min'
                          : Math.round(left) + ' s'
                      )
                    : ''
                }`
              : 'Preparing…'
          )
        : j.state === 'save'
          ? 'Saving the file…'
          : j.state === 'done'
            ? [
                j.videoCount > 1 ? j.videoCount + ' videos' : j.filename,
                j.audio ? 'Audio only' : j.heights?.length ? j.heights.map((height) => height + 'p').join(', ') : 'Unknown resolution',
                j.size ? weight(j.size) + ' (' + j.size.toLocaleString('en-US') + ' bytes)' : 'Unknown size'
              ].filter(Boolean).join(' · ')
            : j.state === 'stopped'
              ? j.restart ? 'Chrome interrupted this transfer. Restarting will download it from the beginning.' : 'Stopped.'
              : j.error;

      if (j.state === 'queued') line = 'Queue position ' + j.position;
      if (j.state === 'paused') line = 'Paused' + (j.total ? ' · ' + p + ' %' : '');
      if (j.state === 'retrying') line = 'Network error · waiting for retry ' + j.attempt;
      if (j.state === 'run' && j.attempt) line = 'Retry ' + j.attempt + ' · ' + line;

      const source = sources.get(j.id);
      if (j.state === 'done') sources.delete(j.id);
      add(j.state === 'done' ? past : queue,
        h('section', { class: 'card job' },
          h('div', { class: 'row wrap' },
            h('b', { class: 'grow' },
              trunc(j.title, 70),
              j.label ? h('small', null, ' · ' + j.label) : null
            ),

            j.pausable && ['paused', 'run'].includes(j.state)
              ? btn(j.state === 'paused' ? 'Resume' : 'Pause', () =>
                command(j.state === 'paused' ? 'resume' : 'pause', { id: j.id }).catch(fail))
              : null,
            ['error', 'stopped'].includes(j.state)
              ? btn(j.restart ? 'Restart from beginning' : 'Retry', () => command('retry', { id: j.id }).catch(fail))
              : null,
            run
              ? btn(j.state === 'queued' ? 'Cancel' : 'Stop', () => command('stop', { id: j.id }).catch(fail), {
                  kind: 'danger',
                  ic: 'stop',
                  disabled: j.state === 'save'
                })
              : h('button', {
                  class: 'icon-btn',
                  title: 'Remove from list',
                  'aria-label': 'Remove from list',
                  onclick: () => command('forget', { id: j.id }).catch(fail)
                }, icon('close', 14))
          ),

          run
            ? h('div', { class: 'progress-bar' },
                h('i', null,
                  h('b', {
                    style: `width:${j.state === 'save' ? 100 : p}%`
                  })
                )
              )
            : null,

          h('small', {
            class: j.state === 'error' ? 'danger-text' : '',
            role: 'status'
          }, line),

          j.state === 'done' && j.downloadId != null
            ? btn('Show in folder', () => chrome.downloads.show(j.downloadId), { ic: 'external' })
            : null,

          j.finished ? small(new Date(j.finished).toLocaleString('en-US')) : null,
          j.subtitleFiles?.length
            ? small('Subtitles · ' + j.subtitleFiles.join(' · '))
            : j.subtitleCount
              ? small(j.subtitleCount + (j.subtitleCount === 1 ? ' subtitle file' : ' subtitle files'))
              : null,

          j.warn ? h('small', null, j.warn) : null,

          j.state === 'error' && j.native &&
            /\[youtube\].*sign in to confirm/i.test(j.error)
            ? btn('YouTube sign-in help', () => openUrl(
                'https://github.com/yt-dlp/yt-dlp/wiki/Extractors#exporting-youtube-cookies'
              ), { ic: 'external' })
            : null,

          j.state === 'error' && !j.native && source
            ? (
                source.diag ||= h('div', null,
                  btn('Why?', () => examine(source.diag, source.item, source.tabId), {
                    ic: 'search'
                  })
                )
              )
            : null
        )
      );
    }

    if (jobs.some(running)) add(queue, small('You can close the panel. Keep Chrome open until the download finishes.'));
    if (completed.length) queue.append(history);
  };

  let generation = 0;
  let previousActive = new Set();
  async function refreshJobs() {
    const current = ++generation;
    try {
      const { jobs, settings } = await command('list');
      if (current !== generation) return;
      if (!savingPreferences) {
        simultaneous.value = settings.simultaneous;
        retries.value = settings.retries;
        notifications.checked = settings.notifications;
        preferences.disabled = false;
      }
      if (jobs.some((job) => job.state === 'done' && previousActive.has(job.id))) history.open = true;
      previousActive = new Set(jobs.filter(running).map((job) => job.id));
      for (const id of sources.keys()) if (!jobs.some((job) => job.id === id)) sources.delete(id);
      drawJobs(jobs);
    } catch (error) {
      if (current === generation) fail(error);
    }
  }
  function onUpdate(message) {
    if (message?.type === 'videos:changed') refreshJobs();
  }
  chrome.runtime.onMessage.addListener(onUpdate);
  refreshJobs();

  // ---------- Page extraction with yt-dlp ----------
  function nativeControls(key, readSource, input, auto = false) {
    const existing = nativeOptions.get(key);
    if (existing) {
      existing.readSource = readSource;
      if (auto) existing.schedule();
      return existing.node;
    }

    let pending = null, timer, scheduled = false;
    const show = h('div', { class: 'stack tight' });
    const status = h('small', { role: 'status', hidden: true });
    const select = h('select', { onchange: () => { reset(); schedule(); } },
      h('option', { value: '' }, 'Best available'),
      LIMITS.map((height) => h('option', { value: String(height) }, height + 'p'))
    );
    const verify = btn('Check file size', () => prepare(false), { kind: 'primary', ic: 'search' });
    const node = h('div', { class: 'stack tight' },
      h('div', { class: 'row wrap video-download' },
        h('label', { class: 'grow' }, 'Maximum quality', select),
        verify
      ),
      status,
      show
    );
    const originalLabels = [...select.options].map((o) => o.textContent);
    function apply() {
      select.value = String(defaults.values.height || '');
      clearSizes();
    }
    function clearSizes() {
      [...select.options].forEach((o, i) => { o.textContent = originalLabels[i]; });
    }
    function schedule() {
      if (scheduled || !defaults.values.autoSize || input || chrome.extension?.inIncognitoContext) return;
      scheduled = true;
      timer = setTimeout(() => {
        if (node.isConnected) prepare(true);
      }, 350);
    }
    const controls = { node, readSource, reset, apply, schedule };
    if (input) defaults.ready.then(apply);
    else apply();
    if (auto) schedule();
    nativeOptions.set(key, controls);
    input?.addEventListener('input', () => { reset(); clearSizes(); });
    return node;

    function setStatus(message) {
      status.textContent = message;
      status.hidden = !message;
    }

    function reset() {
      scheduled = false;
      clearTimeout(timer);
      pending?.abort();
      pending = null;
      verify.disabled = false;
      setStatus('');
      clear(show);
    }

    async function prepare(automatic = false) {
      const source = controls.readSource();
      const url = httpUrl(source.url);
      if (!url) return ctx.toast('Enter an HTTP or HTTPS address.', 'error');

      reset();
      scheduled = true;
      const controller = new AbortController();
      pending = controller;
      verify.disabled = true;
      setStatus('Checking file size and subtitles…');
      const maxHeight = Number(select.value) || null;

      try {
        const tabId = source.tabId ?? (await getActiveTab().catch(() => null))?.id;
        const result = await inspectWithYtDlp({
          url, tabId, maxHeight, automatic: automatic === true, signal: controller.signal,
          onProgress: (progress) => {
            if (pending === controller) setStatus(progress.note);
          }
        });
        if (pending !== controller) return;

        const label = result.videoCount > 1 ? 'Total video size' : 'Video size';
        setStatus(result.size ? label + ' : ' + (result.estimated ? 'about ' : '') + weight(result.size) : label + ' unavailable.');

        clearSizes();
        for (const opt of select.options) {
          const info = result.sizes?.find((s) => s.limit === Number(opt.value));
          if (info?.size) opt.textContent += ' · ≈ ' + weight(info.size);
        }
        const chosen = preferredSubtitles(result.subtitles || [], defaults.values, 'language');
        const tracks = (result.subtitles || []).map((track) => ({
          id: track.language,
          label: (langName(track.language) || track.name || track.language) + (track.automatic ? ' (automatic)' : '')
        }));
        add(show,
          tracks.length ? subtitleChoices(tracks, chosen) : small('No subtitles available.'),
          btn('Download with yt-dlp', () => {
            startJob({
              item: {
                url, kind: 'external', engine: 'yt-dlp', title: source.title || 'Video',
                maxHeight, container: defaults.values.container, subtitleLanguages: [...chosen], useYouTubeSession: result.usedYouTubeSession
              },
              tabId,
              label: maxHeight ? 'yt-dlp · ≤ ' + maxHeight + 'p' : 'yt-dlp'
            });
            root.scrollIntoView({ block: 'start' });
          }, { kind: 'primary', ic: 'download' })
        );
      } catch (error) {
        if (pending === controller) setStatus(automatic === true
          ? 'Automatic estimate unavailable. Choose “Check file size” to retry.'
          : error.message);
      } finally {
        if (pending === controller) {
          pending = null;
          verify.disabled = false;
        }
      }
    }
  }

  // ---------- Video ----------
  function videoCard(item, tabId, batch = null) {
    const pick = batch && h('input', { type: 'checkbox', onchange: batch.update });
    const box = h('section', { class: 'card video-card' });

    const links = (x) => h('details', { class: 'foot' },
      h('summary', null, 'Address'),
      h('p', { class: 'mono' }, trunc(x.url, 300)),

      h('div', { class: 'row wrap' },
        btn('Copy', () => copy(ctx, x.url, 'Address copied'), {
          ic: 'copy'
        }),

        x.kind === 'file'
          ? btn('Open', () => openUrl(x.url), { ic: 'external' })
          : null,

        btn('Diagnose', (e) => {
          const b = e.target.closest('button');
          const out = h('div');
          b.closest('details').append(out);
          b.remove();
          examine(out, x, tabId);
        }, { ic: 'search' })
      )
    );

    add(box, videoHeading(item, 'Checking available qualities…'));

    const net = makeNet({
      tabId,
      frameId: item.frameId,
      tries: 0
    });

    const ready = inspect(item, net).then((x) => {
      const state = preselect(x, defaults.values);
      const tracks = x.soundOnly ? [] : [...new Map((x.subtitles || []).map((track) => [track.url, track])).values()];

      const checked = preferredSubtitles(tracks, defaults.values, 'url');
      const kind = x.kind === 'file'
        ? 'File'
        : 'Stream ' + (x.kind === 'hls' ? 'HLS' : 'DASH');

      const base = [
        x.duration ? fmtTime(x.duration) : '',
        kind
      ].filter(Boolean).join(' · ');

      const draw = () => {
        clear(box);

        if (x.locked || x.live) {
          const out = h('div');

          add(
            box,
            videoHeading(x, x.live ? 'Live' : base),
            out
          );

          return void examine(out, x, tabId);
        }

        const q = x.qualities && x.qualities[state.q];

        // Read the selected quality when the download starts.
        const go = (mode) => {
          const now = x.qualities && x.qualities[state.q];
          const selected = mode === 'audio'
            ? soundSource(x, now)
            : now;

          startJob({
            item: x,
            quality: selected,
            lang: state.lang,
            mode,
            tabId,
            subtitles: mode === 'video' ? tracks.filter((track) => checked.has(track.url)) : [],
            label: mode === 'audio'
              ? 'audio'
              : selected
                ? qualityLabel(selected)
                : ''
          });

          root.scrollIntoView({ block: 'start' });
        };

        if (batch) {
          batch.entries.set(pick, { go, size: () => x.kind === 'file' ? x.size : estimate(x, x.qualities?.[state.q], state.lang) });
          batch.update();
        }
        const size = h('small', { role: 'status' });
        const updateSize = () => {
          const bytes = x.kind === 'file' ? x.size : estimate(x, x.qualities?.[state.q], state.lang);
          size.textContent = bytes
            ? 'Size: ' + (x.kind === 'file' ? '' : 'about ') + weight(bytes)
            : 'Size unavailable.';
        };
        updateSize();

        add(
          box,
          videoHeading(x, [
            base,
            x.kind === 'file' && x.height ? x.height + 'p' : ''
          ].filter(Boolean).join(' · '))
        );

        if (q && (x.qualities.length > 1 || x.langs.length > 1)) {
          add(box,
            h('div', { class: 'opts' },

              x.qualities.length > 1
                ? h('label', {
                    class: x.langs.length > 1 ? '' : 'wide'
                  },
                    'Quality',
                    h('select', {
                      onchange: (e) => {
                        state.q = +e.target.value;
                        updateSize();
                        batch?.update();
                      }
                    },
                      x.qualities.map((v, i) => {
                        const s = estimate(x, v, state.lang);

                        return h('option', {
                          value: i,
                          selected: i === state.q
                        },
                          qualityLabel(v) +
                          (s ? ' · about ' + weight(s) : '')
                        );
                      })
                    )
                  )
                : null,

              x.langs.length > 1
                ? h('label', null,
                    'Audio',
                    h('select', {
                      onchange: (e) => {
                        state.lang = e.target.value;
                        draw();
                      }
                    },
                      x.langs.map((l) => h('option', {
                        value: l.id,
                        selected: l.id === state.lang
                      },
                        [
                          l.lang ? langName(l.lang) : '',
                          l.name || (
                            l.role && l.role !== 'main'
                              ? l.role
                              : ''
                          )
                        ].filter(Boolean).join(' · ') || 'Audio track'
                      ))
                    )
                  )
                : null
            )
          );
        }

        add(box,
          size,
          pick ? h('label', { class: 'check' }, pick, 'Include in batch') : null,
          tracks.length ? subtitleChoices(tracks.map((track) => ({ id: track.url, label: track.label })), checked) : null,
          h('div', { class: 'row wrap' },
            btn(
              x.soundOnly ? 'Download audio' : 'Download',
              () => go('video'),
              { kind: 'primary', ic: 'download' }
            ),

            q && !x.soundOnly
              ? btn('Audio only', () => go('audio'), {
                  ic: 'sound',
                  title: 'M4A file'
                })
              : null
          ),
          links(x)
        );
      };

      draw();
      return x;
    }, () => {
      const out = h('div');

      clear(box);
      add(box, videoHeading(item, 'Unreadable'), out);

      examine(out, item, tabId, {
        retry: () => {
          const n = videoCard(item, tabId, batch);
          box.replaceWith(n.box);
        }
      });

      return null;
    });

    return { box, ready, pick };
  }

  // ---------- Page ----------
  async function scan(tab, quick) {
    const frames = await inFrames(tab.id, quick);
    await network.include(frames);

    const main = frames.find((f) => f.frameId === 0)?.data;
    const pageUrl = httpUrl(tab.url);
    const items = sortFound(frames);
    return {
      tabId: tab.id,
      pageUrl,
      pageTitle: main?.title || tab.title || 'Video',
      poster: main?.hasVideo ? main.poster : items.find((item) => item.poster)?.poster,
      hasVideo: Boolean(main?.hasVideo || items.length),
      embeds: [...new Map(frames.flatMap(({ frameId, data }) => {
        const url = httpUrl(data.page);
        if (!frameId || !url || url === pageUrl ||
            !data.players.length || data.players.some((p) => p.locked)) return [];
        return [[url, { url, title: data.title, poster: data.poster }]];
      })).values()],
      items,
      players: frames.flatMap((f) => f.data.players),
      subs: frames.flatMap((f) => f.data.subs)
    };
  }

  function refreshIn(tab, api, delay, retry = false) {
    clearTimeout(refreshTimer);
    const run = api.st.run;
    const generation = ++refreshGeneration;
    refreshTimer = setTimeout(async () => {
      if (run !== api.st.run || api.st.loading || !api.st.data) return;
      const updated = await scan(tab, false).catch(() => null);
      if (!updated || run !== api.st.run || generation !== refreshGeneration) return;

      const current = api.st.data;
      const known = new Set(current.items.map((item) => item.url));
      const embeds = new Map(current.embeds.map((item) => [item.url, item.poster]));
      if (updated.items.some((item) => !known.has(item.url)) ||
          updated.embeds.some((item) => !embeds.has(item.url) || (item.poster && !embeds.get(item.url))) ||
          (!current.hasVideo && updated.hasVideo) || (!current.poster && updated.poster) ||
          (!current.players.some((p) => p.locked) && updated.players.some((p) => p.locked))) {
        api.st.data = updated;
        api.redraw();
      }

      if (retry && !updated.poster && !updated.items.length) refreshIn(tab, api, 1800);
    }, delay);
  }

  const tool = pageTool(list, { ...ctx, auto: () => true }, {
    label: 'Find videos',

    collect: async (tab, api) => {
      clearTimeout(refreshTimer);
      network.watch(tab.id);
      const quick = firstScan;
      firstScan = false;
      const run = api.st.run;
      const [data] = await Promise.all([scan(tab, quick), defaults.ready]);
      if (quick && run === api.st.run) refreshIn(tab, api, 450, true);
      return data;
    },

    render(body, d) {
      const pageExtractorCard = () => h('section', { class: 'card video-card' },
        videoHeading({ title: d.pageTitle, poster: d.poster }, d.hasVideo ? 'Video on this page' : 'Extract from this page'),
        nativeControls(d.pageUrl, () => ({ url: d.pageUrl, title: d.pageTitle, tabId: d.tabId }), null, d.hasVideo && !d.embeds.length)
      );

      const locked = d.players.some((p) => p.locked);
      if (d.pageUrl && !locked) add(body, pageExtractorCard());

      if (d.embeds.length) {
        add(body, card('Embedded players', null,
          h('div', { class: 'stack' }, d.embeds.map(({ url, title, poster }) =>
            h('div', { class: 'stack' },
              videoHeading({ poster, title: title || new URL(url).hostname }),
              nativeControls(url, () => ({ url, title, tabId: d.tabId }), null, d.embeds.length === 1)
            )
          ))
        ));
      }

      if (!d.items.length) {
        const hasPlayer = d.hasVideo || d.players.length || d.embeds.length;

        if (locked) {
          return void add(
            body,
            h('section', { class: 'card' },
              report(quick({ pageLocked: true }), ctx)
            )
          );
        }

        add(body, notice(
          hasPlayer
            ? 'Start playback to detect streams loaded by the player.'
            : 'No video detected on this page.'
        ));

        return;
      }

      const entries = new Map();
      const summary = small('');
      const selectAll = h('input', { type: 'checkbox', onchange: () => {
        for (const pick of entries.keys()) pick.checked = selectAll.checked;
        update();
      } });
      const submit = btn('Download batch', () => {
        submit.disabled = true;
        for (const [pick, { go }] of entries) {
          if (!pick.checked) continue;
          pick.checked = false;
          go('video');
        }
        update();
      }, { kind: 'primary', ic: 'download' });
      const batchBox = h('div', { class: 'stack tight video-batch', hidden: true },
        h('div', { class: 'row wrap' }, h('label', { class: 'check grow' }, selectAll, 'Select all'), submit), summary);
      function update() {
        batchBox.hidden = entries.size < 2;
        const selected = [...entries].filter(([pick]) => pick.checked);
        selectAll.checked = entries.size > 0 && selected.length === entries.size;
        selectAll.indeterminate = selected.length > 0 && !selectAll.checked;
        submit.disabled = !selected.length;
        const sizes = selected.map(([, entry]) => entry.size());
        const bytes = sizes.reduce((n, size) => n + (size || 0), 0);
        summary.textContent = selected.length + ' / ' + entries.size +
          (bytes ? ' · ≈ ' + weight(bytes) : '') + (sizes.some((size) => !size) ? ' · some unknown sizes' : '');
      }
      const batch = d.items.length > 1 ? { entries, update } : null;
      const cards = d.items.slice(0, 20).map((it) => videoCard(it, d.tabId, batch));
      if (batch) add(body, batchBox);

      const shown = h('div', { class: 'stack' },
        cards.map((c) => c.box)
      );

      const rest = h('details', {
        class: 'foot',
        hidden: true
      });

      add(
        body,
        shown,
        d.items.length > 20
          ? small(`${d.items.length - 20} more addresses hidden.`)
          : null,
        rest
      );

      Promise.all(cards.map((c) => c.ready)).then((done) => {
        const kids = new Set(
          done.filter(Boolean).flatMap((x) => x.children || [])
        );

        cards.forEach((c, i) => {
          if (done[i] && kids.has(done[i].url)) {
            entries.delete(c.pick);
            c.box.remove();
          }
        });

        update();
        const dead = cards.filter((c, i) => !done[i]);

        if (dead.length && dead.length < cards.length) {
          add(
            rest,
            h('summary', null, `${dead.length} unreadable addresses`),
            dead.map((c) => c.box)
          );

          rest.hidden = false;
        }
      });

      if (d.subs.length) {
        add(body,
          card(
            'Subtitles',
            d.subs.length,
            h('ul', { class: 'plain' },
              d.subs.map((s) =>
                h('li', null,
                  h('button', {
                    class: 'link-btn',
                    onclick: () => downloadSubtitle(s, d.pageTitle).then(
                      () => ctx.toast('Subtitles downloaded'),
                      (e) => ctx.toast(e.message, 'error')
                    )
                  }, s.label)
                )
              )
            )
          )
        );
      }
    },

    foot: 'Download only content you are authorized to save. DRM-protected and encrypted streams are unsupported.'
  });

  // ---------- Address given by hand ----------
  const found = h('div', { class: 'stack' });

  async function fromUrl(url) {
    url = httpUrl(url);

    if (!url) {
      return ctx.toast('Enter an HTTP or HTTPS address.', 'error');
    }

    clear(found);

    const t = await getActiveTab();
    let title = 'video';

    try {
      title = decodeURIComponent(
        new URL(url).pathname.split('/').filter(Boolean).pop() || 'video'
      ).replace(/\.\w+$/, '');
    } catch {
      // Invalid title.
    }

    add(found,
      videoCard({
        url,
        kind: kindOf(url),
        frameId: 0,
        title,
        poster: '',
        duration: 0
      }, t && isInjectable(t.url) ? t.id : null).box
    );
  }

  const inp = h('input', {
    type: 'text',
    class: 'mono',
    placeholder: 'https://…/page or .m3u8, .mpd, .mp4 address',
    'aria-label': 'Video address',
    onkeydown: (e) => e.key === 'Enter' && fromUrl(inp.value)
  });

  const det = h('details', { class: 'foot' },
    h('summary', null, 'I have the video or page address'),

    h('div', { class: 'row' },
      h('div', { class: 'grow' }, inp),
      btn('Inspect', () => fromUrl(inp.value), { ic: 'play' })
    ),
    nativeControls('adresse', () => ({ url: inp.value, title: 'Video' }), inp),
    found
  );

  queue.before(defaults.node, btn('All downloads', () => ctx.open('downloads'), { ic: 'download' }));
  add(manual, det);
  root.firstChild.append(manual);

  const sent = take('videos');

  if (sent && sent.url) {
    det.open = true;
    inp.value = sent.url;
    fromUrl(sent.url);
  }

  return {
    unmount() {
      generation++;
      chrome.runtime.onMessage.removeListener(onUpdate);
      for (const { reset } of nativeOptions.values()) reset();
      nativeOptions.clear();
      clearTimeout(refreshTimer);
      stopWatching();
      network.stop();
      tool.unmount();
    }
  };
}