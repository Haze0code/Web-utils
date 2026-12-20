import { advice, explain as explainDownload } from './status.js';
import { french as uiFrench, trUi } from '../../core/locale.js';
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

function progressNote(note) {
  if (!uiFrench || !note) return note;
  return note.replace('Assembling the file…', 'Assemblage du fichier…')
    .replace('Downloading with Chrome…', 'Téléchargement dans Chrome…')
    .replace('Saving with Chrome…', 'Enregistrement dans Chrome…')
    .replace('Downloading…', 'Téléchargement…')
    .replace('Retrying with the YouTube session from Chrome…', 'Nouvel essai avec la session YouTube de Chrome…')
    .replace(' MB/s', ' Mo/s').replace(' s left', ' s restantes');
}

const weight = (n) => (
  n >= 1e9
    ? (n / 1024 ** 3).toFixed(1) + trUi(' GB', " Go")
    : n >= 1e6
      ? Math.round(n / 1024 ** 2) + trUi(' MB', " Mo")
      : fmtBytes(n)
);

const langName = (l) => {
  try {
    return new Intl.DisplayNames([trUi('en','fr')], { type: 'language' }).of(l);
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
          h('b', null, v.blocked ? trUi('What to do', "Que faire") : trUi('Tip', "Conseil")),
          h('ul', { class: 'diag-todo' },
            v.todo.map((t) => h('li', null, t))
          )
        )
      : null,

    h('details', { class: 'foot' },
      h('summary', null, trUi('Diagnostic details', "Détails du diagnostic")),
      kv(facts(d)),
      d.url ? h('p', { class: 'mono' }, safeUrl(d.url)) : null
    ),

    h('div', { class: 'row wrap' },
      v.code === 'live'
        ? btn(trUi('Open Capture', "Ouvrir Captures"), () => ctx.open('capture'), { ic: 'capture' })
        : null,
      retry ? btn(trUi('Retry', "Réessayer"), retry, { ic: 'refresh' }) : null,
      btn(
        trUi('Copy report', "Copier le rapport"),
        () => copy(ctx, toText(d), trUi('Report copied with sensitive URL details removed', "Rapport copié, sans jeton ni adresse complète")),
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
      h('b', null, trunc(title || trUi('Video', "Vidéo"), 90)),
      info ? h('small', null, info) : null
    )
  );
}

