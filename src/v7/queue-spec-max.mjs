// SPDX-License-Identifier: MIT
import {importFile} from './worker-import.mjs';
import {TEN_DEFAULTS} from './defaults.mjs';
const file = () => new URL('./max.mjs', import.meta.url);
export const MAX_SPEC = Object.freeze({module: 'rapier-jxl/max', gpu: true, defaultEffort: TEN_DEFAULTS.effort, operations: ['encode', 'fit', 'variants'],
  role: 'rapier-jxl/max worker', url: file, file, load: () => import.meta.url ? importFile(file()) : import(/* webpackIgnore: true */ /* @vite-ignore */ './max.mjs'),
  worker: () => new Worker(file(), {type: 'module', name: 'rapier-jxl/max worker'})});
