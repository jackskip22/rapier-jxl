// SPDX-License-Identifier: MIT
import {fault} from './fault.mjs';

const READ = () => globalThis.GPUMapMode?.READ ?? 1;

const GPU_WAIT_MS = 30000, waiting = /* @__PURE__ */ new WeakMap();
const stopWaiting = (state, error) => {
  if (state.failure) return;
  state.failure = error;
  for (const reject of [...state.waiters]) reject(error);
};
const waitState = device => {
  let state = waiting.get(device);
  if (!state) {
    state = {failure: null, waiters: new Set()}; waiting.set(device, state);
    device.lost?.then(info => stopWaiting(state, Object.assign(fault('JXL_WEBGPU', 'device lost'), {cause: info})),
      cause => stopWaiting(state, Object.assign(fault('JXL_WEBGPU', 'device loss notification failed'), {cause})));
  }
  return state;
};
export function gpuCheck(device) {
  const error = waitState(device).failure;
  if (error) throw error;
}
export function gpuWait(device, pending) {
  const state = waitState(device), native = Promise.resolve(pending);
  if (state.failure) { native.catch(() => {}); return Promise.reject(state.failure); }
  return new Promise((resolve, reject) => {
    let active = true, timer;
    const finish = (failed, value) => {
      if (!active) return;
      active = false; clearTimeout(timer); timer = null; state.waiters.delete(fail);
      const done = failed ? reject : resolve; resolve = reject = null;
      done(value);
    };
    const fail = error => finish(true, error);
    state.waiters.add(fail);
    timer = setTimeout(() => stopWaiting(state, fault('JXL_WEBGPU', 'device wait exceeded 30000 ms')), GPU_WAIT_MS);
    native.then(value => finish(false, value), fail);
  });
}
export async function gpuMap(device, buffer, offset = 0, size) {
  gpuCheck(device);
  try { await gpuWait(device, buffer.mapAsync(READ(), offset, size)); }
  catch (error) {
    if (waitState(device).failure === error) try { buffer.unmap(); } catch {   }
    throw error;
  }
}
