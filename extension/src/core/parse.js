// Analyse du HTML d'une page tierce dans le panneau. Rien n'est exécuté, mais Chrome signale une violation de la CSP
// de l'extension pour chaque attribut d'événement (onclick="…") rencontré : on les retire avant l'analyse.
const TAG = /<[a-z][^>]*>/gi;
const HANDLER = /\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi;

export const stripHandlers = (html) => String(html || '').replace(TAG, (tag) => (/\son[a-z]+\s*=/i.test(tag) ? tag.replace(HANDLER, '') : tag));
export const parseHtml = (html) => new DOMParser().parseFromString(stripHandlers(html), 'text/html');
