import {wasmRequired} from '../capture-wasm-error.mjs';
import {checkKernelsFirst} from './webgpu.mjs';
import {ensureKernels, prepareKernels} from '../kernels.mjs';
export async function kernelsReady() {
  if (!await prepareKernels() || !ensureKernels()) throw wasmRequired();
}
if (!(typeof __RAPIER_JXL_NO_GPU__ !== 'undefined' && __RAPIER_JXL_NO_GPU__ === true)) checkKernelsFirst(kernelsReady);
