// SPDX-License-Identifier: MIT
import {unifiedMeterBands, prepareMeter} from './unified-meter.mjs';
import {runStripTask, makeStripTask} from './unified-meter-strip-transport.mjs';
import {prepareKernels, ensureKernels} from './kernels.mjs';
import {prepareRebuildKernels} from './rebuild-kernels.mjs';
import {rebuildRows} from './band-rows.mjs';
import {rebuildPicture} from './photo-rebuild.mjs';
import {meterReference, prepareMeterLook} from './photo-look-meter.mjs';
import {writeReply} from './photo-look-reply.mjs';
import {seedModules} from './wasm-modules.mjs';

const nodePort = () => { try { return globalThis.process?.getBuiltinModule?.('node:worker_threads')?.parentPort ?? null; } catch { return null; } };

export function serveMeter() {
  const port = nodePort() ?? globalThis;
  let signal = null, ready = null;
  const refs = new Map();
  const ensureReady = () => ready ||= Promise.all([prepareMeter(), prepareMeterLook(), prepareKernels(), prepareRebuildKernels()]).then(() => ensureKernels());
  const stripTask = ({span, layout, options, ref, masks, rebuild, rows}) => {
    const pictureRows = rows ?? rebuildRows((m => at => m.get(at))(new Map(rebuild.strips)), span.width, span.height, span.inputY0, span.inputY1, rebuild.step);
    return makeStripTask({...span, layout, options, referenceRows: ref, pictureRows, masks, wantMasks: !masks});
  };
  const sampled = ({slot, ref, tw, th, image, dx, dy, winWidth}) => {
    let kept = refs.get(slot);
    if (!kept) refs.set(slot, kept = {ref: meterReference(ref, tw, th), shown: new Uint8Array(tw * th * 4)});
    const rgba = rebuildPicture(image, {views: true}).rgba;
    for (let r = 0; r < th; r++) kept.shown.set(rgba.subarray(((dy + r) * winWidth + dx) * 4, ((dy + r) * winWidth + dx + tw) * 4), r * tw * 4);
    return kept.ref.read(kept.shown);
  };
  const answer = message => {
    const {reply} = message;
    let value;
    try { value = message.sample ? sampled(message.sample) : runStripTask(message.task ?? stripTask(message), {unifiedMeterBands}); }
    catch { value = undefined; }
    writeReply(reply, value);
    if (signal) { Atomics.add(signal, 0, 1); Atomics.notify(signal, 0); }
  };
  const take = event => {
    const message = event?.data ?? event;
    if (!message || typeof message !== 'object') return;
    if (message.kind === 'meter-init') {
      if (message.wasmModules) try { seedModules(message.wasmModules); } catch {}
      signal = new Int32Array(message.signal);
      ensureReady().then(() => { Atomics.add(signal, 1, 1); Atomics.notify(signal, 0); });
      return;
    }
    if (message.kind === 'meter-drop') { refs.get(message.slot)?.ref.release(); refs.delete(message.slot); return; }
    if (message.kind === 'meter-task') ensureReady().then(() => answer(message));
  };
  if (typeof port.on === 'function') port.on('message', take); else port.addEventListener('message', take);
}
