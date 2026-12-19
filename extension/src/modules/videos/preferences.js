import { trUi } from '../../core/locale.js';
import { h } from '../../core/dom.js';
import { btn, small } from '../../core/ui.js';

export const LIMITS = [2160, 1440, 1080, 720, 480, 360, 240];
const key = 'videos:defaults';
const defaults = { height: 0, language: '', subtitles: '', container: '', autoSize: true };
const language = (value) => String(value || '').trim().toLowerCase().replaceAll('_', '-');

export function bestTrack(tracks, lang) {
  const wanted = language(lang);
  if (!wanted) return;
  const code = (track) => language(track.lang || track.language);
  return tracks.find((t) => code(t) === wanted) ||
    tracks.find((t) => code(t).split('-')[0] === wanted.split('-')[0]);
}

export function preselect(item, values) {
  const qualities = item.qualities || [];
  const heights = qualities.map((q) => Number(q.height)).filter((n) => n > 0);
  const fitting = heights.filter((n) => !values.height || n <= values.height);
  const best = fitting.length ? Math.max(...fitting) : Math.min(...heights);
  const q = Math.max(0, qualities.findIndex((v) => Number(v.height) === best));
  const audio = bestTrack(item.langs || [], values.language) || item.langs?.[0];
  return { q, lang: audio?.id || '' };
}

export function preferredSubtitles(tracks, values, field) {
  const ids = new Set();
  for (const code of values.subtitles.split(',')) {
    const track = bestTrack(tracks, code);
    if (track) ids.add(track[field]);
  }
  return ids;
}

export function videoPreferences(ctx, apply) {
  const values = { ...defaults };
  const quality = h('select', null, h('option', { value: '0' }, trUi('Best available', "Meilleure disponible")),
    LIMITS.map((n) => h('option', { value: String(n) }, n + 'p')));
  const container = h('select', null, h('option', { value: '' }, trUi('Automatic', "Automatique")),
    ['mp4', 'mkv'].map((v) => h('option', { value: v }, v.toUpperCase())));
  const audio = h('input', { type: 'text', placeholder: 'fr', maxlength: 16 });
  const subs = h('input', { type: 'text', placeholder: 'fr, en', maxlength: 80 });
  const autoSize = h('input', { type: 'checkbox' });
  const fields = h('fieldset', { class: 'stack tight', disabled: true },
    h('label', { class: 'field' }, trUi('Preferred resolution', "Résolution préférée"), quality),
    h('label', { class: 'field' }, trUi('yt-dlp format with FFmpeg', "Format yt-dlp avec FFmpeg"), container),
    h('label', { class: 'field' }, trUi('HLS and DASH audio language', "Piste audio des flux HLS et DASH"), audio),
    h('label', { class: 'field' }, trUi('Separate subtitle languages', "Langues des sous-titres séparés"), subs),
    small(trUi('Comma-separated language codes. Leave blank for the original selection.', "Codes de langue séparés par des virgules. Laisse vide pour conserver le choix initial.")),
    h('label', { class: 'check' }, autoSize, trUi('Automatically estimate size with yt-dlp', "Estimer automatiquement la taille avec yt-dlp")),
    small(trUi('When you open Videos, the local engine can inspect the video page without using your YouTube session.', "À l’ouverture de Vidéos, le moteur local peut analyser la page vidéo sans utiliser ta session YouTube.")),
    btn(trUi('Save and apply', "Enregistrer et appliquer"), save, { kind: 'primary' }));
  const node = h('details', { class: 'foot video-defaults' },
    h('summary', null, trUi('Video preferences', "Préférences vidéo")), fields);
  const ready = chrome.storage.local.get(key).then((data) => {
    const saved = data[key] || {};
    if (LIMITS.includes(saved.height)) values.height = saved.height;
    if (['mkv', 'mp4'].includes(saved.container)) values.container = saved.container;
    for (const k of ['language', 'subtitles']) if (typeof saved[k] === 'string') values[k] = saved[k];
    values.autoSize = saved.autoSize !== false;
  }).catch((e) => ctx.toast(e.message, 'error')).finally(() => {
    quality.value = String(values.height);
    container.value = values.container;
    audio.value = values.language;
    subs.value = values.subtitles;
    autoSize.checked = values.autoSize;
    fields.disabled = false;
  });
  async function save() {
    const codes = [...new Set(subs.value.split(/[,\s]+/).filter(Boolean).map(language))];
    const lang = language(audio.value);
    if (codes.length > 10 || [...codes, lang].some((v) => v && !/^[a-z]{2,3}(-[a-z0-9]{1,8})*$/.test(v))) {
      return ctx.toast(trUi('Use codes such as fr, en or pt-BR. Up to ten languages.', "Utilise des codes comme fr, en ou pt-BR. Dix langues au maximum."), 'error');
    }
    const next = { height: Number(quality.value), container: container.value,
      language: lang, subtitles: codes.join(', '), autoSize: autoSize.checked };
    fields.disabled = true;
    try {
      await chrome.storage.local.set({ [key]: next });
      Object.assign(values, next);
      apply();
      ctx.toast(trUi('Video preferences saved', "Préférences vidéo enregistrées"));
    } catch (e) { ctx.toast(e.message, 'error'); }
    finally { fields.disabled = false; }
  }
  return { node, values, ready };
}
