import { panelLanguage } from '../core/language.js';

// Resolve the language before the registry constructs tool names and descriptions.
document.documentElement.lang = await panelLanguage(chrome);
await import('./panel.js');
