// SPDX-License-Identifier: MIT
import {importFile} from './worker-import.mjs';
const file = () => new URL('./rapier.mjs', import.meta.url);
export const RAPIER_SPEC = Object.freeze({module: 'rapier-jxl/rapier', gpu: true, operations: ['encode', 'fit', 'variants'],
  role: 'rapier-jxl/rapier worker',
  url: file,
  file, load: () => import.meta.url ? importFile(file()) : import(/* webpackIgnore: true */ /* @vite-ignore */ './rapier.mjs'),
  worker: () => new Worker(file(), {type: 'module', name: 'rapier-jxl/rapier worker'})});
