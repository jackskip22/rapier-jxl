// SPDX-License-Identifier: MIT
import {BitWriter} from './bits.mjs';
import {admitOutputSize, admitPixels} from './admit.mjs';
import {groupLayout, writeHeaderFields, writeModularFrameHeader, writeTOC} from './frame.mjs';
import {uintConfig, buildCode, writeHistograms, hybridToken, smallCoding, setSmallCoding} from './prefix.mjs';
import {leaf, split, intervals, writeTree, writeModularHeader, LZ77} from './modular.mjs';
import {kernelInstance, arenaHolder, takeArena, growArena, kernelsSupported, ARENA_FLOOR, arenaTop} from './kernel-runtime.mjs';
import {align16} from './kernel-call.mjs';
import {wasmRequired} from './capture-wasm-error.mjs';
import {CAPTURE_FLAT, flatSurround, screenLike, sharedFlatSamples, tilesFit} from './screen.mjs';
import {perfectSmoothSample} from './smooth-sample.mjs';

export const FAST_LOSSLESS_MIN_PIXELS = 2000000;

export function isFastLosslessPhoto(data, width, height) {
  if (width * height <= FAST_LOSSLESS_MIN_PIXELS) return false;
  if (screenLike(data, width, height) || flatSurround(data, width, height) || perfectSmoothSample(data, width, height)) return false;
  if (sharedFlatSamples(data, width, height) >= CAPTURE_FLAT || tilesFit(data, width, height)) return false;
  return true;
}

let CODES_AT = 65536, LUT_RAW_AT = 0, LUT_RUN_AT = 0, HIST_AT = 0, SLOTS_AT = 0, LIST_AT = 0, SIZES_AT = 0;
function setBases() {
  CODES_AT = arenaTop() > ARENA_FLOOR ? align16(arenaTop()) : 65536;
  LUT_RAW_AT = CODES_AT + 4368;
  LUT_RUN_AT = LUT_RAW_AT + 65536;
  HIST_AT = LUT_RUN_AT + 4096;
  SLOTS_AT = HIST_AT + 16384;
  LIST_AT = SLOTS_AT + 16384;
  SIZES_AT = LIST_AT + 2048;
}

let rawCfg = null, distHist = null, treeCache = null, histFreqs = null, tokScratch = null;
let engine = null, simd = null, holder = null, buf = null, u8 = null, u32 = null;

function sync() {
  if (!engine || buf === engine.memory.buffer) return;
  buf = engine.memory.buffer;
  u8 = new Uint8Array(buf);
  u32 = new Uint32Array(buf);
}

function ensureArena(bytes) {
  if (!engine) {
    if (!kernelsSupported()) throw wasmRequired();
    engine = kernelInstance();
    simd = engine.exports;
    if (typeof simd.flEncodeBand !== 'function') throw wasmRequired();
    holder ??= arenaHolder(() => {}, sync, sync, () => { engine = simd = buf = u8 = u32 = null; });
  }
  takeArena(holder);
  if (bytes > engine.memory.buffer.byteLength) growArena(bytes);
  sync();
  return simd;
}

function cutsFor(c) {
  if (c === 0) return [1, 6, 22];
  if (c === 3) return [0, 4, 16];
  return [0, 3, 12];
}

function makeBandTree(cuts, baseHist) {
  const buildOuter = idx => {
    if (idx < 0) { const lf = leaf(5); lf.histId = baseHist; return lf; }
    const t = cuts[idx], hi = baseHist + idx + 1;
    const makeHi = () => { const lf = leaf(5); lf.histId = hi; return lf; };
    const n3 = split(11, -t - 1, buildOuter(idx - 1), makeHi());
    const n2 = split(11, t, makeHi(), n3);
    const n1 = split(10, -t - 1, n2, makeHi());
    return split(10, t, makeHi(), n1);
  };
  return buildOuter(2);
}

function cachedTree(mode) {
  treeCache ??= new Map();
  let entry = treeCache.get(mode);
  if (entry) return entry;
  const nChan = mode === 2 ? 3 : 4;
  const chanTrees = [];
  for (let c = 0; c < nChan; c++) chanTrees.push(makeBandTree(cutsFor(c), c * 4));
  const root = intervals(0, Array.from({length: nChan - 1}, (_, k) => k), c => chanTrees[c]);
  const writer = new BitWriter(256);
  writer.write(1, 1);
  writer.write(1, 1);
  const ordered = writeTree(writer, root);
  const contextMap = new Uint8Array(ordered.length + 1);
  for (const lf of ordered) contextMap[lf.context] = lf.histId + 1;
  entry = {writer, contextMap, nHists: nChan * 4};
  treeCache.set(mode, entry);
  return entry;
}

