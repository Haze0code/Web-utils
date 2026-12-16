// Rules for top-level URL cleanup.
const TRACKERS = [
  'utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content', 'utm_id',
  'utm_source_platform', 'utm_creative_format', 'utm_marketing_tactic',
  'fbclid', 'gclid', 'gclsrc', 'dclid', 'gbraid', 'wbraid', 'msclkid', 'twclid', 'ttclid',
  'igshid', 'li_fat_id', 'mc_cid', 'mc_eid', 'mkt_tok', '_ga', '_gl',
  'aff_id', 'affid', 'affiliate_id', 'affiliateid', 'irclickid', 'irgwc', 'awc', 'cjevent'
];
const AMAZON = [
  'amazon.fr', 'amazon.com', 'amazon.ca', 'amazon.co.uk', 'amazon.de', 'amazon.it',
  'amazon.es', 'amazon.nl', 'amazon.com.be', 'amazon.se', 'amazon.pl', 'amazon.co.jp',
  'amazon.com.au', 'amazon.com.br', 'amazon.com.mx', 'amazon.in'
];

const NAVIGATION = { resourceTypes: ['main_frame'], requestMethods: ['get'] };
const QUERY_FIELD = '^https?://[^?#]*\\?(?:[^#]*&)?';
const END_OF_NAME = '(?:[=&#]|$)';

// Encoded parameter names may hide signatures. Leave the entire URL intact.
const PROTECTED = [
  'sig', 'signature', 'hmac', 'x-amz-signature', 'x-goog-signature', 'hdnea', 'hdnts', '__gda__',
  'token', 'access_token', 'auth', 'auth_key', 'key-pair-id', 'policy', 'expires', 'state'
];
const AMAZON_TAGS = ['tag', 'linkCode', 'linkId', 'ascsubtag'];

const queryRegex = (names) => QUERY_FIELD + '(?:' + names + ')' + END_OF_NAME;

// Chrome limits the compiled size of each regex. Matching any group still removes the full list.
function parameterPatterns(names) {
  const size = 5;
  return Array.from({ length: Math.ceil(names.length / size) }, (_, index) =>
    queryRegex(names.slice(index * size, (index + 1) * size).join('|'))
  );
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

const GENERIC = ['source', 'ref', 'referrer', 'referral', 'campaign', 'medium'];
const YOUTUBE = ['youtube.com', 'youtu.be'];
const matches = (site, domains) => domains.some((host) => site === host || site.endsWith('.' + host));
export const SETTINGS = 'url-cleaner:settings';

export async function cleanupSettings() {
  const values = await chrome.storage.local.get(SETTINGS);
  return { exceptions: [], generic: false, ...values[SETTINGS] };
}

export function cleanupRules({ exceptions = [], generic = false } = {}) {
  const common = generic ? [...TRACKERS, ...GENERIC] : TRACKERS;
  const rules = [
    ...parameterPatterns(PROTECTED).map((pattern, index) => allow(6101 + index, pattern)),
    allow(6110, queryRegex('[^=&#]*%[^=&#]*')),
    ...parameterPatterns(common).map((pattern, index) => redirect(6120 + index, pattern, common)),
    redirect(6130, queryRegex('si'), [...common, 'si'], YOUTUBE),
    redirect(6131, queryRegex(AMAZON_TAGS.join('|')), [...common, ...AMAZON_TAGS], AMAZON)
  ];

  // Exceptions protect only the chosen name on the exact host.
  // Other parameters are still cleaned in the same request.
  let id = 6200;
  for (const site of new Set(exceptions.map((entry) => entry.site))) {
    const names = new Set(exceptions.filter((entry) => entry.site === site).map((entry) => entry.name));
    const scoped = matches(site, YOUTUBE) ? ['si'] : matches(site, AMAZON) ? AMAZON_TAGS : [];
    const params = [...common, ...scoped].filter((key) => !names.has(key.toLowerCase()));
    if (params.length === common.length + scoped.length) continue;
    const host = site.replace(/[.*+?^$(){}|[\]\\]/g, '\\$&');
    const prefix = '^https?://' + host + '(?::[0-9]+)?/';
    rules.push({ ...allow(id++, prefix), priority: 4 });
    for (const pattern of parameterPatterns(params)) {
      rules.push({ ...redirect(id++, pattern.replace('^https?://', prefix), params), priority: 5 });
    }
  }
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
      (!condition.requestDomains || matches(source.hostname, condition.requestDomains)) &&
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
