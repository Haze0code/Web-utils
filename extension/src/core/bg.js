// Commands to the background service, with a clear message when it does not answer
// (extension updated without reloading, service restarted, startup error).
export const BG_DOWN = 'The Web-utils background service is not responding. Reload the extension in chrome://extensions, then reopen the panel.';

export async function bgCommand(type, payload = {}) {
  let r;
  try {
    r = await chrome.runtime.sendMessage({ type, ...payload });
  } catch (e) {
    const m = String((e && e.message) || e);
    throw new Error(/receiving end|could not establish|message port closed/i.test(m) ? BG_DOWN : m);
  }
  if (r == null) throw new Error(BG_DOWN);
  if (r.error) throw new Error(r.error === 'unknown command' || r.error === 'message-inconnu' ? BG_DOWN : r.error);
  return r;
}
