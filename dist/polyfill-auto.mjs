import {install} from './polyfill.mjs';

function report(error) {
  try {
    if (typeof globalThis.reportError === 'function') {
      globalThis.reportError(error);
      return;
    }
  } catch {}
  setTimeout(() => { throw error; }, 0);
}

if (globalThis.document) install({onError: report}).catch(report);
