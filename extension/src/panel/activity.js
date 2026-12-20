import { h, clear } from '../core/dom.js';
import { btn, small, fmtBytes } from '../core/ui.js';
import { trUi as t } from '../core/locale.js';
import { bgCommand } from '../core/bg.js';
import { fileRow, mergeRows, active } from '../modules/downloads/model.js';
import { labels } from '../modules/downloads/labels.js';
import { checksumStatus } from '../modules/downloads/ui.js';
import { engineInfo } from '../modules/videos/native.js';
import { outcome, advice } from '../modules/videos/status.js';

const names = { tasks: t('Tasks','Tâches'), history: t('History','Historique'), diagnostic: t('Diagnostics','Diagnostic') };
const types = { videos: labels.video, urls: 'URL', consent: t('Consent','Consentement') };
const actions = { reject: t('Rejection requested','Refus demandé'), necessary: t('Necessary only requested','Minimum demandé'),
  save: t('Save requested','Enregistrement demandé') };
const join = (...parts) => parts.filter(Boolean).join(' · ');
const box = (...children) => h('section', { class: 'card stack tight' }, children);
const command = async (type, data) => bgCommand(type, {
  incognito: !!(chrome.extension.inIncognitoContext || (await chrome.windows.getCurrent()).incognito), ...data
});

function eventRows(jobs, data) {
  return [
    ...jobs.filter(j => j.state === 'done').map(j => ({
      kind: 'videos', at: j.finished, name: j.filename || j.title,
      info: join(j.site, labels[outcome(j)], j.size && fmtBytes(j.size), advice(j)),
      remove: () => command('videos:forget', { id: j.id })
    })),
    ...(data['url-cleaner:history'] || []).map(item => ({
      kind: 'urls', at: item.at, name: item.site,
      info: join(item.mode, item.unwrapped && t('Redirect removed','Redirection retirée'), item.removed?.join(', ')),
      remove: () => command('url-cleaner:history:forget', { item })
    })),
    ...(data['consent:history'] || []).map(item => ({
      kind: 'consent', at: item.at, name: item.site,
      info: join(actions[item.action], item.pending && t('Check banner','À vérifier')),
      remove: () => command('consent:forget', { item })
    }))
  ].sort((a,b) => b.at - a.at);
}

function historyView(body, rows) {
  const label = t('Search activity','Rechercher dans l’historique');
  const search = h('input', { type: 'search', placeholder: label, 'aria-label': label });
  const kind = h('select', { 'aria-label': labels.types }, h('option', { value: '' }, labels.types),
    Object.entries(types).map(([value, text]) => h('option', { value }, text)));
  const list = h('div', { class: 'stack' });
  function draw() {
    const q = search.value.trim().toLowerCase();
    const results = rows.filter(r => (!kind.value || r.kind === kind.value) &&
      join(types[r.kind],r.name,r.info).toLowerCase().includes(q));
    clear(list).append(small(results.length + ' / ' + rows.length));
    for (const row of results) {
      const remove = btn(t('Forget','Oublier'), async () => {
        remove.disabled = true;
        try {
          await row.remove();
          rows.splice(rows.indexOf(row), 1);
          draw();
          search.focus();
        } catch (e) { remove.disabled = false; remove.after(small(e.message)); }
      });
      remove.setAttribute('aria-label', join(remove.textContent, row.name));
      list.append(box(small(join(types[row.kind], new Date(row.at).toLocaleString())), h('b', null, row.name),
        small(row.info), h('div', { class: 'row' }, remove)));
    }
  }
  search.oninput = kind.onchange = draw;
  body.append(search, kind, small(t('Forgetting an entry keeps the file.', 'Oublier une entrée conserve le fichier.')), list);
  draw();
}

