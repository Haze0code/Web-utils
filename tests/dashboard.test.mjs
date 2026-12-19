import assert from 'node:assert/strict';
import test from 'node:test';
import { GROUPS, searchModules } from '../extension/src/panel/groups.js';
import { modules } from '../extension/src/core/registry.js';
import { panelLanguage, resolveLanguage } from '../extension/src/core/language.js';
import { move, normalizeLayout, quickLaunch, shortcutTarget, validTools } from '../extension/src/panel/dashboard.js';
import { normalizeSettings, cleanLink } from '../extension/src/modules/url-cleaner/rules.js';
import { buildBackup, parseBackup } from '../extension/src/modules/settings/lib/backup.js';

test('Group order survives new sections, deleted tools and duplicate preferences', () => {
  assert.deepEqual(GROUPS.flatMap(g => g.ids).sort(), modules.map(m => m.id).sort());
  const raw = { hidden: ['old', 'videos', 'videos'], collapsed: ['page', 'gone'], order: ['tools', 'tools', 'removed'] };
  const view = normalizeLayout(raw);
  assert.deepEqual(view.hidden, ['videos']);
  assert.deepEqual(view.collapsed, ['page']);
  assert.equal(view.order[0], 'tools');
  assert.equal(view.order.length, GROUPS.length);
  assert.deepEqual(validTools(null), []);
  assert.deepEqual(normalizeLayout(null), normalizeLayout({ hidden: true, order: 4 }));
  view.hidden.pop();
  assert.equal(raw.hidden.length, 3);
});

test('Reordering favorites respects boundaries and never mutates hidden tools', () => {
  const favs = ['videos', 'links', 'settings'];
  move(favs, 'videos', -1);
  move(favs, 'unknown', 1);
  move(favs, 'links', 1);
  const view = normalizeLayout({ hidden: ['videos'] });
  assert.deepEqual(quickLaunch(favs, view), ['settings', 'links']);
  assert.deepEqual(favs, ['videos', 'settings', 'links']);
  assert.deepEqual(quickLaunch(favs, { ...view, shortcuts: false }), []);
  assert.equal(quickLaunch(modules.map(m => m.id), view).length, 9);
});

test('Physical number keys work on AZERTY and ignore text input, dialogs and conflicting shortcuts', () => {
  const event = { altKey: true, code: 'Digit1', key: '&' };
  const run = (extra) => shortcutTarget({ ...event, ...extra }, ['videos', 'links']);
  assert.equal(run(), 'videos');
  assert.equal(run({ code: 'Numpad2' }), 'links');
  for (const extra of [{ code: 'Digit3' }, { code: 'Digit0' }, { altKey: false }, { repeat: true },
    { ctrlKey: true }, { shiftKey: true }, { isComposing: true }, { metaKey: true }, { defaultPrevented: true },
    { target: { isContentEditable: true } }, { target: { closest: () => true } }]) assert.equal(run(extra), undefined);
});

test('Browser language, local French installations and explicit overrides', async () => {
  assert.equal(resolveLanguage(null, 'fr-CA'), 'fr');
  assert.equal(resolveLanguage('auto', 'it'), 'en');
  assert.equal(resolveLanguage('en', 'fr'), 'en');
  const local = (choice) => panelLanguage({ runtime: { getManifest: () => ({ name: 'Web-utils-ytdlp' }) },
    i18n: { getUILanguage: () => 'en' }, storage: { local: { get: async () => ({ 'panel:language': choice }) } } });
  assert.equal(await local(), 'fr');
  assert.equal(await local('auto'), 'en');
  assert.equal(await local('en'), 'en');
});

test('Tool search accepts French keywords even in English', () => {
  assert.equal(searchModules(modules, 'nettoyage affiliation')[0].id, 'url-cleaner');
  assert.ok(searchModules(modules, 'télécharger').some(m => m.id === 'videos'));
});

test('Layout and preferred language are part of panel backups, pending requests are not', () => {
  const state = { 'panel:favs': ['videos'], 'panel:layout': normalizeLayout({ compact: true }), 'panel:language': 'fr' };
  const backup = buildBackup({ ...state, 'panel:open': { id: 'links' } }, ['panel']);
  assert.deepEqual(parseBackup(JSON.stringify(backup)).data, state);
});

test('French cleaner preferences preserve generic fields policy, exceptions and copy choice', () => {
  const previous = { profile: 'standard', generic: true, onCopy: true, exceptions: [{ site: 'example.net', name: 'ref' }] };
  const saved = normalizeSettings(previous);
  assert.equal(saved.profile, 'strict');
  assert.equal(saved.copy, true);
  assert.equal(cleanLink('https://example.net/?source=chatgpt&ref=a', saved).url, 'https://example.net/?ref=a');
  assert.equal(normalizeSettings({ ...saved, profile: 'standard' }).profile, 'standard');
  assert.equal(normalizeSettings({ ...previous, profile: 'light' }).profile, 'light');
});