function rowPairDiffers(rgba, aligned32, width, y) {
  if (aligned32) {
    const off0 = (y - 1) * width, off1 = y * width;
    for (let x = 0; x < width; x += 4) if (aligned32[off0 + x] !== aligned32[off1 + x]) return true;
    return false;
  }
  const b0 = (y - 1) * width * 4, b1 = y * width * 4, rowBytes = width * 4;
  for (let i = 0; i < rowBytes; i += 16) {
    if (rgba[b0 + i] !== rgba[b1 + i] || rgba[b0 + i + 1] !== rgba[b1 + i + 1] ||
        rgba[b0 + i + 2] !== rgba[b1 + i + 2] || rgba[b0 + i + 3] !== rgba[b1 + i + 3]) return true;
  }
  return false;
}

function loadHistToCodes(code, h) {
  const dstBase = (CODES_AT >> 2) + h * 68;
  const lengths = code.lengths, codes = code.codes;
  for (let s = 0; s < 40 && s < lengths.length; s++) u32[dstBase + s] = (lengths[s] << 16) | codes[s];
  for (let s = 0; s < 28 && 224 + s < lengths.length; s++) u32[dstBase + 40 + s] = (lengths[224 + s] << 16) | codes[224 + s];
}

export function encodeFastLossless(rgba, width, height, {colorSpace = 'srgb', floor = null, profileHeader, headerBase = null} = {}) {
  admitPixels(rgba, width, height);
  const n = width * height;
  if (n <= FAST_LOSSLESS_MIN_PIXELS || height < 2) return null;
  const layout = groupLayout(width, height);
  if (layout.single) return null;
  const groupsX = layout.groupsX, groupsY = layout.groupsY;
  const dcGroups = layout.dcGroupsX * layout.dcGroupsY;
  const rowBytes = width * 4, bandRows = Math.min(256, height);
  setBases();

  const workAt = SIZES_AT + ((groupsX * 4 + 15) & ~15);
  const sampleScratchBytes = (256 + width * 16 + 15) & ~15;
  const samplePairAt = workAt + sampleScratchBytes;
  const workBytes = Math.max(620544, sampleScratchBytes + ((rowBytes * 2 + 15) & ~15));
  const stripAt = workAt + workBytes;
  const stripCap = (bandRows * rowBytes + 15) & ~15;
  const outAt = stripAt + stripCap;
  const initialOut = Math.max(524288, Math.min(n * 4, 33554432) + width * bandRows * 8 + groupsX * 64 + 16384);
  ensureArena(outAt + initialOut);

  const srcView = rgba.length === n * 4 ? rgba : rgba.subarray(0, n * 4);
  const iccChannels = colorSpace && typeof colorSpace === 'object' ? colorSpace.colorChannels : undefined;
  const forceRGB = floor?.colour === 3 || iccChannels === 3;
  const forceAlpha = !!floor?.alpha;

  const firstN = bandRows * width;
  u8.set(srcView.subarray(0, firstN * 4), stripAt);
  let strip0Loaded = true;
  const r0 = simd.flScan(stripAt, firstN, SLOTS_AT, LIST_AT, 1 | (forceRGB ? 0 : 2));
  const opaque = forceAlpha ? 0 : (r0 & 1);
  const grey = forceRGB ? 0 : ((r0 >> 1) & 1);
  const highRep = (r0 >> 2) & 1;
  let pcnt = r0 >>> 8;
  if (pcnt >= 200 && !highRep) pcnt = 0;
  if (pcnt > 0 || grey) return null;

  u32.fill(0, HIST_AT >> 2, (HIST_AT >> 2) + 4096);
  let hasAlpha = !opaque, blankJumps = 0;
  const aligned32 = (srcView.byteOffset & 3) === 0 ? new Uint32Array(srcView.buffer, srcView.byteOffset, n) : null;
  const baseStep = Math.max(1, (height / 16) | 0);
  for (let yBase = 1; yBase < height; yBase += baseStep) {
    let y = yBase;
    const yEnd = Math.min(height, yBase + baseStep);
    for (let cand = yBase; cand < yEnd; cand += 3) {
      if (rowPairDiffers(srcView, aligned32, width, cand)) { y = cand; break; }
    }
    if (y !== yBase) blankJumps++;
    const rOff = (y - 1) * rowBytes;
    u8.set(srcView.subarray(rOff, rOff + rowBytes * 2), samplePairAt);
    const flags = simd.flSamplePair(samplePairAt, samplePairAt + rowBytes, width, 2, 1, 0, SLOTS_AT, HIST_AT, workAt);
    if (flags & 1) hasAlpha = true;
  }

  const nActiveCh = hasAlpha ? 4 : 3;
  let zeroInterior = false;
  for (let c = 0; c < nActiveCh; c++) {
    let nz = 0;
    for (let b = 0; b < 4; b++) {
      const base = (HIST_AT >> 2) + ((c * 4 + b) << 8);
      for (let s = 1; s < 40; s++) nz += u32[base + s];
    }
    if (!nz) { zeroInterior = true; break; }
  }
  if (zeroInterior) {
    for (let gy = 0; gy < groupsY; gy++) {
      const rOff = (gy << 8) * rowBytes;
      u8.set(srcView.subarray(rOff, rOff + rowBytes), samplePairAt);
      simd.flSamplePair(samplePairAt, samplePairAt, width, 2, 0, 0, SLOTS_AT, HIST_AT, workAt);
    }
  }

  rawCfg ??= uintConfig(4, 2, 0);
  distHist ??= {config: uintConfig(0), code: buildCode(Uint32Array.of(0, 1))};
  histFreqs ??= Array.from({length: 16}, () => new Uint32Array(256));
  tokScratch ??= [0, 0, 0];
  const hdrOpts = headerBase ?? {colorSpace};

  const runPass = alphaFlag => {
    const mode = alphaFlag ? 3 : 2;
    const nChan = alphaFlag ? 4 : 3;
    const {writer: treePrefix, contextMap, nHists} = cachedTree(mode);
    const histograms = [distHist];

    let blankSym = 0;
    if (blankJumps > 0 && width >= 8) {
      hybridToken(LZ77.lengthConfig, Math.min(256, width) - 8, tokScratch);
      blankSym = 224 + tokScratch[0];
    }

    let rleMask = 0;
    u32.fill(0, CODES_AT >> 2, (CODES_AT >> 2) + 16 * 68);
    for (let c = 0; c < nChan; c++) {
      const maxSym = c === 0 || c === 3 ? 35 : 39;
      let chZero = 0, chLz = 0, chNonZero = 0;
      for (let b = 0; b < 4; b++) {
        const h = c * 4 + b;
        const f = histFreqs[h];
        const srcBase = (HIST_AT >> 2) + (h << 8);
        for (let s = 0; s < 256; s++) f[s] = u32[srcBase + s];
        chZero += f[0];
        for (let s = 1; s <= maxSym; s++) chNonZero += f[s];
        for (let s = 224; s <= 251; s++) chLz += f[s];
        for (let s = 0; s <= maxSym; s++) f[s] += s === 0 ? 32 : s < 4 ? 12 : s < 16 ? 4 : s < 24 ? 2 : 1;
        for (let s = 224; s <= 251; s++) f[s] += b === 0 ? (s < 240 ? 4 : 1) : 1;
        if (b === 0 && blankSym) {
          const w = blankJumps * 32 * groupsX;
          f[0] += w;
          f[blankSym] += w;
        }
        const code = buildCode(f);
        histograms.push({config: rawCfg, code});
        loadHistToCodes(code, h);
      }
      const totEst = chZero + chNonZero + chLz * 16;
      if (chLz * 16 >= totEst * 0.30 || (blankJumps >= 2 && chZero + chLz * 16 >= totEst * 0.55)) rleMask |= 1 << c;
    }
    simd.flBuildTables(CODES_AT, nHists, LUT_RAW_AT, LUT_RUN_AT);

    const global = new BitWriter(2048);
    global.append(treePrefix);
    const savedSmall = smallCoding();
    setSmallCoding(false);
    try { writeHistograms(global, {lz77: LZ77, contextMap, histograms}); }
    finally { setSmallCoding(savedSmall); }
    writeModularHeader(global, {useGlobalTree: true, transforms: [{type: 'rct', beginC: 0, rctType: 6}]});
    const globalBytes = global.finish();

    let outCursor = outAt;
    const sectionSizes = new Uint32Array(2 + dcGroups + groupsX * groupsY);
    sectionSizes[0] = globalBytes.length;

    for (let gy = 0; gy < groupsY; gy++) {
      const y0 = gy << 8, gh = Math.min(256, height - y0), bBytes = gh * rowBytes;
      if (!(gy === 0 && strip0Loaded)) u8.set(srcView.subarray(y0 * rowBytes, y0 * rowBytes + bBytes), stripAt);
      else strip0Loaded = false;
      const needEnd = outCursor + width * gh * nChan * 3 + groupsX * 64 + 8192;
      if (needEnd > u8.length) ensureArena(needEnd);
      const nextOut = simd.flEncodeBand(stripAt, width, gh, mode, SLOTS_AT, 0, 0, 0, 0, rleMask, LUT_RAW_AT, LUT_RUN_AT, workAt, outCursor, SIZES_AT);
      if (nextOut < 0) return null;
      const secOff = 2 + dcGroups + gy * groupsX, szBase = SIZES_AT >> 2;
      for (let gx = 0; gx < groupsX; gx++) sectionSizes[secOff + gx] = u32[szBase + gx];
      outCursor = nextOut;
    }

    const header = new BitWriter(colorSpace && typeof colorSpace === 'object' && colorSpace.icc ? colorSpace.icc.length + 512 : 256);
    writeHeaderFields(header, width, height, 3, alphaFlag, hdrOpts, profileHeader);
    writeModularFrameHeader(header, {alpha: alphaFlag, shift: 1});
    writeTOC(header, sectionSizes);
    const headBytes = header.finish();

    const groupsLen = outCursor - outAt;
    const totalLen = headBytes.length + globalBytes.length + groupsLen;
    admitOutputSize(totalLen);
    const out = new Uint8Array(totalLen);
    out.set(headBytes, 0);
    out.set(globalBytes, headBytes.length);
    out.set(u8.subarray(outAt, outCursor), headBytes.length + globalBytes.length);
    return out;
  };

  return runPass(hasAlpha) ?? runPass(true);
}
