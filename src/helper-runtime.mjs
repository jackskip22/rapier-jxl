// SPDX-License-Identifier: MIT
import {seedModules} from './wasm-modules.mjs';
import {ensureKernels, disableEntropyKernels, lendEntropy} from './kernels.mjs';
import {holdEntropy, releaseEntropy} from './kernel-hooks.mjs';


const helperPort = () => {
  try { const port = globalThis.process?.getBuiltinModule?.('node:worker_threads')?.parentPort; if (port) return port; } catch {}
  const own = globalThis;
  return typeof WorkerGlobalScope === 'function' && own instanceof WorkerGlobalScope ||
    typeof own.postMessage === 'function' && typeof own.addEventListener === 'function' && typeof own.document === 'undefined' ? own : null;
};
const described = error => ({name: String(error?.name ?? 'Error'), ...(typeof error?.code === 'string' ? {code: error.code} : {}), message: String(error?.message ?? error)});

export function serveHelper(load, port = helperPort()) {
  if (!port || typeof port.postMessage !== 'function') return;
  disableEntropyKernels();
  const fatal = error => setTimeout(() => { throw error; });
  const post = (reply, transfer, answer) => { try { port.postMessage(reply, transfer); } catch (error) { port.postMessage(answer(error)); } };
  const loaded = Promise.resolve().then(load);
  loaded.catch(fatal);
  const ok = loaded.then(() => true, () => false);
  let order = Promise.resolve();
  const next = step => { order = order.then(async () => { if (await ok) await step(await loaded); }).catch(fatal); };
  async function whole({id, task}, {run}) {
    holdEntropy(lendEntropy);
    try {
      const result = await run(task.operation, task.input, task.options, {maxPixels: task.maxPixels, webgpu: task.webgpu, onProgress: progress => port.postMessage({id, progress})});
      post({id, result}, ArrayBuffer.isView(result) ? [result.buffer] : [], error => ({id, error: described(error)}));
    } catch (error) { port.postMessage({id, error: described(error)}); }
    finally { releaseEntropy(); }
  }
  const asked = new Map();
  let asks = 0;
  const relayOf = id => request => new Promise(resolve => { const ask = ++asks; asked.set(ask, resolve); port.postMessage({id, gpu: request, ask}); });
  const serve = data => {
    if (data?.gpuAnswer !== undefined) { const resolve = asked.get(data.ask); asked.delete(data.ask); resolve?.(data.gpuAnswer); return; }
    if ((typeof __RAPIER_JXL_TEACH__ === 'undefined' || __RAPIER_JXL_TEACH__ === true) && (data?.kernels !== undefined || data?.task !== undefined || data?.split !== undefined)) {
      if (data.smallPics === false) globalThis.__RAPIER_JXL_SMALL_PICTURES = false;
      else if (globalThis.__RAPIER_JXL_SMALL_PICTURES !== undefined) delete globalThis.__RAPIER_JXL_SMALL_PICTURES;
      if (data.jpegRecomp === false) globalThis.__RAPIER_JXL_JPEG_RECOMPRESS = false;
      else if (globalThis.__RAPIER_JXL_JPEG_RECOMPRESS !== undefined) delete globalThis.__RAPIER_JXL_JPEG_RECOMPRESS;
      if (data.CHROMA_SCALE === false) globalThis.__RAPIER_JXL_CHROMA_SCALE = false;
      else if (globalThis.__RAPIER_JXL_CHROMA_SCALE !== undefined) delete globalThis.__RAPIER_JXL_CHROMA_SCALE;
      if (data.CHROMA_DZ === false) globalThis.__RAPIER_JXL_CHROMA_DZ = false;
      else if (globalThis.__RAPIER_JXL_CHROMA_DZ !== undefined) delete globalThis.__RAPIER_JXL_CHROMA_DZ;
    }
    if (data?.kernels !== undefined && data.input === undefined && data.task === undefined) {
      next(() => { if (data.wasmModules) seedModules(data.wasmModules); ensureKernels(); });
      return;
    }
    if (data?.task?.kind === 'whole') { order.then(async () => { if (await ok) await whole(data, await loaded); }).catch(fatal); return; }
    if (data?.split !== undefined) {
      const answer = error => ({split: data.split, key: data.key, ticket: data.ticket, error: described(error)});
      next(({serveSplit}) => {
        let reply, transfer = [];
        try { [reply, transfer] = serveSplit(data); } catch (error) { reply = answer(error); }
        post(reply, transfer, answer);
      });
      return;
    }
    next(async ({serveParallel}) => {
      let reply;
      if (!serveParallel) { if (data?.drop === null) reply = [{dropped: true}, []]; else if (data?.task === undefined) return; else reply = [{id: data?.id, error: described(Object.assign(new Error('helper-runtime:task'), {code: 'JXL_INTERNAL'}))}, []]; }
      else try { reply = serveParallel(data, relayOf(data?.id)); if (reply?.then) reply = await reply; } catch (error) { reply = [{id: data?.id, error: described(error)}, []]; }
      if (reply) post(reply[0], reply[1], error => ({id: data?.id, error: described(error)}));
    });
  };
  if (port.on) port.on('message', serve); else port.onmessage = event => serve(event.data);
  loaded.then(({name, protocol}) => port.postMessage({ready: true, ...(name && {module: name}), ...(protocol && {protocol})}), () => {});
}
