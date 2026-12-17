// SPDX-License-Identifier: MIT
import {serveMeter} from '../photo-look-strip-serve.mjs';
import {RAW_OPERATION} from './result-operation.mjs';
import {encode as ordinaryEncode, stillEncoder, prepare as prepareStill} from './still.mjs';
import {preparation} from './preparation.mjs';
import {withVariantsHelpers} from './preparation-with.mjs';
import {readPNG16} from '../source.mjs';
import {jpegPixels} from './jpeg-pixels.mjs';
import {orientSamples} from '../sample-transforms.mjs';
import {verbSteps, STEPS} from './verb-steps.mjs';
import {fitOptions, variantsOptions} from './preparation-options.mjs';
import {encodeOptions, publicVocabulary} from './encode-options.mjs';
import {serveRole, ownFile, roleName, inPlace} from './module-roles.mjs';
import {moduleRuntime} from './module-runtime.mjs';
import {requireWebGPU} from './webgpu.mjs';
import {install, workerPort} from './worker-runtime.mjs';
import * as pool from '../helper-pool.mjs';
import {serveHelper} from '../helper-runtime.mjs';
import {WORKER_PROTOCOL} from './protocol.mjs';
import {serveBlockSplit} from '../block-split.mjs';
import {serveParallel} from '../parallel-serve.mjs';

export function fullEntry(name, selfUrl, ten = false, rapier = false) {
  const isRapier = !ten && (rapier || (typeof __RAPIER_JXL_RAPIER__ !== 'undefined' && __RAPIER_JXL_RAPIER__ === true));
  const baseEncode = isRapier ? stillEncoder(false, true) : ordinaryEncode;
  const encode = ten ? stillEncoder(true) : baseEncode;
  const admitPrep = isRapier ? v => encodeOptions(v, false, true, true) : encodeOptions;
  const {fit, variants} = preparation(baseEncode[RAW_OPERATION], {
    admitEncode: admitPrep, deep: async () => ({readSource: readPNG16, orient: orientSamples}), ...((typeof __RAPIER_JXL_RAPIER__ === 'undefined' ? isRapier : __RAPIER_JXL_RAPIER__ === true) ? {noJpeg: true} : {jpegPixels}), orient: orientSamples, fitTarget: true}, isRapier);
  if (!isRapier && !(typeof __RAPIER_JXL_UNSTEPPED__ !== 'undefined' && __RAPIER_JXL_UNSTEPPED__ === true)) {
    Object.defineProperty(fit, STEPS, {value: verbSteps('fit:rapier-jxl', fit, {taken: ['maxBytes', 'fidelity', 'effort', 'progressive', 'jpeg', 'gainMap', 'readAs', 'maxPixels', 'firstRegion', 'webgpu'], admit: options => { fitOptions(publicVocabulary(options)); }, rows: true, files: true})});
    Object.defineProperty(variants, STEPS, {value: verbSteps('variants:rapier-jxl', variants, {taken: ['outputs', 'fidelity', 'effort', 'progressive', 'jpeg', 'gainMap', 'readAs', 'maxPixels', 'firstRegion', 'webgpu'], admit: options => { variantsOptions(publicVocabulary(options)); }})});
  }
  const raw = {encode, fit, variants, prepare: prepareStill};
  serveRole(name, {
    ...(!(typeof __RAPIER_JXL_RAPIER__ === 'undefined' ? isRapier : __RAPIER_JXL_RAPIER__ === true) && {meter: serveMeter}),
    worker: () => {
      const file = ownFile(roleName(name, 'helper'));
      install(workerPort(), [], withVariantsHelpers(moduleRuntime(raw, {name, gpu: requireWebGPU, helpers: async () => pool, helper: file}), pool, name, file));
    },
    helper: () => {
      const runtime = moduleRuntime(raw, {name, gpu: requireWebGPU});
      serveHelper(() => ({name, protocol: WORKER_PROTOCOL, run: (...call) => runtime.run(...call), serveSplit: serveBlockSplit, serveParallel}));
    }});
  const here = inPlace(name, raw, {gpu: requireWebGPU, pool, url: selfUrl, prepareOp: 'encode',
    runtime: ready => {
      const file = ownFile(roleName(name, 'helper'), selfUrl);
      return withVariantsHelpers(moduleRuntime(raw, {name, gpu: requireWebGPU, ready, helpers: async () => pool, helper: file}), pool, name, file, ready);
    }});
  return {encode: here.wrap('encode'), fit: here.wrap('fit'), variants: here.wrap('variants'), prepare: here.wrap('prepare'),
    configure: here.configure, close: here.close};
}
