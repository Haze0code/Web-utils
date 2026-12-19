import assert from 'node:assert/strict';
import test from 'node:test';
import { category, organizedName, saveFile } from '../extension/src/core/downloads.js';
import { checksum, MAX_HASH, fileRow, mergeRows, filterRows, snapshot } from '../extension/src/modules/downloads/model.js';

const sample = { id: 21, byExtensionId: 'demo', filename: 'C:\\Downloads\\example.mp4', fileSize: 1024,
  state: 'complete', startTime: '2026-01-01T12:00:00Z', url: 'https://example.org/movie?secret=1' };

test('Group by file type and keep existing subfolders under the managed directory', () => {
  assert.equal(organizedName('Web-utils/example.org/poster.PNG'), 'Web-utils/Images/example.org/poster.PNG');
  assert.equal(organizedName('episode.srt', 'video'), 'Web-utils/Videos/episode.srt');
  assert.equal(organizedName('export.csv'), 'Web-utils/Documents/export.csv');
  assert.equal(category('demo.zip'), 'archive');
  assert.equal(category('demo.ogg'), 'audio');
  assert.equal(category('demo.webm'), 'video');
  assert.equal(category('demo.vtt'), 'subtitle');
  for (const unsafe of ['../test', 'web-utils/../test', 'C:\\temp\\test', '/etc/test']) {
    assert.throws(() => organizedName(unsafe));
  }
});

test('Folder sorting is opt-in and does not change the source URL', async (t) => {
  const previous = globalThis.chrome;
  t.after(() => { globalThis.chrome = previous; });
  let organize = false;
  globalThis.chrome = {
    storage: { local: { get: async (key) => ({ [key]: organize }) } },
    downloads: { download: async (file) => file }
  };
  const file = { filename: 'report.pdf', url: 'blob:demo' };
  assert.equal((await saveFile(file)).filename, file.filename);
  organize = true;
  assert.deepEqual(await saveFile(file), { ...file, filename: 'Web-utils/Documents/report.pdf', conflictAction: 'uniquify' });
});

test('Never mix profiles or expose other extensions, URL parameters or disk paths', () => {
  assert.equal(fileRow(sample, 'other', false), null);
  assert.equal(fileRow({ ...sample, incognito: true }, 'demo', false), null);
  assert.equal(fileRow(sample, 'demo', true), null);
  const row = fileRow(sample, 'demo', false);
  assert.equal(row.name, 'example.mp4');
  assert.equal(row.site, 'example.org');
  assert.ok(!JSON.stringify(row).includes('secret'));
  assert.ok(!JSON.stringify(row).includes('Downloads'));
  assert.equal(fileRow({ ...sample, url: 'blob:chrome-extension://demo/1' }, 'demo', false).site, '');
});

test('Merge direct downloads by Chrome ID and keep native files and separate subtitles', () => {
  const files = [sample, { ...sample, id: 22, filename: 'example.fr.srt' }].map((f) => fileRow(f, 'demo', false));
  const jobs = [{ id: 'a', state: 'done', downloadId: 21, heights: [720], subtitleFiles: ['example.fr.srt'] },
    { id: 'b', native: true, filename: 'native.mkv', state: 'done', size: 400 }];
  const rows = mergeRows(files, jobs);
  assert.equal(rows.length, 3);
  assert.equal(snapshot(rows).bytes, 2448);
  assert.equal(filterRows(rows, { format: 'mp4', site: 'example.org', since: Date.parse('2026-01-01'), min: 1000 })[0].jobId, 'a');
  assert.equal(filterRows(rows, { query: 'example FR', kind: 'subtitle' }).length, 1);
  assert.equal(filterRows(rows, { kind: 'video', min: 2048 }).length, 0);
});

test('Duplicate candidates require matching size and name, including Chrome numbering', () => {
  const files = [sample, { ...sample, id: 22, filename: 'example (1).mp4' },
    { ...sample, id: 23, filename: 'example (2).mp4', fileSize: 16 },
    { ...sample, id: 24, exists: false }].map((f) => fileRow(f, 'demo', false));
  const rows = mergeRows(files, []);
  assert.equal(filterRows(rows, { state: 'duplicate' }).length, 2);
});

test('Combined throughput and ETA skip incomplete totals and paused transfers', () => {
  const rows = [{ state: 'run', key: 'a', received: 10, size: 100 }, { state: 'run', key: 'b', received: 20, size: 200 }];
  const first = snapshot(rows, new Map(), 1000);
  rows[0].received = 20;
  rows[1].received = 40;
  const second = snapshot(rows, first.samples, 2000);
  assert.equal(second.rate, 30);
  assert.equal(second.seconds, 8);
  assert.equal(second.total, 300);
  rows[0].state = 'paused';
  assert.equal(snapshot(rows, first.samples, 2000).seconds, null);
  rows[0].state = 'run';
  rows[1].size = 0;
  assert.equal(snapshot(rows, first.samples, 2000).unknown, 1);
  assert.equal(snapshot(rows, first.samples, 2000).seconds, null);
});

test('Local verification uses SHA-256 and rejects large files before reading', async () => {
  assert.equal(await checksum(new Blob(['abc'])), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  await assert.rejects(() => checksum({ size: MAX_HASH + 1 }), RangeError);
});