function subtitleChoices(tracks, selected) {
  return h('details', { class: 'foot' },
    h('summary', null, trUi('Separate subtitle files', "Sous-titres séparés")),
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
    clearTimeout(refreshTimer);
    refreshGeneration++;
    network.stop();
    tool.api.start();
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
    h('label', { class: 'row wrap' }, trUi('Simultaneous downloads', "Téléchargements simultanés"), simultaneous),
    h('label', { class: 'row wrap' }, trUi('Retries after network errors', "Nouvelles tentatives après une erreur réseau"), retries),
    h('label', { class: 'check' }, notifications, trUi('Notify me when a download finishes or fails', "Me prévenir à la fin d’un téléchargement ou en cas d’échec")),
    small(trUi('Pausing frees a slot. Resume joins the queue when all slots are busy.', "Une pause libère une place. Si toutes les places sont prises, la reprise passe par la file.")));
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
    h('details', { class: 'foot' }, h('summary', null, trUi('Download settings', "Réglages des téléchargements")), preferences), queue, list,
    small(trUi('Save to Downloads', "Enregistrer dans Téléchargements"))
  ));

  /** Starts the examination of an address and shows the report in box. */
  async function examine(box, item, tabId, opts = {}) {
    clear(box);
    add(box, small(trUi('Running diagnostics…', "Diagnostic en cours…")));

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
      if (duplicate === 'active') return ctx.toast(trUi('This video is already in the queue.', "Cette vidéo est déjà dans la file."));
      if (duplicate === 'done') {
        const warning = h('div', { class: 'stack tight' }, small(trUi('Already in history · ', "Déjà dans l’historique · ") + trunc(item.title, 80)),
          h('div', { class: 'row wrap' },
            btn(trUi('Download again', "Télécharger à nouveau"), () => { warning.remove(); startJob(options, true); }),
            btn(trUi('Skip', "Ignorer"), () => warning.remove())));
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
      historyTitle.textContent = trUi('Download history (', "Historique des téléchargements (") + completed.length + ')';
      past.append(btn(trUi('Clear history', "Effacer l’historique"), () => command('clear').catch(fail), { ic: 'trash' }));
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
        ? progressNote(j.note) || (
            j.total
              ? `${p} % · ${weight(j.bytes)}${
                  left > 5
                    ? trUi(' · about ', " · encore ") + (
                        left > 90
                          ? Math.round(left / 60) + ' min'
                          : Math.round(left) + ' s'
                      )
                    : ''
                }`
              : trUi('Preparing…', "Préparation…")
          )
        : j.state === 'save'
          ? trUi('Saving the file…', "Enregistrement du fichier…")
          : j.state === 'done'
            ? [
                j.videoCount > 1 ? j.videoCount + trUi(' videos', " vidéos") : j.filename,
                j.audio ? trUi('Audio only', "Audio seul") : j.heights?.length ? j.heights.map((height) => height + 'p').join(', ') : trUi('Unknown resolution', "Résolution inconnue"),
                j.size ? weight(j.size) + ' (' + j.size.toLocaleString(trUi('en-US', "fr-FR")) + trUi(' bytes)', " octets)") : trUi('Unknown size', "Taille inconnue")
              ].filter(Boolean).join(' · ')
            : j.state === 'stopped'
              ? j.restart ? trUi('Chrome interrupted this transfer. Restarting will download it from the beginning.', "Chrome a interrompu ce transfert. Il faudra recommencer le téléchargement depuis le début.") : trUi('Stopped.', "Arrêté.")
              : advice(j);

      if (j.state === 'queued') line = trUi('Queue position ', "Position dans la file ") + j.position;
      if (j.state === 'paused') line = trUi('Paused', "En pause") + (j.total ? ' · ' + p + ' %' : '');
      if (j.state === 'retrying') line = trUi('Network error · waiting for retry ', "Erreur réseau · en attente de la tentative ") + j.attempt;
      if (j.state === 'run' && j.attempt) line = trUi('Retry ', "Tentative ") + j.attempt + ' · ' + line;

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
              ? btn(j.state === 'paused' ? trUi('Resume', "Reprendre") : 'Pause', () =>
                command(j.state === 'paused' ? 'resume' : 'pause', { id: j.id }).catch(fail))
              : null,
            ['error', 'stopped'].includes(j.state)
              ? btn(j.restart ? trUi('Restart from beginning', "Recommencer depuis le début") : trUi('Retry', "Réessayer"), () => command('retry', { id: j.id }).catch(fail))
              : null,
            run
              ? btn(j.state === 'queued' ? trUi('Cancel', "Annuler") : trUi('Stop', "Arrêter"), () => command('stop', { id: j.id }).catch(fail), {
                  kind: 'danger',
                  ic: 'stop',
                  disabled: j.state === 'save'
                })
              : h('button', {
                  class: 'icon-btn',
                  title: trUi('Remove from list', "Retirer de la liste"),
                  'aria-label': trUi('Remove from list', "Retirer de la liste"),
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
            ? btn(trUi('Show in folder', "Afficher dans le dossier"), () => chrome.downloads.show(j.downloadId), { ic: 'external' })
            : null,

          j.finished ? small(new Date(j.finished).toLocaleString(trUi('en-US', 'fr-FR'))) : null,
          j.subtitleFiles?.length
            ? small(trUi('Subtitles · ', "Sous-titres · ") + j.subtitleFiles.join(' · '))
            : j.subtitleCount
              ? small(j.subtitleCount + (j.subtitleCount === 1 ? trUi(' subtitle file', " fichier de sous-titres") : trUi(' subtitle files', " fichiers de sous-titres")))
              : null,

          j.state === 'done' && advice(j) ? h('small', { class: 'danger-text' }, advice(j)) : null,
          j.canRedownload ? btn(trUi('Download again', 'Télécharger à nouveau'), () => command('redownload', { id: j.id }).catch(fail)) : null,
          j.canRetryTracks ? btn(trUi('Retry missing subtitles', 'Relancer les sous-titres manquants'), () => command('tracks', { id: j.id }).catch(fail)) : null,
          j.error ? h('details', null, h('summary', null, trUi('Technical details', 'Détails techniques')), small(j.error)) : null,

          j.state === 'error' && j.native &&
            /\[youtube\].*sign in to confirm/i.test(j.error)
            ? btn(trUi('YouTube sign-in help', "Aide à la connexion YouTube"), () => openUrl(
                'https://github.com/yt-dlp/yt-dlp/wiki/Extractors#exporting-youtube-cookies'
              ), { ic: 'external' })
            : null,

          j.state === 'error' && !j.native && source
            ? (
                source.diag ||= h('div', null,
                  btn(trUi('Why?', "Pourquoi ?"), () => examine(source.diag, source.item, source.tabId), {
                    ic: 'search'
                  })
                )
              )
            : null
        )
      );
    }

    if (jobs.some(running)) add(queue, small(trUi(
      'After restarting Chrome, only compatible direct files can resume. Reopen the source for streams, yt-dlp and separate subtitles.',
      'Après redémarrage de Chrome, seuls certains fichiers directs peuvent reprendre. Rouvre la source pour les flux, yt-dlp et les sous-titres séparés.')));
    if (jobs.some(running)) add(queue, small(trUi('You can close the panel. Keep Chrome open until the download finishes.', "Tu peux fermer le panneau. Garde Chrome ouvert pendant le téléchargement.")));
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
      h('option', { value: '' }, trUi('Best available', "Meilleure disponible")),
      LIMITS.map((height) => h('option', { value: String(height) }, height + 'p'))
    );
    const verify = btn(trUi('Check file size', "Vérifier la taille"), () => prepare(false), { kind: 'primary', ic: 'search' });
    const node = h('div', { class: 'stack tight' },
      h('div', { class: 'row wrap video-download' },
        h('label', { class: 'grow' }, trUi('Maximum quality', "Qualité maximale"), select),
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
      if (!url) return ctx.toast(trUi('Enter an HTTP or HTTPS address.', "Saisis une adresse HTTP ou HTTPS."), 'error');

      reset();
      scheduled = true;
      const controller = new AbortController();
      pending = controller;
      verify.disabled = true;
      setStatus(trUi('Checking file size and subtitles…', "Vérification de la taille et des sous-titres…"));
      const maxHeight = Number(select.value) || null;

      try {
        const tabId = source.tabId ?? (await getActiveTab().catch(() => null))?.id;
        const result = await inspectWithYtDlp({
          url, tabId, maxHeight, automatic: automatic === true, signal: controller.signal,
          incognito: !!(chrome.extension?.inIncognitoContext || (await chrome.windows.getCurrent()).incognito),
          onProgress: (progress) => {
            if (pending === controller) setStatus(progressNote(progress.note));
          }
        });
        if (pending !== controller) return;

        const label = result.videoCount > 1 ? trUi('Total video size', "Taille des vidéos") : trUi('Video size', "Taille de la vidéo");
        setStatus(result.size ? label + ' : ' + (result.estimated ? trUi('about ', "environ ") : '') + weight(result.size) : label + trUi(' unavailable.', " indisponible."));

        clearSizes();
        for (const opt of select.options) {
          const info = result.sizes?.find((s) => s.limit === Number(opt.value));
          if (info?.size) opt.textContent += ' · ≈ ' + weight(info.size);
        }
        const chosen = preferredSubtitles(result.subtitles || [], defaults.values, 'language');
        const tracks = (result.subtitles || []).map((track) => ({
          id: track.language,
          label: (langName(track.language) || track.name || track.language) + (track.automatic ? trUi(' (automatic)', " (automatique)") : '')
        }));
        add(show,
          tracks.length ? subtitleChoices(tracks, chosen) : small(trUi('No subtitles available.', "Aucun sous-titre disponible.")),
          btn(trUi('Download with yt-dlp', "Télécharger avec yt-dlp"), () => {
            startJob({
              item: {
                url, kind: 'external', engine: 'yt-dlp', title: source.title || trUi('Video', "Vidéo"),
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
          ? trUi('Automatic estimate unavailable. Choose “Check file size” to retry.', "Estimation automatique indisponible. Utilise « Vérifier la taille » pour réessayer.")
          : explainDownload(error.message));
        if (pending === controller && !automatic) show.append(h('details', null,
          h('summary', null, trUi('Technical details', 'Détails techniques')), small(error.message)));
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
      h('summary', null, trUi('Address', "Adresse")),
      h('p', { class: 'mono' }, trunc(x.url, 300)),

      h('div', { class: 'row wrap' },
        btn(trUi('Copy', "Copier"), () => copy(ctx, x.url, trUi('Address copied', "Adresse copiée")), {
          ic: 'copy'
        }),

        x.kind === 'file'
          ? btn(trUi('Open', "Ouvrir"), () => openUrl(x.url), { ic: 'external' })
          : null,

        btn(trUi('Diagnose', "Diagnostiquer"), (e) => {
          const b = e.target.closest('button');
          const out = h('div');
          b.closest('details').append(out);
          b.remove();
          examine(out, x, tabId);
        }, { ic: 'search' })
      )
    );

    add(box, videoHeading(item, trUi('Checking available qualities…', "Lecture des qualités…")));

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
        ? trUi('File', "Fichier")
        : trUi('Stream ', "Flux ") + (x.kind === 'hls' ? 'HLS' : 'DASH');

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
            videoHeading(x, x.live ? trUi('Live', "En direct") : base),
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
              ? trUi('audio', "son")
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
            ? trUi('Size: ', "Taille : ") + (x.kind === 'file' ? '' : trUi('about ', "environ ")) + weight(bytes)
            : trUi('Size unavailable.', "Taille indisponible.");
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
                    trUi('Quality', "Qualité"),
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
                          (s ? trUi(' · about ', " · env. ") + weight(s) : '')
                        );
                      })
                    )
                  )
                : null,

              x.langs.length > 1
                ? h('label', null,
                    trUi('Audio', "Son"),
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
                        ].filter(Boolean).join(' · ') || trUi('Audio track', "Piste son")
                      ))
                    )
                  )
                : null
            )
          );
        }

        add(box,
          size,
          pick ? h('label', { class: 'check' }, pick, trUi('Include in batch', "Inclure dans le lot")) : null,
          tracks.length ? subtitleChoices(tracks.map((track) => ({ id: track.url, label: track.label })), checked) : null,
          h('div', { class: 'row wrap' },
            btn(
              x.soundOnly ? trUi('Download audio', "Télécharger le son") : trUi('Download', "Télécharger"),
              () => go('video'),
              { kind: 'primary', ic: 'download' }
            ),

            q && !x.soundOnly
              ? btn(trUi('Audio only', "Son seulement"), () => go('audio'), {
                  ic: 'sound',
                  title: trUi('M4A file', "Fichier M4A")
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
      add(box, videoHeading(item, trUi('Unreadable', "Illisible")), out);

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
      pageTitle: main?.title || tab.title || trUi('Video', "Vidéo"),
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

  const tool = pageTool(list, { ...ctx, auto: async () => {
    await defaults.ready;
    return defaults.values.scan === 'always' || (defaults.values.scan === 'global' && await ctx.auto());
  } }, {
    idleText: trUi('Automatic detection is off for this page.', 'La détection automatique est désactivée pour cette page.'),
    label: trUi('Find videos', "Chercher les vidéos"),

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
        videoHeading({ title: d.pageTitle, poster: d.poster }, d.hasVideo ? trUi('Video on this page', "Vidéo de la page") : trUi('Extract from this page', "Extraire depuis la page")),
        nativeControls(d.pageUrl, () => ({ url: d.pageUrl, title: d.pageTitle, tabId: d.tabId }), null, d.hasVideo && !d.embeds.length)
      );

      const locked = d.players.some((p) => p.locked);
      if (d.pageUrl && !locked) add(body, pageExtractorCard());

      if (d.embeds.length) {
        add(body, card(trUi('Embedded players', "Lecteurs intégrés"), null,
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
            ? trUi('Start playback to detect streams loaded by the player.', "Lance la lecture pour détecter les flux chargés par le lecteur.")
            : trUi('No video detected on this page.', "Aucune vidéo détectée sur cette page.")
        ));

        return;
      }

      const entries = new Map();
      const summary = small('');
      const selectAll = h('input', { type: 'checkbox', onchange: () => {
        for (const pick of entries.keys()) pick.checked = selectAll.checked;
        update();
      } });
      const submit = btn(trUi('Download batch', "Télécharger le lot"), () => {
        submit.disabled = true;
        for (const [pick, { go }] of entries) {
          if (!pick.checked) continue;
          pick.checked = false;
          go('video');
        }
        update();
      }, { kind: 'primary', ic: 'download' });
      const batchBox = h('div', { class: 'stack tight video-batch', hidden: true },
        h('div', { class: 'row wrap' }, h('label', { class: 'check grow' }, selectAll, trUi('Select all', "Tout sélectionner")), submit), summary);
      function update() {
        batchBox.hidden = entries.size < 2;
        const selected = [...entries].filter(([pick]) => pick.checked);
        selectAll.checked = entries.size > 0 && selected.length === entries.size;
        selectAll.indeterminate = selected.length > 0 && !selectAll.checked;
        submit.disabled = !selected.length;
        const sizes = selected.map(([, entry]) => entry.size());
        const bytes = sizes.reduce((n, size) => n + (size || 0), 0);
        summary.textContent = selected.length + ' / ' + entries.size +
          (bytes ? ' · ≈ ' + weight(bytes) : '') + (sizes.some((size) => !size) ? trUi(' · some unknown sizes', " · certaines tailles inconnues") : '');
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
          ? small((uiFrench ? `${d.items.length - 20} autre(s) adresse(s) non affichée(s).` : `${d.items.length - 20} more addresses hidden.`))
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
            h('summary', null, (uiFrench ? `${dead.length} adresse(s) illisible(s)` : `${dead.length} unreadable addresses`)),
            dead.map((c) => c.box)
          );

          rest.hidden = false;
        }
      });

      if (d.subs.length) {
        add(body,
          card(
            trUi('Subtitles', "Sous-titres"),
            d.subs.length,
            h('ul', { class: 'plain' },
              d.subs.map((s) =>
                h('li', null,
                  h('button', {
                    class: 'link-btn',
                    onclick: () => downloadSubtitle(s, d.pageTitle).then(
                      () => ctx.toast(trUi('Subtitles downloaded', "Sous-titres téléchargés")),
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

    foot: trUi('Download only content you are authorized to save. DRM-protected and encrypted streams are unsupported.', "Utilise les téléchargements uniquement pour les contenus que tu es autorisé à enregistrer. Les protections DRM et les flux chiffrés ne sont pas contournés.")
  });

  // ---------- Address given by hand ----------
  const found = h('div', { class: 'stack' });

  async function fromUrl(url) {
    url = httpUrl(url);

    if (!url) {
      return ctx.toast(trUi('Enter an HTTP or HTTPS address.', "Saisis une adresse HTTP ou HTTPS."), 'error');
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
    placeholder: trUi('https://…/page or .m3u8, .mpd, .mp4 address', "https://…/page ou adresse .m3u8, .mpd, .mp4"),
    'aria-label': trUi('Video address', "Adresse de la vidéo"),
    onkeydown: (e) => e.key === 'Enter' && fromUrl(inp.value)
  });

  const det = h('details', { class: 'foot' },
    h('summary', null, trUi('I have the video or page address', "J'ai l'adresse de la vidéo ou de la page")),

    h('div', { class: 'row' },
      h('div', { class: 'grow' }, inp),
      btn(trUi('Inspect', "Lire"), () => fromUrl(inp.value), { ic: 'play' })
    ),
    nativeControls('adresse', () => ({ url: inp.value, title: trUi('Video', "Vidéo") }), inp),
    found
  );

  queue.before(defaults.node, btn(trUi('All downloads', "Tous les téléchargements"), () => ctx.open('downloads'), { ic: 'download' }));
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