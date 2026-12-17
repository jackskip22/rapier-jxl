// SPDX-License-Identifier: MIT
import {importFile} from './worker-import.mjs';
const file = () => new URL('./decode.mjs', import.meta.url);
export const DECODE_SPEC = Object.freeze({module: 'rapier-jxl/decode', operations: ['decode'],
  helpers: Object.freeze({role: 'rapier-jxl/decode bands', url: file, worker: () => new Worker(file(), {type: 'module', name: 'rapier-jxl/decode bands'})}),
  role: 'rapier-jxl/decode worker',
  url: file,
  file, load: () => import.meta.url ? importFile(file()) : import(/* webpackIgnore: true */ /* @vite-ignore */ './decode.mjs'),
  worker: () => new Worker(file(), {type: 'module', name: 'rapier-jxl/decode worker'})});
