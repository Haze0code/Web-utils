// Picture-in-picture: requestPictureInPicture() requires a user gesture in the page.
// The debugger can evaluate the call with userGesture: true, then it is detached right away.
import { pipExpression } from '../modules/media/lib/player.js';

export async function mediaPip(hub, { tabId, index = 0 }) {
  await hub.acquire(tabId, 'media');
  try {
    const r = await hub.send(tabId, 'Runtime.evaluate', { expression: pipExpression(index), userGesture: true, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error((r.exceptionDetails.exception && r.exceptionDetails.exception.description) || r.exceptionDetails.text || 'refused by the page');
    return { result: r.result && r.result.value };
  } finally {
    await hub.release(tabId, 'media');
  }
}
