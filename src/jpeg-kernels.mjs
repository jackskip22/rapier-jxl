// SPDX-License-Identifier: MIT
import {fault} from './fault.mjs';
import {kernelInstance, arenaHolder, takeArena, markArena, allocArena, releaseArena, arenaTop} from './kernel-runtime.mjs';
import {onCallEnd, onTransientDrop} from './call-scope.mjs';
import {wasmModule, compileWasm} from './wasm-modules.mjs';
import {wasmBytes} from './wasm-text.mjs';
import {JPEG_KERNELS} from './jpeg-kernels-bytes.mjs';
import {JPEG_GENERAL_ROWS} from './jpeg-general-rows-bytes.mjs';
import {hybridToken} from './prefix.mjs';
import {drainBits} from './kernel-call.mjs';

const ROWS = 524288, BITS = 589824, OWN = 591872, ALIVE = 592128, SCRATCH = 592384;
const VALUES = 1261568, IDS = 2048000, CMAP = 2637824, HISTOGRAMS = 2646016, TABLE_SIZE = 12576, OUT = 5853184;
const FILL = 5853184, FMAP = 5853440, FORDER = 5863680, FDENSITY = 5864448, FBUCKETS = 5880832, FCOUNTS = 5881856;
const FCOEFFS = 5897216, FCTXS = 6290432, FVALUES = 6683648;
const JSCAN = 2637824, JCODES = 2638080, JZIGZAG = 2646304, JZEROS = 2646560, JPADS = 3170848, JBAND = 3236384, BAND_BLOCKS = 3072;
const LHIST = 5853184, LBITS = 5951488, LALIVE = 5952000, LOWNER = 5952064;
const DPARAMS = 1048576, DBAND = 1049600, DIN = 1261568, BAND_BYTES = DIN - DBAND;
const CTAB = 7426048, CTAB_END = 9523200, DYNAMIC = 11882496;
const GROUP_VALUES = 3 * 1024 * 64, WCOEFFS = DYNAMIC, WCTXS = WCOEFFS + GROUP_VALUES * 4, WVALUES = WCTXS + GROUP_VALUES * 2;
const DECODE_CAP = 64 * 1048576;

let engine, limit = Infinity, tokenFlush = null, jMem = null, jBase = 0, jMark = 0, jSpan = 32 * 65536, jViews = null;
let face = null, faceOf = null, jRawMem = null, jRawExports = null;
const forgetEngine = () => {
  engine = null; faceOf = null; jMem = null; jViews = null;
  if (face) for (const mark of Object.getOwnPropertySymbols(face)) delete face[mark];
};
const retireEngine = () => {
  forgetEngine();
  jRawMem = null; jRawExports = null;
};
const dropJpegEngine = () => {
  if (!engine) { forgetEngine(); return; }
  forgetEngine();
  if (jBase + jSpan === arenaTop()) releaseArena(jMark);
};
const holder = arenaHolder(() => {}, () => jViews?.(), null, retireEngine,
  newTop => { if (jBase + jSpan > newTop) forgetEngine(); });
onCallEnd(forgetEngine, forgetEngine);
onTransientDrop(dropJpegEngine);

