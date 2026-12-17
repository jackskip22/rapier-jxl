// SPDX-License-Identifier: MIT
import {METER} from './look-table.mjs';
import {unifiedMeterBands, unifiedMeterBandBytes, unifiedMeterRegionSpan, prepareMeter, planPyramid25} from './unified-meter.mjs';
import {configuredUnifiedLookScale} from './unified-look-scale.mjs';
import {fault} from './fault.mjs';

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

export const TILE = /* @__PURE__ */ Object.freeze({side: 1024, under: 0.49, join: 8});
const tileEdges = n => { const at = []; for (let s = 0; s < n; s += TILE.side) at.push(s); if (at.length > 1 && n - at.at(-1) < TILE.join) at.pop(); return at; };
export const tilePool = (width, height) => {
  const xs = tileEdges(width), ys = tileEdges(height);
  return xs.length * ys.length > 1 ? {xs, ys} : null;
};
export const wholeOptions = (width, height, keepMasks) => {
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

let wholeHelpers = null;
export function setWholeHelpers(runner) {
  const was = wholeHelpers;
  wholeHelpers = runner;
  return was;
}

export function meterWhole(rgba, width, height, keepMasks = false) {
  configuredUnifiedLookScale();
  let meter = null, generation = 0, wholeDone = false, last = null;
  const tiled = tilePool(width, height) !== null;
  if (wholeHelpers) {
    const helped = wholeHelpers(rgba, width, height, tiled);
    if (helped) return helped;
  }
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
