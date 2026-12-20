const TRACKERS = [
  'utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content', 'utm_id',
  'utm_source_platform', 'utm_creative_format', 'utm_marketing_tactic',
  'fbclid', 'gclid', 'gclsrc', 'dclid', 'gbraid', 'wbraid', 'msclkid', 'twclid', 'ttclid',
  'igshid', 'li_fat_id', 'mc_cid', 'mc_eid', 'mkt_tok', '_ga', '_gl',
];
const AFFILIATES = [
  'aff_id', 'affid', 'affiliate_id', 'affiliateid', 'irclickid', 'irgwc', 'awc', 'cjevent'
];
export const AMAZON = [
  'amazon.fr', 'amazon.com', 'amazon.ca', 'amazon.co.uk', 'amazon.de', 'amazon.it',
  'amazon.es', 'amazon.nl', 'amazon.com.be', 'amazon.se', 'amazon.pl', 'amazon.co.jp',
  'amazon.sg', 'amazon.ae', 'amazon.sa', 'amazon.eg', 'amazon.ie', 'amazon.be', 'amazon.com.tr',
  'amazon.com.au', 'amazon.com.br', 'amazon.com.mx', 'amazon.in'
];

export const PROTECTED = [
  'sig', 'signature', 'hmac', 'x-amz-signature', 'x-goog-signature', 'hdnea', 'hdnts', '__gda__',
  'token', 'access_token', 'auth', 'auth_key', 'key-pair-id', 'policy', 'expires', 'state',
  'code', 'id_token', 'refresh_token', 'oauth_token', 'authorization', 'samlresponse', 'samlrequest'
];
export const AMAZON_TAGS = ['tag', 'linkCode', 'linkId', 'ascsubtag'];

const GENERIC = ['source', 'ref', 'referrer', 'referral', 'campaign', 'medium'];
export const YOUTUBE = ['youtube.com', 'youtu.be'];
export const SETTINGS = 'url-cleaner:settings';
export const PROFILES = ['light', 'standard', 'strict', 'custom'];

export function normalizeSettings(saved = {}) {
  // The earlier French build allowed the Standard profile plus generic keys.
  const legacyStrict = saved.profile === 'standard' && saved.generic && 'onCopy' in saved && !('copy' in saved);
  const profile = legacyStrict ? 'strict' : PROFILES.includes(saved.profile) ? saved.profile : saved.generic ? 'strict' : 'standard';
  return {
    enabled: !!saved.enabled, dynamic: saved.dynamic !== false, excluded: saved.excluded || [], pausedPages: saved.pausedPages || [],
    profile, copy: !!(saved.copy ?? saved.onCopy), generic: !!saved.generic,
    custom: saved.custom || [], exceptions: saved.exceptions || []
  };
}

export function customNames(text) {
  const names = [...new Set(text.split(/[\s,;]+/).filter(Boolean))];
  if (names.length > 40) throw new Error('You can add up to 40 parameters.');
  if (names.some((name) => !/^[\w.-]{1,48}$/.test(name) || PROTECTED.includes(name.toLowerCase()))) {
    throw new Error('Use 1–48 letters, digits, dots, underscores or hyphens per name. Authentication and signature fields are protected.');
  }
  return names;
}

export function parameters(settings) {
  const { profile, generic, custom } = normalizeSettings(settings);
  const names = new Set(TRACKERS);
  if (profile !== 'light') for (const name of AFFILIATES) names.add(name);
  if (profile === 'strict' || (profile === 'custom' && generic)) {
    for (const name of GENERIC) names.add(name);
  }
  if (profile === 'custom') for (const name of custom) names.add(name);
  return names;
}

export function historyEntries(links) {
  return links.filter((link) => link.removed.length || link.unwrapped)
    .map((link) => ({ site: new URL(link.url).hostname, removed: link.removed, unwrapped: link.unwrapped }));
}

