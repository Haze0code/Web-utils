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
  if (/^curl(\.exe)?\s/i.test(t)) return r('cURL command', { label: 'Open in Requests', module: 'requests', payload: { curl: t } });
  if (/^otpauth:\/\//i.test(t)) return r('Two-factor account', box('Show the code', 'totp', t));
  if (/^(bearer\s+)?eyJ[\w-]+\.[\w-]+\.[\w-]*$/i.test(t)) return r('JWT token', box('Decode token', 'jwt', t.replace(/^bearer\s+/i, '')));
  if (/^data:image\//i.test(t)) return r('Encoded image', { label: 'Open in Image studio', module: 'studio', payload: { dataUrl: t } });
  if (/^(<\?xml[^>]*>\s*)?(<!--[\s\S]*?-->\s*)?<svg[\s>]/i.test(t)) return r('SVG code', { label: 'Optimize SVG', module: 'studio', payload: { view: 'svg', text: t } }, box('Format', 'format', t));
  if (isJson(t)) return r('JSON', box('Format and query', 'json', t), box('Convert to CSV or YAML', 'convert', t), box('Compare with another', 'diff', t));
  if (one && /^https?:\/\/\S+$/i.test(t)) {
    const clean = cleaner('Clean URL', t);
    const list = [{ label: 'Send a request', module: 'requests', payload: { curl: 'curl ' + "'" + t.replace(/'/g, '%27') + "'" } }, box('Analyze the address', 'url', t), box('Create a QR code', 'qr', t)];
    if (/\.(m3u8|mpd|mp4|m4v|webm|mov)$/i.test(t.split(/[?#]/)[0])) return r('Video address', { label: 'Download the video', module: 'videos', payload: { url: t } }, ...list, clean);
    if (IMAGE_URL.test(t.split(/[?#]/)[0])) return r('Image address', { label: 'Open in Image studio', module: 'studio', payload: { url: t } }, ...list, clean);
    return cleanLink(t).url !== t ? r('Address with trackers', clean, ...list) : r('Web address', ...list, clean);
  }
  if (one && IPV4.test(t) && t.split(/[./]/).slice(0, 4).every((n) => +n < 256)) return r('IP address', box('Calculate the network', 'cidr', t));
  if (one && /^[0-9a-f:]+(\/\d{1,3})?$/i.test(t) && (t.match(/:/g) || []).length > 1 && t.includes('::') | ((t.match(/:/g) || []).length === 7)) return r('IPv6 address', box('Calculate the network', 'cidr', t));
  if (one && CRON.test(t) && cronish(t)) return r('Cron expression', box('Explain in plain English', 'cron', t));
  if (one && /^\d{10}(\d{3})?$/.test(t)) return r('Timestamp', box('Convert to a date', 'time', t));
  if (one && /^\d{4}-\d{2}-\d{2}(T[\d:.]+(Z|[+-]\d{2}:?\d{2})?)?$/.test(t)) return r('Date', box('Convert', 'time', t));
  if (one && /^Mozilla\/\d/.test(t)) return r('User-Agent', box('Analyze', 'ua', t));
  if (/^(<!doctype html|<html[\s>])/i.test(t)) return r('HTML page', box('Format', 'format', t));
  if (/^<\?xml|^<([\w:-]+)[\s>][\s\S]*<\/\1>\s*$/i.test(t)) return r('XML or HTML', box('Format', 'format', t), box('Encode characters', 'entities', t));
  if (/^\s*(select\s[\s\S]+\sfrom\s|insert\s+into\s|update\s+\S+\s+set\s|delete\s+from\s|create\s+(table|view|index)\s|with\s+\w+\s+as\s*\()/i.test(t)) return r('SQL query', box('Format', 'format', t));
  if (/^[^{}]+\{[^{}]*:[^{}]*\}/.test(t) && /[;}]\s*$/.test(t) && !/\b(function|const|let|var|=>)\b/.test(t)) return r('CSS', box('Format', 'format', t));
  if (looksCsv(t)) return r('CSV table', box('Convert to JSON', 'convert', t));
  if (looksYaml(t)) return r('YAML', box('Convert to JSON', 'convert', t));
  if (one && /^[A-Za-z0-9+/_-]{24,}={0,2}$/.test(t) && t.length % 4 !== 1 && /[a-z]/.test(t) && /[A-Z]/.test(t) && /\d|=/.test(t)) return r('Base64 (likely)', box('Decode', 'base64', t), box('Text', 'text', t));
  const urls = t.match(/https?:\/\/\S+/g) || [];
  const base = [box('Count, clean, transform', 'text', t), box('Compare with another text', 'diff', t), box('Calculate the hash', 'hash', t)];
  if (t.length < 1200) base.push(box('Create a QR code', 'qr', t));
  if (urls.length) base.splice(1, 0, cleaner(`Clean the ${urls.length} link(s)`, t));
  return r('Text', ...base);
}

/** Tools for a file, from its type and name. The text is only read for text formats. */
export async function detectFile(file) {
  const n = file.name.toLowerCase(), type = file.type || '';
  const studio = (label, view) => ({ label, module: 'studio', payload: { view, files: [file] } });
  const crypt = [{ label: 'Calculate the hash', module: 'toolbox', payload: { tool: 'hash', files: [file] } }, { label: 'Encrypt or decrypt', module: 'toolbox', payload: { tool: 'aes', files: [file] } }];
  if (/\.wuenc$/.test(n)) return { kind: 'Encrypted file', actions: crypt.reverse() };
  if (/\.svg$/.test(n)) return { kind: 'SVG image', actions: [studio('Optimize SVG', 'svg'), studio('Convert to PNG, JPG or WebP', 'convert'), studio('Create favicons', 'favicon')] };
  if (type.startsWith('image/') || /\.(png|jpe?g|webp|gif|avif|bmp|ico)$/.test(n)) return { kind: 'Image', actions: [studio('Compress or convert', 'convert'), studio('See hidden information', 'meta'), studio('Create favicons', 'favicon'), studio('Share image', 'share')] };
  if (type.startsWith('video/')) return { kind: 'Video', actions: [studio('Extract images', 'video'), ...crypt] };
  const textual = /^text\/|json|xml|yaml|javascript|sql/.test(type) || /\.(txt|md|csv|tsv|json|ya?ml|xml|html?|css|sql|log|env|conf|ini|har|pem|key)$/.test(n);
  if (textual && file.size <= 5 * 1024 * 1024) {
    const found = detectText(await file.text());
    if (found) return { kind: found.kind, actions: [...found.actions, ...crypt.filter((a) => !found.actions.some((x) => x.payload.tool === a.payload.tool))] };
  }
  return { kind: 'File', actions: crypt };
}