async function diagnostics(body) {
  const present = ok => ok ? t('Detected','Détecté') : t('Not found','Introuvable');
  const result = h('div', { class: 'stack tight', role: 'status' });
  const check = btn(t('Check local engine','Tester le moteur local'), async () => {
    check.disabled = true;
    result.textContent = t('Checking…','Test en cours…');
    let timer;
    try {
      const info = await Promise.race([engineInfo(), new Promise((_, reject) => {
        timer = setTimeout(() => reject(Error(t('Timeout','Délai dépassé'))), 8000);
      })]);
      if (!info?.ok || !info.host) throw Error(info?.error || t('Update the host','Mets à jour le connecteur'));
      clear(result).append(box(h('b', null, 'Web-utils · ' + info.host), small('yt-dlp · ' + (info.ytDlp || present(false))),
        small('FFmpeg · ' + present(info.ffmpeg)), small('FFprobe · ' + present(info.ffprobe))));
    } catch (e) {
      clear(result).append(box(t('Install or update the local host for this extension ID.', 'Installe ou mets à jour le connecteur local pour cet identifiant d’extension.'), small(e.message)));
    } finally { clearTimeout(timer); check.disabled = false; }
  });
  const usage = await chrome.storage.local.getBytesInUse(null);
  body.append(box(h('b', null, 'Web-utils · ' + chrome.runtime.getManifest().version), small(chrome.runtime.id),
    small('Chrome · ' + (navigator.userAgent.match(/Chrome\/([\d.]+)/)?.[1] || '?')),
    small(t('Local storage','Stockage local') + ' · ' + fmtBytes(usage))),
    small(t('This test sends no URL or cookies.', 'Ce test ne transmet ni URL ni cookie.')), check, result);
}

export function openActivity(ctx) {
  const title = t('Activity','Activité');
  const tabs = h('div', { class: 'row wrap activity-tabs' });
  const body = h('div', { class: 'layout-body stack' });
  const dialog = h('dialog', { class: 'customize activity', 'aria-label': title }, h('h2', null, title), tabs, body,
    h('div', { class: 'row wrap activity-tabs' },
      btn(labels.page, () => { dialog.close(); ctx.open('downloads'); }),
      btn(t('Close','Fermer'), () => dialog.close())));
  const windowInfo = chrome.windows.getCurrent();
  let generation = 0, timer;
  async function show(key) {
    const current = ++generation;
    clearTimeout(timer);
    clear(body);
    for (const el of tabs.children) el.setAttribute('aria-pressed', String(el.dataset.tab === key));
    try {
      if (key === 'diagnostic') return await diagnostics(body);
      const privateMode = !!(chrome.extension.inIncognitoContext || (await windowInfo).incognito);
      if (current !== generation) return;
      if (key === 'history' && privateMode) return body.append(small(t('History hidden','Historique masqué')));
      const data = privateMode ? {} : await chrome.storage.local.get(['consent:history','url-cleaner:history']);
      if (current !== generation) return;
      if (key === 'history') {
        const { jobs } = await command('videos:list');
        if (current === generation) historyView(body, eventRows(jobs,data));
        return;
      }
      const list = h('div', { class: 'stack' });
      body.append(list);
      const refresh = async () => {
        try {
          const [{ jobs, settings }, files] = await Promise.all([command('videos:list'),
            chrome.downloads.search({ limit: 500, orderBy: ['-startTime'] })]);
          if (current !== generation) return;
          const rows = mergeRows(files.map(f => fileRow(f,chrome.runtime.id,privateMode)).filter(Boolean),jobs);
          const tasks = rows.filter(r => active(r) || (!privateMode && !['done','stopped'].includes(outcome(r))));
          const pending = (data['consent:history'] || []).filter(x => x.pending).length;
          const hash = checksumStatus();
          clear(list).append(small(join(t('Video notifications','Notifications vidéo'), settings.notifications ? t('On','Oui') : t('Off','Non'))));
          if (hash) list.append(box(h('b', null, 'SHA-256'), small(hash)));
          if (pending) list.append(box(t('Banners to check','Bandeaux à vérifier') + ' · ' + pending));
          if (!tasks.length && !hash && !pending) list.append(small(t('No current tasks or alerts','Aucune tâche ni alerte en cours')));
          for (const row of tasks) list.append(box(h('b',null,row.name),
            small(join(labels[outcome(row)], active(row) && row.fraction != null && Math.floor(row.fraction * 100) + '%', advice(row)))));
          if (tasks.some(active) || hash) timer = setTimeout(refresh, 2000);
        } catch (e) { list.textContent = e.message; }
      };
      await refresh();
    } catch (e) { if (current === generation) body.textContent = e.message; }
  }
  for (const [key, name] of Object.entries(names)) {
    const tab = btn(name, () => show(key));
    tab.dataset.tab = key;
    tabs.append(tab);
  }
  dialog.onclose = () => { generation++; clearTimeout(timer); dialog.remove(); };
  document.body.append(dialog);
  dialog.showModal();
  show('tasks');
}
