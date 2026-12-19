export function resolveLanguage(saved, browserLanguage) {
  if (saved === 'fr' || saved === 'en') return saved;
  return /^fr(?:-|$)/i.test(browserLanguage) ? 'fr' : 'en';
}

export function languageChoice(choice, manifest) {
  if (['fr', 'en', 'auto'].includes(choice)) return choice;
  return manifest.name === 'Web-utils-ytdlp' ? 'fr' : 'auto';
}

export async function panelLanguage(api) {
  const stored = await api.storage.local.get('panel:language').catch(() => ({}));
  const choice = languageChoice(stored['panel:language'], api.runtime.getManifest());
  return resolveLanguage(choice, api.i18n.getUILanguage());
}
