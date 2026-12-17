// SPDX-License-Identifier: MIT
import {requireDecode as check, unpackSigned as signed} from './decode-bits.mjs';
import {readEntropy, readContextMap, readPermutation, modelSizes, writeModel, writeBlock, syncStream, STREAM_BLOCK_BYTES, HISTORY_BYTES} from './decode-entropy.mjs';
import {decodeModularStream} from './decode-modular.mjs';
import {ceilLog2, COEFF_NUM_NONZERO_CONTEXT, COEFF_FREQ_CONTEXT, QUANT_FIELD_MAX} from './decode-tables.mjs';
import {TRANSFORMS, prepareQuantParams} from './decode-strategies.mjs';
import {naturalOrder, ORDER_STRATEGY_BUCKETS as ORDER_IDS} from './coefficient-layout.mjs';
import {decodeKernels} from './decode-kernels.mjs';
import {renderVarBlock, cflMaps, blockTables, prepareLF, loadQuant, varBlockMeta} from './vardct-render.mjs';
import {scaledBasis, ensureAFV, restoreRows, restorationStages, restorePlanes} from './vardct-inverse.mjs';

const WIRE_ORDER = [1, 0, 2];
const FAMILY_IDS = [0, 1, 2, 3, 4, 5, 7, 9, 11, 12, 14, 18, 20, 21, 23, 24, 26];
const ORDER_SHAPES = [[1, 1], [1, 1], [2, 2], [4, 4], [2, 1], [4, 1], [4, 2], [8, 8], [8, 4], [16, 16], [16, 8], [32, 32], [32, 16]];
const DEFAULT_BIAS = [1 - .05465007330715401, 1 - .07005449891748593, 1 - .049935103337343655];
const DEFAULT_MATRICES = /* @__PURE__ */ FAMILY_IDS.map((id, family) => {
  const t = TRANSFORMS[id];
  return {width: Math.max(t.width, t.height), height: Math.min(t.width, t.height), input: {mode: 'library'}, family, matrices: null};
});
const OVERLAP = 16, SUB_ROWS = 32;

export function varDCTArenaCapacity(blocksH, blocksW = 32) {
  check(Number.isSafeInteger(blocksH) && blocksH > 0 && Number.isSafeInteger(blocksW) && blocksW > 0, 'Invalid JPEG XL block dimensions.');
  return 3 * Math.min(32, blocksW) * Math.min(32, blocksH) * 64;
}

export function readVarDCTGlobal(r) {
  const globalScale = r.u32([[11, 1], [11, 2049], [12, 4097], [16, 8193]]);
  const quantLF = r.u32([[0, 16], [5, 1], [8, 1], [16, 1]]);
  const lfThresholds = [[], [], []], qfThresholds = [];
  let map;
  if (r.read(1)) {
    const y = [0, 1, 2, 2, 3, 3, 4, 5, 6, 6, 6, 6, 6];
    const chroma = [7, 8, 9, 9, 10, 11, 12, 13, 14, 14, 14, 14, 14];
    map = Uint8Array.from([...y, ...chroma, ...chroma]);
  } else {
    let bins = 1;
    for (const values of lfThresholds) {
      const count = r.read(4); bins *= count + 1;
      for (let i = 0; i < count; i++) values.push(signed(r.u32([[4, 0], [8, 16], [16, 272], [32, 65808]])));
    }
    const count = r.read(4); bins *= count + 1;
    for (let i = 0; i < count; i++) qfThresholds.push(1 + r.u32([[2, 0], [3, 4], [5, 12], [8, 44]]));
    check(bins <= 64, 'Too many JPEG XL block context bins.', r);
    map = readContextMap(r, bins * 39);
  }
  let clusters = 1;
  for (const value of map) clusters = Math.max(clusters, value + 1);
  check(clusters <= 16, 'Too many JPEG XL block contexts.', r);
  const correlation = {factor: 84, baseX: 0, baseB: 1, lfX: 128, lfB: 128};
  if (!r.read(1)) {
    correlation.factor = r.u32([[0, 84], [0, 256], [8, 2], [16, 258]]);
    correlation.baseX = r.f16(); correlation.baseB = r.f16();
    check(Math.abs(correlation.baseX) <= 4 && Math.abs(correlation.baseB) <= 4, 'Invalid JPEG XL color correlation.', r);
    correlation.lfX = r.read(8); correlation.lfB = r.read(8);
  }
  return {globalScale, quantLF, lfThresholds, qfThresholds, map, clusters, correlation};
}

function readMatrixDescriptor(r, family, state) {
  const id = FAMILY_IDS[family], transform = TRANSFORMS[id], width = Math.max(transform.width, transform.height), height = Math.min(transform.width, transform.height);
  const mode = r.read(3), vector = count => Array.from({length: 3}, () => Array.from({length: count}, () => r.f16()));
  const bands = () => { const values = vector(r.read(4) + 1); for (const v of values) v[0] *= 64; return values; };
  check(mode < 1 || mode > 5 || width * height === 64, 'Invalid JPEG XL quantization mode for transform.');
  if (mode === 7) {
    const denominator = r.f16(); check(denominator > 0, 'Invalid JPEG XL raw quantization multiplier.');
    const channels = decodeModularStream(r, Array.from({length: 3}, () => ({width: height, height: width})), {
      globalTree: state.globalTree, bitDepth: state.bitDepth, level: state.level, groupDim: 256,
      streamIndex: 1 + state.numLFGroups * 3 + family,
      maxModularWork: state.maxModularWork, modularWork: state.modularWork,
    });
    const matrices = channels.map(ch => Float32Array.from(ch.data, v => {
      const weight = Math.fround(v * denominator), inverse = Math.fround(1 / weight);
      check(inverse >= Math.fround(1e-8) && inverse < 1e8, 'Invalid JPEG XL raw quantization weight.'); return weight;
    }));
    return {width, height, matrices};
  }
  const input = {mode: ['library', 'identity', 'dct2', 'dct4', 'dct4x8', 'afv', 'dct'][mode]};
  if (mode === 1 || mode === 2) { input.weights = vector(mode === 1 ? 3 : 6); for (const v of input.weights) for (let i = 0; i < v.length; i++) v[i] *= 64; }
  else if (mode === 3) { input.multipliers = vector(2); input.bands = bands(); }
  else if (mode === 4) { input.multipliers = vector(1).map(v => v[0]); input.bands = bands(); }
  else if (mode === 5) {
    input.weights = vector(9); for (const v of input.weights) for (let i = 0; i < 6; i++) v[i] *= 64;
    input.bands4x8 = bands(); input.bands4x4 = bands();
  } else if (mode === 6) input.bands = bands();
  return {width, height, input, family, matrices: null};
}

const LIBRARY_MATRICES = /* @__PURE__ */ new Map();
function expandMatrix(descriptor) {
  if (!descriptor.matrices) {
    const {input, width, height, family} = descriptor, key = input.mode === 'library' ? family + ',' + width + ',' + height : null;
    descriptor.matrices = LIBRARY_MATRICES.get(key) ?? prepareQuantParams(input, width, height, family).weights.map(p => Float32Array.from(p, value => 1 / value));
    if (key) LIBRARY_MATRICES.set(key, descriptor.matrices);
  }
  return descriptor.matrices;
}

