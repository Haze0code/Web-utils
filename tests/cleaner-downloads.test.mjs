import { setupPrivacy } from '../extension/src/background/privacy.js';
import assert from 'node:assert/strict';
import test from 'node:test';
import { cleanText, shareList } from '../extension/src/modules/toolbox/lib/text.js';
import { cleanupRules, trackedRedirect } from '../extension/src/modules/url-cleaner/automatic.js';
import { cleanLink, customNames } from '../extension/src/modules/url-cleaner/rules.js';
import { setupVideoJobs, transient } from '../extension/src/background/video-jobs.js';

test('Protect OAuth fragments and keep Amazon search terms outside product pages', () => {
  const login = 'https://a.fr/?utm_source=test#id_token=demo&state=xyz';
  assert.equal(cleanLink(login).url, login);
  const search = 'https://www.amazon.fr/s?keywords=casque';
  assert.equal(cleanLink(search + '&tag=example').url, search);
  const item = 'https://www.amazon.fr/casque/dp/B000ABC123/ref=abc?keywords=casque&qid=9&color=red';
  assert.equal(cleanLink(item).url, 'https://www.amazon.fr/dp/B000ABC123?color=red');
});

test('Restore repeated values and original encoding per link', () => {
  const raw = 'https://a.fr/?ref=a%20b&ref=a+b&gclid=y&id=3#page';
  const { text, links } = cleanText(raw + ' ' + raw, {
    removeGeneric: true,
    preserve: (site, field, index) => site === 'a.fr' && field === 'ref' && index === 0
  });
  assert.equal(text, 'https://a.fr/?ref=a%20b&ref=a+b&id=3#page https://a.fr/?id=3#page');
  assert.deepEqual(links[0].removed, ['gclid']);
});

test('Deduplicate after cleanup and preserve punctuation and signed links', () => {
  const signed = 'https://a.fr/x?sig=abc&utm_source=secret';
  const { links } = cleanText('Voir (https://a.fr/wiki_(X)?gclid=2), https://a.fr/wiki_(X). Puis «' + signed + '» et https://user:pass@a.fr/');
  assert.equal(shareList(links), 'https://a.fr/wiki_(X)' + '\n' + signed);
});

test('Apply exceptions to destination hosts and fragments', () => {
  const dest = 'https://a.fr/?ref=page&gclid=x#utm_source=abc&utm_medium=xyz';
  const { links } = cleanText('https://www.google.com/url?q=' + encodeURIComponent(dest), {
    removeGeneric: true,
    preserve: (site, name) => site === 'a.fr' && ['ref', 'utm_medium'].includes(name)
  });
  assert.equal(links[0].url, 'https://a.fr/?ref=page#utm_medium=xyz');
  assert.deepEqual(links[0].removed, ['gclid', 'utm_source']);
});

test('Limit automatic exceptions to the exact host', () => {
  const rules = cleanupRules({ generic: true, exceptions: [{ site: 'a.fr', name: 'ref' }] });
  for (const host of ['a.fr', 'www.a.fr', 'a.fr.example', 'abfr']) {
    const base = 'https://' + host + ':8000/p';
    const target = host === 'a.fr' ? base + '?ref=n' : base;
    const event = trackedRedirect(base + '?gclid=y&ref=n', target, rules);
    assert.deepEqual(event.removed, host === 'a.fr' ? ['gclid'] : ['gclid', 'ref']);
  }
  assert.equal(trackedRedirect('https://a.fr/?gclid=a&sig=b', 'https://a.fr/?sig=b', rules), null);
  assert.equal(trackedRedirect('https://a.fr/?gclid=a&ref=b', 'https://a.fr/', rules), null);
});

