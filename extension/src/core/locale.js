// The panel sets the language before importing UI modules. Workers and tests default to English.
export const french = globalThis.document?.documentElement?.lang === 'fr';
export const trUi = (en, fr) => french ? fr : en;
