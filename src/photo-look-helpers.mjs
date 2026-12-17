// SPDX-License-Identifier: MIT
import {METER} from './look-table.mjs';
import {TILE, tilePool, wholeOptions, lookOf, prepareMeterLook, setWholeHelpers} from './photo-look-meter.mjs';
import {unifiedMeterBands, unifiedMeterStripMaskBytes, planPyramid25, unifiedMeterJoin} from './unified-meter.mjs';
import {makeStripTask, stripSpan, stripRanges, copyStripLayout, copyStripOptions, orderedStripParts, stripReplyValid, runStripTask,
  TOP_LEVEL} from './unified-meter-strip-transport.mjs';
import {fault} from './fault.mjs';
import {rebuildRows} from './band-rows.mjs';
import {sharedReply, readReply} from './photo-look-reply.mjs';
import {startWorker, endOnClose} from './v7/worker-start.mjs';
import {prepareKernels} from './kernels.mjs';
import {prepareRebuildKernels} from './rebuild-kernels.mjs';
import {suppliedWasm} from './wasm-modules.mjs';

const PART_MS = 120000, HELPED_PIXELS = 2 << 20;
let helperCount = 0, meterFile = null, closeRegistered = false, sampleSlots = 0;
const pools = /* @__PURE__ */ new Map();

const mayWait = () => {
  if (typeof SharedArrayBuffer !== 'function' || typeof Atomics?.wait !== 'function') return false;
  try { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 1, 0); return true; } catch { return false; }
};

function startMeter(file) {
  const threads = typeof Worker !== 'function' || typeof document === 'undefined' && typeof WorkerGlobalScope === 'undefined'
    ? (() => { try { return globalThis.process?.getBuiltinModule?.('node:worker_threads'); } catch { return undefined; } })() : undefined;
  if (threads?.Worker) {
    const worker = new threads.Worker(file.url(), {workerData: file.role});
    worker.unref?.(); worker.on('error', () => {});
    return {post: (message, transfer) => worker.postMessage(message, transfer), end: () => worker.terminate()};
  }
  const worker = startWorker(file);
  worker.addEventListener?.('error', () => {});
  return {post: (message, transfer) => worker.postMessage(message, transfer), end: () => worker.terminate()};
}

const poolKey = file => file.role + ' ' + String(file.url());
function poolOf(count) {
  const pool = meterFile ? pools.get(poolKey(meterFile)) : null;
  return pool && pool.workers.length >= count && Atomics.load(pool.signal, 1) >= pool.workers.length ? pool : null;
}

function registerClose() {
  if (closeRegistered) return;
  closeRegistered = true;
  endOnClose(() => {
    const ending = [];
    for (const pool of pools.values()) {
      Atomics.store(pool.signal, 1, -1); Atomics.add(pool.signal, 0, 1); Atomics.notify(pool.signal, 0);
      for (const worker of pool.workers) ending.push(worker.end());
    }
    pools.clear();
    return Promise.allSettled(ending);
  });
}

function startPool(file, count) {
  const key = poolKey(file);
  let pool = pools.get(key);
  if (pool && pool.workers.length >= count) return pool;
  try {
    registerClose();
    const wasmModules = suppliedWasm(false);
    pool ??= {signal: new Int32Array(new SharedArrayBuffer(8)), workers: []};
    while (pool.workers.length < count) {
      const worker = startMeter(file);
      worker.post({kind: 'meter-init', signal: pool.signal.buffer, wasmModules});
      pool.workers.push(worker);
    }
    pools.set(key, pool);
    return pool;
  } catch { return null; }
}

const runHelped = (rgba, width, height, tiled) => {
  if (!helperCount || width * height < HELPED_PIXELS) return null;
  const layout = planPyramid25(width, height, METER.display.ppd);
  if (layout.pyrHeight <= TOP_LEVEL) return null;
  const pool = poolOf(helperCount);
  return pool ? helpedWhole(rgba, width, height, pool, helperCount, copyStripLayout(layout, width, height), tiled) : null;
};

export function useWholeHelpers(count, file = null) {
  const was = [helperCount, meterFile];
  if (Array.isArray(count)) [count, file] = count;
  helperCount = file && Number.isSafeInteger(count) && count > 0 ? Math.min(count, 16) : 0;
  meterFile = helperCount ? file : null;
  setWholeHelpers(helperCount ? runHelped : null);
  return was;
}