test('Save confirmed filenames without persisting source URLs', async (t) => {
  const storage = {};
  const root = 'chrome-extension://demo/';
  let listen, complete, changed;
  const previous = globalThis.chrome;
  t.after(() => { globalThis.chrome = previous; });
  globalThis.chrome = {
    storage: { local: { get: async () => storage, set: async (data) => Object.assign(storage, data) } },
    runtime: {
      id: 'demo', getURL: () => root, onMessage: { addListener: (fn) => { listen = fn; } },
      sendMessage: async () => changed?.(),
      connectNative: () => ({
        onMessage: { addListener: (fn) => { complete = fn; } },
        onDisconnect: { addListener() {} }, postMessage() {}, disconnect() {}
      })
    }
  };
  const send = (type, options) => new Promise((resolve) => listen({ type: 'videos:' + type, options },
    { id: 'demo', url: root + 'src/panel/index.html' }, resolve));
  setupVideoJobs();
  const item = { title: 'Test', engine: 'yt-dlp', maxHeight: 1080, url: 'https://example.org/?token=secret' };
  await send('start', { item });
  assert.equal((await send('list')).jobs[0].state, 'run');
  await new Promise((resolve) => {
    changed = resolve;
    complete({ type: 'result', ok: true, filename: 'test.mp4', size: 1357, heights: [480],
      subtitleFiles: ['test.fr.vtt'], subtitleCount: 1 });
  });
  assert.ok(!JSON.stringify(storage).includes('secret'));
  setupVideoJobs();
  const [entry] = (await send('list')).jobs;
  assert.equal(entry.size, 1357);
  assert.deepEqual(entry.heights, [480]);
  assert.deepEqual(entry.subtitleFiles, ['test.fr.vtt']);
  await send('clear');
  assert.deepEqual(storage['videos:history'], []);
});

test('Use profiles, exact names and exceptions for copies and page visits', () => {
  const url = 'https://shop.example/p?gclid=1&aff_id=2&ref=nav&ref_code=a&ad.id=x&adXid=y';
  const custom = customNames('ref_code, ad.id ; ref_code');
  assert.deepEqual(custom, ['ref_code', 'ad.id']);
  assert.throws(() => customNames('partner, sig'));
  assert.throws(() => customNames('ref.*'));
  for (const [profile, expected] of [
    ['light', 'aff_id=2&ref=nav&ref_code=a&ad.id=x&adXid=y'],
    ['standard', 'ref=nav&ref_code=a&ad.id=x&adXid=y'],
    ['strict', 'ref_code=a&ad.id=x&adXid=y'],
    ['custom', 'ref=nav&adXid=y']
  ]) {
    const settings = { profile, custom };
    const result = cleanLink(url, settings);
    assert.equal(result.url, 'https://shop.example/p?' + expected);
    assert.deepEqual(trackedRedirect(url, result.url, cleanupRules(settings)).removed, result.removed);
    assert.equal(cleanLink(url + '&state=xyz', settings).url, url + '&state=xyz');
  }
  const settings = { profile: 'custom', custom, exceptions: [{ site: 'shop.example', name: 'ad.id' }] };
  const result = cleanLink(url, settings);
  assert.deepEqual(result.removed, ['gclid', 'aff_id', 'ref_code']);
  assert.deepEqual(trackedRedirect(url, result.url, cleanupRules(settings)).removed, result.removed);
});

test('Retry transient failures and respect cancellations and access errors', () => {
  assert.ok(transient({ message: 'NETWORK_DISCONNECTED' }));
  assert.ok(transient({ status: 503 }));
  assert.equal(transient({ status: 403 }), false);
  assert.equal(transient({ code: 'USER_CANCELED' }), false);
  assert.equal(transient(new Error('Sign in to confirm')), false);
});