const live = () => {
  const inner = engine && engine === faceOf ? engine : liveEngine();
  if (!inner) throw fault('JXL_MEMORY', 'jpeg kernels: no engine');
  if (inner !== faceOf) { for (const mark of Object.getOwnPropertySymbols(face)) delete face[mark]; faceOf = inner; }
  return inner;
};
export function jpegKernels(flushTokens) {
  const inner = liveEngine(flushTokens);
  if (!inner) return null;
  if (!face) {
    face = {};
    for (const [name, value] of Object.entries(inner)) face[name] = typeof value === 'function' ? (...args) => live()[name](...args) : value;
  }
  if (inner !== faceOf) { for (const mark of Object.getOwnPropertySymbols(face)) delete face[mark]; faceOf = inner; }
  return face;
}
function liveEngine(flushTokens) {
  if (flushTokens) tokenFlush = flushTokens;
  const {memory} = kernelInstance();
  if (engine && jMem === memory && jBase + jSpan <= arenaTop()) { takeArena(holder); return engine; }
  engine = null;
  try {
    jSpan = 32 * 65536;
    jMark = markArena();
    jBase = allocArena(jSpan, 65536);
    takeArena(holder);
    if (jRawMem !== memory) { jRawMem = null; jRawExports = null; }
    const freshJpeg = !jRawExports;
    const exports = jRawExports ?? (jRawExports = new WebAssembly.Instance(wasmModule('jpeg', () => wasmBytes(JPEG_KERNELS)), {env: {memory}}).exports);
    if (freshJpeg) exports.kh.set(0, (typeof __RAPIER_JXL_ENTROPY_LEAN__ !== 'undefined' && __RAPIER_JXL_ENTROPY_LEAN__ === true) ? exports.histCostLean : exports.histCostFast);
    jRawMem = memory;
    jMem = memory;
    exports.setBase(jBase);
    let buf, viewBase = -1, f64, f32, u32, i32, u16, i16, u8;
    const views = () => {
      if (buf === memory.buffer && viewBase === jBase) return;
      buf = memory.buffer; viewBase = jBase;
      f64 = new Float64Array(buf, jBase); f32 = new Float32Array(buf, jBase); u32 = new Uint32Array(buf, jBase);
      i32 = new Int32Array(buf, jBase); u16 = new Uint16Array(buf, jBase); i16 = new Int16Array(buf, jBase); u8 = new Uint8Array(buf, jBase);
    };
    jViews = views;
    views();
    const R = p => jBase + p;
    const grow = end => {
      if (end > limit) throw fault('JXL_MEMORY', 'arena: too large');
      const nextSpan = Math.ceil(end / 65536) * 65536;
      if (jBase + jSpan === arenaTop()) {
        allocArena(nextSpan - jSpan, 1);
      } else {
        jMark = markArena();
        const nextBase = allocArena(nextSpan, 65536);
        new Uint8Array(memory.buffer).copyWithin(nextBase, jBase, jBase + jSpan);
        jBase = nextBase;
        exports.setBase(jBase);
      }
      jSpan = nextSpan;
      views();
    };
    const tryCap = end => { if (end > jSpan) { if (end > DECODE_CAP) return false; fixedUsed = true; try { grow(end); } catch { return false; } } return true; };
    const startScan = ((typeof __RAPIER_JXL_CAPTURE_PHOTO__ !== 'undefined' && __RAPIER_JXL_CAPTURE_PHOTO__ === true) || (typeof __RAPIER_JXL_METADATA__ !== 'undefined' && __RAPIER_JXL_METADATA__ === true) || (typeof __RAPIER_JXL_RAPIER__ !== 'undefined' && __RAPIER_JXL_RAPIER__ === true)) ? null : (bytes, start, length, tables, huffAt, entries, mcusX, total, restartInterval, single, first, zerosAt, zigzag) => {
      tables.forEach((t, i) => u16.set(t, (huffAt >> 1) + i * 65536));
      u8.set(bytes.subarray(start), DIN);
      i32.set(zigzag, (DPARAMS + 256) >> 2);
      i32.set([entries.length, mcusX, total, restartInterval, single ? 1 : 0, length, first.blocksW, 0, zerosAt ? R(zerosAt) : 0], DPARAMS >> 2);
      exports.decodeStart();
    };
    const decodeRows = ((typeof __RAPIER_JXL_CAPTURE_PHOTO__ !== 'undefined' && __RAPIER_JXL_CAPTURE_PHOTO__ === true) || (typeof __RAPIER_JXL_METADATA__ !== 'undefined' && __RAPIER_JXL_METADATA__ === true) || (typeof __RAPIER_JXL_RAPIER__ !== 'undefined' && __RAPIER_JXL_RAPIER__ === true)) ? null : (entries, slots, huffAt, row0, mcuRows, bAt, stopMcu) => {
      i32[(DPARAMS >> 2) + 7] = row0;
      let at = bAt;
      const bases = entries.map((e, i) => {
        const p = at;
        i32.set([e.h, e.v, e.c.stride, R(huffAt + slots[i][0] * 131072), R(huffAt + slots[i][1] * 131072), i, R(at)], (DPARAMS >> 2) + 16 + i * 8);
        at += mcuRows * e.v * e.c.stride * 128;
        return p;
      });
      return exports.decodeBand(stopMcu, at - bAt) ? bases : null;
    };
    let fixedUsed = false, scratchLow = false, loaded = null, priceStamp = null, priceMore = null, slabStamp = null, slabAt = 0, slabCopied = 0, lastFillWide = false;
    let tableEnd = CTAB, listsEnd = CTAB;
    const reserve = end => { fixedUsed = true; if (end > jSpan) grow(end); };
    const clearCtab = end => { if (end > CTAB) { u8.fill(0, CTAB, Math.min(CTAB_END, end)); priceStamp = priceMore = slabStamp = null; } };
    const scratchAt = bytes => {
      const low = !fixedUsed && CMAP + bytes <= CTAB;
      if (low !== scratchLow) { priceStamp = priceMore = slabStamp = null; scratchLow = low; }
      if (low) loaded = null;
      return low ? CMAP : listsEnd;
    };
    let alloc, mapHeadAt, mapValsAt, mapValsLen;
    if ((typeof __RAPIER_JXL_ENTROPY_LEAN__ !== 'undefined' && __RAPIER_JXL_ENTROPY_LEAN__ === true)) {
      alloc = (sizes, keepPrice) => {
      if (!keepPrice) priceStamp = priceMore = slabStamp = null;
      let total = 16;
      for (const s of sizes) total += (s + 7) & ~7;
      let at = (scratchAt(total) + 7) & ~7;
      const offs = sizes.map(s => { const p = at; at += (s + 7) & ~7; return p; });
      if (slabStamp && at > slabAt) slabStamp = null;
      if (at > jSpan) { grow(at); if (keepPrice) priceStamp = priceMore = slabStamp = null; }
      return offs;
    };
    } else {
      mapHeadAt = -1, mapValsAt = -1, mapValsLen = -1;
      alloc = (sizes, keepPrice) => {
      const hadSlab = slabStamp !== null;
      if (keepPrice !== 1) priceStamp = priceMore = null;
      if (keepPrice !== 1 && keepPrice !== 2) slabStamp = null;
      if (keepPrice !== 2 || !hadSlab) mapHeadAt = -1;
      let total = 16;
      for (const s of sizes) total += (s + 7) & ~7;
      const prevLow = scratchLow;
      let at = (scratchAt(total) + 7) & ~7;
      if (scratchLow !== prevLow) mapHeadAt = -1;
      const offs = sizes.map(s => { const p = at; at += (s + 7) & ~7; return p; });
      if (slabStamp && at > slabAt) slabStamp = null;
      if (at > jSpan) { grow(at); priceStamp = priceMore = slabStamp = null; mapHeadAt = -1; }
      return offs;
    };
    }
    const put = (a, off) => {
      if (a instanceof Float64Array) f64.set(a, off >> 3);
      else if (a instanceof Float32Array) f32.set(a, off >> 2);
      else if (a.BYTES_PER_ELEMENT === 4) i32.set(a, off >> 2);
      else if (a.BYTES_PER_ELEMENT === 2) i16.set(a, off >> 1);
      else u8.set(new Uint8Array(a.buffer, a.byteOffset, a.byteLength), off);
      return off;
    };
    const loadPrice = (cands, more, bits, logs, cAt, symbolBits, logLengths) => {
      if (priceStamp !== cands || priceMore !== more) {
        f64.set(symbolBits, bits >> 3); u8.set(logLengths, logs);
        (more ? [...cands, ...more] : cands).forEach((k, i) => u32.set([k.split, k.msb, k.lsb, k.splitToken], (cAt >> 2) + i * 4));
        priceStamp = cands; priceMore = more;
      }
    };
    const scanSlots = scan => {
      const single = scan.length === 1, tables = [], slot = t => { let i = tables.indexOf(t); if (i < 0) i = tables.push(t) - 1; return i; };
      const entries = scan.map(s => ({c: s.component, h: single ? 1 : s.component.h, v: single ? 1 : s.component.v, dc: s.dc, ac: s.ac}));
      if (scan.length > 4 || entries.some(e => !e.dc || !e.ac)) return null;
      const slots = entries.map(e => [slot(e.dc), slot(e.ac)]);
      return tables.length > 8 ? null : {single, first: scan[0].component, tables, entries, slots};
    };
    const runIdctBands = !(typeof __RAPIER_JXL_CAPTURE_PHOTO__ !== 'undefined' && __RAPIER_JXL_CAPTURE_PHOTO__ === true) && (typeof __RAPIER_JXL_JPEG_PIXELS__ === 'undefined' || __RAPIER_JXL_JPEG_PIXELS__ === true) ? (comps, plan, totalRows, rowBlocks, startAt, orient, onBand, loadRow) => {
      const {mxY, myY, mxC, myC, outW, outH, mode, clampW, clampH, yBias, cBias} = plan;
      const bandMcus = Math.max(2, Math.min(totalRows, Math.min(16, Math.max(2, 16384 / Math.max(1, rowBlocks) | 0))));
      const yStride = comps[0].stride * mxY + 15 & ~3, cStride = comps.length > 1 ? comps[1].stride * mxC + 15 & ~3 : 16;
      const maxYRows = bandMcus * comps[0].v * myY + 4, maxCRows = comps.length > 1 ? bandMcus * comps[1].v * myC + 4 : 4;
      const bandAt = startAt, quantAt = bandAt + bandMcus * rowBlocks * 128 + 63 & ~63, yPlane = quantAt + 1024;
      const cbPlane = yPlane + maxYRows * yStride * 4, crPlane = cbPlane + (comps.length > 1 ? maxCRows * cStride * 4 : 64);
      const vScratch = crPlane + (comps.length > 1 ? maxCRows * cStride * 4 : 64), rgbaAt = vScratch + (clampW + 32) * 8 + 63 & ~63;
      const rgbaBytes = maxYRows * outW * 4, useOrient = orient > 1 && rgbaAt + 2 * rgbaBytes + 64 <= DECODE_CAP;
      const orientDst = useOrient ? rgbaAt + rgbaBytes + 63 & ~63 : 0, end = useOrient ? orientDst + rgbaBytes : rgbaAt + rgbaBytes;
      if (orient !== null) { if (!tryCap(end)) return null; } else reserve(end);
      loaded = null;
      const oriented = useOrient ? new Uint8Array(outW * outH * 4) : null;
      try {
        comps.forEach((c, i) => { for (let k = 0; k < 64; k++) f32[((quantAt + i * 256) >> 2) + k] = c.quant[k]; });
        if (orient !== null) loadRow(-1, 0, bandAt);
        const needOverlap = mode === 2 || mode === 4;
        let heldY = 0, heldC = 0, emittedY = 0;
        for (let row0 = 0; row0 < totalRows; row0 += bandMcus) {
          const mcuRows = Math.min(bandMcus, totalRows - row0), bases = loadRow(row0, mcuRows, bandAt);
          if (!bases) return null;
          exports.idctPlane(R(bases[0]), R(quantAt), comps[0].blocksW, mcuRows * comps[0].v, comps[0].stride, mxY, myY, R(yPlane + heldY * yStride * 4), yStride, yBias);
          if (comps.length === 3) for (let q = 1; q < 3; q++)
            exports.idctPlane(R(bases[q]), R(quantAt + q * 256), comps[q].blocksW, mcuRows * comps[q].v, comps[q].stride, mxC, myC, R((q === 1 ? cbPlane : crPlane) + heldC * cStride * 4), cStride, cBias);
          const cRowBase = row0 * (comps[1]?.v ?? 1) * myC - heldC, availY = Math.min(heldY + mcuRows * comps[0].v * myY, outH - emittedY);
          if (availY <= 0) break;
          const holdOne = needOverlap && row0 + mcuRows < totalRows && emittedY + availY < outH, emitRows = holdOne ? availY - 1 : availY;
          if (emitRows > 0) {
            exports.jpegRgbaRows(R(yPlane), R(cbPlane), R(crPlane), yStride, cStride, outW, emitRows, mode, clampW, 0, emittedY, cRowBase, clampH, R(vScratch), R(rgbaAt));
            if (useOrient) {
              exports.orientBandRgba(R(rgbaAt), R(orientDst), outW, emitRows, 0, emitRows, orient);
              if (orient < 5) oriented.set(u8.subarray(orientDst, orientDst + emitRows * outW * 4), (orient >= 3 ? outH - emittedY - emitRows : emittedY) * outW * 4);
              else for (let r = 0, s = orientDst, d = (orient === 6 || orient === 7 ? outH - emittedY - emitRows : emittedY) * 4; r < outW; r++, s += emitRows * 4, d += outH * 4)
                oriented.set(u8.subarray(s, s + emitRows * 4), d);
            } else onBand(emittedY, emitRows, u8.subarray(rgbaAt, rgbaAt + emitRows * outW * 4));
            emittedY += emitRows;
          }
          if (holdOne) {
            u8.copyWithin(yPlane, yPlane + emitRows * yStride * 4, yPlane + (emitRows + 1) * yStride * 4);
            const lastC = heldC + mcuRows * comps[1].v * myC - 1;
            u8.copyWithin(cbPlane, cbPlane + lastC * cStride * 4, cbPlane + (lastC + 1) * cStride * 4);
            u8.copyWithin(crPlane, crPlane + lastC * cStride * 4, crPlane + (lastC + 1) * cStride * 4);
            heldY = heldC = 1;
          } else heldY = heldC = 0;
        }
        return {oriented};
      } finally { clearCtab(end); }
    } : null;

    const seedOut = (used, assign, prior, k) => {
      const clusters = prior.slice();
      for (let t = 0; t < used.length; t++) {
        const i = u32[(assign >> 2) + t];
        if (i === clusters.length) clusters.push({contexts: [used[t]], freqs: null, bits: 0, last: 0, cost: -1});
        else clusters[i].contexts.push(used[t]);
      }
      for (let i = 0; i < k; i++) { clusters[i].freqs = u32.slice((ROWS >> 2) + i * 64, (ROWS >> 2) + i * 64 + 64); clusters[i].bits = f64[(BITS >> 3) + i]; }
      return clusters;
    };

    let tableReady = false, cflCosts = null;
    const ensureTable = () => { if (!tableReady) { exports.initTable(); tableReady = true; } };
    engine = {
      memoryBytes: (typeof __RAPIER_JXL_CAPTURE_PHOTO__ !== 'undefined' && __RAPIER_JXL_CAPTURE_PHOTO__ === true) ? null : () => jSpan,
      ...(((typeof __RAPIER_JXL_CAPTURE_PHOTO__ !== 'undefined' && __RAPIER_JXL_CAPTURE_PHOTO__ === true) || (typeof __RAPIER_JXL_RAPIER__ !== 'undefined' && __RAPIER_JXL_RAPIER__ === true)) ? {} : {
        fitCfl(y, c, qy, qc, width, rows, stride, map, known, out = c) {
          if (!known) ensureTable();
          const mode = known ? 1 : cflCosts ? 2 : 0;
          const [quant, scales, multiples, costs, pack, yp, cp, mp] = alloc([512, 256, 256, mode === 1 ? 8 : 32769 * 8, mode === 1 ? 8 : 18688, y.byteLength, c.byteLength, map.length]);
          u32.set(qy, quant >> 2); u32.set(qc, (quant >> 2) + 64);
          if (mode === 2) f64.set(cflCosts, costs >> 3);
          put(y, yp); put(c, cp); put(map, mp);
          exports.fitCfl(R(yp), R(cp), R(quant), R(scales), R(multiples), R(costs), R(mp), width, rows, stride, mode, R(pack));
          if (mode === 0) cflCosts = f64.slice(costs >> 3, (costs >> 3) + 32769);
          out.set(i16.subarray(cp >> 1, (cp >> 1) + out.length));
          if (!known) map.set(new Int8Array(buf, R(mp), map.length));
        },
        unpackBand(row, band, stride) {
          const {width, rows, counts, at, levels} = row, dstBytes = band.byteLength;
          mapHeadAt = -1;
          const dst = (Math.max(CTAB_END, listsEnd) + 15) & ~15;
          const cntAt = dst + ((dstBytes + 7) & ~7);
          const posAt = cntAt + (((counts.byteLength || 8) + 7) & ~7);
          const lvlAt = posAt + (((at.byteLength || 8) + 7) & ~7);
          const end = lvlAt + (((levels.byteLength || 8) + 7) & ~7);
          if (end > jSpan) grow(end);
          if (counts.byteLength) u8.set(counts, cntAt);
          if (at.byteLength) u8.set(at, posAt);
          if (levels.byteLength) i16.set(levels, lvlAt >> 1);
          exports.unpackBand(R(dst), dstBytes, width, rows, stride, R(cntAt), R(posAt), R(lvlAt));
          band.set(i16.subarray(dst >> 1, (dst >> 1) + band.length));
        },
      }),
      ...((!(typeof __RAPIER_JXL_CAPTURE_PHOTO__ !== 'undefined' && __RAPIER_JXL_CAPTURE_PHOTO__ === true) && !(typeof __RAPIER_JXL_UPLOAD__ !== 'undefined' && __RAPIER_JXL_UPLOAD__ === true) && (typeof __RAPIER_JXL_RECOMPRESS__ === 'undefined' || __RAPIER_JXL_RECOMPRESS__ === true)) ? {
        ycbcrCflGain(jpeg, layout, scan) {
          const {comps, xsizeBlocks: bw, ysizeBlocks: bh, groupsY} = layout;
          const tw = (bw + 7) >> 3, qY = comps[1].quant, q0 = comps[0].quant, q2 = comps[2].quant;
          const maxRowBytes = 8 * comps[1].stride * 128;
          const tableWords = new Int32Array(392);
          for (let k = 1; k < 64; k++) {
            const f0 = ((qY[k] * 2048) / q0[k]) | 0, f2 = ((qY[k] * 2048) / q2[k]) | 0;
            const r0 = ((qY[k] << 6) / q0[k]) | 0, r2 = ((qY[k] << 6) / q2[k]) | 0;
            tableWords[k] = r0 > 1024 ? 1024 : r0;
            tableWords[64 + k] = r2 > 1024 ? 1024 : r2;
            tableWords[128 + k] = f0 > 32768 ? 32768 : f0;
            tableWords[192 + k] = f2 > 32768 ? 32768 : f2;
          }
          tableWords.set(scan, 256);
          const gyCount = Math.min(4, groupsY);
          let sampledTiles = 0, netEighthBits = 0;
          for (let gi = 0; gi < gyCount; gi++) {
            const gy = (((2 * gi + 1) * groupsY) / (2 * gyCount)) | 0;
            jpeg.band?.(gy);
            jpeg.unpackBand?.();
            const [tabs, yp, c0p, c2p] = alloc([1568, maxRowBytes, maxRowBytes, maxRowBytes]);
            i32.set(tableWords, tabs >> 2);
            const row0 = gy * 32, rows = Math.min(32, bh - row0), tileRows = (rows + 7) >> 3;
            const st = comps[1].stride, base = (row0 - (comps[1].row0 ?? 0)) * st * 64;
            const tyCount = Math.min(2, tileRows), txCount = Math.min(8, tw);
            for (let ti = 0; ti < tyCount; ti++) {
              const ty = (((2 * ti + 1) * tileRows) / (2 * tyCount)) | 0;
              const y0 = ty * 8, y1 = Math.min(rows, y0 + 8), tRows = y1 - y0;
              const from = base + y0 * st * 64, to = base + y1 * st * 64;
              i16.set(comps[1].coeffs.subarray(from, to), yp >> 1);
              i16.set(comps[0].coeffs.subarray(from, to), c0p >> 1);
              i16.set(comps[2].coeffs.subarray(from, to), c2p >> 1);
              sampledTiles += txCount;
              netEighthBits += exports.ycbcrCflTileRow(R(yp), R(c0p), R(c2p), R(tabs), bw, tRows, st, txCount, tw);
            }
          }
          return sampledTiles > 0 ? (netEighthBits / sampledTiles) | 0 : 0;
        },
        cflHistogram(y, c, multiples, seeds, scan, width, rows, stride, nzHist, posHist, magHist) {
          const [mp, sp, nz, pos, mag, yp, cp, seed] = alloc([multiples, scan, nzHist, posHist, magHist, y, c, seeds].map(a => a.byteLength));
          [multiples, scan, nzHist, posHist, magHist, y, c, seeds].forEach((a, i) => put(a, [mp, sp, nz, pos, mag, yp, cp, seed][i]));
          const total = exports.cflHistogram(R(yp), R(cp), R(mp), R(seed), R(sp), width, rows, stride, R(nz), R(pos), R(mag));
          nzHist.set(u32.subarray(nz >> 2, (nz >> 2) + nzHist.length));
          posHist.set(u32.subarray(pos >> 2, (pos >> 2) + posHist.length));
          magHist.set(u32.subarray(mag >> 2, (mag >> 2) + magHist.length));
          return total;
        },
        cflEobBand(y, c, model, visit) {
          const {multiples, order, scales, nzBits, zeroCostByNz, nzBaseByNz, magBits, width, rows, stride} = model;
          const arrs = [multiples, order, scales, nzBits, zeroCostByNz, nzBaseByNz, magBits, y, c];
          const [mp, op, sc, nz, zero, base, mag, yp, cp, out] = alloc([...arrs.map(a => a.byteLength), 16]);
          arrs.forEach((a, i) => put(a, [mp, op, sc, nz, zero, base, mag, yp, cp][i]));
          return visit({
            cost: (tx, fi) => exports.cflEobCost(R(yp), R(cp), R(mp), R(op), R(nz), R(zero), R(base), R(mag), width, rows, stride, tx, fi),
            moments: tx => (exports.cflMoments(R(yp), R(cp), R(sc), R(op), width, rows, stride, tx, R(out)), [f64[out >> 3], f64[(out >> 3) + 1]]),
          });
        },
        jpegSignatureHistogram(coeffs, width, rows, stride, dcValues, {dim, buckets, low, histograms}) {
          const [cp, dc, bp, out] = alloc([coeffs, dcValues, buckets, histograms].map(a => a.byteLength));
          put(coeffs, cp); put(dcValues, dc); put(buckets, bp); put(histograms, out);
          exports.jpegSignatureHistogram(R(cp), width, rows, stride, dim, R(dc), R(bp), low, R(out));
          histograms.set(f64.subarray(out >> 3, (out >> 3) + histograms.length));
        },
        jpegHistograms(coeffs, width, rows, stride, buckets, lumaWidth, hshift, vshift, histograms) {
          const [cp, bp, out] = alloc([coeffs.byteLength, buckets.byteLength, histograms.byteLength]);
          put(coeffs, cp); put(buckets, bp); put(histograms, out);
          exports.jpegHistograms(R(cp), width, rows, stride, R(bp), lumaWidth, hshift, vshift, R(out));
          histograms.set(f64.subarray(out >> 3, (out >> 3) + histograms.length));
        },
      } : {}),
      clusters: 256,
      flatten: flattenSparse,
      row(i, freqs, bits) { ensureTable(); u32.set(freqs, (ROWS >> 2) + i * 64); f64[(BITS >> 3) + i] = bits; exports.terms(i); },
      alive(i, live) { u8[ALIVE + i] = live ? 1 : 0; },
      priceConfigs(values, weights, candidates, {symbolBits, logLengths}) {
        const n = values.length, c = candidates.length;
        const [bits, logs, cands, scratch, best, out, vals, wts] = alloc([symbolBits.byteLength, 16, c * 16, 4096 + n * 8, 512, 16, n * 4, n * 4], 1);
        loadPrice(candidates, null, bits, logs, cands, symbolBits, logLengths);
        u32.set(values, vals >> 2); u32.set(weights, wts >> 2);
        const index = exports.priceConfigs(R(vals), R(wts), n, R(cands), c, R(bits), R(logs), R(scratch), R(best), R(out));
        return index < 0 ? null : {index, tokens: u32.slice(best >> 2, (best >> 2) + 128), raw: f64[out >> 3], cost: f64[(out >> 3) + 1]};
      },
      ...((typeof __RAPIER_JXL_ENTROPY_LEAN__ !== 'undefined' && __RAPIER_JXL_ENTROPY_LEAN__ === true) ? {
      ...((typeof __RAPIER_JXL_UPLOAD__ !== 'undefined' && __RAPIER_JXL_UPLOAD__ === true) ? {} : {priceEvery(values, weights, candidates, more, largest, {symbolBits, logLengths}) {
        ensureTable();
        const n = values.length, c = candidates.length, mc = more.length, works = c * 528 + (c + mc) * 8 + 3584 + mc * 1048 + (c + 6) * 12 + c + 6 + mc + 8 + n * 8;
        const [bits, logs, cands, vals, wts, work, out] = alloc([symbolBits.byteLength, 16, (c + mc) * 16, n * 4, n * 4, works, 120], 1);
        loadPrice(candidates, more, bits, logs, cands, symbolBits, logLengths);
        u32.set(values, vals >> 2); u32.set(weights, wts >> 2);
        const f = exports.priceEveryLean(R(vals), R(wts), n, R(cands), c, R(cands + c * 16), mc, largest, R(bits), R(logs), R(work), R(out)), list = [];
        for (let k = 0; k < f; k++) {
          const at = (out >> 2) + k * 6, from = (u32[at] - jBase) >> 2, i = u32[at + 2];
          list.push({candidate: i < c ? candidates[i] : more[i - c], tokens: u32.slice(from, from + u32[at + 1]), raw: f64[(out >> 3) + k * 3 + 2]});
        }
        return list;
      }}),
      seedAll(used, counts, tokenOf, seeds, threshold, prior = []) {
        ensureTable();
        const n = used.length, slots = counts._slots ?? null, hasRow = typeof counts.rowAt === 'function', slab = slots ? counts._slab : (hasRow ? counts.rowSlab() : counts.small);
        const largeMap = counts._large ?? null, denseLarge = counts._denseLarge ?? (typeof counts.largeAt === 'function' ? null : counts.large);
        const hasAnyLarge = largeMap ? largeMap.size > 0 : !!denseLarge;
        let pairs = 0;
        if (hasAnyLarge) for (const ctx of used) { const lm = largeMap ? largeMap.get(ctx) : denseLarge[ctx]; if (lm) pairs += lm.size; }
        const [small, tok, loff, runs, offs, ownBits, assign, lpairs] = alloc([n * 256, 256, (n + 1) * 4, n * 512, (n + 1) * 4, n * 8, n * 4, pairs * 8]);
        for (let v = 0; v < 64; v++) u32[(tok >> 2) + v] = tokenOf(v);
        let at = 0;
        for (let t = 0; t < n; t++) {
          const ctx = used[t], s = slots ? slots[ctx] : ctx, dst = (small >> 2) + t * 64;
          if (s >= 0) u32.set(slab.subarray(s << 6, (s << 6) + 64), dst); else u32.fill(0, dst, dst + 64);
          u32[(loff >> 2) + t] = at;
          if (hasAnyLarge) {
            const lm = largeMap ? largeMap.get(ctx) : denseLarge[ctx];
            if (lm) for (const [v, cnt] of lm) { u32[(lpairs >> 2) + 2 * at] = tokenOf(v); u32[(lpairs >> 2) + 2 * at + 1] = cnt; at++; }
          }
        }
        u32[(loff >> 2) + n] = at;
        const k = exports.seedAllLean(n, R(small), R(loff), R(lpairs), R(tok), seeds, threshold, R(runs), R(offs), R(ownBits), R(assign), prior.length, 0), clusters = seedOut(used, assign, prior, k);
        const offsets = u32.slice(offs >> 2, (offs >> 2) + n + 1);
        return {clusters, offsets, runs: u32.slice(runs >> 2, (runs >> 2) + 2 * offsets[n]), ownBits: f64.slice(ownBits >> 3, (ownBits >> 3) + n)};
      },
      seedSparse(used, runsIn, offsetsIn, ownBitsIn, seeds, threshold, prior = []) {
        ensureTable();
        const n = used.length, [rAt, oAt, bAt, assign] = alloc([runsIn.byteLength, offsetsIn.byteLength, ownBitsIn.byteLength, n * 4]);
        u32.set(runsIn, rAt >> 2); u32.set(offsetsIn, oAt >> 2); f64.set(ownBitsIn, bAt >> 3);
        return seedOut(used, assign, prior, exports.seedAllLean(n, 0, 0, 0, 0, seeds, threshold, R(rAt), R(oAt), R(bAt), R(assign), prior.length, 1));
      },
      pairsInit: length => { u8.fill(1, ALIVE, ALIVE + length); exports.pairsInitLean(length); },
      pairsUpdate: (length, left) => exports.pairsUpdateLean(length, left),
      pairMin: length => [exports.pairMinLean(length), u32[SCRATCH >> 2], f64[(SCRATCH >> 3) + 1]],
      assign(sparse, clusters, symbolBits, switchCost, prevAssign) {
        const n = sparse.offsets.length - 1, k = clusters.length, kPad = (k + 7) & ~7;
        const [inFreqs, symAt, tablesT, best, next, offsets, pairs, back, ctxs, prev, chosen, outFreqs, scratch] = alloc([
          k * 256, symbolBits.byteLength, kPad * 512, kPad * 8, kPad * 8, (n + 1) * 4, sparse.pairs.byteLength,
          n * k * 2, n * 4, prevAssign.byteLength, n * 4, k * 256, 896]);
        for (let i = 0; i < k; i++) u32.set(clusters[i].freqs, (inFreqs >> 2) + i * 64);
        f64.set(symbolBits, symAt >> 3);
        f64.fill(0, best >> 3, (best >> 3) + kPad);
        f64.fill(0, next >> 3, (next >> 3) + kPad);
        u32.set(sparse.offsets, offsets >> 2); u32.set(sparse.pairs, pairs >> 2);
        i32.set(sparse.ctxs, ctxs >> 2); i32.set(prevAssign, prev >> 2);
        const changed = exports.assignLean(n, k, switchCost, R(offsets), R(pairs), R(inFreqs), R(symAt), R(tablesT), R(back), R(best), R(next), R(ctxs), R(prev), R(chosen), R(outFreqs), R(scratch));
        return {changed: changed !== 0, chosen: i32.subarray(chosen >> 2, (chosen >> 2) + n), freqs: u32.subarray(outFreqs >> 2, (outFreqs >> 2) + k * 64)};
      }
      } : {
      ...((typeof __RAPIER_JXL_UPLOAD__ !== 'undefined' && __RAPIER_JXL_UPLOAD__ === true) ? {} : {priceEvery(values, weights, candidates, more, largest, {symbolBits, logLengths}) {
        ensureTable();
        const n = values.length, c = candidates.length, mc = more.length, works = c * 528 + (c + mc) * 8 + 3584 + mc * 1048 + (c + 6) * 12 + c + 6 + mc + 8 + n * 20 + 1728;
        const [bits, logs, cands, vals, wts, work, out] = alloc([symbolBits.byteLength, 16, (c + mc) * 16, n * 4, n * 4, works, 120], 1);
        loadPrice(candidates, more, bits, logs, cands, symbolBits, logLengths);
        u32.set(values, vals >> 2); u32.set(weights, wts >> 2);
        const f = exports.priceEveryFast(R(vals), R(wts), n, R(cands), c, R(cands + c * 16), mc, largest, R(bits), R(logs), R(work), R(out)), list = [];
        for (let k = 0; k < f; k++) {
          const at = (out >> 2) + k * 6, from = (u32[at] - jBase) >> 2, i = u32[at + 2];
          list.push({candidate: i < c ? candidates[i] : more[i - c], tokens: u32.slice(from, from + u32[at + 1]), raw: f64[(out >> 3) + k * 3 + 2]});
        }
        return list;
      }}),
      seedAll(used, counts, tokenOf, seeds, threshold, prior = []) {
        ensureTable();
        const n = used.length, slots = counts._slots ?? null, hasRow = typeof counts.rowAt === 'function', slab = slots ? counts._slab : (hasRow ? counts.rowSlab() : counts.small);
        const largeMap = counts._large ?? null, denseLarge = counts._denseLarge ?? (typeof counts.largeAt === 'function' ? null : counts.large);
        const hasAnyLarge = largeMap ? largeMap.size > 0 : !!denseLarge;
        let pairs = 0;
        if (hasAnyLarge) for (const ctx of used) { const lm = largeMap ? largeMap.get(ctx) : denseLarge[ctx]; if (lm) pairs += lm.size; }
        const usedSlots = slots ? counts._used : 0;
        const slottedBulk = !!(slots && usedSlots <= n * 2);
        const dense = !slots && slab.length >= counts.contexts * 64 && counts.contexts <= n * 2;
        const useMap = slottedBulk || dense;
        const smallBytes = slottedBulk ? usedSlots * 256 : dense ? counts.contexts * 256 : n * 256;
        const [small, tok, loff, runs, offs, ownBits, assign, lpairs, usedMap] = alloc([smallBytes, 256, (n + 1) * 4, n * 512, (n + 1) * 4, n * 8, n * 4, pairs * 8, useMap ? n * 4 : 0]);
        for (let v = 0; v < 64; v++) u32[(tok >> 2) + v] = tokenOf(v);
        let at = 0;
        if (useMap) {
          const copyLen = slottedBulk ? usedSlots * 64 : counts.contexts * 64;
          if (copyLen) u32.set(copyLen === slab.length ? slab : slab.subarray(0, copyLen), small >> 2);
          if (slottedBulk) {
            const um = usedMap >> 2;
            for (let t = 0; t < n; t++) i32[um + t] = slots[used[t]];
          } else u32.set(used, usedMap >> 2);
          if (!hasAnyLarge) u32.fill(0, loff >> 2, (loff >> 2) + n + 1);
          else {
            for (let t = 0; t < n; t++) {
              u32[(loff >> 2) + t] = at;
              const lm = largeMap ? largeMap.get(used[t]) : denseLarge[used[t]];
              if (lm) for (const [v, cnt] of lm) { u32[(lpairs >> 2) + 2 * at] = tokenOf(v); u32[(lpairs >> 2) + 2 * at + 1] = cnt; at++; }
            }
            u32[(loff >> 2) + n] = at;
          }
        } else {
          for (let t = 0; t < n; t++) {
            const ctx = used[t], s = slots ? slots[ctx] : ctx, dst = (small >> 2) + t * 64;
            if (s >= 0) u32.set(slab.subarray(s << 6, (s << 6) + 64), dst); else u32.fill(0, dst, dst + 64);
            u32[(loff >> 2) + t] = at;
            if (hasAnyLarge) {
              const lm = largeMap ? largeMap.get(ctx) : denseLarge[ctx];
              if (lm) for (const [v, cnt] of lm) { u32[(lpairs >> 2) + 2 * at] = tokenOf(v); u32[(lpairs >> 2) + 2 * at + 1] = cnt; at++; }
            }
          }
          u32[(loff >> 2) + n] = at;
        }
        const k = exports.seedAllFast(n, R(small), R(loff), R(lpairs), R(tok), seeds, threshold, R(runs), R(offs), R(ownBits), R(assign), prior.length, useMap ? R(usedMap) : 0);
        const offsets = u32.slice(offs >> 2, (offs >> 2) + n + 1);
        return {clusters: seedOut(used, assign, prior, k), offsets, runs: u32.slice(runs >> 2, (runs >> 2) + 2 * offsets[n]), ownBits: f64.slice(ownBits >> 3, (ownBits >> 3) + n)};
      },
      seedSparse(used, runsIn, offsetsIn, ownBitsIn, seeds, threshold, prior = []) {
        ensureTable();
        const n = used.length, [rAt, oAt, bAt, assign] = alloc([runsIn.byteLength, offsetsIn.byteLength, ownBitsIn.byteLength, n * 4]);
        u32.set(runsIn, rAt >> 2); u32.set(offsetsIn, oAt >> 2); f64.set(ownBitsIn, bAt >> 3);
        return seedOut(used, assign, prior, exports.seedAllFast(n, 0, 0, 0, 0, seeds, threshold, R(rAt), R(oAt), R(bAt), R(assign), prior.length, 1));
      },
      pairsInit: length => { u8.fill(1, ALIVE, ALIVE + length); exports.pairsInitFast(length); },
      pairsUpdate: (length, left, right = -1) => exports.pairsUpdateFast(length, left, right),
      pairMin: (() => { const out = [0, 0, 0]; return length => { out[0] = exports.pairMinFast(length); out[1] = u32[SCRATCH >> 2]; out[2] = f64[(SCRATCH >> 3) + 1]; return out; }; })(),
      mergeDown(length, maxClusters) {
        const [outPairs] = alloc([Math.max(1, length - maxClusters) * 8]);
        const count = exports.mergeDown(length, maxClusters, R(outPairs));
        return {count, pairs: i32.subarray(outPairs >> 2, (outPairs >> 2) + count * 2), rows: u32, rowsBase: ROWS >> 2, bits: f64, bitsBase: BITS >> 3};
      },
      mergeToStop(length, maxClusters, split, msb, {symbolBits, logLengths}) {
        u8.fill(1, ALIVE, ALIVE + length);
        exports.pairsInitFast(length);
        const [outPairs, bits, logs, work] = alloc([Math.max(1, length - 1) * 8, symbolBits.byteLength, 16, 5888]);
        f64.set(symbolBits, bits >> 3); u8.set(logLengths, logs);
        const count = exports.mergeToStop(length, maxClusters, split, msb, R(bits), R(logs), R(outPairs), R(work));
        return {count, pairs: i32.subarray(outPairs >> 2, (outPairs >> 2) + count * 2), rows: u32, rowsBase: ROWS >> 2, bits: f64, bitsBase: BITS >> 3};
      },
      assign(sparse, clusters, symbolBits, switchCost, prevAssign) {
        const n = sparse.offsets.length - 1, k = clusters.length, kPad = (k + 7) & ~7;
        const [inFreqs, symAt, tablesT, best, next, offsets, pairs, back, ctxs, prev, chosen, outFreqs, scratch] = alloc([
          k * 256, symbolBits.byteLength, kPad * 512, kPad * 8, kPad * 8, (n + 1) * 4, sparse.pairs.byteLength,
          n * k * 2, n * 4, prevAssign.byteLength, n * 4, k * 256, 896]);
        for (let i = 0; i < k; i++) u32.set(clusters[i].freqs, (inFreqs >> 2) + i * 64);
        f64.set(symbolBits, symAt >> 3);
        f64.fill(0, best >> 3, (best >> 3) + kPad);
        f64.fill(0, next >> 3, (next >> 3) + kPad);
        u32.set(sparse.offsets, offsets >> 2); u32.set(sparse.pairs, pairs >> 2);
        i32.set(sparse.ctxs, ctxs >> 2); i32.set(prevAssign, prev >> 2);
        const changed = exports.assignFast(n, k, switchCost, R(offsets), R(pairs), R(inFreqs), R(symAt), R(tablesT), R(back), R(best), R(next), R(ctxs), R(prev), R(chosen), R(outFreqs), R(scratch));
        return {changed: changed !== 0, chosen: i32.subarray(chosen >> 2, (chosen >> 2) + n), freqs: u32.subarray(outFreqs >> 2, (outFreqs >> 2) + k * 64)};
      },
      assignMulti(sparse, clusters, symbolBits, switchCost, prevAssign, maxPasses) {
        const n = sparse.offsets.length - 1, k = clusters.length, kPad = (k + 7) & ~7, backRow = (((k + 15) >> 4) + 1) * 2;
        const useCosts = maxPasses >= 2 && n * kPad <= 262144;
        const [inFreqs, symAt, tablesT, best, next, offsets, pairs, pairsF64, back, ctxs, prev, chosen, outFreqs, scratch, costs, dirtyTablesT, dirtyIds] = alloc([
          k * 256, symbolBits.byteLength, kPad * 512, kPad * 8, kPad * 8, (n + 1) * 4, sparse.pairs.byteLength,
          (sparse.pairs.length >> 1) * 16, n * backRow + 32, n * 4, prevAssign.byteLength, n * 4, k * 256, 1280,
          useCosts ? n * kPad * 8 : 0, useCosts ? kPad * 512 : 0, useCosts ? k * 4 : 0]);
        for (let i = 0; i < k; i++) u32.set(clusters[i].freqs, (inFreqs >> 2) + i * 64);
        f64.set(symbolBits, symAt >> 3);
        u32.set(sparse.offsets, offsets >> 2); u32.set(sparse.pairs, pairs >> 2);
        i32.set(sparse.ctxs, ctxs >> 2); i32.set(prevAssign, prev >> 2);
        const finalK = exports.assignMulti(n, k, switchCost, R(offsets), R(pairs), R(pairsF64), R(inFreqs), R(symAt), R(tablesT), R(back), R(best), R(next), R(ctxs), R(prev), R(chosen), R(outFreqs), R(scratch), maxPasses, useCosts ? R(costs) : 0, useCosts ? R(dirtyTablesT) : 0, useCosts ? R(dirtyIds) : 0);
        return {k: finalK, chosen: i32.subarray(chosen >> 2, (chosen >> 2) + n), freqs: u32.subarray(inFreqs >> 2, (inFreqs >> 2) + finalK * 64)};
      },
      mapParse: (() => {
        const priceOut = {count: 0, hadShort: false, extraBits: 0, extraBits5: 0, literals: null, distances: null, len5: null};
        return (values, minLength, chain = 64, reuse = false, priceOnly = false) => {
          const n = values.length;
          const [head, prev, runs, hashes, vals, pVal, pLen, pDist, metaOut] = alloc(
            priceOnly ? [131072, n * 4, n * 4, n * 2, n, 1056, 160, 160, 16] : [131072, n * 4, n * 4, n * 2, n, n, n * 4, n * 4, 16], 2);
          const initHead = mapHeadAt === head ? 0 : 1;
          const doReuse = reuse && !initHead && mapValsAt === vals && mapValsLen === n ? 1 : 0;
          if (!doReuse) u8.set(values, vals);
          const count = exports.mapParse(R(vals), n, minLength, chain, R(head), R(prev), R(runs), R(hashes), R(pVal), R(pLen), R(pDist), R(metaOut), initHead, doReuse, priceOnly ? 1 : 0);
          if (n > 0) { mapHeadAt = head; mapValsAt = vals; mapValsLen = n; }
          if (priceOnly) {
            const m = metaOut >> 2;
            priceOut.count = count;
            priceOut.hadShort = u32[m] !== 0;
            priceOut.extraBits = u32[m + 1];
            priceOut.extraBits5 = u32[m + 2];
            priceOut.literals = u32.subarray(pVal >> 2, (pVal >> 2) + 264);
            priceOut.distances = u32.subarray(pLen >> 2, (pLen >> 2) + 40);
            priceOut.len5 = u32.subarray(pDist >> 2, (pDist >> 2) + 40);
            return priceOut;
          }
          return {
            count, hadShort: u32[metaOut >> 2] !== 0,
            pVal: u8.subarray(pVal, pVal + count),
            pLen: u32.subarray(pLen >> 2, (pLen >> 2) + count),
            pDist: u32.subarray(pDist >> 2, (pDist >> 2) + count),
          };
        };
      })(),
      priceSmallestMap(compMap, nonEmpty, origN, lz = true, limitBits = Infinity) {
        const cap = limitBits < Infinity ? Math.min(2147483647, Math.floor(limitBits) + 1) : 2147483647;
        if (cap <= 0) return -1;
        const u = compMap.length, hasNe = !!(nonEmpty && nonEmpty.length !== origN);
        const [head, prev, runs, hashes, scr, mapBuf, movedBuf, pVal, pLen, pDist, metaOut, cmAt, neAt] = alloc(
          [131072, origN * 4, origN * 4, origN * 2, 21504, hasNe ? origN : 0, origN, 1056, 160, 160, 16, u, hasNe ? u * 4 : 0], 2);
        const initHead = mapHeadAt === head ? 0 : 1;
        if (u) u8.set(compMap, cmAt);
        if (hasNe) i32.set(nonEmpty, neAt >> 2);
        const bits = exports.priceSmallestMap(R(cmAt), hasNe ? R(neAt) : 0, u, origN, lz ? 1 : 0, cap, R(head), initHead, R(scr), hasNe ? R(mapBuf) : 0, R(movedBuf), R(prev), R(runs), R(hashes), R(pVal), R(pLen), R(pDist), R(metaOut));
        if (u32[(metaOut >> 2) + 3] === 0) mapHeadAt = head;
        mapValsAt = -1;
        return bits;
      }
      }),
      hasSlab: (slab, len) => slabStamp === slab && slabCopied >= len,
      ...((typeof __RAPIER_JXL_ENTROPY_LEAN__ !== 'undefined' && __RAPIER_JXL_ENTROPY_LEAN__ === true) ? {
      sumRows64(slab, slabLen, rowOffsets, count, out64) {
        const reserveBytes = 65536, copyLen = slabStamp === slab && slabCopied >= slabLen ? slabCopied : slabLen;
        const sBytes = (copyLen * 4 + 15) & ~15, oBytes = (count * 4 + 15) & ~15;
        const base = (scratchAt(reserveBytes + sBytes + oBytes + 272) + reserveBytes + 15) & ~15;
        const oAt = base + sBytes, rAt = oAt + oBytes, end = rAt + 256;
        if (end > jSpan) { grow(end); priceStamp = priceMore = slabStamp = null; slabCopied = 0; }
        if (slabStamp !== slab || slabAt !== base || slabCopied < slabLen) {
          u32.set(copyLen === slab.length ? slab : slab.subarray(0, copyLen), base >> 2);
          slabStamp = slab; slabAt = base; slabCopied = copyLen;
        }
        u32.set(rowOffsets.subarray(0, count), oAt >> 2);
        exports.sumRows64(R(base), R(oAt), count, R(rAt));
        out64.set(u32.subarray(rAt >> 2, (rAt >> 2) + 64));
      },
      shannonBits(counts) {
        if (counts._slots) return null;
        ensureTable();
        const small = counts.rowSlab(), totals = counts.totals, n = totals.length;
        const [sAt, tAt] = alloc([small.byteLength, totals.byteLength]);
        u32.set(small, sAt >> 2); f64.set(totals, tAt >> 3);
        return exports.shannonBitsLean(R(sAt), R(tAt), n);
      }
      } : {
      sumRows64(slab, slabLen, rowOffsets, count, out64) {
        const reserveBytes = 262144, copyLen = slabStamp === slab && slabCopied >= slabLen ? slabCopied : slabLen;
        const sBytes = (copyLen * 4 + 15) & ~15, oBytes = (count * 4 + 15) & ~15;
        const base = (scratchAt(reserveBytes + sBytes + oBytes + 272) + reserveBytes + 15) & ~15;
        const oAt = base + sBytes, rAt = oAt + oBytes, end = rAt + 256;
        if (end > jSpan) { grow(end); priceStamp = priceMore = slabStamp = null; slabCopied = 0; }
        if (slabStamp !== slab || slabAt !== base || slabCopied < slabLen) {
          u32.set(copyLen === slab.length ? slab : slab.subarray(0, copyLen), base >> 2);
          slabStamp = slab; slabAt = base; slabCopied = copyLen;
        }
        u32.set(rowOffsets.subarray(0, count), oAt >> 2);
        exports.sumRows64(R(base), R(oAt), count, R(rAt));
        out64.set(u32.subarray(rAt >> 2, (rAt >> 2) + 64));
      },
      mergeRows64(srcSlab, srcLen, pairs, pairCount, dstSlab, dstCount) {
        if (!dstCount) return;
        mapHeadAt = -1;
        const reserveBytes = 262144, copyLen = slabStamp === srcSlab && slabCopied >= srcLen ? slabCopied : srcLen;
        const sBytes = (copyLen * 4 + 15) & ~15, dBytes = dstCount * 256, pBytes = (pairCount * 8 + 15) & ~15;
        const base = (scratchAt(reserveBytes + sBytes + dBytes + pBytes) + reserveBytes + 15) & ~15;
        const dAt = base + sBytes, pAt = dAt + dBytes, end = pAt + pBytes;
        if (end > jSpan) { grow(end); priceStamp = priceMore = slabStamp = null; slabCopied = 0; }
        if (slabStamp !== srcSlab || slabAt !== base || slabCopied < srcLen) {
          u32.set(copyLen === srcSlab.length ? srcSlab : srcSlab.subarray(0, copyLen), base >> 2);
          slabStamp = srcSlab; slabAt = base; slabCopied = copyLen;
        }
        i32.set(pairs.subarray(0, pairCount * 2), pAt >> 2);
        exports.mergeRows64(R(base), R(dAt), dstCount, R(pAt), pairCount);
        dstSlab.set(u32.subarray(dAt >> 2, (dAt >> 2) + dstCount * 64));
      },
      shannonSmallBits(counts) {
        ensureTable();
        mapHeadAt = -1;
        const slots = counts._slots ?? null, small = slots ? counts._slab : counts.rowSlab(), totals = counts.totals, n = totals.length;
        const smallLen = slots ? counts._used * 64 : n * 64;
        const tBytes = (n * 8 + 15) & ~15, slBytes = slots ? ((n * 4 + 15) & ~15) : 0;
        const hitSlab = slabStamp === small && slabCopied >= smallLen;
        const sBytes = hitSlab ? 0 : ((smallLen * 4 + 15) & ~15);
        const need = sBytes + slBytes + tBytes;
        let at = slabStamp ? ((slabAt + ((slabCopied * 4 + 15) & ~15) + 15) & ~15) : 0;
        if (slabStamp && scratchLow && at + need > CTAB) { slabStamp = null; slabCopied = 0; }
        if (slabStamp && at + need > jSpan) { grow(at + need); priceStamp = priceMore = slabStamp = null; slabCopied = 0; }
        let sAt, slAt, tAt;
        if (slabStamp && hitSlab) {
          sAt = slabAt; slAt = at; tAt = slAt + slBytes;
        } else if (slabStamp) {
          sAt = at; slAt = sAt + sBytes; tAt = slAt + slBytes;
          if (smallLen) u32.set(smallLen === small.length ? small : small.subarray(0, smallLen), sAt >> 2);
        } else {
          const reserveBytes = 262144, fullSBytes = (smallLen * 4 + 15) & ~15;
          const base = (scratchAt(reserveBytes + fullSBytes + slBytes + tBytes) + reserveBytes + 15) & ~15;
          const end = base + fullSBytes + slBytes + tBytes;
          if (end > jSpan) { grow(end); priceStamp = priceMore = slabStamp = null; slabCopied = 0; }
          sAt = base; slAt = base + fullSBytes; tAt = slAt + slBytes;
          if (smallLen) {
            u32.set(smallLen === small.length ? small : small.subarray(0, smallLen), sAt >> 2);
            slabStamp = small; slabAt = base; slabCopied = smallLen;
          }
        }
        if (slots) i32.set(slots, slAt >> 2);
        f64.set(totals, tAt >> 3);
        return exports.shannonBitsSlotted(R(sAt), slots ? R(slAt) : 0, R(tAt), n);
      }
      }),
      fill: (typeof __RAPIER_JXL_CAPTURE_PHOTO__ !== 'undefined' && __RAPIER_JXL_CAPTURE_PHOTO__ === true) ? null : function fill(state, g, pass, density) {
        const {authoredOrderPasses, groupsX, progression, contexts, lumaBuckets, lumaW, xsizeBlocks, ysizeBlocks, comps, grey,
          orders, counted, blockCounts, nonZero, hshifts, vshifts} = state;
        if (progression || nonZero || contexts.map.length > 2560) return null;
        const wide = comps.some((comp, c) => !(grey && c !== 1) && comp.coeffs instanceof Int32Array) ? 1 : 0;
        const coeffBase = wide ? WCOEFFS : FCOEFFS, ctxBase = wide ? WCTXS : FCTXS, valueBase = wide ? WVALUES : FVALUES;
        reserve(wide ? WVALUES + GROUP_VALUES * 4 : CTAB);
        const plane = wide ? i32 : i16, authored = authoredOrderPasses?.[pass];
        i32.set(density, FDENSITY >> 2); i32.set(contexts.map, FMAP >> 2);
        const bx0 = g % groupsX * 32, by0 = (g / groupsX | 0) * 32, bw = Math.min(32, xsizeBlocks - bx0), bh = Math.min(32, ysizeBlocks - by0);
        const widths = [0, 1, 2].map(c => Math.ceil(bw / (1 << hshifts[c]))), rowsC = [0, 1, 2].map(c => Math.ceil(bh / (1 << vshifts[c])));
        i32.set([bw, bh, contexts.numCtxs, contexts.numDc, contexts.thresholds.length > 0 ? 1 : 0, counted ? 1 : 0, grey ? 1 : 0,
          ...hshifts, ...vshifts, widths[1], ...widths], FILL >> 2);
        for (let c = 0; c < 3; c++) {
          i32.set(authored?.ordinary?.[c] || orders[c], (FORDER >> 2) + c * 64);
          if (grey && c !== 1) continue;
          const {coeffs, stride, row0} = comps[c], w = widths[c], x = bx0 >> hshifts[c], y = by0 >> vshifts[c], base = (coeffBase >> 1 + wide) + c * 65536;
          const first = row0 > 0 ? row0 * stride : 0;
          for (let r = 0; r < rowsC[c]; r++) {
            const at = (y + r) * stride + x;
            plane.set(coeffs.subarray((at - first) * 64, (at - first + w) * 64), base + r * w * 64);
            if (counted) u8.set(blockCounts[c].subarray(at, at + w), FCOUNTS + c * 1024 + r * w);
          }
        }
        if (contexts.thresholds.length > 0) {
          const x = bx0 >> hshifts[1], y = by0 >> vshifts[1], w = widths[1];
          for (let r = 0; r < rowsC[1]; r++) u8.set(lumaBuckets.subarray((y + r) * lumaW + x, (y + r) * lumaW + x + w), FBUCKETS + r * w);
        }
        const n = exports.fill(R(coeffBase), R(ctxBase), R(valueBase), wide);
        if (!counted) for (let c = 0; c < 3; c++) if (!grey || c === 1) {
          const {stride} = comps[c], w = widths[c], x = bx0 >> hshifts[c], y = by0 >> vshifts[c];
          for (let r = 0; r < rowsC[c]; r++) blockCounts[c].set(u8.subarray(FCOUNTS + c * 1024 + r * w, FCOUNTS + c * 1024 + (r + 1) * w), (y + r) * stride + x);
        }
        lastFillWide = wide === 1;
        const filled = [n, u16.subarray(ctxBase >> 1, (ctxBase >> 1) + n), wide ? u32.subarray(valueBase >> 2, (valueBase >> 2) + n) : u16.subarray(valueBase >> 1, (valueBase >> 1) + n)];
        if (wide) filled.wide = true;
        return filled;
      },
      ...(((typeof __RAPIER_JXL_CAPTURE_PHOTO__ !== 'undefined' && __RAPIER_JXL_CAPTURE_PHOTO__ === true) || (typeof __RAPIER_JXL_RAPIER__ !== 'undefined' && __RAPIER_JXL_RAPIER__ === true)) ? {} : {
      sequentialScan(out, entries, nx, ny, restart, zeros, pad, zigzag, loadBand = null, per = 0) {
        const rowBlocks = entries.reduce((n, e) => n + e.v * e.stride, 0);
        if (entries.length > 4 || rowBlocks > BAND_BLOCKS || zeros.size > 65536 || pad && pad.bits.length > 65536 || out.pending) return false;
        reserve(CTAB);
        const runs = [...zeros].sort((a, b) => a[0] - b[0]);
        runs.forEach(([block, count], i) => { u32[(JZEROS >> 2) + 2 * i] = block; u32[(JZEROS >> 2) + 2 * i + 1] = count; });
        if (pad) pad.bits.forEach((bit, i) => { u8[JPADS + i] = bit === 0 || bit === 1 ? bit : 255; });
        i32.set(zigzag, JZIGZAG >> 2);
        entries.forEach((e, i) => { i32.set(e.dc, (JCODES >> 2) + i * 514); i32.set(e.ac, (JCODES >> 2) + i * 514 + 257); });
        loaded = null;
        exports.scanStart(pad ? pad.at : 0);
        const band = BAND_BLOCKS / rowBlocks | 0;
        for (let y0 = 0; y0 < ny;) {
          const limitY = loadBand ? Math.min(ny, ((y0 / per | 0) + 1) * per) : ny;
          const rows = Math.min(band, limitY - y0);
          if (loadBand) loadBand(y0);
          i32.set([entries.length, nx, rows, restart, pad ? pad.bits.length : -1, 0, runs.length], JSCAN >> 2);
          let at = JBAND;
          entries.forEach((e, i) => {
            const baseRow = y0 * e.v - (e.row0 || 0);
            const from = baseRow * e.stride * 64, to = Math.min(e.co.length, (baseRow + rows * e.v) * e.stride * 64);
            i16.set(e.co.subarray(from, to), at >> 1);
            i32.set([e.h, e.v, e.stride, R(at), e.index], (JSCAN >> 2) + 8 + i * 8);
            at += rows * e.v * e.stride * 128;
          });
          const bytes = exports.scanBand();
          if (bytes < 0) return null;
          out.chunk(u8.subarray(OUT, OUT + bytes));
          y0 += rows;
        }
        out.acc = u32[(JSCAN >> 2) + 56]; out.pending = u32[(JSCAN >> 2) + 57];
        if (pad) pad.at = u32[(JSCAN >> 2) + 7];
        return true;
      },
      sequentialDecode(bytes, start, frame, scan, restartInterval, zigzag) {
        const s = scanSlots(scan);
        if (!s) return null;
        const {single, first, tables, entries, slots} = s, length = bytes.length - start;
        const rowBlocks = entries.reduce((n, e) => n + e.v * e.c.stride, 0);
        const total = single ? first.blocksW * first.blocksH : frame.mcusX * frame.mcusY, perRow = single ? first.blocksW : frame.mcusX;
        const zerosAt = DIN + length + 15 & ~15;
        const banded = !!frame.bands;
        if (banded && (frame.packed === false || !(frame.packedLimit > 0))) return null;
        const bandRows = banded ? (single ? 32 * first.v : 32) / frame.vmax : BAND_BYTES / 128 / rowBlocks | 0;
        if (banded ? !Number.isInteger(bandRows) || bandRows < 1 : !bandRows) return null;
        const bandAt = banded ? zerosAt + 524288 + 15 & ~15 : DBAND, maxCB = banded ? Math.max(...entries.map(e => bandRows * e.v * e.c.stride)) : 0;
        const dcOut = banded ? bandAt + bandRows * rowBlocks * 128 + 15 & ~15 : 0, natAt = banded ? dcOut + maxCB * 2 + 15 & ~15 : 0;
        const countsOut = banded ? natAt + entries.length * 256 + 15 & ~15 : 0, atOut = banded ? countsOut + maxCB + 15 & ~15 : 0;
        const levelsOut = banded ? atOut + maxCB * 64 + 15 & ~15 : 0, end = banded ? levelsOut + maxCB * 128 : zerosAt + 524288;
        if (!tryCap(end)) return null;
        loaded = null;
        try {
          tableReady = false;
          startScan(bytes, start, length, tables, 0, entries, frame.mcusX, total, restartInterval, single, first, zerosAt, zigzag);
          const setDesc = (row0, mcuRows, bAt) => decodeRows(entries, slots, 0, row0, mcuRows, bAt, Math.min(total, (row0 + bandRows) * perRow));
          if (!banded) {
            for (let row0 = 0; row0 * perRow < total; row0 += bandRows) {
              const bases = setDesc(row0, bandRows, DBAND);
              if (!bases) return null;
              entries.forEach((e, i) => {
                const from = row0 * e.v * e.c.stride * 64, to = Math.min(e.c.coeffs.length, (row0 + bandRows) * e.v * e.c.stride * 64);
                e.c.coeffs.set(i16.subarray(bases[i] >> 1, (bases[i] >> 1) + to - from), from);
              });
            }
          } else {
            const per = bandRows * perRow, points = [], packedComp = [], dcList = entries.map(e => Int16Array.from(e.c.dc));
            entries.forEach((e, i) => u32.set(e.c.natural, (natAt + i * 256) >> 2));
            let addedBytes = 0;
            for (let row0 = 0, unit = 0; unit < total; row0 += bandRows, unit += per) {
              const mcuRows = Math.min(bandRows, Math.ceil((total - unit) / perRow)), bases = setDesc(row0, mcuRows, bandAt);
              if (!bases) return null;
              const compRows = [];
              for (let i = 0; i < entries.length; i++) {
                const e = entries[i], width = single ? e.c.blocksW : e.c.stride, eRows = single ? Math.min(bandRows, e.c.blocksH - row0) : mcuRows * e.v;
                u8.fill(0, dcOut, dcOut + eRows * e.c.stride * 2);
                const nz = exports.packBand(R(bases[i]), width, eRows, e.c.stride, R(dcOut), R(natAt + i * 256), R(countsOut), R(atOut), R(levelsOut));
                dcList[i].set(i16.subarray(dcOut >> 1, (dcOut >> 1) + eRows * e.c.stride), (single ? row0 : row0 * e.v) * e.c.stride);
                if ((frame.packedBytes || 0) + (addedBytes += width * eRows + nz * 3) > frame.packedLimit) return null;
                compRows.push({width, rows: eRows, counts: u8.slice(countsOut, countsOut + width * eRows),
                  at: u8.slice(atOut, atOut + nz), levels: i16.slice(levelsOut >> 1, (levelsOut >> 1) + nz)});
              }
              points.push({unit}); packedComp.push(compRows);
            }
            entries.forEach((e, i) => { e.c.dc.set(dcList[i]); e.c.natural.set(u32.subarray((natAt + i * 256) >> 2, ((natAt + i * 256) >> 2) + 64)); });
            frame.packedBytes = (frame.packedBytes || 0) + addedBytes;
            frame.bands.push({scan, restartInterval, points, total, packed: null, packedComp});
          }
          entries.forEach((e, i) => { e.c.pred = i32[((DPARAMS + 224) >> 2) + i]; });
          const zeros = [];
          for (let i = 0, n = u32[(DPARAMS >> 2) + 11]; i < n; i++) zeros.push([u32[(zerosAt >> 2) + 2 * i], u32[(zerosAt >> 2) + 2 * i + 1]]);
          return {pos: start + u32[(DPARAMS >> 2) + 10], zeros, canonical: u32[(DPARAMS >> 2) + 12] === 0};
        } finally { clearCtab(end); }
      },
      ...((typeof __RAPIER_JXL_JPEG_PIXELS__ === 'undefined' || __RAPIER_JXL_JPEG_PIXELS__ === true) ? (() => {
        const prepareWasmScans = (bytes, parsed, zigzag) => {
          const {components: comps, scanList, mcusX, mcusY, progressive} = parsed;
          if (!scanList?.length || comps.length > 4) return null;
          const defs = [], slotOf = def => {
            let i = defs.findIndex(d => d.counts === def.counts && d.symbols === def.symbols);
            if (i < 0) i = defs.push(def) - 1;
            return i;
          };
          const specs = [];
          for (const sc of scanList) {
            const {scan, ss, se, ah, al, restartInterval, start, end} = sc;
            if (scan.length > 4) return null;
            const mode = !progressive ? 0 : ss === 0 ? (ah === 0 ? 1 : 2) : (ah === 0 ? 3 : 4);
            const needDc = mode <= 1, needAc = mode === 0 || mode >= 3;
            const entries = [];
            for (const s of scan) {
              if ((needDc && !s.tables[0]) || (needAc && !s.tables[1])) return null;
              entries.push({c: s.component, dcSlot: needDc ? slotOf(s.tables[0]) : -1, acSlot: needAc ? slotOf(s.tables[1]) : -1, compIdx: comps.indexOf(s.component)});
            }
            const single = scan.length === 1, first = scan[0].component;
            specs.push({start, end, restartInterval, single, first, mode, ss, se, al, entries,
              total: single ? first.blocksW * first.blocksH : mcusX * mcusY,
              per: single ? first.blocksW * first.v : mcusX});
          }
          if (defs.length > 32) return null;
          const scansAt = DPARAMS + 512, rawStart = scanList[0].start, rawEnd = scanList[scanList.length - 1].end, rawLen = rawEnd - rawStart;
          const rawAt = scansAt + specs.length * 192 + 63 & ~63, extraHuffAt = rawAt + rawLen + 63 & ~63;
          const tableAddr = slot => slot < 0 ? 0 : slot < 4 ? slot * 131072 : extraHuffAt + (slot - 4) * 131072;
          const bandStart = extraHuffAt + Math.max(0, defs.length - 4) * 131072 + 63 & ~63;
          return {
            bandStart,
            init() {
              if (defs.length) tableReady = false;
              for (let i = 0; i < defs.length; i++) {
                u8.set(defs[i].counts, DPARAMS + 64);
                u8.set(defs[i].symbols, DPARAMS + 80);
                exports.buildHuff(R(DPARAMS + 64), R(DPARAMS + 80), R(tableAddr(i)));
              }
              i32.set(zigzag, (DPARAMS + 256) >> 2);
              if (rawLen > 0) u8.set(bytes.subarray(rawStart, rawEnd), rawAt);
              u8.fill(0, scansAt, scansAt + specs.length * 192);
              specs.forEach((sp, s) => {
                const st = scansAt + s * 192;
                i32[(st >> 2) + 3] = R(rawAt + (sp.start - rawStart));
                i32[(st >> 2) + 4] = R(rawAt + (sp.end - rawStart));
                i32[(st >> 2) + 6] = sp.total;
                i32[(st >> 2) + 7] = sp.restartInterval;
                i32[(st >> 2) + 8] = sp.entries.length;
                i32[(st >> 2) + 9] = sp.single ? 1 : 0;
                i32[(st >> 2) + 10] = sp.first.blocksW;
                i32[(st >> 2) + 11] = mcusX;
                i32[(st >> 2) + 12] = sp.mode;
                i32[(st >> 2) + 13] = sp.ss;
                i32[(st >> 2) + 14] = sp.se;
                i32[(st >> 2) + 15] = sp.al;
                i32[(st >> 2) + 16] = -1;
                sp.entries.forEach((e, idx) => {
                  i32.set([sp.single ? 1 : e.c.h, sp.single ? 1 : e.c.v, e.c.stride, e.dcSlot < 0 ? 0 : R(tableAddr(e.dcSlot)), e.acSlot < 0 ? 0 : R(tableAddr(e.acSlot)), e.compIdx], (st + 96 + idx * 24) >> 2);
                });
              });
            },
            decode(row0, mcuRows, bandAt) {
              let at = bandAt;
              const bases = comps.map((c, i) => {
                const p = at;
                i32[(DPARAMS >> 2) + i * 2] = R(p);
                i32[(DPARAMS >> 2) + i * 2 + 1] = row0 * c.v;
                at += mcuRows * c.v * c.stride * 128;
                return p;
              });
              u8.fill(0, bandAt, at);
              for (let s = 0; s < specs.length; s++) {
                const sp = specs[s], until = Math.min(sp.total, (row0 + mcuRows) * sp.per);
                if (!exports.decodeScanUnits(R(scansAt + s * 192), until, R(DPARAMS))) return null;
              }
              return bases;
            },
          };
        };
        return {
          renderScanBands(bytes, parsed, plan, onBand, zigzag, orient = 1, openBands) {
            const comps = parsed.components;
            const rowBlocks = comps.reduce((n, c) => n + c.v * c.stride, 0);
            let emittedEnd = 0;
            const trackedBand = (y, rows, view) => { emittedEnd = Math.max(emittedEnd, y + rows); onBand(y, rows, view); };
            const ws = prepareWasmScans(bytes, parsed, zigzag);
            if (ws) {
              const got = runIdctBands(comps, plan, plan.mcusY, rowBlocks, ws.bandStart, orient, trackedBand,
                (row0, mcuRows, bandAt) => row0 < 0 ? (ws.init(), null) : ws.decode(row0, mcuRows, bandAt));
              if (got) return got;
            }
            const maxMcus = Math.max(2, Math.min(plan.mcusY, Math.min(16, Math.max(2, 16384 / Math.max(1, rowBlocks) | 0))));
            const pull = openBands(maxMcus);
            const resumeBand = (y, rows, view) => {
              if (y + rows <= emittedEnd) return;
              if (y < emittedEnd) { const skip = emittedEnd - y; onBand(emittedEnd, rows - skip, view.subarray(skip * plan.outW * 4)); }
              else onBand(y, rows, view);
            };
            return runIdctBands(comps, plan, plan.mcusY, rowBlocks, DPARAMS, null, resumeBand, (row0, mcuRows, bandAt) => {
              const bandCoeffs = pull(row0, mcuRows);
              let at = bandAt;
              return comps.map((c, i) => {
                const p = at, len = mcuRows * c.v * c.stride * 64;
                i16.set(bandCoeffs[i].subarray(0, len), at >> 1);
                at += len * 2;
                return p;
              });
            });
          },
          async renderGeneralBands(bytes, parsed, onBand, zigzag, openBands) {
            const comps = parsed.components, count = comps.length;
            const hmax = Math.max(...comps.map(c => c.h)), vmax = Math.max(...comps.map(c => c.v));
            const {width, height} = parsed, mcusY = Math.ceil(height / (8 * vmax));
            const bandMcus = Math.max(1, Math.min(8, 131072 / Math.max(1, width * vmax * 8) | 0));
            let render;
            try {
              const binary = () => Uint8Array.from(atob(JPEG_GENERAL_ROWS), c => c.charCodeAt(0));
              if (!await compileWasm('general', binary)) throw 0;
              render = new WebAssembly.Instance(wasmModule('general', binary), {env: {memory}}).exports.jpegGeneralRows;
            } catch {
              throw fault('JXL_WASM', 'JPEG layout: ' + comps.map(c => c.h + 'x' + c.v).join('/') + (count === 4 ? ' CMYK/YCCK' : '') + ': kernel unavailable');
            }
            const mode = count === 1 ? 0 : count === 3 ? (parsed.ycbcr ? 1 : 2) : parsed.adobeTransform === 2 ? 5 : parsed.adobeTransform === 0 ? 3 : 4;
            loaded = priceStamp = null;
            const winSize = bandMcus + 2;
            const ring = Array.from({length: winSize}, () => comps.map(c => new Int16Array(c.v * c.stride * 64)));
            const rowBytes = comps.reduce((n, c) => n + c.v * c.stride * 128, 0);
            const ws = prepareWasmScans(bytes, parsed, zigzag);
            let useWasm = !!ws && tryCap(ws.bandStart + rowBytes), pullJs = null, nextMcu = 0;
            if (useWasm) ws.init();
            else pullJs = openBands(1);
            const ensureMcu = target => {
              while (nextMcu <= target && nextMcu < mcusY) {
                const slot = ring[nextMcu % winSize];
                if (useWasm) {
                  const bases = ws.decode(nextMcu, 1, ws.bandStart);
                  if (!bases) {
                    const failPull = openBands(1);
                    for (let r = 0; r <= nextMcu; r++) failPull(r, 1);
                  }
                  comps.forEach((c, i) => slot[i].set(i16.subarray(bases[i] >> 1, (bases[i] >> 1) + slot[i].length)));
                } else {
                  const got = pullJs(nextMcu, 1);
                  comps.forEach((c, i) => slot[i].set(got[i].subarray(0, slot[i].length)));
                }
                nextMcu++;
              }
            };
            const workStart = useWasm ? ws.bandStart + rowBytes + 63 & ~63 : DPARAMS;
            let touchedEnd = workStart;
            try {
              for (let row0 = 0; row0 < mcusY; row0 += bandMcus) {
                const rows = Math.min(bandMcus, mcusY - row0), first = Math.max(0, row0 - 1), endMcu = Math.min(mcusY, row0 + rows + 1), decodedMcus = endMcu - first;
                ensureMcu(endMcu - 1);
                const y0 = row0 * vmax * 8, emittedRows = Math.min(height - y0, rows * vmax * 8);
                let at = workStart;
                const coff = comps.map(c => { const p = at; at += decodedMcus * c.v * c.stride * 128; return p; });
                const quantAt = at + 63 & ~63;
                at = quantAt + 256 * count;
                const plane = comps.map(c => { const stride = c.stride * 8 + 15 & ~3, p = {base: at, stride}; at += decodedMcus * c.v * 8 * stride * 4; return p; });
                const descAt = at + 63 & ~63, rgbaAt = descAt + 28 * count + 63 & ~63, end = rgbaAt + emittedRows * width * 4;
                if (end > touchedEnd) touchedEnd = end;
                reserve(end);
                comps.forEach((c, i) => {
                  const base = coff[i], step = c.v * c.stride * 64;
                  for (let m = 0; m < decodedMcus; m++) i16.set(ring[(first + m) % winSize][i], (base >> 1) + m * step);
                  for (let k = 0; k < 64; k++) f32[((quantAt + i * 256) >> 2) + k] = c.quant[k];
                  exports.idctPlane(R(base), R(quantAt + i * 256), c.blocksW, decodedMcus * c.v, c.stride, 8, 8, R(plane[i].base), plane[i].stride, 128);
                  i32.set([R(plane[i].base), plane[i].stride, c.h, c.v, Math.ceil(width * c.h / hmax), Math.ceil(height * c.v / vmax), first * c.v * 8], (descAt >> 2) + i * 7);
                });
                render(R(descAt), width, height, y0, emittedRows, hmax, vmax, count, mode, R(rgbaAt));
                onBand(y0, emittedRows, u8.subarray(rgbaAt, rgbaAt + emittedRows * width * 4));
              }
            } finally { clearCtab(touchedEnd); }
          },
        };
      })() : {}),
      }),
      prefixFilled: (typeof __RAPIER_JXL_CAPTURE_PHOTO__ !== 'undefined' && __RAPIER_JXL_CAPTURE_PHOTO__ === true) ? null : function prefixFilled(model) {
        const {contextMap, histograms} = model;
        if (histograms.length > 255 || contextMap.length > 8192 || histograms.some(h => h.code.lengths.length > 256)) return null;
        return (w, n) => {
          if (loaded !== model) {
            reserve(CTAB);
            const slots = [0, 0, 0];
            u8.set(contextMap, CMAP);
            histograms.forEach(({code, config}, id) => {
              const base = HISTOGRAMS + id * TABLE_SIZE;
              u8.fill(0, base, base + TABLE_SIZE);
              for (let v = 0; v < 64; v++) {
                hybridToken(config, v, slots);
                const len = code.lengths[slots[0]], total = len + slots[1], gen = len === undefined || total > 24;
                i32[(base >> 2) + v] = gen ? -1 : total;
                i32[((base + 256) >> 2) + v] = gen ? 0 : code.codes[slots[0]] | slots[2] << len;
              }
              u8.set(code.lengths, base + 512); u16.set(code.codes, (base + 768) >> 1);
              i32.set([config.split, config.msb, config.lsb], (base + 10000) >> 2);
            });
            loaded = model;
          }
          exports.tokensIn(0, n);
          drainBits(w, u8, OUT, exports.prefixWrite(n, w.acc, w.pending), u32[SCRATCH >> 2], u32[(SCRATCH >> 2) + 1]);
        };
      },
      ...(((typeof __RAPIER_JXL_CAPTURE_PHOTO__ !== 'undefined' && __RAPIER_JXL_CAPTURE_PHOTO__ === true) || (typeof __RAPIER_JXL_METADATA__ !== 'undefined' && __RAPIER_JXL_METADATA__ === true) || (typeof __RAPIER_JXL_RAPIER__ !== 'undefined' && __RAPIER_JXL_RAPIER__ === true)) ? {} : {
      brotliParse: (typeof __RAPIER_JXL_UPLOAD__ !== 'undefined' && __RAPIER_JXL_UPLOAD__ === true) ? undefined : (data, start, end, windowBits, model) => {
        priceStamp = priceMore = null;
        const reach = (1 << windowBits) - 16, origin = Math.max(0, start - reach), bytes = data.subarray(origin, end);
        const n = end - start, base = 1 << 32 - Math.clz32(n), input = DYNAMIC, heads = input + bytes.length + 11 & -4;
        const previous = heads + 262144, prefix = previous + bytes.length * 4, records = prefix + (n + 1) * 4;
        const mins = records + (n + 1) * 16, copies = mins + base * 8, choices = copies + base * 32, prices = choices + 192, out = prices + model.length;
        reserve(out + Math.ceil(n / 2) * 12 + 16);
        u8.set(bytes, input); u8.fill(0, input + bytes.length, heads); u8.set(model, prices);
        const words = exports.brotliParse(R(input), start - origin, n, reach, R(heads), R(previous), R(prefix), R(records), R(mins), R(copies), base, R(prices), R(choices), R(out), origin);
        return i32.slice(out >> 2, (out >> 2) + words);
      },
      literalClusters(clusters) {
        ensureTable();
        const n = clusters.length, kept = [], rank = new Int32Array(n);
        reserve(OUT + 131072);
        clusters.forEach((c, i) => u32.set(c.freqs, (LHIST >> 2) + i * 256));
        exports.literalClusters(n);
        for (let i = 0; i < n; i++) if (u8[LALIVE + i]) {
          rank[i] = kept.length;
          kept.push({freqs: u32.slice((LHIST >> 2) + i * 256, (LHIST >> 2) + (i + 1) * 256), contexts: [], bits: f64[(LBITS >> 3) + i]});
        }
        for (let i = 0; i < n; i++) kept[rank[u32[(LOWNER >> 2) + i]]].contexts.push(...clusters[i].contexts);
        return kept;
      },
      acLowerBound(parsed) {
        if (!exports.acHist || parsed.progression || parsed.progressive || parsed.bandFrame) return 0;
        const comps = parsed.components;
        if (!comps || comps.length !== 1 && comps.length !== 3 || comps.some(c => !(c.coeffs instanceof Int16Array))) return 0;
        const maxH = Math.max(...comps.map(c => c.h)), maxV = Math.max(...comps.map(c => c.v));
        const active = comps.length === 1 || comps.some(c => c.h !== maxH || c.v !== maxV) ? comps : [parsed.colorSpace === 'rgb' ? comps[1] : comps[0]];
        const histAt = SCRATCH, bufAt = SCRATCH + 8192, roomBytes = VALUES - bufAt;
        u32.fill(0, histAt >> 2, (histAt >> 2) + 2048);
        const totalW = Math.ceil(parsed.width / 8), totalH = Math.ceil(parsed.height / 8);
        let maxTokens = 0, nPos = 0, sumHLogH = 0;
        for (const c of active) {
          const bw = Math.ceil(totalW * c.h / maxH), bh = Math.ceil(totalH * c.v / maxV), stride = c.stride;
          if (bw < 1 || bh < 1 || stride < bw) return 0;
          const rowBytes = stride * 128, batch = Math.max(1, roomBytes / rowBytes | 0);
          if (rowBytes > roomBytes) reserve(bufAt + rowBytes);
          for (let y = 0; y < bh; y += batch) {
            const h = Math.min(batch, bh - y);
            i16.set(c.coeffs.subarray(y * stride * 64, (y + h) * stride * 64), bufAt >> 1);
            exports.acHist(R(bufAt), bw, h, stride, R(histAt));
          }
          maxTokens += bw * bh * 64;
        }
        for (let v = 1; v < 2048; v++) {
          const count = u32[(histAt >> 2) + v];
          if (count > 0) { nPos += count; if (count > 1) sumHLogH += count * Math.log2(count); }
        }
        if (nPos <= 1) return 0;
        const bits = nPos * Math.log2(nPos) - sumHLogH - maxTokens * 0.02273;
        return bits > 0 ? Math.floor(bits / 8) : 0;
      },
      }),
      countFilled: (typeof __RAPIER_JXL_CAPTURE_PHOTO__ !== 'undefined' && __RAPIER_JXL_CAPTURE_PHOTO__ === true) ? null : function countFilled(into, n) {
        if (into.contexts > 8192 || lastFillWide) return false;
        const table = CTAB + into.contexts * 256;
        if (table > tableEnd) { reserve(table); u8.fill(0, tableEnd, table); tableEnd = table; }
        const unique = tableEnd, larges = unique + Math.min(n, into.contexts * 64) * 4, end = larges + n * 8 + 15 & ~15;
        if (end > listsEnd || listsEnd < tableEnd) { listsEnd = Math.max(end, tableEnd); priceStamp = priceMore = null; }
        reserve(end);
        const m = exports.countFilled(n, R(unique), R(larges)), large = u32[SCRATCH >> 2];
        if (into._slots) {
          const slots = into._slots, totals = into.totals;
          let slab = into._slab;
          for (let i = 0; i < m; i++) {
            const at = u32[(unique >> 2) + i], count = u32[(CTAB >> 2) + at], ctx = at >> 6;
            totals[ctx] += count;
            let s = slots[ctx];
            if (s < 0) { s = into.ensureRow(ctx) >> 6; slab = into._slab; }
            slab[(s << 6) + (at & 63)] += count;
          }
        } else {
          const {small, totals} = into;
          for (let i = 0; i < m; i++) { const at = u32[(unique >> 2) + i], count = u32[(CTAB >> 2) + at]; small[at] += count; totals[at >> 6] += count; }
        }
        exports.countClear(m, R(unique));
        for (let i = 0; i < large; i++) into.add(u32[(larges >> 2) + 2 * i], u32[(larges >> 2) + 2 * i + 1]);
        u32.fill(0, unique >> 2, (unique >> 2) + m); u32.fill(0, larges >> 2, (larges >> 2) + 2 * large);
        return true;
      },
      ansWriter: (typeof __RAPIER_JXL_CAPTURE_PHOTO__ !== 'undefined' && __RAPIER_JXL_CAPTURE_PHOTO__ === true) ? () => ({write: true, flush: true}) : function ansWriter(model) {
        const {contextMap, histograms} = model;
        if (histograms.length > 255 || contextMap.length > 8192 || histograms.some(h => h.counts.length > 256)) return null;
        if (CMAP > jSpan) grow(CMAP);
        let length = 0;
        return {
          write(_w, ctx, value) { u32[(VALUES >> 2) + length] = value; u8[IDS + length++] = contextMap[ctx]; },
          writeTokens(_w, ctxs, tokens, n) { for (let i = 0, at = VALUES >> 2; i < n; i++) { u32[at + length] = tokens[i]; u8[IDS + length++] = contextMap[ctxs[i]]; } },
          writeFilled(_w, n) {
            reserve(CTAB);
            if (loaded !== model) {
              u8.set(contextMap, CMAP);
              loaded = model;
            }
            exports.tokensIn(length, n); length += n;
          },
          flush(w) {
            if (!tokenFlush) throw fault('JXL_INTERNAL', 'jpeg-kernels:ans-writer');
            tokenFlush(w, model, u32.subarray(VALUES >> 2, (VALUES >> 2) + length), u8.subarray(IDS, IDS + length), length); length = 0;
          },
          reset() { length = 0; },
        };
      }
    };
  } catch { engine = null; }
  return engine;
}