export async function warmWholeHelpers(pixels) {
  const count = helperCount, file = meterFile;
  if (!count || !file || !(pixels >= HELPED_PIXELS) || !mayWait()) return;
  await Promise.all([prepareMeterLook(), prepareKernels(), prepareRebuildKernels()]);
  const pool = startPool(file, count);
  if (!pool) return;
  for (const end = Date.now() + 30000; Atomics.load(pool.signal, 1) < pool.workers.length && Date.now() < end;)
    await new Promise(resolve => setTimeout(resolve, 2));
}

export const meterThreads = () => [...pools.values()].reduce((n, p) => n + p.workers.length, 0);

function waitFor(signal, ready, ms) {
  const end = Date.now() + ms;
  for (;;) {
    const seen = Atomics.load(signal, 0);
    if (ready()) return true;
    if (Atomics.load(signal, 1) < 0) return false;
    const left = end - Date.now();
    if (left <= 0) return false;
    Atomics.wait(signal, 0, seen, Math.min(left, 1000));
  }
}

function partBytes(width, height, span, columns, wantMasks) {
  const rows = b => (span.to === height ? Math.ceil(height / 2 ** b) : span.to >> b) - (span.from >> b);
  let bytes = 1 << 17;
  bytes += 2 * 3 * rows(TOP_LEVEL) * Math.ceil(width / 2 ** TOP_LEVEL) * 4 + 64;
  for (let b = 0; b < TOP_LEVEL; b++) bytes += (3 * rows(b) * 8 + 8) * (1 + columns);
  if (wantMasks) bytes += unifiedMeterStripMaskBytes(width, height, span.from, span.to).reduce((sum, n) => sum + n + 8, 0);
  return bytes;
}

