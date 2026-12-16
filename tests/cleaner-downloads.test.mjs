import assert from 'node:assert/strict';
import test from 'node:test';
import { cleanText, shareList } from '../extension/src/modules/toolbox/lib/text.js';
import { cleanupRules, trackedRedirect } from '../extension/src/modules/url-cleaner/automatic.js';
import { setupVideoJobs } from '../extension/src/background/video-jobs.js';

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
