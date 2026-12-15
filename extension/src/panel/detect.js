// Reconnaît ce qu'on dépose ou colle sur l'accueil et propose les outils adaptés, le plus probable en premier.
// Renvoie { kind, actions: [{ label, module, payload }] }. payload est transmis tel quel à l'outil (core/handoff.js).
const box = (label, tool, text) => ({ label, module: 'toolbox', payload: { tool, text } });

const isJson = (t) => { if (!/^[[{]/.test(t)) return false; try { JSON.parse(t); return true; } catch { return false; } };
const CRON = /^(@(yearly|annually|monthly|weekly|daily|midnight|hourly)|(\S+\s+){4}\S+)$/i;
const cronish = (t) => t.startsWith('@') || t.split(/\s+/).every((p) => /^(\*|[\d*/,\-]+|[a-z]{3}([,-][a-z]{3})*|\?|L)(\/\d+)?$/i.test(p));
const IPV4 = /^(?:\d{1,3}\.){3}\d{1,3}(?:\/\d{1,2})?$/;
const IMAGE_URL = /\.(png|jpe?g|gif|webp|avif|svg|bmp|ico)(?=$|[?#])/i;
const TRACKERS = /[?&](utm_\w+|fbclid|gclid|gbraid|wbraid|msclkid|mc_eid|igshid|igsh|si)=/i;

/** Le texte ressemble-t-il à un tableau (même nombre de séparateurs sur plusieurs lignes) ? */
export function looksCsv(t) {
  const lines = t.split(/\r?\n/).filter((l) => l.trim()).slice(0, 10);
  if (lines.length < 2) return false;
  return [';', '\t', ','].some((s) => { const n = lines[0].split(s).length; return n > 1 && lines.every((l) => l.split(s).length === n); });
}
const looksYaml = (t) => { const l = t.split(/\r?\n/).filter((x) => x.trim() && !/^\s*#/.test(x)); return l.length > 1 && l.filter((x) => /^\s*(- )?["']?[\w.\- ]+["']?:(\s|$)|^\s*- \S/.test(x)).length / l.length > 0.7; };

export function detectText(raw) {
  const t = String(raw || '').trim();
  if (!t) return null;
  const one = !/\n/.test(t);
  const r = (kind, ...actions) => ({ kind, actions });
  if (/^curl(\.exe)?\s/i.test(t)) return r('Commande cURL', { label: 'Ouvrir dans Requêtes', module: 'requests', payload: { curl: t } });
  if (/^otpauth:\/\//i.test(t)) return r('Compte de double authentification', box('Afficher le code', 'totp', t));
  if (/^(bearer\s+)?eyJ[\w-]+\.[\w-]+\.[\w-]*$/i.test(t)) return r('Jeton JWT', box('Décoder le jeton', 'jwt', t.replace(/^bearer\s+/i, '')));
  if (/^data:image\//i.test(t)) return r('Image encodée', { label: 'Ouvrir dans le Studio image', module: 'studio', payload: { dataUrl: t } });
  if (/^(<\?xml[^>]*>\s*)?(<!--[\s\S]*?-->\s*)?<svg[\s>]/i.test(t)) return r('Code SVG', { label: 'Alléger le SVG', module: 'studio', payload: { view: 'svg', text: t } }, box('Mettre en forme', 'format', t));
  if (isJson(t)) return r('JSON', box('Formater et interroger', 'json', t), box('Convertir en CSV ou YAML', 'convert', t), box('Comparer avec un autre', 'diff', t));
  if (one && /^https?:\/\/\S+$/i.test(t)) {
    const clean = box('Nettoyer le lien (pisteurs)', 'links', t);
    const list = [{ label: 'Envoyer une requête', module: 'requests', payload: { curl: 'curl ' + "'" + t.replace(/'/g, '%27') + "'" } }, box('Analyser l\'adresse', 'url', t), box('Créer un QR code', 'qr', t)];
    if (/\.(m3u8|mpd|mp4|m4v|webm|mov)$/i.test(t.split(/[?#]/)[0])) return r('Adresse de vidéo', { label: 'Télécharger la vidéo', module: 'videos', payload: { url: t } }, ...list);
    if (IMAGE_URL.test(t.split(/[?#]/)[0])) return r('Adresse d\'image', { label: 'Ouvrir dans le Studio image', module: 'studio', payload: { url: t } }, ...list);
    return TRACKERS.test(t) ? r('Adresse avec pisteurs', clean, ...list) : r('Adresse web', ...list, clean);
  }
  if (one && IPV4.test(t) && t.split(/[./]/).slice(0, 4).every((n) => +n < 256)) return r('Adresse IP', box('Calculer le réseau', 'cidr', t));
  if (one && /^[0-9a-f:]+(\/\d{1,3})?$/i.test(t) && (t.match(/:/g) || []).length > 1 && t.includes('::') | ((t.match(/:/g) || []).length === 7)) return r('Adresse IPv6', box('Calculer le réseau', 'cidr', t));
  if (one && CRON.test(t) && cronish(t)) return r('Expression cron', box('Expliquer en français', 'cron', t));
  if (one && /^\d{10}(\d{3})?$/.test(t)) return r('Horodatage', box('Convertir en date', 'time', t));
  if (one && /^\d{4}-\d{2}-\d{2}(T[\d:.]+(Z|[+-]\d{2}:?\d{2})?)?$/.test(t)) return r('Date', box('Convertir', 'time', t));
  if (one && /^Mozilla\/\d/.test(t)) return r('User-Agent', box('Analyser', 'ua', t));
  if (/^(<!doctype html|<html[\s>])/i.test(t)) return r('Page HTML', box('Mettre en forme', 'format', t));
  if (/^<\?xml|^<([\w:-]+)[\s>][\s\S]*<\/\1>\s*$/i.test(t)) return r('XML ou HTML', box('Mettre en forme', 'format', t), box('Encoder les caractères', 'entities', t));
  if (/^\s*(select\s[\s\S]+\sfrom\s|insert\s+into\s|update\s+\S+\s+set\s|delete\s+from\s|create\s+(table|view|index)\s|with\s+\w+\s+as\s*\()/i.test(t)) return r('Requête SQL', box('Mettre en forme', 'format', t));
  if (/^[^{}]+\{[^{}]*:[^{}]*\}/.test(t) && /[;}]\s*$/.test(t) && !/\b(function|const|let|var|=>)\b/.test(t)) return r('CSS', box('Mettre en forme', 'format', t));
  if (looksCsv(t)) return r('Tableau CSV', box('Convertir en JSON', 'convert', t));
  if (looksYaml(t)) return r('YAML', box('Convertir en JSON', 'convert', t));
  if (one && /^[A-Za-z0-9+/_-]{24,}={0,2}$/.test(t) && t.length % 4 !== 1 && /[a-z]/.test(t) && /[A-Z]/.test(t) && /\d|=/.test(t)) return r('Base64 (probable)', box('Décoder', 'base64', t), box('Texte', 'text', t));
  const urls = t.match(/https?:\/\/\S+/g) || [];
  const base = [box('Compter, nettoyer, transformer', 'text', t), box('Comparer avec un autre texte', 'diff', t), box('Calculer l\'empreinte', 'hash', t)];
  if (t.length < 1200) base.push(box('Créer un QR code', 'qr', t));
  if (urls.length) base.splice(1, 0, box(`Nettoyer les ${urls.length} lien(s)`, 'links', t));
  return r('Texte', ...base);
}

/** Outils pour un fichier, d'après son type et son nom. Le texte est lu seulement pour les formats textuels. */
export async function detectFile(file) {
  const n = file.name.toLowerCase(), type = file.type || '';
  const studio = (label, view) => ({ label, module: 'studio', payload: { view, files: [file] } });
  const crypt = [{ label: 'Calculer l\'empreinte', module: 'toolbox', payload: { tool: 'hash', files: [file] } }, { label: 'Chiffrer ou déchiffrer', module: 'toolbox', payload: { tool: 'aes', files: [file] } }];
  if (/\.wuenc$/.test(n)) return { kind: 'Fichier chiffré', actions: crypt.reverse() };
  if (/\.svg$/.test(n)) return { kind: 'Image SVG', actions: [studio('Alléger le SVG', 'svg'), studio('Convertir en PNG, JPG ou WebP', 'convert'), studio('Créer les favicons', 'favicon')] };
  if (type.startsWith('image/') || /\.(png|jpe?g|webp|gif|avif|bmp|ico)$/.test(n)) return { kind: 'Image', actions: [studio('Compresser ou convertir', 'convert'), studio('Voir les infos cachées', 'meta'), studio('Créer les favicons', 'favicon'), studio('Image de partage', 'share')] };
  if (type.startsWith('video/')) return { kind: 'Vidéo', actions: [studio('Extraire des images', 'video'), ...crypt] };
  const textual = /^text\/|json|xml|yaml|javascript|sql/.test(type) || /\.(txt|md|csv|tsv|json|ya?ml|xml|html?|css|sql|log|env|conf|ini|har|pem|key)$/.test(n);
  if (textual && file.size <= 5 * 1024 * 1024) {
    const found = detectText(await file.text());
    if (found) return { kind: found.kind, actions: [...found.actions, ...crypt.filter((a) => !found.actions.some((x) => x.payload.tool === a.payload.tool))] };
  }
  return { kind: 'Fichier', actions: crypt };
}
