import { trUi as t } from '../../core/locale.js';

export function outcome(job) {
  if (job.state !== 'done') return job.state;
  if (job.missingSegments || /\d+ missing segment/i.test(job.warn)) return 'incomplete';
  if (job.missingSubtitles || /subtitles/i.test(job.warn)) return 'subtitles';
  return job.warn ? 'warning' : 'done';
}

export function advice(job) {
  switch (outcome(job)) {
    case 'incomplete':
      return t('Incomplete video. Missing segments', 'Vidéo incomplète. Segments manquants') + ' · ' +
        (job.missingSegments || job.warn?.match(/\d+/)?.[0] || '?') +
        t('. Download again from the original page.', '. Relance le téléchargement depuis la page source.');
    case 'subtitles':
      return t('Video saved. Some subtitles are missing. Retry the tracks from the source.', 'Vidéo enregistrée. Certains sous-titres manquent. Réessaie les pistes depuis la source.');
    case 'warning':
      if (/history is unavailable/.test(job.warn)) return t('Saved without local history.', 'Fichier enregistré sans historique local.');
      return /VLC/.test(job.warn) ? t('Unusual format. Try VLC.', 'Format inhabituel. Essaie VLC.') : job.warn;
    case 'error': return explain(job.error);
    default: return '';
  }
}

export function explain(error = '') {
  if (/DRM|protected|encrypted|chiffr|protég/i.test(error))
    return t('Protected media. Use the provider’s download option.', 'Contenu protégé. Utilise le téléchargement proposé par le fournisseur.');
  if (/format.*(not available|unavailable|unsupported|indisponible)|unsupported format|codec|ffmpeg/i.test(error))
    return t('Try automatic format or lower quality and check FFmpeg in Activity.', 'Essaie le format automatique ou une qualité inférieure et vérifie FFmpeg dans Activité.');
  if (/unsupported url|no suitable extractor|URL non prise/i.test(error))
    return t('Unsupported address. Try the original video page instead of the embedded player.', 'Adresse non reconnue. Essaie la page de la vidéo plutôt que le lecteur intégré.');
  if (/401|authentication required/i.test(error) && !/youtube/i.test(error))
    return t('Sign in on the source site and check your access.', 'Connecte-toi sur le site source et vérifie tes droits d’accès.');
  if (/sign in|cookie|session|authentication|connexion.*YouTube/i.test(error))
    return t('Check sign-in on the YouTube tab and session access in Video preferences.', 'Vérifie la connexion dans l’onglet YouTube et l’accès à la session dans Préférences vidéo.');
  if (/native|host|hôte|local engine|moteur local|yt-dlp.*(install|missing)/i.test(error))
    return t('Check the local engine in Activity → Diagnostics.', 'Vérifie le moteur local dans Activité → Diagnostic.');
  if (/403|410|expir|forbidden/i.test(error))
    return t('Access denied or link expired. Reload the source and check your access.', 'Accès refusé ou lien expiré. Recharge la source et vérifie tes droits d’accès.');
  if (/429|rate limit/i.test(error)) return t('Too many requests. Wait before retrying.', 'Trop de requêtes. Patiente avant de réessayer.');
  if (/network|fetch|timeout|timed out|réseau/i.test(error)) return t('Check your connection and retry.', 'Vérifie la connexion et réessaie.');
  return t('Download failed. Check technical details.', 'Échec du téléchargement. Consulte les détails techniques.');
}
