// Emulation presets and translation into DevTools protocol commands. Pure functions.

export const DEVICES = [
  { id: '', label: 'None (actual size)' },
  { id: 'iphone15', label: 'iPhone 15', width: 393, height: 852, dpr: 3, mobile: true, ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1' },
  { id: 'iphonese', label: 'iPhone SE', width: 375, height: 667, dpr: 2, mobile: true, ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1' },
  { id: 'pixel8', label: 'Pixel 8', width: 412, height: 915, dpr: 2.625, mobile: true, ua: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36' },
  { id: 'galaxys24', label: 'Galaxy S24', width: 360, height: 780, dpr: 3, mobile: true, ua: 'Mozilla/5.0 (Linux; Android 14; SM-S921B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36' },
  { id: 'ipad', label: 'iPad Air', width: 820, height: 1180, dpr: 2, mobile: true, ua: 'Mozilla/5.0 (iPad; CPU OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1' },
  { id: 'laptop', label: 'Laptop 1366 × 768', width: 1366, height: 768, dpr: 1, mobile: false },
  { id: 'desktop', label: 'Desktop 1920 × 1080', width: 1920, height: 1080, dpr: 1, mobile: false },
  { id: 'custom', label: 'Custom…' },
];

// Throughput in bytes per second, latency in ms (values of the DevTools presets).
export const NETWORKS = [
  { id: '', label: 'Normal' },
  { id: 'offline', label: 'Offline', offline: true, latency: 0, down: 0, up: 0 },
  { id: '3g-slow', label: 'Slow 3G', latency: 2000, down: 50_000, up: 50_000 },
  { id: '3g', label: 'Fast 3G', latency: 563, down: 180_000, up: 84_375 },
  { id: '4g', label: '4G', latency: 170, down: 1_125_000, up: 375_000 },
];

export const VISION = [['none', 'Normal'], ['protanopia', 'Protanopia (red)'], ['deuteranopia', 'Deuteranopia (green)'], ['tritanopia', 'Tritanopia (blue)'], ['achromatopsia', 'Achromatopsia (no color)'], ['blurredVision', 'Blurred vision'], ['reducedContrast', 'Reduced contrast']];
export const PLACES = [['', 'Actual'], ['48.8584,2.2945', 'Paris'], ['45.764,4.8357', 'Lyon'], ['40.7128,-74.006', 'New York'], ['35.6762,139.6503', 'Tokyo'], ['-33.8688,151.2093', 'Sydney'], ['custom', 'Custom…']];

/** Settings -> [[method, parameters]] to send in order. */
export function emulationCommands(s) {
  const out = [];
  const dev = s.device === 'custom' ? { width: +s.width || 400, height: +s.height || 800, dpr: +s.dpr || 1, mobile: !!s.mobile } : DEVICES.find((d) => d.id === s.device && d.width);
  if (dev) {
    out.push(['Emulation.setDeviceMetricsOverride', { width: dev.width, height: dev.height, deviceScaleFactor: dev.dpr, mobile: !!dev.mobile, screenWidth: dev.width, screenHeight: dev.height }]);
    out.push(['Emulation.setTouchEmulationEnabled', { enabled: !!dev.mobile, maxTouchPoints: dev.mobile ? 5 : 0 }]);
  }
  const ua = s.userAgent || (dev && dev.ua) || '';
  if (ua || s.locale) out.push(['Emulation.setUserAgentOverride', { userAgent: ua || globalThis.navigator?.userAgent || '', ...(s.locale ? { acceptLanguage: s.locale } : {}) }]);
  const net = NETWORKS.find((n) => n.id === s.network && n.id);
  if (net) {
    out.push(['Network.enable', {}]);
    out.push(['Network.emulateNetworkConditions', { offline: !!net.offline, latency: net.latency, downloadThroughput: net.down, uploadThroughput: net.up }]);
  }
  if (+s.cpu > 1) out.push(['Emulation.setCPUThrottlingRate', { rate: +s.cpu }]);
  const geo = s.geo === 'custom' ? `${s.lat},${s.lon}` : s.geo;
  if (geo) {
    const [latitude, longitude] = geo.split(',').map(Number);
    if (isFinite(latitude) && isFinite(longitude)) out.push(['Emulation.setGeolocationOverride', { latitude, longitude, accuracy: 50 }]);
  }
  if (s.locale) out.push(['Emulation.setLocaleOverride', { locale: s.locale }]);
  if (s.timezone) out.push(['Emulation.setTimezoneOverride', { timezoneId: s.timezone }]);
  const features = [];
  if (s.colorScheme) features.push({ name: 'prefers-color-scheme', value: s.colorScheme });
  if (s.reducedMotion) features.push({ name: 'prefers-reduced-motion', value: 'reduce' });
  if (s.forcedColors) features.push({ name: 'forced-colors', value: 'active' });
  if (features.length || s.print) out.push(['Emulation.setEmulatedMedia', { media: s.print ? 'print' : '', features }]);
  if (s.vision && s.vision !== 'none') out.push(['Emulation.setEmulatedVisionDeficiency', { type: s.vision }]);
  if (s.noJs) out.push(['Emulation.setScriptExecutionDisabled', { value: true }]);
  return out;
}

export function resetCommands() {
  return [
    ['Emulation.clearDeviceMetricsOverride', {}],
    ['Emulation.setTouchEmulationEnabled', { enabled: false }],
    ['Emulation.setUserAgentOverride', { userAgent: globalThis.navigator?.userAgent || '' }],
    ['Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 }],
    ['Emulation.setCPUThrottlingRate', { rate: 1 }],
    ['Emulation.clearGeolocationOverride', {}],
    ['Emulation.setLocaleOverride', {}],
    ['Emulation.setTimezoneOverride', { timezoneId: '' }],
    ['Emulation.setEmulatedMedia', { media: '', features: [] }],
    ['Emulation.setEmulatedVisionDeficiency', { type: 'none' }],
    ['Emulation.setScriptExecutionDisabled', { value: false }],
  ];
}

/** Readable summary of the active settings. */
export function describe(s) {
  if (!s) return [];
  const out = [];
  const dev = DEVICES.find((d) => d.id === s.device);
  if (s.device === 'custom') out.push(`${s.width} × ${s.height}`);
  else if (dev && dev.width) out.push(dev.label);
  const net = NETWORKS.find((n) => n.id === s.network && n.id);
  if (net) out.push(net.label);
  if (+s.cpu > 1) out.push('CPU ÷' + s.cpu);
  if (s.geo) out.push('Location: ' + (PLACES.find(([v]) => v === s.geo) || [0, s.lat + ', ' + s.lon])[1]);
  if (s.locale) out.push('Langue ' + s.locale);
  if (s.timezone) out.push(s.timezone);
  if (s.colorScheme) out.push(s.colorScheme === 'dark' ? 'Dark mode' : 'Light mode');
  if (s.reducedMotion) out.push('Reduced motion');
  if (s.forcedColors) out.push('Forced colors');
  if (s.print) out.push('Print');
  if (s.vision && s.vision !== 'none') out.push((VISION.find(([v]) => v === s.vision) || [0, s.vision])[1]);
  if (s.noJs) out.push('JavaScript off');
  if (s.userAgent) out.push('Custom User-Agent');
  return out;
}
