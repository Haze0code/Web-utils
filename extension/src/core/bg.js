// Commandes vers le service d'arrière-plan, avec un message clair quand il ne répond pas
// (extension mise à jour sans rechargement, service redémarré, erreur au démarrage).
export const BG_DOWN = 'Le service d\'arrière-plan de Web-utils ne répond pas. Recharge l\'extension dans chrome://extensions, puis rouvre le panneau.';

export async function bgCommand(type, payload = {}) {
  let r;
  try {
    r = await chrome.runtime.sendMessage({ type, ...payload });
  } catch (e) {
    const m = String((e && e.message) || e);
    throw new Error(/receiving end|could not establish|message port closed/i.test(m) ? BG_DOWN : m);
  }
  if (r == null) throw new Error(BG_DOWN);
  if (r.error) throw new Error(r.error === 'commande inconnue' || r.error === 'message-inconnu' ? BG_DOWN : r.error);
  return r;
}
