export const dataLock = (fn) => navigator.locks.request('web-utils:local-data', fn);
