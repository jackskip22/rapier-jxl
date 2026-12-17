// SPDX-License-Identifier: MIT
import {METER} from './look-table.mjs';
import {unifiedMeterBands, unifiedMeterBandBytes, unifiedMeterStripMaskBytes, prepareMeter, planPyramid25, unifiedMeterJoin} from './unified-meter.mjs';
import {unifiedMeterRegionSpan} from './unified-meter.mjs';
import {makeStripTask, stripSpan, stripRanges, copyStripLayout, copyStripOptions, orderedStripParts, stripReplyValid, runStripTask,
  TOP_LEVEL} from './unified-meter-strip-transport.mjs';
import {configuredUnifiedLookScale} from './unified-look-scale.mjs';
import {fault} from './fault.mjs';
import {rebuildRows} from './band-rows.mjs';
import {sharedReply, readReply} from './photo-look-reply.mjs';
import {startWorker, endOnClose} from './v7/worker-start.mjs';
import {prepareKernels} from './kernels.mjs';
import {prepareRebuildKernels} from './rebuild-kernels.mjs';
import {suppliedWasm} from './wasm-modules.mjs';

export const lookOf = jod => configuredUnifiedLookScale().toLook(jod);
export const jodAt = look => configuredUnifiedLookScale().toJod(look);
export const prepareMeterLook = () => { configuredUnifiedLookScale(); return prepareMeter(); };

const checkLinear = (planes, pixels) => {
  if (!Array.isArray(planes) || planes.length !== 3 ||
      planes.some(p => !(p instanceof Float32Array || p instanceof Float64Array) || p.length !== pixels))
    throw new TypeError('Linear meter input needs three Float32 or Float64 planes in normalized linear-srgb');
  return {colorSpace: 'linear-srgb', planes};
};

export function meterScorer(given, width, height, linearInput = false) {
  const ref = given?.planes ? {...given, planes: given.planes.map(p => p.slice())} : ArrayBuffer.isView(given) ? given.slice() : given;
  const pixels = width * height, pyrHeight = planPyramid25(width, height, METER.display.ppd).pyrHeight;
  const streams = [null, null], done = [false, false];
  let released = false;
  const slice = (input, y, count) => input?.planes
    ? {colorSpace: 'linear-srgb', planes: input.planes.map(p => p.subarray(y * width, (y + count) * width))}
    : (input instanceof Uint8Array || input instanceof Uint8ClampedArray) && (input.length === pixels * 4 || input.length === pixels * 3)
      ? input.subarray(y * (input.length / height), (y + count) * (input.length / height))
      : input;
  const run = (slot, shown) => {
    if (released) throw new Error('unifiedMeterBands released');
    if (streams[slot] && done[slot]) streams[slot].rewind();
    else {
      streams[slot]?.release();
      streams[slot] = unifiedMeterBands(width, height, {...METER, bandRows: 64, keepMasks: true,
        ...(linearInput && {linearInput: true}), ...(slot && {coarse: true})});
    }
    done[slot] = false;
    for (let y = 0; y < height; y += 64) {
      const count = Math.min(64, height - y);
      streams[slot].push(y, count, slice(ref, y, count), slice(shown, y, count));
    }
    const jod = streams[slot].finish().jod;
    done[slot] = true;
    return jod;
  };
  return {
    score: shown => run(0, shown),
    scoreBounded(shown, minJod) {
      if (minJod > 0 && pyrHeight) {
        const upper = run(1, shown);
        if (upper < minJod) return {jod: upper, earlyExit: true};
      }
      return {jod: run(0, shown), earlyExit: false};
    },
    release() { released = true; for (let i = 0; i < 2; i++) { streams[i]?.release(); streams[i] = null; done[i] = false; } },
  };
}

export function meterReference(rgba, width, height) {
  configuredUnifiedLookScale();
  const meter = meterScorer(rgba, width, height);
  return {read: shown => lookOf(meter.score(shown)), release() { meter.release(); }};
}

export function meterReferenceLinear(planes, width, height) {
  configuredUnifiedLookScale();
  const pixels = width * height, ref = checkLinear(planes, pixels);
  const meter = meterScorer(ref, width, height, true);
  return {
    read: shown => lookOf(meter.score(shown)),
    readLinear: shown => lookOf(meter.score(checkLinear(shown, pixels))),
    release() { meter.release(); },
  };
}

const TILE = Object.freeze({side: 1024, under: 0.49, join: 8});
const tileEdges = n => { const at = []; for (let s = 0; s < n; s += TILE.side) at.push(s); if (at.length > 1 && n - at.at(-1) < TILE.join) at.pop(); return at; };
const tilePool = (width, height) => {
  const xs = tileEdges(width), ys = tileEdges(height);
  return xs.length * ys.length > 1 ? {xs, ys} : null;
};
const wholeOptions = (width, height, keepMasks) => {
  const poolTiles = tilePool(width, height);
  return {...METER, bandRows: 64, keepMasks, ...(poolTiles && {poolTiles})};
};