function helpedWhole(rgba, width, height, pool, helpers, layout, tiled) {
  const options = copyStripOptions({...wholeOptions(width, height, false), bandRows: 64, keepMasks: false});
  const ranges = stripRanges(height).map(({from, to}) => stripSpan(width, height, from, to));
  const masks = new Array(ranges.length).fill(null);
  let generation = 0, last = null, shown = null;
  return {
    begin() {
      const current = ++generation;
      const {signal, workers} = pool, parts = new Array(ranges.length), sent = new Array(ranges.length).fill(null);
      let next = 0, finished = false, released = false, result, dispatched = 0;
      const columns = tiled ? tilePool(width, height).xs.length : 0;
      const post = (k, message, transfer) => {
        const reply = sharedReply(partBytes(width, height, ranges[k], columns, !masks[k]));
        sent[k] = {reply, shape: null};
        workers[k % Math.min(helpers, workers.length)].post({kind: 'meter-task', reply, ...message}, transfer);
        dispatched++;
      };
      let step = 0;
      const coeff = new Map();
      const needs = k => {
        const {inputY0, inputY1} = ranges[k], lo = Math.max(0, Math.floor(inputY0 / 64) * 64 - 64), hi = Math.min(height, Math.ceil(inputY1 / 64) * 64 + 64);
        const out = []; for (let at = lo; at < hi; at += 64) out.push(at); return out;
      };
      const refRows = k => rgba.slice(ranges[k].inputY0 * width * 4, ranges[k].inputY1 * width * 4);
      const sendStrips = k => {
        const ref = refRows(k);
        post(k, {rebuild: {strips: needs(k).map(a => [a, coeff.get(a)]), step}, span: ranges[k], layout, options, ref, masks: masks[k]}, [ref.buffer]);
      };
      const localRows = k => rebuildRows(a => coeff.get(a), width, height, ranges[k].inputY0, ranges[k].inputY1, step);
      const check = () => { if (released || current !== generation) throw fault('JXL_INTERNAL', 'photo-look:whole-released'); };
      const taskOf = (k, shape = false) => makeStripTask({...ranges[k], layout, options,
        referenceRows: rgba.subarray(ranges[k].inputY0 * width * 4, ranges[k].inputY1 * width * 4),
        pictureRows: shape ? new Uint8Array((ranges[k].inputY1 - ranges[k].inputY0) * width * 4) : step ? localRows(k)
          : shown.subarray(ranges[k].inputY0 * width * 4, ranges[k].inputY1 * width * 4),
        masks: masks[k], wantMasks: !masks[k]});
      const send = k => { const task = taskOf(k); post(k, {task}, [task.payload]); };
      const keep = (k, part) => {
        if (part.masks && !masks[k]) { const want = unifiedMeterStripMaskBytes(width, height, ranges[k].from, ranges[k].to);
          if (part.masks.every((m, b) => m.length === want[b])) masks[k] = part.masks; }
        const {masks: _kept, ...scored} = part;
        parts[k] = scored;
      };
      const settled = new Array(ranges.length).fill(false);
      const take = () => {
        for (let k = 0; k < ranges.length; k++) if (sent[k] && !settled[k]) {
          const part = readReply(sent[k].reply);
          if (part === 0) continue;
          settled[k] = true;
          if (part && stripReplyValid(taskOf(k, true), part)) keep(k, part);
        }
      };
      return {
        pushStrip(at, strip, rowStep) {
          check();
          if (at === null) { if (next) return false; step = rowStep; return true; }
          coeff.set(at, strip);
          while (dispatched < ranges.length && sent[dispatched] === null && needs(dispatched).every(a => coeff.has(a))) { const was = dispatched; sendStrips(was); if (dispatched === was) break; }
          if (at + 64 >= height) next = height;
        },
        push(y, rows, list) {
          check();
          if (step) throw fault('JXL_INTERNAL', 'photo-look:whole-rows');
          const part = list?.[0];
          if (finished || !Number.isSafeInteger(y) || !Number.isSafeInteger(rows) || y !== next || rows < 1 || y + rows > height ||
              !(part instanceof Uint8Array || part instanceof Uint8ClampedArray) || part.length < rows * width * 4)
            throw fault('JXL_INTERNAL', 'photo-look:whole-rows');
          shown ??= new Uint8Array(width * height * 4);
          shown.set(part.subarray(0, rows * width * 4), y * width * 4);
          next += rows;
          while (dispatched < ranges.length && ranges[dispatched].inputY1 <= next && sent[dispatched] === null) { const was = dispatched; send(was); if (dispatched === was) break; }
        },
        finish() {
          check();
          if (next !== height) throw fault('JXL_INTERNAL', 'photo-look:whole-incomplete');
          if (!finished) {
            for (let k = dispatched; k < ranges.length; k++) (step ? sendStrips : send)(k);
            waitFor(signal, () => { take(); return settled.every(Boolean); }, PART_MS);
            take();
            for (let k = 0; k < ranges.length; k++) if (!parts[k]) keep(k, runStripTask(taskOf(k), {unifiedMeterBands}));
            const read = unifiedMeterJoin(orderedStripParts(parts, width, height, layout), width, height, options);
            const all = result = lookOf(read.jod);
            const tileLooks = tiled ? read.tileJods.flat().map(lookOf) : [all];
            if (tiled) result = Math.min(result, Math.min(...tileLooks) + TILE.under);
            last = {whole: all, tiles: tileLooks};
            finished = true;
          }
          return [result];
        },
        release() { released = true; },
      };
    },
    get memoryBytes() { return shown?.byteLength ?? 0; },
    get last() { return last; },
    release() { shown = null; masks.fill(null); generation++; },
  };
}

export function sampleThreads(pixels) {
  const helpers = helperCount;
  if (!helpers || pixels < HELPED_PIXELS) return null;
  const pool = poolOf(helpers);
  if (!pool) return null;
  const {signal, workers} = pool, count = Math.min(helpers, workers.length), placed = new Map();
  let jobs = [];
  return {
    slot(refPixels, tw, th) { const slot = ++sampleSlots; placed.set(slot, {at: placed.size % count, refPixels, tw, th, sent: false}); return slot; },
    post(slot, image, dx, dy, winWidth) {
      const p = placed.get(slot), reply = sharedReply(64);
      workers[p.at].post({kind: 'meter-task', reply, sample: {slot, ...(!p.sent && {ref: p.refPixels}), tw: p.tw, th: p.th, image, dx, dy, winWidth}});
      p.sent = true;
      jobs.push({reply, look: null, done: false});
    },
    wait() {
      const take = () => { for (const j of jobs) if (!j.done) { const v = readReply(j.reply); if (v !== 0) { j.done = true; j.look = Number.isFinite(v) ? v : null; } } };
      waitFor(signal, () => { take(); return jobs.every(j => j.done); }, PART_MS);
      take();
      const out = jobs.map(j => j.look); jobs = [];
      return out;
    },
    drop(slot) { const p = placed.get(slot); if (p?.sent) workers[p.at].post({kind: 'meter-drop', slot}); placed.delete(slot); },
  };
}
