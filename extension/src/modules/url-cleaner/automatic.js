// Chrome's top-level navigation rules share the cleaner's parameter lists.
import { AMAZON, AMAZON_TAGS, PROTECTED, SETTINGS, YOUTUBE, normalizeSettings, parameters } from './rules.js';

const NAVIGATION = { resourceTypes: ['main_frame'], requestMethods: ['get'] };
const QUERY_FIELD = '^https?://[^?#]*\\?(?:[^#]*&)?';
const END_OF_NAME = '(?:[=&#]|$)';

const queryRegex = (names) => QUERY_FIELD + '(?:' + names + ')' + END_OF_NAME;

// Chrome limits the compiled size of each regex. Matching any group still removes the full list.
function parameterPatterns(names) {
  const groups = [];
  let group = '';
  for (const name of names) {
    const escaped = name.replaceAll('.', '\\.');
    if (group && (group.length + escaped.length > 65 || group.split('|').length >= 5)) {
      groups.push(queryRegex(group));
      group = '';
    }
    group += (group ? '|' : '') + escaped;
  }
  if (group) groups.push(queryRegex(group));
  return groups;
}

function allow(id, regexFilter) {
  return {
    id,
    priority: 6,
    action: { type: 'allow' },
    condition: { ...NAVIGATION, regexFilter }
  };
}

function redirect(id, regexFilter, params, domains) {
  return {
    id,
    priority: domains ? 2 : 1,
    action: { type: 'redirect', redirect: { transform: { queryTransform: { removeParams: params } } } },
    condition: {
      ...NAVIGATION,
      ...(domains ? { requestDomains: domains } : {}),
      regexFilter,
      isUrlFilterCaseSensitive: true
    }
  };
}

const matches = (site, domains) => domains.some((host) => site === host || site.endsWith('.' + host));
export { SETTINGS };

export async function cleanupSettings() {
  const values = await chrome.storage.local.get(SETTINGS);
  return normalizeSettings(values[SETTINGS]);
}

export function cleanupRules(settings = {}) {
  const { profile, exceptions } = normalizeSettings(settings);
  const common = [...parameters(settings)];
  const rules = [
    ...parameterPatterns(PROTECTED).map((pattern, index) => allow(6101 + index, pattern)),
    allow(6110, queryRegex('[^=&#]*%[^=&#]*')),
    ...parameterPatterns(common).map((pattern, index) => redirect(6120 + index, pattern, common)),
  ];
  if (profile !== 'light') {
    rules.push(redirect(6180, queryRegex('si'), [...common, 'si'], YOUTUBE),
      redirect(6181, queryRegex(AMAZON_TAGS.join('|')), [...common, ...AMAZON_TAGS], AMAZON));
  }

  // Exceptions protect only the chosen name on the exact host.
  // Other parameters are still cleaned in the same request.
  let id = 6200;
  for (const site of new Set(exceptions.map((entry) => entry.site))) {
    const names = new Set(exceptions.filter((entry) => entry.site === site).map((entry) => entry.name));
    const scoped = profile === 'light' ? [] : matches(site, YOUTUBE) ? ['si'] : matches(site, AMAZON) ? AMAZON_TAGS : [];
    const params = [...common, ...scoped].filter((key) => !names.has(key.toLowerCase()));
    if (params.length === common.length + scoped.length) continue;
    const host = site.replace(/[.*+?^$(){}|[\]\\]/g, '\\$&');
    const prefix = '^https?://' + host + '(?::[0-9]+)?/';
    rules.push({ ...allow(id++, prefix), priority: 4 });
    for (const pattern of parameterPatterns(params)) {
      rules.push({ ...redirect(id++, pattern.replace('^https?://', prefix), params), priority: 5 });
    }
  }
  for (const site of settings.excluded || []) {
    const host = site.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    rules.push({ ...allow(id++, '^https?://' + host + '(?::[0-9]+)?/'), priority: 7 });
  }
  // Preserve outgoing clicks too. Chrome matches initiatorDomains including subdomains.
  const paused = [...new Set([...(settings.pausedPages || []), ...(settings.excluded || [])])];
  if (paused.length) rules.push({ id: id++, priority: 8, action: { type: 'allow' },
    condition: { ...NAVIGATION, initiatorDomains: paused } });
  if (id > 8000) throw new Error('Too many site-specific rules.');
  return rules;
}

export function trackedRedirect(from, to, rules = cleanupRules()) {
  try {
    const source = new URL(from);
    const target = new URL(to);
    if (source.origin !== target.origin || source.pathname !== target.pathname ||
        source.username !== target.username || source.password !== target.password ||
        source.hash !== target.hash) return null;

    const rule = [...rules].sort((a, b) => b.priority - a.priority).find(({ condition }) =>
      !condition.initiatorDomains && (!condition.requestDomains || matches(source.hostname, condition.requestDomains)) &&
      new RegExp(condition.regexFilter, condition.isUrlFilterCaseSensitive ? '' : 'i').test(source.href)
    );
    if (rule?.action.type !== 'redirect') return null;

    const keys = new Set(rule.action.redirect.transform.queryTransform.removeParams);
    const original = [...source.searchParams];
    const expected = original.filter(([name]) => !keys.has(name));
    const actual = [...target.searchParams];
    if (expected.length !== actual.length || expected.some(([name, value], i) =>
      name !== actual[i][0] || value !== actual[i][1]
    )) return null;

    const removed = [...new Set(original.map(([name]) => name).filter((name) => keys.has(name)))];
    return removed.length ? { site: source.hostname, removed } : null;
  } catch {
    return null;
  }
}

export async function activeCleanupRules() {
  return (await chrome.declarativeNetRequest.getDynamicRules()).filter(({ id }) => id >= 6101 && id < 8000);
}

export async function automaticCleanupEnabled() {
  return (await activeCleanupRules()).some(({ id }) => id === 6120);
}

export async function setAutomaticCleanup(enabled, settings = null) {
  const current = await activeCleanupRules();
  await chrome.declarativeNetRequest.updateDynamicRules({
    removeRuleIds: current.map(({ id }) => id),
    addRules: enabled ? cleanupRules(settings || await cleanupSettings()) : []
  });
}