export const compileJpegKernels = () => compileWasm('jpeg', () => wasmBytes(JPEG_KERNELS));
export function capJpegKernels(bytes, flushTokens) {
  if ((typeof __RAPIER_JXL_CAPTURE_PHOTO__ !== 'undefined' && __RAPIER_JXL_CAPTURE_PHOTO__ === true)) return null;
  const kernels = jpegKernels(flushTokens);
  if (!kernels || kernels.memoryBytes() > bytes) return null;
  limit = bytes;
  return kernels;
}
export function retireJpegKernels() { if (limit === Infinity) dropJpegEngine(); }
export function releaseJpegKernels() { if ((typeof __RAPIER_JXL_CAPTURE_PHOTO__ !== 'undefined' && __RAPIER_JXL_CAPTURE_PHOTO__ === true)) return; dropJpegEngine(); limit = Infinity; }

function flattenSparse(ordered) {
  let total = 0, at = 0;
  for (const {sparse} of ordered) total += sparse.length;
  const n = ordered.length, ctxs = new Int32Array(n), offsets = new Uint32Array(n + 1), pairs = new Uint32Array(total);
  ordered.forEach(({ctx, sparse}, t) => { ctxs[t] = ctx; offsets[t] = at; pairs.set(sparse, at); at += sparse.length; });
  offsets[n] = at;
  return {ctxs, offsets, pairs};
}
