// Parses the HTML of a third-party page in the panel. Nothing is run, but Chrome reports a violation of the
// extension's CSP for each event attribute (onclick="…") it meets: they are removed before parsing.
const TAG = /<[a-z][^>]*>/gi;
const HANDLER = /\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi;

export const stripHandlers = (html) => String(html || '').replace(TAG, (tag) => (/\son[a-z]+\s*=/i.test(tag) ? tag.replace(HANDLER, '') : tag));
export const parseHtml = (html) => new DOMParser().parseFromString(stripHandlers(html), 'text/html');
