import { french as uiFrench, trUi } from '../core/locale.js';
import { cleanLink } from '../modules/toolbox/lib/text.js';
// Recognizes what is dropped or pasted on the home screen and suggests suitable tools, the most likely first.
// Returns { kind, actions: [{ label, module, payload }] }. payload is passed as is to the tool (core/handoff.js).
const box = (label, tool, text) => ({ label, module: 'toolbox', payload: { tool, text } });

const isJson = (t) => { if (!/^[[{]/.test(t)) return false; try { JSON.parse(t); return true; } catch { return false; } };
const CRON = /^(@(yearly|annually|monthly|weekly|daily|midnight|hourly)|(\S+\s+){4}\S+)$/i;
const cronish = (t) => t.startsWith('@') || t.split(/\s+/).every((p) => /^(\*|[\d*/,\-]+|[a-z]{3}([,-][a-z]{3})*|\?|L)(\/\d+)?$/i.test(p));
const IPV4 = /^(?:\d{1,3}\.){3}\d{1,3}(?:\/\d{1,2})?$/;
const IMAGE_URL = /\.(png|jpe?g|gif|webp|avif|svg|bmp|ico)(?=$|[?#])/i;
const cleaner = (label, text) => ({ label, module: 'url-cleaner', payload: { text } });

/** Does the text look like a table (same number of separators on several lines)? */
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
  if (/^curl(\.exe)?\s/i.test(t)) return r(trUi('cURL command', "Commande cURL"), { label: trUi('Open in Requests', "Ouvrir dans Requêtes"), module: 'requests', payload: { curl: t } });
  if (/^otpauth:\/\//i.test(t)) return r(trUi('Two-factor account', "Compte de double authentification"), box(trUi('Show the code', "Afficher le code"), 'totp', t));
  if (/^(bearer\s+)?eyJ[\w-]+\.[\w-]+\.[\w-]*$/i.test(t)) return r(trUi('JWT token', "Jeton JWT"), box(trUi('Decode token', "Décoder le jeton"), 'jwt', t.replace(/^bearer\s+/i, '')));
  if (/^data:image\//i.test(t)) return r(trUi('Encoded image', "Image encodée"), { label: trUi('Open in Image studio', "Ouvrir dans le Studio image"), module: 'studio', payload: { dataUrl: t } });
  if (/^(<\?xml[^>]*>\s*)?(<!--[\s\S]*?-->\s*)?<svg[\s>]/i.test(t)) return r(trUi('SVG code', "Code SVG"), { label: trUi('Optimize SVG', "Alléger le SVG"), module: 'studio', payload: { view: 'svg', text: t } }, box(trUi('Format', "Mettre en forme"), 'format', t));
  if (isJson(t)) return r('JSON', box(trUi('Format and query', "Formater et interroger"), 'json', t), box(trUi('Convert to CSV or YAML', "Convertir en CSV ou YAML"), 'convert', t), box(trUi('Compare with another', "Comparer avec un autre"), 'diff', t));
  if (one && /^https?:\/\/\S+$/i.test(t)) {
    const clean = cleaner(trUi('Clean URL', "Nettoyer l’URL"), t);
    const list = [{ label: trUi('Send a request', "Envoyer une requête"), module: 'requests', payload: { curl: 'curl ' + "'" + t.replace(/'/g, '%27') + "'" } }, box(trUi('Analyze the address', "Analyser l'adresse"), 'url', t), box(trUi('Create a QR code', "Créer un QR code"), 'qr', t)];
    if (/\.(m3u8|mpd|mp4|m4v|webm|mov)$/i.test(t.split(/[?#]/)[0])) return r(trUi('Video address', "Adresse de vidéo"), { label: trUi('Download the video', "Télécharger la vidéo"), module: 'videos', payload: { url: t } }, ...list, clean);
    if (IMAGE_URL.test(t.split(/[?#]/)[0])) return r(trUi('Image address', "Adresse d'image"), { label: trUi('Open in Image studio', "Ouvrir dans le Studio image"), module: 'studio', payload: { url: t } }, ...list, clean);
    return cleanLink(t).url !== t ? r(trUi('Address with trackers', "Adresse à nettoyer"), clean, ...list) : r(trUi('Web address', "Adresse web"), ...list, clean);
  }
  if (one && IPV4.test(t) && t.split(/[./]/).slice(0, 4).every((n) => +n < 256)) return r(trUi('IP address', "Adresse IP"), box(trUi('Calculate the network', "Calculer le réseau"), 'cidr', t));
  if (one && /^[0-9a-f:]+(\/\d{1,3})?$/i.test(t) && (t.match(/:/g) || []).length > 1 && t.includes('::') | ((t.match(/:/g) || []).length === 7)) return r(trUi('IPv6 address', "Adresse IPv6"), box(trUi('Calculate the network', "Calculer le réseau"), 'cidr', t));
  if (one && CRON.test(t) && cronish(t)) return r(trUi('Cron expression', "Expression cron"), box(trUi('Explain in plain English', "Expliquer en français"), 'cron', t));
  if (one && /^\d{10}(\d{3})?$/.test(t)) return r(trUi('Timestamp', "Horodatage"), box(trUi('Convert to a date', "Convertir en date"), 'time', t));
  if (one && /^\d{4}-\d{2}-\d{2}(T[\d:.]+(Z|[+-]\d{2}:?\d{2})?)?$/.test(t)) return r('Date', box(trUi('Convert', "Convertir"), 'time', t));
  if (one && /^Mozilla\/\d/.test(t)) return r('User-Agent', box(trUi('Analyze', "Analyser"), 'ua', t));
  if (/^(<!doctype html|<html[\s>])/i.test(t)) return r(trUi('HTML page', "Page HTML"), box(trUi('Format', "Mettre en forme"), 'format', t));
  if (/^<\?xml|^<([\w:-]+)[\s>][\s\S]*<\/\1>\s*$/i.test(t)) return r(trUi('XML or HTML', "XML ou HTML"), box(trUi('Format', "Mettre en forme"), 'format', t), box(trUi('Encode characters', "Encoder les caractères"), 'entities', t));
  if (/^\s*(select\s[\s\S]+\sfrom\s|insert\s+into\s|update\s+\S+\s+set\s|delete\s+from\s|create\s+(table|view|index)\s|with\s+\w+\s+as\s*\()/i.test(t)) return r(trUi('SQL query', "Requête SQL"), box(trUi('Format', "Mettre en forme"), 'format', t));
  if (/^[^{}]+\{[^{}]*:[^{}]*\}/.test(t) && /[;}]\s*$/.test(t) && !/\b(function|const|let|var|=>)\b/.test(t)) return r('CSS', box(trUi('Format', "Mettre en forme"), 'format', t));
  if (looksCsv(t)) return r(trUi('CSV table', "Tableau CSV"), box(trUi('Convert to JSON', "Convertir en JSON"), 'convert', t));
  if (looksYaml(t)) return r('YAML', box(trUi('Convert to JSON', "Convertir en JSON"), 'convert', t));
  if (one && /^[A-Za-z0-9+/_-]{24,}={0,2}$/.test(t) && t.length % 4 !== 1 && /[a-z]/.test(t) && /[A-Z]/.test(t) && /\d|=/.test(t)) return r(trUi('Base64 (likely)', "Base64 (probable)"), box(trUi('Decode', "Décoder"), 'base64', t), box(trUi('Text', "Texte"), 'text', t));
  const urls = t.match(/https?:\/\/\S+/g) || [];
  const base = [box(trUi('Count, clean, transform', "Compter, nettoyer, transformer"), 'text', t), box(trUi('Compare with another text', "Comparer avec un autre texte"), 'diff', t), box(trUi('Calculate the hash', "Calculer l'empreinte"), 'hash', t)];
  if (t.length < 1200) base.push(box(trUi('Create a QR code', "Créer un QR code"), 'qr', t));
  if (urls.length) base.splice(1, 0, cleaner((uiFrench ? `Nettoyer les ${urls.length} lien(s)` : `Clean the ${urls.length} link(s)`), t));
  return r(trUi('Text', "Texte"), ...base);
}

/** Tools for a file, from its type and name. The text is only read for text formats. */
export async function detectFile(file) {
  const n = file.name.toLowerCase(), type = file.type || '';
  const studio = (label, view) => ({ label, module: 'studio', payload: { view, files: [file] } });
  const crypt = [{ label: trUi('Calculate the hash', "Calculer l'empreinte"), module: 'toolbox', payload: { tool: 'hash', files: [file] } }, { label: trUi('Encrypt or decrypt', "Chiffrer ou déchiffrer"), module: 'toolbox', payload: { tool: 'aes', files: [file] } }];
  if (/\.wuenc$/.test(n)) return { kind: trUi('Encrypted file', "Fichier chiffré"), actions: crypt.reverse() };
  if (/\.svg$/.test(n)) return { kind: trUi('SVG image', "Image SVG"), actions: [studio(trUi('Optimize SVG', "Alléger le SVG"), 'svg'), studio(trUi('Convert to PNG, JPG or WebP', "Convertir en PNG, JPG ou WebP"), 'convert'), studio(trUi('Create favicons', "Créer les favicons"), 'favicon')] };
  if (type.startsWith('image/') || /\.(png|jpe?g|webp|gif|avif|bmp|ico)$/.test(n)) return { kind: 'Image', actions: [studio(trUi('Compress or convert', "Compresser ou convertir"), 'convert'), studio(trUi('See hidden information', "Voir les infos cachées"), 'meta'), studio(trUi('Create favicons', "Créer les favicons"), 'favicon'), studio(trUi('Share image', "Image de partage"), 'share')] };
  if (type.startsWith('video/')) return { kind: trUi('Video', "Vidéo"), actions: [studio(trUi('Extract images', "Extraire des images"), 'video'), ...crypt] };
  const textual = /^text\/|json|xml|yaml|javascript|sql/.test(type) || /\.(txt|md|csv|tsv|json|ya?ml|xml|html?|css|sql|log|env|conf|ini|har|pem|key)$/.test(n);
  if (textual && file.size <= 5 * 1024 * 1024) {
    const found = detectText(await file.text());
    if (found) return { kind: found.kind, actions: [...found.actions, ...crypt.filter((a) => !found.actions.some((x) => x.payload.tool === a.payload.tool))] };
  }
  return { kind: trUi('File', "Fichier"), actions: crypt };
}
