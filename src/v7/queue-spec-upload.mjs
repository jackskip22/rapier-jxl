// SPDX-License-Identifier: MIT
import {UPLOAD_DEFAULTS} from './defaults.mjs';
import {importFile} from './worker-import.mjs';
import {admitCapturePhoto} from './capture-photo-options.mjs';
import {CAPTURE_UPLOAD} from './capture-levels.mjs';
const file = () => new URL('./upload.mjs', import.meta.url);
export const UPLOAD_SPEC = Object.freeze({module: 'rapier-jxl/upload', operations: ['encode', 'fit', 'variants', 'capture'], defaultEffort: UPLOAD_DEFAULTS.effort, captureAdmission: admitCapturePhoto, captureLevels: CAPTURE_UPLOAD,
  role: 'rapier-jxl/upload worker',
  url: file,
  file, load: () => import.meta.url ? importFile(file()) : import(/* webpackIgnore: true */ /* @vite-ignore */ './upload.mjs'),
  worker: () => new Worker(file(), {type: 'module', name: 'rapier-jxl/upload worker'})});