const TRACK = /^(utm_[\w-]+|mtm_[\w-]+|pk_(campaign|kwd|keyword|source|medium|content)|fbclid|gclid|gclsrc|dclid|gbraid|wbraid|msclkid|twclid|ttclid|yclid|li_fat_id|epik|igshid|igsh|mc_cid|mc_eid|mkt_tok|_hsenc|_hsmi|hsctatracking|vero_id|oly_\w+|_openstat|wt_mc|at_(medium|campaign|custom\d|source\w*)|xtor|ref_src|ref_url|spm|scm|trk|trkinfo|s_kwcid|srsltid|cmpid|ncid|_branch_match_id|_ga|_gl)$/i;
const AFFILIATE = /^(aff|aff_?id|aff_ref|aff_sub\d*|affiliate(?:_?(?:id|code))?|irclickid|irgwc|awc|cjevent|sscid|zanpid)$/i;
const PER_HOST = [
  [/(^|\.)(youtube\.com|youtu\.be)\.?$/, /^(si|feature|pp)$/i],
  [/(^|\.)spotify\.com\.?$/, /^si$/i],

  [/(^|\.)(twitter|x)\.com\.?$/, /^(s|t)$/i],
  [/(^|\.)(tiktok|instagram|facebook)\.com\.?$/, /^(is_from_webapp|sender_device|_r|_t|mibextid|rdid|share_url)$/i],
];
const REDIRECTS = [
  [/^(?:www\.)?google\.(?:com|[a-z]{2}|(?:co|com)\.[a-z]{2})\.?$/, /^\/url$/, ['q', 'url']],
  [/^(?:l|lm)\.(?:facebook|instagram)\.com\.?$/, /^\/(?:l\.php)?$/, ['u']],
  [/(^|\.)youtube\.com\.?$/, /^\/redirect$/, ['q']],
  [/^(?:out\.reddit\.com|(?:[\w-]+\.)?safelinks\.protection\.outlook\.com)\.?$/, /^\//, ['url']],
  [/^www\.linkedin\.com\.?$/, /^\/(?:safety\/go|redir\/redirect)\/?$/, ['url']],
  [/^(?:www\.)?awin1\.com\.?$/, /^\/cread\.php$/, ['ued']],
  [/^click\.linksynergy\.com\.?$/, /^\/deeplink\/?$/, ['murl']],
];

function parseWebLink(input) {
  if (!/^https?:\/\//i.test(input)) return null;
  try {
    const url = new URL(input);
    return url.username || url.password ? null : url;
  } catch {
    return null;
  }
}

function parameterName(part) {
  const name = part.split('=', 1)[0].replace(/\+/g, ' ');
  try { return decodeURIComponent(name); } catch { return name; }
}

/** Clean an HTTP(S) URL while preserving the original encoding of retained fields. */
export function cleanLink(input, options = {}) {
  const settings = normalizeSettings(options);
  const light = settings.profile === 'light';
  const names = parameters(settings);
  const preserve = options.preserve || ((site, field) =>
    settings.exceptions.some((entry) => entry.site === site && entry.name === field.toLowerCase()));
  let link = input;
  let parsed = parseWebLink(link);
  let unwrapped = false;
  const removed = [];
  if (!parsed) return { url: link, removed, unwrapped };

  for (let depth = 0; ; depth++) {
    // Preserve the original wrapper as well when it leads to an excluded host.
    if (settings.excluded.includes(parsed.hostname)) return { url: input, removed: [], unwrapped: false };
    const fragmentKeys = new URLSearchParams(parsed.hash.slice(1)).keys();
    if ([...parsed.searchParams.keys(), ...fragmentKeys].some((name) => PROTECTED.includes(name.toLowerCase()))) {
      return { url: link, removed, unwrapped, signed: true };
    }
    if (light || depth === 3) break;

    const redirect = REDIRECTS.find(([host, path]) => host.test(parsed.hostname) && path.test(parsed.pathname));
    const target = redirect?.[2].map((name) => parsed.searchParams.get(name)).find(Boolean);
    const destination = target && target !== link && parseWebLink(target);
    if (!destination) break;
    link = target;
    parsed = destination;
    unwrapped = true;
  }

  const extra = PER_HOST.find(([host]) => host.test(parsed.hostname))?.[1];
  const hashAt = link.indexOf('#');
  const beforeHash = hashAt < 0 ? link : link.slice(0, hashAt);
  let hash = hashAt < 0 ? '' : link.slice(hashAt);
  const queryAt = beforeHash.indexOf('?');
  let base = queryAt < 0 ? beforeHash : beforeHash.slice(0, queryAt);
  let query = queryAt < 0 ? '' : beforeHash.slice(queryAt);

  const amazon = !light && AMAZON.some((host) => parsed.hostname === host || parsed.hostname.endsWith('.' + host));
  const product = amazon &&
    /^\/(?:[^/]+\/)?(?:dp|gp\/product)\/([A-Z0-9]{10})(?:\/ref=[^/]*)?\/?$/i.exec(parsed.pathname);
  if (query) {
    const keep = query.slice(1).split('&').filter((part) => {
      const field = parameterName(part);
      if (!(names.has(field) || TRACK.test(field) ||
          (!light && (AFFILIATE.test(field) || extra?.test(field))) ||
          (amazon && (AMAZON_TAGS.some((tag) => tag.toLowerCase() === field.toLowerCase()) ||
            /^(ref_?|pd_rd_\w+|pf_rd_\w+|content-id)$/i.test(field))) ||
          (product && /^(qid|sr|crid|sprefix|keywords|dib|dib_tag|psc)$/i.test(field)) ||
          ((options.removeGeneric || settings.profile === 'strict' || (settings.profile === 'custom' && settings.generic)) && GENERIC.includes(field.toLowerCase())))) return true;
      if (preserve(parsed.hostname, field)) return true;
      removed.push(field);
      return false;
    });
    if (removed.length) query = keep.some(Boolean) ? '?' + keep.join('&') : '';
  }

  if (product && parsed.pathname !== '/dp/' + product[1]) base = parsed.origin + '/dp/' + product[1];

  const fragment = hash.slice(1).split('&');
  if (fragment.every((part) => part.includes('=') && TRACK.test(parameterName(part)))) {
    const keep = fragment.filter((part) => {
      const field = parameterName(part);
      if (preserve(parsed.hostname, field)) return true;
      removed.push(field);
      return false;
    });
    hash = keep.length ? '#' + keep.join('&') : '';
  }
  return { url: base + query + hash, removed, unwrapped };
}

export function cleanText(t, options = {}) {
  const links = [];
  const text = t.replace(/https?:\/\/[^\s<>"'«»“”]+/gi, (match) => {
    let url = match.replace(/[.,;:!?]+$/, '');
    for (const [left, right] of [['(', ')'], ['[', ']']]) {
      let excess = url.split(right).length - url.split(left).length;
      while (excess-- > 0 && url.endsWith(right)) url = url.slice(0, -1);
    }
    if (!parseWebLink(url)) return match;
    const index = links.length;
    const result = cleanLink(url, {
      ...options, preserve: options.preserve && ((site, field) => options.preserve(site, field, index))
    });
    links.push({ from: url, ...result });
    return result.url + match.slice(url.length);
  });
  return { text, links };
}

export function shareList(links) {
  const seen = new Set();
  return links.filter(({ url }) => {
    const key = new URL(url).href;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  }).map(({ url }) => url).join('\n');
}
