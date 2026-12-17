// SPDX-License-Identifier: MIT
import {importFile} from './worker-import.mjs';
const file = () => new URL('./jpeg.mjs', import.meta.url);
export const JPEG_SPEC = Object.freeze({module: 'rapier-jxl/jpeg', operations: ['recompress', 'restore', 'smaller'],
  role: 'rapier-jxl/jpeg worker',
  url: file,
  file, load: () => import.meta.url ? importFile(file()) : import(/* webpackIgnore: true */ /* @vite-ignore */ './jpeg.mjs'),
  worker: () => new Worker(file(), {type: 'module', name: 'rapier-jxl/jpeg worker'})});
