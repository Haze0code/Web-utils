// Image dans l'image : requestPictureInPicture() exige un geste de l'utilisateur dans la page.
// Le débogueur permet d'évaluer l'appel avec userGesture: true, puis il est aussitôt détaché.
import { pipExpression } from '../modules/media/lib/player.js';

export async function mediaPip(hub, { tabId, index = 0 }) {
  await hub.acquire(tabId, 'media');
  try {
    const r = await hub.send(tabId, 'Runtime.evaluate', { expression: pipExpression(index), userGesture: true, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error((r.exceptionDetails.exception && r.exceptionDetails.exception.description) || r.exceptionDetails.text || 'refusé par la page');
    return { result: r.result && r.result.value };
  } finally {
    await hub.release(tabId, 'media');
  }
}
