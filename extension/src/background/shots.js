// Captures d'écran de page entière ou d'une zone, via le débogueur partagé.
const MAX_HEIGHT = 16000;

export async function captureShot(hub, { tabId, clip = null, full = true }) {
  await hub.acquire(tabId, 'capture');
  try {
    let area = clip;
    let truncated = false;
    if (!area) {
      const m = await hub.send(tabId, 'Page.getLayoutMetrics', {});
      const size = m.cssContentSize || m.contentSize;
      const vp = m.cssLayoutViewport || m.layoutViewport;
      const width = Math.ceil(full ? size.width : vp.clientWidth);
      let height = Math.ceil(full ? size.height : vp.clientHeight);
      if (height > MAX_HEIGHT) (height = MAX_HEIGHT), (truncated = true);
      area = { x: full ? 0 : vp.pageX, y: full ? 0 : vp.pageY, width, height };
    }
    const r = await hub.send(tabId, 'Page.captureScreenshot', { format: 'png', captureBeyondViewport: true, fromSurface: true, clip: { ...area, scale: 1 } });
    return { dataUrl: 'data:image/png;base64,' + r.data, width: area.width, height: area.height, truncated };
  } finally {
    await hub.release(tabId, 'capture');
  }
}