export const meterTiles = (width, height) => {
  const xs = tileEdges(width), ys = tileEdges(height);
  return ys.flatMap((y0, i) => xs.map((x0, j) => ({x0, y0, tw: (j + 1 < xs.length ? xs[j + 1] : width) - x0, th: (i + 1 < ys.length ? ys[i + 1] : height) - y0})));
};

export function meterWholeCacheBytes(width, height) {
  return unifiedMeterRegionSpan(unifiedMeterBandBytes(width, height, wholeOptions(width, height, true))) -
    unifiedMeterRegionSpan(unifiedMeterBandBytes(width, height, wholeOptions(width, height, false)));
}

let wholeHelpers = 0, meterFile = null;
export function useWholeHelpers(count, file = null) {
  const was = [wholeHelpers, meterFile];
  if (Array.isArray(count)) [count, file] = count;
  wholeHelpers = file && Number.isSafeInteger(count) && count > 0 ? Math.min(count, 16) : 0;
  meterFile = wholeHelpers ? file : null;
  return was;
}
const PART_MS = 120000, HELPED_PIXELS = 2 << 20;
let readings = 0;
const pools = new Map();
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
export async function warmWholeHelpers(pixels) {
  const count = wholeHelpers, file = meterFile;
  if (!count || !file || !(pixels >= HELPED_PIXELS) || !mayWait()) return;
  await Promise.all([prepareMeterLook(), prepareKernels(), prepareRebuildKernels()]);
  const pool = startPool(file, count);
  if (!pool) return;
  for (const end = Date.now() + 30000; Atomics.load(pool.signal, 1) < pool.workers.length && Date.now() < end;)
    await new Promise(resolve => setTimeout(resolve, 2));
}
function startPool(file, count) {
  const key = poolKey(file);
  let pool = pools.get(key);
  if (pool && pool.workers.length >= count) return pool;
  try {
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
export const meterThreads = () => [...pools.values()].reduce((n, p) => n + p.workers.length, 0);
endOnClose(() => {
  const ending = [];
  for (const pool of pools.values()) {
    Atomics.store(pool.signal, 1, -1); Atomics.add(pool.signal, 0, 1); Atomics.notify(pool.signal, 0);
    for (const worker of pool.workers) ending.push(worker.end());
  }
  pools.clear();
  return Promise.allSettled(ending);
});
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

export function meterWhole(rgba, width, height, keepMasks = false) {
  configuredUnifiedLookScale();
  let meter = null, generation = 0, wholeDone = false, last = null;
  const tiled = tilePool(width, height) !== null;
  const layout = planPyramid25(width, height, METER.display.ppd), helpers = wholeHelpers;
  const pool = helpers && width * height >= HELPED_PIXELS && layout.pyrHeight > TOP_LEVEL ? poolOf(helpers) : null;
  if (pool) return helpedWhole(rgba, width, height, pool, helpers, copyStripLayout(layout, width, height), tiled);
  return {
    begin() {
      if (meter && wholeDone) meter.rewind();
      else { meter?.release(); meter = unifiedMeterBands(width, height, wholeOptions(width, height, keepMasks)); }
      wholeDone = false;
      const current = ++generation;
      let next = 0, finished = false, released = false, result;
      const check = () => {
        if (released || current !== generation || !meter) throw fault('JXL_INTERNAL', 'photo-look:whole-released');
      };
      return {
        push(y, rows, parts) {
          check();
          const part = parts?.[0];
          if (finished || !Number.isSafeInteger(y) || !Number.isSafeInteger(rows) || y !== next || rows < 1 || y + rows > height ||
              !(part instanceof Uint8Array || part instanceof Uint8ClampedArray) || part.length < rows * width * 4)
            throw fault('JXL_INTERNAL', 'photo-look:whole-rows');
          for (let offset = 0; offset < rows; offset += 64) {
            const count = Math.min(64, rows - offset), start = (y + offset) * width * 4;
            meter.push(y + offset, count, rgba.subarray(start, start + count * width * 4),
              part.subarray(offset * width * 4, (offset + count) * width * 4));
          }
          next += rows;
        },
        finish() {
          check();
          if (next !== height) throw fault('JXL_INTERNAL', 'photo-look:whole-incomplete');
          if (!finished) {
            const read = meter.finish(), all = result = lookOf(read.jod); wholeDone = true;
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
    get memoryBytes() { return meter?.memoryBytes ?? 0; },
    get last() { return last; },
    release() { meter?.release(); meter = null; generation++; },
  };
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

let sampleSlots = 0;
export function sampleThreads(pixels) {
  const helpers = wholeHelpers;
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