export function createVarDCT({width, height, header, global, lfDequant, bitDepth = 8, globalTree = null, imageHeader = {}, maxModularWork = 536870912, modularWork = {remaining: maxModularWork}, band = null, lfOnly = false, eager: allowEager = false, maxSection = 0}) {
  check(Number.isSafeInteger(width) && Number.isSafeInteger(height) && width > 0 && height > 0, 'Invalid JPEG XL VarDCT dimensions.');
  const sample = header.jpegUpsampling || [0, 0, 0];
  const hs = sample.map(v => v === 1 || v === 2 ? 1 : 0), vs = sample.map(v => v === 1 || v === 3 ? 1 : 0);
  const maxH = Math.max(...hs), maxV = Math.max(...vs), hshift = hs.map(v => maxH - v), vshift = vs.map(v => maxV - v), is444 = !hshift.some(Boolean) && !vshift.some(Boolean);
  const blocksW = Math.ceil(width / (8 << maxH)) << maxH, blocksH = Math.ceil(height / (8 << maxV)) << maxV;
  const groupsX = Math.ceil(width / 256), groupsY = Math.ceil(height / 256), numGroups = groupsX * groupsY;
  const lfGroupsX = Math.ceil(width / 2048), lfGroupsY = Math.ceil(height / 2048), numLFGroups = lfGroupsX * lfGroupsY;
  const left = band?.left ?? 0, right = band?.right ?? groupsX, ox = left * 32, BW = Math.min(blocksW, right * 32) - ox, W = Math.min(width, right * 256) - ox * 8;
  const dcWidth = hshift.map(s => BW >> s), dcHeight = vshift.map(s => blocksH >> s);
  const dcLen = [dcWidth[0] * dcHeight[0], dcWidth[1] * dcHeight[1], dcWidth[2] * dcHeight[2]];
  const groupArenaLength = varDCTArenaCapacity(blocksH, BW);
  let dc = [new Int32Array(dcLen[0]), new Int32Array(dcLen[1]), new Int32Array(dcLen[2])];
  let low = [new Float32Array(dcLen[0]), new Float32Array(dcLen[1]), new Float32Array(dcLen[2])];
  const metadata = new Array(numLFGroups), blockGroups = Array.from({length: numGroups}, () => ({data: null, ac: null, count: 0}));
  const decodedLF = new Uint8Array(numLFGroups), decodedPass = [];
  let sigma = new Float32Array(BW * blocksH);
  const state = {width, height, header, global, lfDequant, bitDepth, level: imageHeader.level ?? 5, globalTree, maxModularWork, modularWork, numGroups, numLFGroups, groupsX, groupsY, lfGroupsX, lfGroupsY};
  let matrices = null, passes = null, numPresets = 0;
  const arenas = new Array(numGroups), freeArenas = [];
  const scratchCoeffs = [null, null, null];
  const scratchBlock = {id: 0, x: 0, y: 0, bw: 0, bh: 0, area: 0, multiplier: 0, lfGroup: 0, arena: null, coefficients: scratchCoeffs};

  function readLF(r, group, {decodeExtraLF} = {}) {
    check(Number.isInteger(group) && group >= 0 && group < numLFGroups && !decodedLF[group], 'Invalid or repeated JPEG XL LF group.');
    const bx = group % lfGroupsX * 256, by = Math.floor(group / lfGroupsX) * 256;
    const bw = Math.min(256, blocksW - bx), bh = Math.min(256, blocksH - by);
    if (!header.useLFFrame) {
      const precision = r.read(2), order = [1, 0, 2];
      const channels = decodeModularStream(r, order.map(c => ({width: bw >> hshift[c], height: bh >> vshift[c]})), {
        globalTree: state.globalTree, bitDepth, level: state.level, streamIndex: 1 + group, groupDim: 0,
        maxModularWork: state.maxModularWork, modularWork: state.modularWork, borrowOutput: true,
      });
      const kernels = decodeKernels();
      for (let channel = 0; channel < 3; channel++) {
        const c = order[channel], data = channels[channel].data, cw = bw >> hshift[c], ch = bh >> vshift[c];
        const scale = Math.fround(lfDequant[c] * (1 << (9 - precision)) / (global.globalScale * global.quantLF));
        const inW = data.buffer === kernels.buffer, at = inW ? data.byteOffset : kernels.reserve([data.length * 4], kernels.end)[0];
        const from = Math.max(bx, ox) >> hshift[c], to = Math.min(bx + bw, ox + BW) >> hshift[c], start = from - (bx >> hshift[c]), span = to - from;
        if (span > 0) for (let y = 0; y < ch; y++) dc[c].set(data.subarray(y * cw + start, y * cw + start + span), ((by >> vshift[c]) + y) * dcWidth[c] + from - (ox >> hshift[c]));
        if (!inW) new Int32Array(kernels.buffer, at, data.length).set(data);
        kernels.lfScale(data.length, at, scale);
        const scaled = new Float32Array(kernels.buffer, at, data.length);
        if (span > 0) for (let y = 0; y < ch; y++) low[c].set(scaled.subarray(y * cw + start, y * cw + start + span), ((by >> vshift[c]) + y) * dcWidth[c] + from - (ox >> hshift[c]));
      }
    }
    decodeExtraLF?.(r, group);
    const count = r.read(ceilLog2(bw * bh)) + 1;
    check(count <= bw * bh, 'JPEG XL transform count exceeds its LF group.');
    const cw = Math.ceil(Math.min(2048, width - bx * 8) / 64), ch = Math.ceil(Math.min(2048, height - by * 8) / 64);
    const values = decodeModularStream(r, [{width: cw, height: ch}, {width: cw, height: ch}, {width: count, height: 2}, {width: bw, height: bh}], {
      globalTree: state.globalTree, bitDepth, level: state.level, streamIndex: 1 + 2 * numLFGroups + group, groupDim: 0,
      maxModularWork: state.maxModularWork, modularWork: state.modularWork,
    });
    const xFromY = values[0].data, bFromY = values[1].data, info = values[2].data, sharpness = values[3].data;
    for (let mIdx = 0; mIdx < 2; mIdx++) {
      const map = mIdx ? bFromY : xFromY;
      for (let i = 0, n = map.length; i < n; i++) {
        const v = map[i];
        if ((v + 128) >>> 8) map[i] = v < -128 ? -128 : 127;
      }
    }
    const occupied = new Uint8Array(bw * bh), starts = is444 ? null : new Uint8Array(bw * bh);
    const epf = header.filter?.epf, epfIters = epf?.iters, epfBase = epfIters ? (epf.quantMul ?? .46) * 65536 / global.globalScale : 0;
    const epfLut = epf?.sharpLut || [0, 1 / 7, 2 / 7, 3 / 7, 4 / 7, 5 / 7, 6 / 7, 1];
    const bandFirst = band ? band.first : 0, bandEnd = band ? band.end : groupsY, oxEnd = ox + BW;
    let index = 0;
    for (let y = 0; y < bh; y++) {
      const rowBase = y * bw, gy = by + y, gyGroup = gy >> 5, rowActive = !lfOnly && gyGroup >= bandFirst && gyGroup < bandEnd;
      const gyRowBase = gyGroup * groupsX, sigRowBase = gy * BW - ox;
      for (let x = 0; x < bw; x++) {
        const basePos = rowBase + x;
        if (occupied[basePos]) continue;
        check(index < count, 'JPEG XL transform map does not cover its LF group.');
        const id = info[index], rawMul = info[count + index];
        const multiplier = 1 + (rawMul < 0 ? 0 : rawMul >= QUANT_FIELD_MAX ? QUANT_FIELD_MAX - 1 : rawMul);
        const gx = bx + x;
        if (id === 0) {
          occupied[basePos] = 1;
          if (epfIters) {
            const sharp = sharpness[basePos];
            if (sharp >>> 3) check(false, 'Invalid JPEG XL filter sharpness.');
            if (gx >= ox && gx < oxEnd) sigma[sigRowBase + gx] = (epfBase / multiplier) * epfLut[sharp];
          }
        } else {
          const transform = TRANSFORMS[id];
          check(transform, 'Invalid JPEG XL transform.');
          const w = transform.width >> 3, h = transform.height >> 3;
          check(x + w <= bw && y + h <= bh && (x & 31) + w <= 32 && (y & 31) + h <= 32, 'JPEG XL transform crosses its group.');
          const sigBase = epfIters ? epfBase / multiplier : 0;
          for (let dy = 0; dy < h; dy++) for (let dx = 0; dx < w; dx++) {
            const pos = (y + dy) * bw + x + dx;
            check(!occupied[pos], 'Overlapping JPEG XL transforms.'); occupied[pos] = 1;
            if (epfIters) {
              const sharp = sharpness[pos];
              if (sharp >>> 3) check(false, 'Invalid JPEG XL filter sharpness.');
              if (gx + dx >= ox && gx + dx < oxEnd) sigma[(gy + dy) * BW + gx + dx - ox] = sigBase * epfLut[sharp];
            }
          }
        }
        if (starts) starts[basePos] = 1;
        if (rowActive) {
          const gxGroup = gx >> 5;
          if (!band || (gxGroup >= left && gxGroup < right)) {
            const bg = blockGroups[gyRowBase + gxGroup];
            let d = bg.data, off = bg.count * 7;
            if (!d) {
              const capW = Math.min(32, blocksW - gxGroup * 32), capH = Math.min(32, blocksH - gyGroup * 32);
              d = bg.data = new Int32Array(capW * capH * 7);
            } else if (off >= d.length) { const next = new Int32Array(d.length * 2); next.set(d); d = bg.data = next; }
            d[off] = id; d[off + 1] = gx; d[off + 2] = gy; d[off + 3] = multiplier; d[off + 4] = -1; d[off + 5] = -1; d[off + 6] = -1;
            bg.count++;
          }
        }
        index++;
      }
    }
    check(index === count, 'Unused JPEG XL transform map entries.');
    metadata[group] = {xFromY, bFromY, width: cw, bw, bh, starts, bx, by};
    decodedLF[group] = 1;
  }

  function readHFGlobal(r) {
    check(matrices === null, 'Repeated JPEG XL HF global section.');
    const allDefault = r.read(1);
    matrices = allDefault ? DEFAULT_MATRICES : FAMILY_IDS.map((_, family) => readMatrixDescriptor(r, family, state));
    numPresets = r.read(ceilLog2(numGroups)) + 1;
    check(numPresets <= numGroups, 'Too many JPEG XL HF presets.');
    const count = header.passes?.count || 1;
    passes = Array.from({length: count}, () => {
      const used = r.u32([[0, 95], [0, 19], [0, 0], [13, 0]]), orders = ORDER_SHAPES.map(() => [null, null, null]);
      if (used) {
        const code = readEntropy(r, 8, {values: 3 * ORDER_SHAPES.reduce((sum, [w, h]) => sum + w * h * 64 + 1, 0)});
        for (let order = 0; order < 13; order++) if (used & (1 << order)) {
          const [w, h] = ORDER_SHAPES[order], size = w * h * 64, natural = naturalOrder(w, h);
          for (let c = 0; c < 3; c++) orders[order][c] = Uint32Array.from(readPermutation(code, size, w * h), i => natural[i]);
        }
        code.finish();
      }
      return {orders, entropy: readEntropy(r, 495 * numPresets * global.clusters)};
    });
    for (let p = 0; p < count; p++) decodedPass.push(new Uint8Array(numGroups));
    reserveKernelMemory();
  }

  let kernelRegions = null, entropyKernel = null, kernelWeights = null, kernelLF = null, kernelBlocks = null, boundBuf = null, eagerFastGroup = -1;
  const GROUP_FAULTS = {10: 'Invalid subsampled JPEG XL transform.', 11: 'Invalid JPEG XL block context.', 12: 'Invalid JPEG XL nonzero predictor.',
    13: 'JPEG XL nonzero count exceeds transform.', 14: 'JPEG XL coefficient overflows its range.', 15: 'JPEG XL coefficient count is incomplete.'};

  function bindRestorationViews(kernels) {
    const {at, canvasRows, subRows, subHeld, scratchSets, needRgbaScratch} = kernelRegions;
    const planes = (k, n) => [0, 1, 2].map(c => new Float32Array(kernels.buffer, at[k + c], n));
    prepared.canvas = planes(0, canvasRows * W);
    const pool = [];
    for (let i = 0; i < scratchSets; i++) pool.push(planes(3 + 3 * i, subHeld * W));
    for (let i = 0; i < kernelRegions.stages.length - 1; i++) prepared.restoration[i] = pool[i & 1];
    let k = 3 + 3 * scratchSets;
    const finalPlanes = planes(k, subRows * W);
    k += 3;
    const rgbaOff = needRgbaScratch ? at[k++] : (scratchSets ? pool[0][0].byteOffset : finalPlanes[0].byteOffset);
    prepared.restoration.kernel = {
      final: finalPlanes, ring: at[k], up: at[k + 1], down: at[k + 2], sigma: at[k + 3], args: at[k + 4],
      rgba: rgbaOff, rgbaBytes: subRows * W * 4,
    };
    if (band) band.kernel = prepared.restoration.kernel;
  }

  function syncViews() {
    const kernels = decodeKernels();
    if (boundBuf === kernels.buffer) return kernels;
    boundBuf = kernels.buffer;
    for (const s of freeArenas) if (s) s.data = new Int32Array(boundBuf, s.off, s.len);
    for (let g = 0; g < arenas.length; g++) if (arenas[g]) arenas[g].data = new Int32Array(boundBuf, arenas[g].off, arenas[g].len);
    if (prepared) {
      for (let c = 0; c < 3; c++) prepared.lf[c] = new Float32Array(boundBuf, prepared.lfOffsets[c], dcLen[c]);
      if (kernelRegions) bindRestorationViews(kernels);
    }
    return kernels;
  }

  function reserveKernelMemory() {
    const kernels = decodeKernels();
    const stages = restorationStages(header.filter), restoring = streams && (radius || band);
    const canvasRows = Math.min(height, 256 + OVERLAP), canvasPlane = canvasRows * W * 4;
    const subRows = Math.min(height, SUB_ROWS), subHeld = Math.min(height, SUB_ROWS + 2 * radius);
    const scratchSets = Math.min(2, Math.max(0, stages.length - 1));
    const needRgbaScratch = !!(band && scratchSets === 0);
    const rw = Math.min(136, W);
    const sigmaLength = Math.ceil(W / 8) * Math.ceil(height / 8);
    state.eager = !!(allowEager && restoring && passes.length === 1);
    const models = passes.map(p => p.entropy.model);
    const multiPass = passes.length > 1;
    const arenaCount = state.eager ? 1 : !multiPass ? right - left : 0;
    let totalMultiWords = 0;
    const multiGroupWords = multiPass ? new Int32Array(numGroups) : null;
    if (multiPass) {
      for (let g = 0; g < numGroups; g++) {
        const bg = blockGroups[g], d = bg.data, n = bg.count * 7;
        if (!n) continue;
        let words = 0;
        for (let p = 0; p < n; p += 7) { const t = TRANSFORMS[d[p]]; words += 3 * t.width * t.height; }
        words = Math.min(words, groupArenaLength);
        multiGroupWords[g] = words;
        totalMultiWords += words;
      }
    }
    const orderOffsets = new Int32Array(13).fill(-1);
    let orderPassBytes = 0;
    for (const bg of blockGroups) {
      const d = bg.data, n = bg.count * 7;
      for (let p = 0; p < n; p += 7) {
        const id = ORDER_IDS[d[p]];
        if (orderOffsets[id] < 0) { orderOffsets[id] = orderPassBytes; orderPassBytes += 3 * ORDER_SHAPES[id][0] * ORDER_SHAPES[id][1] * 256; }
      }
    }
    const thresholds = global.lfThresholds.flat().length + global.qfThresholds.length;
    const hfHistBytes = models.some(m => m.lz) ? Math.min(HISTORY_BYTES, (groupArenaLength + 3072) * 4) : 0;
    const restSizes = restoring ? [
      ...Array(3).fill(canvasPlane),
      ...Array(3 * scratchSets).fill(subHeld * W * 4),
      ...Array(3).fill(subRows * W * 4),
      ...(needRgbaScratch ? [subRows * W * 4] : []),
      21 * rw * 8, rw * 8, rw * 8, sigmaLength * 4, 32,
    ] : [];
    const reader = [STREAM_BLOCK_BYTES, maxSection + 16, hfHistBytes, ...models.flatMap(m => modelSizes(m)), passes.length * orderPassBytes, 1024,
      512, 32 * 32 * 48, 3 * 32 * 4, global.map.length * 4, thresholds * 8 + 64, ...dcLen.map(n => n * 4),
      (multiPass ? totalMultiWords : arenaCount * groupArenaLength) * 4];
    const sizes = [...restSizes, ...reader,
      matrices.reduce((n, m) => n + m.width * m.height * 12, 0),
      65536 + 3 * 1024 * 8, numLFGroups * 8192, ...(!streams || !radius && !band ? [0, 1, 2].map(c => (256 >> vshift[c]) * Math.ceil(W / (1 << hshift[c])) * 4) : [0, 0, 0]),
      ...Array(3).fill(BW * blocksH * 4), ...Array(6).fill(!header.useLFFrame && !header.skipAdaptiveLFSmoothing ? BW * blocksH * 4 : 0)];
    const at = kernels.reserve(sizes, kernels.arena);
    kernels.top = kernels.end;
    boundBuf = kernels.buffer;
    if (restoring) kernelRegions = {at, canvasRows, subRows, subHeld, scratchSets, needRgbaScratch, stages};
    kernelLF = at.slice(-9);
    kernelBlocks = {...blockTables(at.at(-14), at.at(-13)), rowPlanes: at.slice(-12, -9)};
    let weightsAt = at.at(-15);
    kernelWeights = {kernels, offsets: matrices.map(m => { const offset = weightsAt; weightsAt += m.width * m.height * 12; return offset; }), loaded: matrices.map(() => false)};
    let k = restSizes.length;
    const i32 = kernels.i32, f64 = kernels.f64, u16 = new Uint16Array(kernels.buffer);
    const block = at[k++], bytes = at[k++], sharedHistory = at[k++];
    const passStreams = models.map(m => ({model: writeModel(kernels, m, at.slice(k, k += 5)), history: sharedHistory}));
    const ordersAt = at[k++], contextsAt = at[k++], args = at[k++], blocks = at[k++], nonzero = at[k++], mapAt = at[k++], thresholdsAt = at[k++];
    const dcAt = dcLen.map(() => at[k++]), arenasAt = at[k++];
    for (let i = 0; i < 63; i++) {
      u16[(contextsAt >> 1) + i] = COEFF_NUM_NONZERO_CONTEXT[i + 1] << 1;
      u16[((contextsAt + 512) >> 1) + i] = COEFF_FREQ_CONTEXT[i + 1] << 1;
    }
    i32.set(global.map, mapAt / 4);
    let t = thresholdsAt + 64;
    const lists = global.lfThresholds.flatMap(list => { const address = t; f64.set(list, t / 8); t += list.length * 8; return [list.length, address]; });
    i32.set(lists, thresholdsAt / 4); f64.set(global.qfThresholds, t / 8);
    dc.forEach((d, c) => i32.set(d, dcAt[c] / 4));
    dc = null;
    i32.set([0, blocks, 0, 0, 0, 0, global.clusters, 0, global.lfThresholds.reduce((n, l) => n * (l.length + 1), 1), global.qfThresholds.length + 1, mapAt, global.map.length,
      header.useLFFrame ? 1 : 0, thresholdsAt, global.qfThresholds.length, t, args + 112, args + 124, args + 136, args + 148, args + 160, args + 172, args + 184, contextsAt, contextsAt + 512], args / 4);
    i32.set([...dcAt, ...dcWidth, ...hshift, ...vshift, nonzero, nonzero + 128, nonzero + 256], args / 4 + 28);
    entropyKernel = {kernels, block, bytes, streams: passStreams, ordersAt, orderOffsets, orderPassBytes, loaded: passes.map(() => new Uint8Array(39)), orderAddrs: passes.map(() => new Int32Array(39)), args, blocks, nonzero};
    if (multiPass) {
      let off = arenasAt;
      for (let g = 0; g < numGroups; g++) {
        const len = multiGroupWords[g];
        if (!len) continue;
        arenas[g] = {off, len, data: new Int32Array(kernels.buffer, off, len), used: 0, dirty: len};
        off += len * 4;
      }
    } else {
      for (let g = 0; g < arenaCount; g++) {
        const off = arenasAt + g * groupArenaLength * 4;
        freeArenas.push({off, len: groupArenaLength, data: new Int32Array(kernels.buffer, off, groupArenaLength), dirty: 0});
      }
    }
  }

  function orderAt(pass, orderID, c) {
    const K = entropyKernel, slot = orderID * 3 + c;
    if (K.loaded[pass][slot]) return K.orderAddrs[pass][slot];
    const [w, h] = ORDER_SHAPES[orderID], at = K.ordersAt + pass * K.orderPassBytes + K.orderOffsets[orderID] + c * w * h * 256;
    new Uint32Array(K.kernels.buffer, at, w * h * 64).set(passes[pass].orders[orderID][c] ?? naturalOrder(w, h));
    K.loaded[pass][slot] = 1; K.orderAddrs[pass][slot] = at;
    return at;
  }

  function takeArena(group) {
    const cur = arenas[group];
    if (cur) { if (cur.dirty) { cur.data.fill(0, 0, cur.dirty); cur.dirty = 0; } return cur; }
    const slot = freeArenas.pop();
    if (!slot) return arenas[group] = {off: 0, len: 0, data: new Int32Array(0), used: 0};
    if (slot.dirty) slot.data.fill(0, 0, slot.dirty);
    return arenas[group] = {off: slot.off, len: slot.len, data: slot.data, used: 0};
  }

  function allocBlock(d, p, groupX, groupY, meta, arena, size) {
    if (is444) {
      if (d[p + 4] < 0) {
        check(arena.used + 3 * size <= arena.data.length, 'JPEG XL group coefficients exceed the group.');
        d[p + 4] = arena.used; d[p + 5] = arena.used + size; d[p + 6] = arena.used + 2 * size; arena.used += 3 * size;
      }
      return 7;
    }
    let wires = 0;
    const bx = d[p + 1], by = d[p + 2];
    for (let wire = 0; wire < 3; wire++) {
      const c = WIRE_ORDER[wire], sx = (bx - groupX) >> hshift[c], sy = (by - groupY) >> vshift[c];
      if (sx * (1 << hshift[c]) !== bx - groupX || sy * (1 << vshift[c]) !== by - groupY) continue;
      if ((hshift[c] || vshift[c]) && !meta.starts[((groupY & 255) + sy) * meta.bw + (groupX & 255) + sx]) continue;
      wires |= 1 << wire;
      if (d[p + 4 + c] < 0) {
        check(arena.used + size <= arena.data.length, 'JPEG XL group coefficients exceed the group.');
        d[p + 4 + c] = arena.used; arena.used += size;
      }
    }
    return wires;
  }

  function readPassGroup(r, group, pass) {
    check(passes && Number.isInteger(group) && group >= 0 && group < numGroups && Number.isInteger(pass) && pass >= 0 && pass < passes.length && !decodedPass[pass][group], 'Invalid or repeated JPEG XL coefficient group.');
    syncViews();
    const groupX = group % groupsX * 32, groupY = Math.floor(group / groupsX) * 32, gbw = Math.min(32, blocksW - groupX);
    const lfg = Math.floor(groupY / 256) * lfGroupsX + Math.floor(groupX / 256);
    check(decodedLF[lfg], 'JPEG XL LF metadata is absent.');
    const preset = r.read(ceilLog2(numPresets)); check(preset < numPresets, 'Invalid JPEG XL HF preset.');
    const code = passes[pass].entropy.start(r), prefix = preset * global.clusters * 495, K = entropyKernel, {kernels} = K, i32 = kernels.i32;
    const shift = header.passes?.shift?.[pass] || 0, meta = metadata[lfg];
    const singlePass = passes.length === 1;
    const arena = takeArena(group), bg = blockGroups[group], d = bg.data, nBlocks = bg.count, arenaOff = arena.data.byteOffset, loaded = K.loaded[pass];
    let rec = K.blocks >> 2, allDct8 = false;
    eagerFastGroup = -1;
    if (is444 && singlePass) {
      allDct8 = state.eager && nBlocks > 0 && (groupX - ox + 32) <= (W >> 3) && (groupY + 32) <= (height >> 3);
      if (nBlocks > 0 && !loaded[0] && K.orderOffsets[0] >= 0) { orderAt(0, 0, 0); orderAt(0, 0, 1); orderAt(0, 0, 2); }
      let used = arena.used, aCur = arenaOff + used * 4;
      const cap = arena.data.length;
      for (let p = 0, n = nBlocks * 7; p < n; p += 7) {
        const id = d[p];
        if (id === 0) {
          if (d[p + 4] < 0) {
            check(used + 192 <= cap, 'JPEG XL group coefficients exceed the group.');
            d[p + 4] = used; d[p + 5] = used + 64; d[p + 6] = used + 128; used += 192;
            i32[rec + 9] = aCur; i32[rec + 10] = aCur + 256; i32[rec + 11] = aCur + 512; aCur += 768;
          } else {
            const b0 = arenaOff + d[p + 4] * 4;
            i32[rec + 9] = b0; i32[rec + 10] = b0 + 256; i32[rec + 11] = b0 + 512;
          }
          i32[rec] = 0; i32[rec + 1] = d[p + 1] - ox; i32[rec + 2] = d[p + 2]; i32[rec + 3] = 1; i32[rec + 4] = 1; i32[rec + 5] = d[p + 3];
          i32[rec + 6] = 7; i32[rec + 7] = 64; i32[rec + 8] = 0;
        } else {
          allDct8 = false;
          const t = TRANSFORMS[id], size = t.width * t.height, orderID = ORDER_IDS[id];
          if (!loaded[orderID * 3]) { orderAt(0, orderID, 0); orderAt(0, orderID, 1); orderAt(0, orderID, 2); }
          if (d[p + 4] < 0) {
            check(used + 3 * size <= cap, 'JPEG XL group coefficients exceed the group.');
            d[p + 4] = used; d[p + 5] = used + size; d[p + 6] = used + 2 * size; used += 3 * size;
            const stepB = size * 4;
            i32[rec + 9] = aCur; i32[rec + 10] = aCur + stepB; i32[rec + 11] = aCur + 2 * stepB; aCur += 3 * stepB;
          } else {
            const b0 = arenaOff + d[p + 4] * 4, stepB = size * 4;
            i32[rec + 9] = b0; i32[rec + 10] = b0 + stepB; i32[rec + 11] = b0 + 2 * stepB;
          }
          i32[rec] = 0; i32[rec + 1] = d[p + 1] - ox; i32[rec + 2] = d[p + 2]; i32[rec + 3] = t.width >> 3; i32[rec + 4] = size >> 6; i32[rec + 5] = d[p + 3];
          i32[rec + 6] = 7; i32[rec + 7] = size; i32[rec + 8] = orderID;
        }
        rec += 12;
      }
      arena.used = used;
    } else {
      for (let p = 0, n = nBlocks * 7; p < n; p += 7) {
        const id = d[p], t = TRANSFORMS[id], size = t.width * t.height, orderID = ORDER_IDS[id];
        const wires = allocBlock(d, p, groupX, groupY, meta, arena, size);
        for (let wire = 0; wire < 3; wire++) if (wires & (1 << wire)) {
          const c = WIRE_ORDER[wire];
          if (!loaded[orderID * 3 + c]) orderAt(pass, orderID, c);
        }
        i32[rec] = 0; i32[rec + 1] = d[p + 1] - ox; i32[rec + 2] = d[p + 2]; i32[rec + 3] = t.width >> 3; i32[rec + 4] = size >> 6; i32[rec + 5] = d[p + 3];
        i32[rec + 6] = wires; i32[rec + 7] = size; i32[rec + 8] = orderID;
        i32[rec + 9] = d[p + 4] >= 0 ? arenaOff + d[p + 4] * 4 : 0;
        i32[rec + 10] = d[p + 5] >= 0 ? arenaOff + d[p + 5] * 4 : 0;
        i32[rec + 11] = d[p + 6] >= 0 ? arenaOff + d[p + 6] * 4 : 0;
        rec += 12;
      }
    }
    i32.fill(0, K.nonzero >> 2, (K.nonzero >> 2) + 96);
    const stream = K.streams[pass], ga = K.args >> 2;
    code.begin();
    const block = writeBlock(kernels, code, K.block, K.bytes, stream.model, stream.history);
    i32.set([block, K.blocks, nBlocks, groupX - ox, groupY, prefix], ga);
    i32[ga + 7] = 1 << shift;
    i32[ga + 25] = singlePass ? 1 : 0;
    i32.set([gbw >> hshift[0], gbw >> hshift[1], gbw >> hshift[2]], ga + 43);
    i32.set(K.orderAddrs[pass], ga + 46);
    const fault = kernels.passGroup(K.args);
    syncStream(kernels, code, block, fault < 10 ? fault : 0);
    if (fault) check(false, GROUP_FAULTS[fault]);
    code.finish(); decodedPass[pass][group] = 1;
    if (allDct8) eagerFastGroup = group;
    else if (singlePass && nBlocks) {
      const ac = bg.ac = new Uint8Array(nBlocks), base = K.blocks >> 2;
      for (let i = 0; i < nBlocks; i++) ac[i] = i32[base + i * 12];
    }
  }

  let prepared = null, rendered = 0, canvasLo = 0, nextOut = 0;
  const streams = !maxH && !maxV, radius = streams ? restorationStages(header.filter).reduce((n, s) => n + s.radius, 0) : 0;
  function smoothedLF() {
    const kernels = decodeKernels();
    for (let c = 0; c < 3; c++) new Float32Array(kernels.buffer, kernelLF[c], dcLen[c]).set(low[c]);
    low = null;
    const smooth = !header.skipAdaptiveLFSmoothing && !hshift.some(s => (blocksW >> s) <= 2) && !dcHeight.some(h => h <= 2);
    return prepareLF(kernels, kernelLF, dcLen, {dcWidth, dcHeight, hshift, vshift, cflBlock: is444,
      correlation: global.correlation, steps: lfDequant.map(m => 512 * m / (global.globalScale * global.quantLF)), smooth});
  }
  function lfImage() {
    check(decodedLF.every(Boolean) && !header.useLFFrame && streams, 'JPEG XL LF image is incomplete.');
    kernelLF ??= decodeKernels().reserve(Array(9).fill(BW * blocksH * 4));
    return {planes: smoothedLF().map(p => p.slice()), width: dcWidth[0], height: dcHeight[0]};
  }
  function prepare(lfReference) {
    let lf;
    if (header.useLFFrame) {
      check(lfReference?.planes?.length === 3, 'JPEG XL LF reference is absent.');
      low = null;
      lf = lfReference.planes.map((p, c) => {
        const sourceWidth = lfReference.widths?.[c] ?? lfReference.width ?? dcWidth[c];
        const sourceHeight = lfReference.heights?.[c] ?? lfReference.height ?? dcHeight[c];
        check(sourceWidth >= dcWidth[c] && sourceHeight >= dcHeight[c] && p.length >= sourceWidth * sourceHeight, 'JPEG XL LF reference is too small.');
        const values = new Float32Array(decodeKernels().buffer, kernelLF[c], dcLen[c]);
        const at = ox >> hshift[c];
        for (let y = 0; y < dcHeight[c]; y++) values.set(p.subarray(y * sourceWidth + at, y * sourceWidth + at + dcWidth[c]), y * dcWidth[c]);
        return values;
      });
    } else lf = smoothedLF();
    const widths = hshift.map(s => Math.ceil(W / (1 << s))), heights = vshift.map(s => Math.ceil(height / (1 << s)));
    const cellsW = Math.ceil(W / 8), cellsH = Math.ceil(height / 8), tightSigma = BW === cellsW ? sigma : new Float32Array(cellsW * cellsH);
    if (tightSigma !== sigma) for (let y = 0; y < cellsH; y++) tightSigma.set(sigma.subarray(y * BW, y * BW + cellsW), y * cellsW);
    sigma = null;
    prepared = {lf, lfOffsets: lf.map(p => p.byteOffset), widths, heights, tightSigma,
      planes: band ? null : widths.map((w, c) => new Float32Array(w * heights[c])),
      bias: imageHeader.opsinInverseMatrix?.quantBias || DEFAULT_BIAS, numerator: imageHeader.opsinInverseMatrix?.quantBiasNumerator ?? .145,
      qmScale: [header.xQmScale ?? 3, 2, header.bQmScale ?? 2].map(s => { let v = 1; for (let i = 2; i < s; i++) v *= .8; for (let i = s; i < 2; i++) v /= .8; return v; }),
      scratch: decodeKernels().coefficients, restoration: [], canvas: null, blockPlanes: [null, null, null]};
    canvasLo = (band ? band.first : 0) * 256;
    nextOut = band ? band.deferTop : 0;
    if (streams && (radius || band) && kernelRegions) {
      const kernels = decodeKernels();
      bindRestorationViews(kernels);
      new Float32Array(kernels.buffer, prepared.restoration.kernel.sigma, prepared.tightSigma.length).set(prepared.tightSigma);
    }
    return prepared;
  }

  let renderContext = null, varMetas = null;
  function ensureContext() {
    const P = prepared;
    return renderContext ??= {kernels: decodeKernels(), lf: P.lf, widths: P.widths, heights: P.heights, bias: P.bias, numerator: P.numerator,
      qmScale: P.qmScale, global, dcWidth, ox, hshift, vshift, cflBlock: is444, weights: kernelWeights, blocks: kernelBlocks,
      blockPlanes: P.blockPlanes, quant: table => expandMatrix(matrices[table]), group: lfGroup => metadata[lfGroup]};
  }
  function renderBlocks(g, targets, tops) {
    const bg = blockGroups[g];
    if (!bg.count) return;
    const ctx = ensureContext(), P = prepared, d = bg.data, ac = bg.ac, n = bg.count * 7, arena = arenas[g]?.data ?? null;
    const groupX = (g % groupsX) * 32, groupY = Math.floor(g / groupsX) * 32, lfg = (groupY >> 8) * lfGroupsX + (groupX >> 8);
    const renderOne = (p, bi) => {
      const id = d[p], t = TRANSFORMS[id], size = t.width * t.height, c0 = d[p + 4], c1 = d[p + 5], c2 = d[p + 6];
      if (ac && arena) {
        const m = ac[bi];
        if (!(m & 1) && c0 >= 0) arena.fill(0, c0, c0 + size);
        if (!(m & 2) && c1 >= 0) arena.fill(0, c1, c1 + size);
        if (!(m & 4) && c2 >= 0) arena.fill(0, c2, c2 + size);
      }
      scratchCoeffs[0] = c0 >= 0 ? c0 : null; scratchCoeffs[1] = c1 >= 0 ? c1 : null; scratchCoeffs[2] = c2 >= 0 ? c2 : null;
      scratchBlock.id = id; scratchBlock.x = d[p + 1]; scratchBlock.y = d[p + 2]; scratchBlock.bw = t.width >> 3; scratchBlock.bh = t.height >> 3;
      scratchBlock.area = size >> 6; scratchBlock.multiplier = d[p + 3]; scratchBlock.lfGroup = lfg; scratchBlock.arena = arena; scratchBlock.coefficients = scratchCoeffs;
      renderVarBlock(ctx, scratchBlock, targets, tops);
    };
    if (is444 && arena && tops[0] === tops[1] && tops[1] === tops[2]) {
      const kernels = ctx.kernels, i32 = kernels.i32, top0 = tops[0], dcW = dcWidth[0], arenaOff = arena.byteOffset;
      const group = metadata[lfg], gbx = group.bx >> 3, gby = group.by >> 3, gw = group.width, listBase = entropyKernel.blocks;
      const q0 = loadQuant(ctx, 0, 64);
      if (g === eagerFastGroup) {
        eagerFastGroup = -1;
        const ga = kernels.args >> 2;
        i32[ga + 20] = dcW; i32[ga + 23] = top0; i32[ga + 24] = ox; i32[ga + 25] = gbx; i32[ga + 26] = gby; i32[ga + 27] = gw; i32[ga + 28] = q0;
        kernels.blocks8List(-bg.count, listBase, kernels.args, global.globalScale, P.qmScale[0], P.qmScale[1], P.qmScale[2], P.bias[0], P.bias[1], P.bias[2], P.numerator,
          global.correlation.baseX, global.correlation.baseB, global.correlation.factor, cflMaps(ctx, lfg),
          P.lf[0].byteOffset, P.lf[1].byteOffset, P.lf[2].byteOffset,
          targets[0].byteOffset, targets[1].byteOffset, targets[2].byteOffset, W * 4, kernels.basis(8, () => scaledBasis(8)));
        return;
      }
      const maxBx8 = (W - 8) >> 3, maxBy8 = (height - 8) >> 3;
      varMetas ??= new Int32Array(27);
      let list = listBase >> 2, nb = 0, b4 = 0;
      for (let p = 0, bi = 0; p < n; p += 7, bi++) {
        const id = d[p], gx = d[p + 1], by = d[p + 2], bx = gx - ox, c0 = d[p + 4];
        const m = ac ? ac[bi] : 255;
        if (id === 0 && bx <= maxBx8 && by <= maxBy8 && c0 >= 0 && d[p + 5] === c0 + 64 && d[p + 6] === c0 + 128) {
          i32[list] = arenaOff + c0 * 4; i32[list + 1] = (((by << 3) - top0) * W + (bx << 3)) * 4; i32[list + 2] = d[p + 3];
          i32[list + 3] = ((by >> 3) - gby) * gw + (gx >> 3) - gbx; i32[list + 4] = q0; i32[list + 5] = m << 8;
          i32[list + 6] = (by * dcW + bx) * 4;
          list += 10; nb++; continue;
        }
        const t = TRANSFORMS[id], size = t.width * t.height, x0 = bx * 8, y0 = by * 8;
        if (c0 < 0 || d[p + 5] !== c0 + size || d[p + 6] !== c0 + 2 * size) { renderOne(p, bi); continue; }
        let qm, tag;
        if (size === 64) {
          if (x0 + 8 > W || y0 + 8 > height) { renderOne(p, bi); continue; }
          if (id) { b4 ||= kernels.basis(4, () => scaledBasis(4)); if (id >= 14) ensureAFV(kernels); }
          qm = loadQuant(ctx, t.table, 64); tag = id | (m << 8);
          i32[list + 6] = (by * dcW + bx) * 4;
        } else if ((gx >> 3) === ((gx + (t.width >> 3) - 1) >> 3) && (by >> 3) === ((by + (t.height >> 3) - 1) >> 3)) {
          const xs = Math.min(t.width, W - x0), ys = Math.min(t.height, height - y0);
          if (xs <= 0 || ys <= 0) continue;
          qm = varMetas[id] ||= varBlockMeta(ctx, id); tag = ~(m & 7);
          i32[list + 6] = bx; i32[list + 7] = by; i32[list + 8] = xs; i32[list + 9] = ys;
        } else { renderOne(p, bi); continue; }
        i32[list] = arenaOff + c0 * 4; i32[list + 1] = ((y0 - top0) * W + x0) * 4; i32[list + 2] = d[p + 3];
        i32[list + 3] = ((by >> 3) - gby) * gw + (gx >> 3) - gbx; i32[list + 4] = qm; i32[list + 5] = tag;
        list += 10; nb++;
      }
      if (nb) {
        const ga = kernels.args >> 2;
        i32[ga + 20] = dcW; i32[ga + 21] = kernelBlocks.tables + 65536;
        if (b4) i32[((kernels.base ?? 0) + 3530844) >> 2] = b4;
        kernels.blocks8List(nb, listBase, kernels.args, global.globalScale, P.qmScale[0], P.qmScale[1], P.qmScale[2], P.bias[0], P.bias[1], P.bias[2], P.numerator,
          global.correlation.baseX, global.correlation.baseB, global.correlation.factor, cflMaps(ctx, lfg),
          P.lf[0].byteOffset, P.lf[1].byteOffset, P.lf[2].byteOffset,
          targets[0].byteOffset, targets[1].byteOffset, targets[2].byteOffset, W * 4, kernels.basis(8, () => scaledBasis(8)));
      }
      return;
    }
    for (let p = 0, bi = 0; p < n; p += 7, bi++) renderOne(p, bi);
  }

  if (band) {
    check((streams || typeof band.subsampled === 'function') && band.first >= 0 && band.first < band.end && band.end <= groupsY && left >= 0 && left < right && right <= groupsX, 'Invalid JPEG XL band.');
    rendered = band.first;
    band.top = band.first * 256; band.bottom = Math.min(height, band.end * 256);
    band.deferTop = band.first > 0 ? Math.min(band.bottom, band.top + radius) : band.top;
    band.deferBottom = band.end < groupsY ? Math.max(band.deferTop, band.bottom - radius) : band.bottom;
    band.kept = [];
  }
  function restoreSubStripe(sourcePlanes, lo, a, b) {
    if (a >= b) return;
    const K = prepared.restoration.kernel, kernels = decodeKernels();
    if (!band) return restoreRows(sourcePlanes, lo, W, height, header.filter, prepared.tightSigma, prepared.planes, 0, a, b, prepared.restoration, kernels);
    const output = band.kernel ? K.final.map(p => p.subarray(0, (b - a) * W)) : band.target(a, b);
    restoreRows(sourcePlanes, lo, W, height, header.filter, prepared.tightSigma, output, a, a, b, prepared.restoration, kernels);
    band.restored(a, b, output);
  }
  function keepRows(sourcePlanes, lo, a, b) {
    if (a < b) band.kept.push({top: a, planes: sourcePlanes.map(p => p.slice((a - lo) * W, (b - lo) * W))});
  }
  function releaseArena(g) {
    const a = arenas[g];
    if (!a) return;
    if (passes.length === 1) freeArenas.push({off: a.off, len: a.len, data: a.data, dirty: 0});
    arenas[g] = null;
  }
  function renderGroup(g, lfReference) {
    syncViews();
    const P = prepared ?? prepare(lfReference);
    renderBlocks(g, P.canvas, [canvasLo, canvasLo, canvasLo]);
    releaseArena(g);
    blockGroups[g].data = blockGroups[g].ac = null;
  }
  function renderRow(k, lfReference) {
    check(k === rendered && k < (band ? band.end : groupsY), 'JPEG XL group rows render in order.');
    syncViews();
    const P = prepared ?? prepare(lfReference);
    rendered++;
    const release = () => { for (let g = k * groupsX; g < (k + 1) * groupsX; g++) { releaseArena(g); blockGroups[g].data = blockGroups[g].ac = null; } };
    if (!streams || !radius && !band) {
      const buffer = decodeKernels().buffer, tops = [0, 1, 2].map(c => (k * 256) >> vshift[c]);
      const rowPlanes = [0, 1, 2].map(c => new Float32Array(buffer, kernelBlocks.rowPlanes[c], (256 >> vshift[c]) * P.widths[c]));
      for (let g = k * groupsX; g < (k + 1) * groupsX; g++) renderBlocks(g, rowPlanes, tops);
      release();
      if (band?.subsampled) {
        band.subsampled(k * 256, rowPlanes.map((plane, c) => plane.subarray(0, Math.max(0, Math.min(P.heights[c] - tops[c], 256 >> vshift[c])) * P.widths[c])));
        return;
      }
      for (let c = 0; c < 3; c++) {
        const rows = Math.max(0, Math.min(P.heights[c], tops[c] + (256 >> vshift[c])) - tops[c]);
        P.planes[c].set(rowPlanes[c].subarray(0, rows * P.widths[c]), tops[c] * P.widths[c]);
      }
      return;
    }
    const top = k * 256, bottom = Math.min(height, top + 256);
    if (!state.eager) {
      for (let g = k * groupsX; g < (k + 1) * groupsX; g++) renderBlocks(g, P.canvas, [canvasLo, canvasLo, canvasLo]);
      release();
    }
    const last = rendered === (band ? band.end : groupsY);
    if (band) {
      if (k === band.first && band.first > 0) keepRows(P.canvas, canvasLo, top, Math.min(bottom, top + 2 * radius));
      if (last && band.end < groupsY) keepRows(P.canvas, canvasLo, Math.max(top, bottom - 2 * radius), bottom);
    }
    const to = band ? band.deferBottom : height;
    const b0 = last ? to : Math.min(to, Math.max(nextOut, bottom - 8));
    for (let a = nextOut; a < b0; a += SUB_ROWS) restoreSubStripe(P.canvas, canvasLo, a, Math.min(b0, a + SUB_ROWS));
    nextOut = Math.max(nextOut, b0);
    if (!last) {
      const keepFrom = Math.max(0, bottom - OVERLAP);
      for (let c = 0; c < 3; c++) P.canvas[c].copyWithin(0, (keepFrom - canvasLo) * W, (bottom - canvasLo) * W);
      canvasLo = keepFrom;
    } else if (!band || band.first === 0 && band.end === groupsY) {
      const kernels = decodeKernels();
      kernels.top = kernels.arena;
    }
  }

  function bandEdges() {
    const rows = (a, b) => [0, 1, 2].map(c => {
      const out = new Float32Array(Math.max(0, b - a) * W);
      for (const kept of band.kept) for (let y = Math.max(a, kept.top); y < Math.min(b, kept.top + kept.planes[c].length / W); y++)
        out.set(kept.planes[c].subarray((y - kept.top) * W, (y - kept.top + 1) * W), (y - a) * W);
      return out;
    });
    return {above: rows(band.top, Math.min(band.bottom, band.top + radius)), below: rows(Math.max(band.top, band.bottom - radius), band.bottom)};
  }
  function finishBand(above, below) {
    check(rendered === band.end, 'Incomplete JPEG XL band.');
    syncViews();
    const ranges = [];
    if (band.deferTop > band.top) ranges.push([band.top, band.deferTop]);
    if (band.bottom > band.deferBottom) ranges.push([band.deferBottom, band.bottom]);
    if (ranges.length === 2 && ranges[1][0] <= ranges[0][1]) ranges.splice(0, 2, [band.top, band.bottom]);
    const sources = [...band.kept];
    if (above) sources.push({top: band.top - above[0].length / W, planes: above});
    if (below) sources.push({top: band.bottom, planes: below});
    for (const [a, b] of ranges) {
      const lo = Math.max(0, a - radius), hi = Math.min(height, b + radius), dst = prepared.canvas.map(p => p.subarray(0, (hi - lo) * W));
      for (const source of sources) for (let c = 0; c < 3; c++) {
        const rows = source.planes[c].length / W;
        for (let y = Math.max(lo, source.top); y < Math.min(hi, source.top + rows); y++)
          dst[c].set(source.planes[c].subarray((y - source.top) * W, (y - source.top + 1) * W), (y - lo) * W);
      }
      for (let sa = a; sa < b; sa += SUB_ROWS) restoreSubStripe(dst, lo, sa, Math.min(b, sa + SUB_ROWS));
    }
    band.kept = null;
    const kernels = decodeKernels();
    kernels.top = kernels.arena;
  }

  function render({lfReference, partial = false} = {}) {
    check(decodedLF.every(Boolean) && passes && (partial || decodedPass.every(p => p.every(Boolean))), 'Incomplete JPEG XL VarDCT frame.');
    syncViews();
    if (partial) {
      for (let g = 0; g < numGroups; g++) {
        const bg = blockGroups[g], d = bg.data, n = bg.count * 7;
        if (!n) continue;
        const groupX = (g % groupsX) * 32, groupY = Math.floor(g / groupsX) * 32;
        const meta = metadata[(groupY >> 8) * lfGroupsX + (groupX >> 8)], hadArena = !!arenas[g], arena = takeArena(g);
        for (let p = 0; p < n; p += 7) { const t = TRANSFORMS[d[p]]; allocBlock(d, p, groupX, groupY, meta, arena, t.width * t.height); }
        if (!hadArena && passes.length === 1 && arena.used) arena.data.fill(0, 0, arena.used);
      }
    }
    while (rendered < groupsY) renderRow(rendered, lfReference);
    const kernels = decodeKernels();
    kernels.top = kernels.arena;
    const {planes, widths, heights, tightSigma} = prepared;
    return {planes, widths, heights, hshift, vshift, filterSigma: tightSigma, filtersApplied: streams};
  }
  return Object.assign(state, {readLF, readHFGlobal, readPassGroup, renderGroup, renderRow, render, bandEdges, finishBand, lfImage, band, sigma: () => prepared?.tightSigma ?? null});
}

export const restoreFilters = (planes, width, height, filter, sigma = null) => restorePlanes(decodeKernels(), planes, width, height, filter, sigma);