test('Pause and requeue native downloads, retry failures and exclude private transfers', async (t) => {
  const root = 'chrome-extension://jobs/';
  const storage = { 'videos:queue-settings': { parallel: 3, notify: true, retries: 0 } }, ports = [], notifications = [];
  let listener;
  const previous = globalThis.chrome;
  globalThis.chrome = {
    storage: { local: { get: async () => storage, set: async (data) => Object.assign(storage, data) } },
    notifications: { create: async (id) => notifications.push(id.message) },
    runtime: {
      id: 'jobs', getURL: (path) => root + path,
      onMessage: { addListener: (fn) => { listener = fn; } },
      sendMessage: async () => {},
      connectNative() {
        const port = {
          actions: [], postMessage: (msg) => port.actions.push(msg.action),
          onMessage: { addListener: (fn) => { port.receive = fn; } },
          onDisconnect: { addListener() {} }, disconnect() {}
        };
        ports.push(port);
        return port;
      }
    }
  };
  setupVideoJobs();
  const send = (type, fields = {}) => new Promise((resolve) =>
    listener({ type: 'videos:' + type, ...fields }, { id: 'jobs', url: root + 'src/panel/index.html' }, resolve));
  const tick = () => new Promise((resolve) => setImmediate(resolve));
  t.after(async () => {
    for (const incognito of [false, true]) {
      for (const { id } of (await send('list', { incognito })).jobs) await send('stop', { id, incognito });
    }
    await tick();
    globalThis.chrome = previous;
  });
  const start = (title, incognito = false) => send('start', { incognito,
    options: { item: { title, engine: 'yt-dlp', url: 'https://example.org/' + title } } });
  const state = async ({ id }) => (await send('list')).jobs.find((j) => j.id === id).state;
  assert.deepEqual((await send('list')).settings, { simultaneous: 3, retries: 0, notifications: true });
  assert.deepEqual(storage['videos:settings'], { simultaneous: 3, retries: 0, notifications: true });
  await send('configure', { settings: { simultaneous: 1, retries: 1, notifications: true } });
  const a = await start('a'), b = await start('b'), c = await start('c');
  assert.equal(ports.length, 1);
  assert.equal(await state(b), 'queued');
  await send('stop', c);
  assert.equal(await state(c), 'stopped');
  ports[0].receive({ type: 'controls' });
  await send('pause', a);
  assert.equal(await state(a), 'paused');
  assert.equal(await state(b), 'run');
  await send('resume', a);
  assert.equal(await state(a), 'queued');
  ports[1].receive({ type: 'result', ok: false, error: 'Connection reset' });
  await tick();
  assert.equal(await state(b), 'retrying');
  assert.deepEqual(ports[0].actions, ['download', 'pause', 'resume']);
  ports[0].receive({ type: 'result', ok: true, filename: 'a.mp4', size: 900 });
  await tick();
  assert.equal(await state(a), 'done');
  await new Promise((resolve) => setTimeout(resolve, 1100));
  assert.equal(await state(b), 'run');
  assert.equal(ports.length, 3);
  ports[2].receive({ type: 'result', ok: false, error: 'Connection reset' });
  await tick();
  assert.equal(await state(b), 'error');
  await send('retry', b);
  assert.equal(await state(b), 'run');
  await send('stop', b);
  await tick();
  await start('private', true);
  ports.at(-1).receive({ type: 'result', ok: true, filename: 'private.mp4', size: 123 });
  await tick();
  assert.equal((await send('list')).jobs.length, 3);
  assert.deepEqual(notifications, ['a.mp4', 'b']);
  assert.deepEqual(storage['videos:history'].map((j) => j.filename), ['a.mp4']);
});

test('Exclude one hostname without disabling its neighbours or subdomains', () => {
  const rules = cleanupRules({ profile: 'strict', excluded: ['a.fr'] });
  for (const host of ['a.fr', 'www.a.fr', 'a.fr.example', 'abfr']) {
    const target = 'https://' + host + ':8000/path?id=1';
    const result = trackedRedirect(target + '&source=chatgpt', target, rules);
    assert.deepEqual(result?.removed, host === 'a.fr' ? undefined : ['source']);
  }
});

test('Local consent history respects exceptions, paused and private tabs and deletion', async () => {
  const storage = {}, listeners = [];
  const local = {
    get: async () => storage,
    set: async (data) => Object.assign(storage, data),
    remove: async (key) => { delete storage[key]; }
  };
  const page = { url: 'https://a.fr/?private=1', tab: { id: 5, url: 'https://a.fr/?private=1' }, id: 'id' };
  const panel = { url: 'chrome-extension://id/panel', id: 'id' };
  const api = {
    storage: { local },
    runtime: { id: 'id', getURL: () => 'chrome-extension://id/', onMessage: { addListener: (fn) => listeners.push(fn) } },
    tabs: { onRemoved: { addListener() {} } }
  };
  setupPrivacy(api);
  const send = (sender, type, fields) => new Promise((resolve) =>
    listeners[0]({ type: 'consent:' + type, ...fields }, sender, resolve));
  const decide = () => send(page, 'decision', { action: 'reject', text: 'private' });
  await send(page, 'configure', { enabled: false });
  await decide();
  const log = 'consent:history';
  assert.equal(storage[log][0].site, 'a.fr');
  assert.deepEqual(Object.keys(storage[log][0]).sort(), ['action', 'at', 'site']);
  await send(panel, 'configure', { pause: true });
  await decide();
  await send(panel, 'configure', { pause: false, site: 'a.fr', exclude: true });
  await decide();
  await send(panel, 'configure', { site: 'a.fr', exclude: false, history: false });
  await decide();
  await send(panel, 'configure', { history: true });
  page.tab.incognito = true;
  await decide();
  assert.equal(storage[log].length, 1);
  await send(panel, 'clear');
  assert.ok(!(log in storage));
});
