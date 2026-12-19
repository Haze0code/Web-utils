import assert from 'node:assert/strict';
import test from 'node:test';
import { preselect, preferredSubtitles, bestTrack } from '../extension/src/modules/videos/preferences.js';
import { PENDING, recoveryStore } from '../extension/src/modules/videos/recovery.js';
import { transferKey } from '../extension/src/modules/videos/transfer-key.js';
import { videoResponse } from '../extension/src/modules/videos/network-sources.js';
import { setupVideoJobs } from '../extension/src/background/video-jobs.js';

test('Choose a resolution near the limit and prefer exact audio and subtitle languages', () => {
  const values = { height: 900, language: 'fr', subtitles: 'fr, en, FR' };
  const tracks = [{ lang: 'fr-CA', id: 1 }, { lang: 'en-US', id: 2 }, { lang: 'fr', id: 3 }];
  const item = { qualities: [{ height: 1080 }, { height: 480 }, { height: 720 }], langs: tracks };
  assert.deepEqual(preselect(item, values), { q: 2, lang: 3 });
  assert.equal(preselect(item, { height: 240 }).q, 1);
  assert.equal(preselect(item, { height: 0 }).q, 0);
  assert.equal(bestTrack(tracks, 'EN').id, 2);
  assert.deepEqual([...preferredSubtitles(tracks, values, 'id')], [3, 2]);
  assert.deepEqual([...preferredSubtitles([], values, 'id')], []);
});

test('Do not mistake a partial response for the total size or expose segments as videos', () => {
  const request = { documentId: 'page', type: 'media', method: 'GET', statusCode: 206, url: 'https://a.fr/file',
    responseHeaders: [{ name: 'Content-Type', value: 'video/mp4' }, { name: 'Content-Length', value: '200' }] };
  assert.equal(videoResponse(request).item.observedSize, 0);
  request.responseHeaders.push({ name: 'Content-Range', value: 'bytes 0-199/300000' });
  assert.equal(videoResponse(request).item.observedSize, 300000);
  assert.equal(videoResponse({ ...request, type: 'xmlhttprequest' }), undefined);
  assert.equal(videoResponse({ ...request, statusCode: 403 }), undefined);
  request.responseHeaders[0].value = 'video/mp2t';
  assert.equal(videoResponse(request), undefined);
});

test('Match identical exports and distinguish subtitles, resolution and container options', async () => {
  const item = { url: 'https://a.fr/v?token=hidden', container: 'mp4', maxHeight: 720, subtitleLanguages: ['fr','en'] };
  const key = await transferKey({ item });
  assert.equal(key, await transferKey({ item: { ...item, subtitleLanguages: ['en','fr'] } }));
  for (const change of [{ maxHeight: 480 }, { container: 'mkv' }, { subtitleLanguages: [] }]) {
    assert.notEqual(await transferKey({ item: { ...item, ...change } }), key);
  }
  assert.ok(!key.includes('hidden'));
});

test('Recovery stores Chrome IDs only and excludes private and unrelated files, never auto-starts cancellations', async () => {
  const data = {};
  const files = [null, { byExtensionId: 'local' }, { byExtensionId: 'other' },
    { byExtensionId: 'local', incognito: true }, { byExtensionId: 'local', state: 'interrupted', error: 'USER_CANCELED' }];
  const api = { runtime: { id: 'local' },
    storage: { local: { set: async (o) => Object.assign(data, o) } },
    downloads: { search: async ({ id }) => [{ ...files[id], url: 'https://a.fr/v?secret' }] } };
  const store = recoveryStore(api);
  const item = { kind: 'file', url: 'https://a.fr/x?secret', direct: true };
  await store.track({ id: 1, downloadId: 1 }, { item, subtitles: [{ url: 'secret' }] });
  await store.track({ id: 2, downloadId: 2, private: true }, { item });
  assert.equal(data[PENDING].length, 1);
  const restart = recoveryStore(api);
  const items = await restart.restore([1, 2, 3, 4].map((downloadId) => ({ downloadId })), []);
  assert.equal(items.length, 2);
  assert.equal(items[1].job.state, 'stopped');
  assert.equal(items[1].options.recovered, undefined);
  assert.equal(data[PENDING].length, 2);
  await restart.forget(items[1].job);
  assert.equal(data[PENDING].length, 1);
  assert.equal(items[0].job.downloadId, 1);
  assert.ok(!JSON.stringify(data).includes('secret'));
});

test('Reconnect a paused transfer on startup without opening its URL a second time', async (t) => {
  const old = globalThis.chrome;
  t.after(() => { globalThis.chrome = old; });
  let listener, resumes = 0;
  const root = 'chrome-extension://demo/';
  const storage = { [PENDING]: [{ downloadId: 23, height: 720 }] };
  const file = { id: 23, byExtensionId: 'demo', state: 'in_progress', paused: true, filename: 'movie.mp4',
    url: 'https://a.fr/video?secret', fileSize: 345 };
  const event = { addListener() {}, removeListener() {} };
  globalThis.chrome = {
    runtime: { id: 'demo', getURL: () => root, sendMessage: async () => {}, onMessage: { addListener(fn) { listener = fn; } } },
    storage: { local: { get: async () => storage, set: async (data) => Object.assign(storage, data) } },
    downloads: { onChanged: event, onErased: event, search: async () => [file],
      resume: async (id) => { assert.equal(id, 23); resumes++; file.paused = false; file.state = 'complete'; } }
  };
  setupVideoJobs();
  const send = (type, id) => new Promise((resolve) => listener({ type: 'videos:' + type, id },
    { id: 'demo', url: root + 'src/panel/index.html' }, resolve));
  const [job] = (await send('list')).jobs;
  assert.equal(job.state, 'paused');
  assert.equal(resumes, 0);
  await send('resume', job.id);
  await new Promise((r) => setImmediate(r));
  const [done] = (await send('list')).jobs;
  assert.equal(done.state, 'done', done.error);
  assert.equal(resumes, 1);
  assert.equal(done.size, 345);
  assert.deepEqual(done.heights, [720]);
  assert.deepEqual(storage[PENDING], []);
  assert.ok(!JSON.stringify(storage).includes('secret'));
});
