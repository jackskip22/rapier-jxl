// SPDX-License-Identifier: MIT
import './engines.mjs';
import {stillEncoder, prepare as prepareStill} from './still.mjs';
import {fail} from './primitives.mjs';
import {FULL_MODULE_WORDS} from './options-table.mjs';
import {serveRole, ownFile, roleName, inPlace} from './module-roles.mjs';
import {moduleRuntime} from './module-runtime.mjs';
import {requireWebGPU} from './webgpu.mjs';
import {install, workerPort} from './worker-runtime.mjs';
import * as pool from '../helper-pool.mjs';
import {serveHelper} from '../helper-runtime.mjs';
import {WORKER_PROTOCOL} from './protocol.mjs';
import {serveBlockSplit} from '../block-split.mjs';
import {serveParallel} from '../parallel-serve.mjs';

export {supported} from './capture-support.mjs';
export {setDecoder as configureDecoder} from '../decoder-setting.mjs';

const NAME = 'rapier-jxl/rapier', selfUrl = () => new URL(import.meta.url);
const baseEncode = stillEncoder(false, true);
const unsupported = what => () => Promise.reject(fail('JXL_UNSUPPORTED', what + ': use ' + FULL_MODULE_WORDS));
export const fit = unsupported('fit');
export const variants = unsupported('variants');
const raw = {encode: baseEncode, fit, variants, prepare: prepareStill};
serveRole(NAME, {
  worker: () => install(workerPort(), [], moduleRuntime(raw, {name: NAME, gpu: requireWebGPU, helpers: async () => pool, helper: ownFile(roleName(NAME, 'helper'))})),
  helper: () => {
    const runtime = moduleRuntime(raw, {name: NAME, gpu: requireWebGPU});
    serveHelper(() => ({name: NAME, protocol: WORKER_PROTOCOL, run: (...call) => runtime.run(...call), serveSplit: serveBlockSplit, serveParallel}));
  },
});
const here = inPlace(NAME, raw, {gpu: requireWebGPU, pool, url: selfUrl, prepareOp: 'encode',
  runtime: ready => moduleRuntime(raw, {name: NAME, gpu: requireWebGPU, ready, helpers: async () => pool, helper: ownFile(roleName(NAME, 'helper'), selfUrl)})});
export const encode = here.wrap('encode');
export const prepare = here.wrap('prepare');
export const {configure, close} = here;
