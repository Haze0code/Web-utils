import { organizeEnabled } from '../../core/downloads.js';
// Native Messaging bridge to the locally installed yt-dlp engine.
const HOST = 'com.web_utils.ytdlp';

const YOUTUBE_HOSTS = new Set(['youtube.com', 'www.youtube.com', 'm.youtube.com', 'youtu.be']);
const YOUTUBE_COOKIE_DOMAINS = new Set(['.youtube.com', 'youtube.com', 'www.youtube.com']);
const YOUTUBE_SIGN_IN = /sign in to confirm|use --cookies-from-browser/i;

const isYouTubeUrl = (url) => {
  try {
    const source = new URL(url);
    return source.protocol === 'https:' && !source.port && !source.username && !source.password && YOUTUBE_HOSTS.has(source.hostname);
  } catch {
    return false;
  }
};

export const inspectWithYtDlp = (job) => downloadWithYtDlp({ ...job, inspect: true });

export const engineInfo = () => chrome.runtime.sendNativeMessage(HOST, { action: 'diagnostic' });

async function sessionAllowed(job) {
  if (job.automatic || job.incognito || chrome.extension?.inIncognitoContext || job.tabId == null) return false;
  try {
    const tab = await chrome.tabs.get(job.tabId);
    return !tab.incognito && isYouTubeUrl(tab.url) && (await chrome.storage.local.get('videos:session'))['videos:session'] === true;
  } catch { return false; }
}

export async function downloadWithYtDlp({ onProgress = () => {}, ...job }) {
  try {
    if (job.useYouTubeSession && !await sessionAllowed(job)) job.useYouTubeSession = false;
    return await runYtDlp({ ...job, onProgress });
  } catch (error) {
    if (job.automatic || job.useYouTubeSession || job.signal?.aborted || !isYouTubeUrl(job.url) ||
        !YOUTUBE_SIGN_IN.test(error.message) || !await sessionAllowed(job)) throw error;
    onProgress({ total: 0, done: 0, bytes: 0, note: 'Retrying with the YouTube session from Chrome…' });
    const result = await runYtDlp({ ...job, onProgress, useYouTubeSession: true });
    return { ...result, usedYouTubeSession: true };
  }
}

async function youtubeSession(tabId) {
  let storeId;
  if (tabId != null) {
    const stores = await chrome.cookies.getAllCookieStores();
    storeId = stores.find((store) => store.tabIds.includes(tabId))?.id;
    if (storeId == null) throw new Error('Reopen the video in Chrome and try again.');
  }

  const cookies = await chrome.cookies.getAll({
    url: 'https://www.youtube.com/',
    ...(storeId == null ? {} : { storeId })
  });
  const session = cookies.filter((cookie) =>
    YOUTUBE_COOKIE_DOMAINS.has(cookie.domain) && !cookie.partitionKey
  );
  if (!session.some((cookie) => /^(?:SAPISID|__Secure-3PAPISID)$/.test(cookie.name))) {
    throw new Error('Sign in to YouTube in this Chrome window and try again.');
  }

  return session.map(({ name, value, domain, hostOnly, path, secure, expirationDate }) =>
    ({ name, value, domain, hostOnly, path, secure, expirationDate })
  );
}

async function runYtDlp({
  url, signal, useYouTubeSession = false, tabId, maxHeight, container, onProgress, onControl, inspect = false, subtitleLanguages = []
}) {
  signal?.throwIfAborted();
  if (useYouTubeSession && !isYouTubeUrl(url)) {
    throw new Error('The Chrome session can only be used with YouTube HTTPS addresses.');
  }

  const type = inspect ? 'inspect' : 'download';
  const suffix = inspect ? '' : subtitleLanguages.length ? '-subtitles' : maxHeight ? '-quality' : '';
  const request = { action: type + (useYouTubeSession ? '-youtube' : '') + suffix, url };
  if (!inspect && await organizeEnabled()) request.organize = true;
  if (onControl) request.controls = true;
  if (container) request.container = container;
  if (maxHeight) request.maxHeight = maxHeight;
  if (subtitleLanguages.length) request.subtitleLanguages = subtitleLanguages;
  if (useYouTubeSession) request.session = await youtubeSession(tabId);

  return new Promise((resolve, reject) => {
    let port;
    let settled = false;
    const finish = (error, value) => {
      if (settled) return;
      settled = true;
      onControl?.(null);
      signal?.removeEventListener('abort', abort);
      try { port?.disconnect(); } catch { /* port already closed */ }
      if (error) reject(error); else resolve(value);
    };
    const abort = () => finish(Object.assign(new Error('Download stopped.'), { name: 'AbortError' }));

    if (signal?.aborted) return abort();
    try {
      port = chrome.runtime.connectNative(HOST);
    } catch (e) {
      return finish(new Error('Install the yt-dlp native host with native-host/install.ps1, then reload the extension.'));
    }
    signal?.addEventListener('abort', abort, { once: true });
    let supportsPause = false;
    const pause = (paused) => port.postMessage({ action: paused ? 'pause' : 'resume' });
    port.onMessage.addListener((message) => {
      if (!message || typeof message !== 'object') return;
      if (message.type === 'controls') {
        supportsPause = true;
        onControl?.(pause);
      } else if (message.type === 'progress') {
        if (supportsPause) onControl?.(message.status === 'finished' ? null : pause);
        onProgress({
          speed: Math.max(0, Number(message.speed) || 0),
          expectedSize: Math.max(0, Number(message.total_bytes) || 0),
          total: 100,
          done: Number.isFinite(message.percent) ? message.percent : 0,
          bytes: Number(message.downloaded_bytes) || 0,
          note: message.status === 'finished'
            ? 'Assembling the file…'
            : [message.percent != null ? `${Math.round(message.percent)} %` : 'Downloading…',
                message.speed ? `${(message.speed / 1024 / 1024).toFixed(1)} MB/s` : '',
                message.eta != null ? `${Math.max(0, Math.round(message.eta))} s left` : ''].filter(Boolean).join(' · ')
        });
      } else if (message.type === 'result') {
        if (message.ok) finish(null, message);
        else if ((inspect || useYouTubeSession || suffix) && ['Unknown action.', 'Action inconnue.'].includes(message.error)) {
          finish(new Error('Update the local engine with native-host/install.ps1 and try again.'));
        } else finish(new Error(message.error || 'yt-dlp could not process this address.'));
      }
    });
    port.onDisconnect.addListener(() => {
      if (settled) return;
      const detail = chrome.runtime.lastError?.message;
      finish(new Error(detail
        ? `Connection to the yt-dlp engine was interrupted: ${detail}`
        : 'The yt-dlp engine disconnected before finishing the request.'));
    });
    try {
      port.postMessage(request);
    } catch (e) {
      finish(new Error(`Could not start yt-dlp: ${e.message}`));
    }
  });
}
