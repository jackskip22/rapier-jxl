// SPDX-License-Identifier: MIT
import {BitWriter, float16Bits, packSigned} from './bits.mjs';
import {writeHeaderFields, writeFrameHeaderEnd, assembleCodestream} from './frame.mjs';
import {RESIDUAL_CONFIG, GRADIENT_PREDICTOR, leaf, intervals, writeTree, writeModularHeader} from './modular.mjs';
import {DEFAULT_OPSIN} from './opsin-defaults.mjs';
import {SRGB_CURVE, inverse} from './color-transform.mjs';
import {writeHistograms, buildCode} from './prefix.mjs';
import {captureCopies, captureLiterals, captureNearestWalk} from './capture-kernels.mjs';
import {spatialLookup, writeCaptureStream} from './capture-modular-stream.mjs';
import {learnIndexContexts, pruneCopies} from './capture-codec.mjs';

const f = Math.fround;
const LEFT_PREDICTOR = 1, MAX_PALETTE = 16384, NEVER = 1 << 30;
const DEQUANT_LADDER = /* @__PURE__ */ Object.freeze([
  [1 / 1024, 1 / 256, 1 / 256],
  [1 / 2048, 1 / 512, 1 / 512],
  [1 / 4096, 1 / 512, 1 / 512],
  [1 / 8192, 1 / 512, 1 / 512],
  [1 / 16384, 1 / 512, 1 / 512],
  [1 / 8192, 1 / 1024, 1 / 1024],
  [1 / 16384, 1 / 1024, 1 / 1024],
  [1 / 16384, 1 / 2048, 1 / 2048],
]);
const FALLBACK_D = DEQUANT_LADDER[7];
const EXACT_TOLERANCE = 0.0045;
const BIAS = /* @__PURE__ */ f(-DEFAULT_OPSIN.opsinBiases[0]);
const CBRT_BIAS = /* @__PURE__ */ f(Math.cbrt(BIAS));
const INV_M = /* @__PURE__ */ DEFAULT_OPSIN.inverseMatrix.map(f);
const FWD_M = /* @__PURE__ */ inverse(INV_M);
const SLOPE_SRGB = /* @__PURE__ */ Float64Array.from(SRGB_CURVE, l => l <= 0.0031308 ? 12.92 : (1.055 / 2.4) * (l ** (1 / 2.4 - 1)));
const TREE_OPTS = /* @__PURE__ */ Object.freeze({split: 96, min: 128, nodes: 96});
const palTransform = nbColors => [{type: 'palette', beginC: 0, numC: 3, nbColors, nbDeltas: 0, predictor: 0}];

function evalFloat32Err(yi, xi, bi, sx, sy, sb, lr, lg, lb, sr, sg, sbS) {
  const yf = f(yi * sy), xf = f(xi * sx), bf = f((yi + bi) * sb);
  const lp = f(f(yf + xf) + CBRT_BIAS), mp = f(f(yf - xf) + CBRT_BIAS), sp = f(bf + CBRT_BIAS);
  const L = f(f(f(lp * lp) * lp) - BIAS), M = f(f(f(mp * mp) * mp) - BIAS), S = f(f(f(sp * sp) * sp) - BIAS);
  const dr = (f(f(INV_M[0] * L) + f(INV_M[1] * M) + f(INV_M[2] * S)) - lr) * sr;
  const dg = (f(f(INV_M[3] * L) + f(INV_M[4] * M) + f(INV_M[5] * S)) - lg) * sg;
  const db = (f(f(INV_M[6] * L) + f(INV_M[7] * M) + f(INV_M[8] * S)) - lb) * sbS;
  return Math.max(Math.abs(dr), Math.abs(dg), Math.abs(db)) * 255;
}

function rgbToXybScaled(r, g, b, sx, sy, sb, isx, isy, isb, tol, out) {
  const lr = SRGB_CURVE[r], lg = SRGB_CURVE[g], lb = SRGB_CURVE[b];
  const sr = SLOPE_SRGB[r], sg = SLOPE_SRGB[g], sbS = SLOPE_SRGB[b];
  const l = FWD_M[0] * lr + FWD_M[1] * lg + FWD_M[2] * lb + BIAS;
  const m = FWD_M[3] * lr + FWD_M[4] * lg + FWD_M[5] * lb + BIAS;
  const s = FWD_M[6] * lr + FWD_M[7] * lg + FWD_M[8] * lb + BIAS;
  const cl = (l > 0 ? Math.cbrt(l) : 0) - CBRT_BIAS;
  const cm = (m > 0 ? Math.cbrt(m) : 0) - CBRT_BIAS;
  const cs = (s > 0 ? Math.cbrt(s) : 0) - CBRT_BIAS;
  let by = Math.round(0.5 * (cl + cm) * isy);
  let bx = Math.round(0.5 * (cl - cm) * isx);
  let bb = Math.round(cs * isb) - by;
  let best = evalFloat32Err(by, bx, bb, sx, sy, sb, lr, lg, lb, sr, sg, sbS);
  if (best > tol) {
    const y0 = by, x0 = bx, s0 = y0 + bb;
    for (let dy = -2; dy <= 2; dy++) {
      for (let dx = -2; dx <= 2; dx++) {
        for (let ds = -1; ds <= 1; ds++) {
          const cy = y0 + dy, cx = x0 + dx, cb = (s0 + ds) - cy;
          const e = evalFloat32Err(cy, cx, cb, sx, sy, sb, lr, lg, lb, sr, sg, sbS);
          if (e < best) { best = e; by = cy; bx = cx; bb = cb; }
        }
      }
    }
  }
  out[0] = by; out[1] = bx; out[2] = bb;
  return best;
}

function quantizeUnique(uniqRgb, count, [d0, d1, d2], maxTol, uY, uX, uB, tmp) {
  const sx = d0 / 128, sy = d1 / 128, sb = d2 / 128, isx = 1 / sx, isy = 1 / sy, isb = 1 / sb;
  const searchTol = Math.min(maxTol, EXACT_TOLERANCE);
  for (let k = 0; k < count; k++) {
    const rgb = uniqRgb[k];
    if (rgbToXybScaled(rgb & 255, (rgb >>> 8) & 255, (rgb >>> 16) & 255, sx, sy, sb, isx, isy, isb, searchTol, tmp) > maxTol) return false;
    uY[k] = tmp[0]; uX[k] = tmp[1]; uB[k] = tmp[2];
  }
  return true;
}

function writeDequantPrefix(w, d) {
  w.write(1, 0);
  w.write(16, float16Bits(d[0])); w.write(16, float16Bits(d[1])); w.write(16, float16Bits(d[2]));
  w.write(1, 0);
}

function writeFrameHeader(width, height, alpha, shift) {
  const header = new BitWriter(128);
  writeHeaderFields(header, width, height, 3, alpha, {xyb: true, colorSpace: 'srgb', modular16bit: false});
  header.write(1, 0);
  header.write(2, 3);
  header.write(1, 1);
  header.write(2, 0);
  header.write(2, 0);
  if (alpha) header.write(2, 0);
  header.write(2, shift);
  writeFrameHeaderEnd(header, alpha, 0, undefined, 1, null, {last: false, reference: 1});
  return header;
}

function assembleGroups(header, globalSection, width, height, gDim, groupSections) {
  const dcGroupCount = Math.ceil(width / (gDim * 8)) * Math.ceil(height / (gDim * 8));
  const sections = [globalSection];
  for (let d = 0; d <= dcGroupCount; d++) sections.push(new Uint8Array(0));
  for (const s of groupSections) sections.push(s);
  return assembleCodestream(header, sections);
}

function buildIndexModel(idx, stride, origin, gw, gh) {
  const c = captureCopies(idx, stride, origin, gw, gh, null, 64, 3, 2, spatialLookup(gw)[0], NEVER, NEVER);
  const l = leaf(0); l.local = 0;
  const model = {
    kind: 'index', tree: l, leaves: [l], classes: 1,
    width: gw, height: gh, stride, origin, plane: idx, minimum: 3,
    count: c.count, pieceValue: c.value, pieceDistance: c.distance, pieceContext: c.context,
  };
  pruneCopies(model);
  return model;
}

function buildAlphaModel(rgba, width, x0, y0, gw, gh) {
  const a0 = rgba[(y0 * width + x0) * 4 + 3];
  let constant = true;
  for (let y = 0; y < gh && constant; y++) {
    for (let x = 0, off = ((y0 + y) * width + x0) * 4 + 3; x < gw; x++, off += 4) {
      if (rgba[off] !== a0) { constant = false; break; }
    }
  }
  if (constant) {
    const l = leaf(0, a0); l.local = 0;
    return {
      kind: 'smooth', tree: l, leaves: [l], classes: 1, width: gw, height: gh,
      plane: Int32Array.of(a0), minimum: 3, count: 1, constant: true,
      pieceValue: Int32Array.of(0), pieceDistance: Int32Array.of(0), pieceContext: Uint8Array.of(0),
    };
  }
  const n = gw * gh, plane = new Int32Array(n), vals = new Int32Array(n);
  for (let y = 0; y < gh; y++) {
    for (let x = 0, off = ((y0 + y) * width + x0) * 4 + 3, row = y * gw; x < gw; x++, off += 4) {
      const v = rgba[off];
      plane[row + x] = v;
      const west = x ? plane[row + x - 1] : y ? plane[row - gw] : 0;
      const north = y ? plane[row - gw + x] : west;
      const nw = x && y ? plane[row - gw + x - 1] : west;
      const lo = west < north ? west : north, hi = west < north ? north : west, g = west + north - nw;
      vals[row + x] = packSigned(v - (g < lo ? lo : g > hi ? hi : g));
    }
  }
  const l = leaf(GRADIENT_PREDICTOR); l.local = 0;
  return {
    kind: 'smooth', tree: l, leaves: [l], classes: 1, width: gw, height: gh, stride: gw, origin: 0,
    plane, minimum: 3, count: n, pieceValue: vals, pieceDistance: new Int32Array(n), pieceContext: new Uint8Array(n),
  };
}

function learnXybIndex(model, remap, common, total) {
  if (total > 1 && model.count >= 256 && model.width >= 16 && model.height >= 16)
    learnIndexContexts(model, remap, common, total, TREE_OPTS);
}

function buildOrderedPalette(uniqRgb, count, uY, uX, uB, models) {
  const uses = captureLiterals(models, count), common = [], rare = [];
  for (let k = 0; k < count; k++) {
    if (uses[k] >= 16) common.push(k);
    else if (uses[k] > 0) rare.push(k);
  }
  common.sort((a, b) => uses[b] - uses[a]);
  rare.sort((a, b) => (uY[a] - uY[b]) || (uB[a] - uB[b]) || (uX[a] - uX[b]));
  const palN = common.length + rare.length, order = new Int32Array(palN);
  for (let k = 0; k < common.length; k++) order[k] = common[k];
  if (rare.length >= 2) {
    const rareSrc = Int32Array.from(rare);
    captureNearestWalk(uniqRgb.subarray(0, count), rareSrc, order.subarray(common.length), uniqRgb[common.length ? common[common.length - 1] : rareSrc[0]]);
  } else if (rare.length === 1) order[common.length] = rare[0];
  const remap = new Int32Array(count), palData = new Int32Array(palN * 3);
  for (let k = 0; k < palN; k++) {
    const orig = order[k];
    remap[orig] = k;
    palData[k] = uY[orig]; palData[palN + k] = uX[orig]; palData[palN * 2 + k] = uB[orig];
  }
  captureLiterals(models, count, remap);
  const palVals = new Int32Array(palN * 3), palCtx = new Uint8Array(palN * 3);
  const palLeaves = [0, 1, 2].map(c => { const l = leaf(LEFT_PREDICTOR); l.local = c; return l; });
  for (let ch = 0; ch < 3; ch++) {
    const off = ch * palN;
    for (let x = 0; x < palN; x++) {
      palVals[off + x] = packSigned(palData[off + x] - (x ? palData[off + x - 1] : ch ? palData[off - palN] : 0));
      palCtx[off + x] = ch;
    }
  }
  const palModel = {
    kind: 'rows', tree: intervals(2, [0, 1], row => palLeaves[row]), leaves: palLeaves, classes: 3,
    width: palN, height: 3, stride: palN, origin: 0, plane: palData, minimum: 3,
    count: palN * 3, pieceValue: palVals, pieceDistance: new Int32Array(palN * 3), pieceContext: palCtx,
  };
  return {palModel, palN, remap, commonCount: common.length};
}

function scanPaletteRect(rgba, width, x0, y0, gw, gh, shared, onNew) {
  const idx = new Uint16Array(gw * gh);
  const {hashKeys, hashVals, hashStamp, uniqRgb} = shared;
  const hashMask = hashKeys.length - 1, stamp = ++shared.stamp;
  let count = 0;
  for (let y = 0; y < gh; y++) {
    for (let x = 0, off = ((y0 + y) * width + x0) * 4, outRow = y * gw; x < gw; x++, off += 4) {
      const rgb = (rgba[off] | (rgba[off + 1] << 8) | (rgba[off + 2] << 16)) >>> 0;
      let h = (Math.imul(rgb, 2654435761) >>> 0) & hashMask, id = -1;
      while (hashStamp[h] === stamp) {
        if (hashKeys[h] === rgb) { id = hashVals[h]; break; }
        h = (h + 1) & hashMask;
      }
      if (id < 0) {
        if (count >= MAX_PALETTE) return null;
        id = count++;
        hashStamp[h] = stamp; hashKeys[h] = rgb; hashVals[h] = id; uniqRgb[id] = rgb;
        if (onNew) onNew(id, rgb);
      }
      idx[outRow + x] = id;
    }
  }
  return {idx, count};
}

function encodeGlobalPalette(rgba, width, height, alpha, ans, shared) {
  const scan = scanPaletteRect(rgba, width, 0, 0, width, height, shared);
  if (!scan) return null;
  const {idx, count} = scan, {uniqRgb, uY, uX, uB, tmpXyb} = shared;
  let chosenD = null;
  for (let i = 0; i < DEQUANT_LADDER.length; i++) {
    if (quantizeUnique(uniqRgb, count, DEQUANT_LADDER[i], EXACT_TOLERANCE, uY, uX, uB, tmpXyb)) {
      chosenD = DEQUANT_LADDER[i]; break;
    }
  }
  if (!chosenD) { shared.inexact = true; return null; }
  const shift = 3, gDim = 128 << shift;
  const gxCount = Math.ceil(width / gDim), gyCount = Math.ceil(height / gDim), models = [], rects = [];
  for (let gy = 0; gy < gyCount; gy++) for (let gx = 0; gx < gxCount; gx++) {
    const x0 = gx * gDim, y0 = gy * gDim, gw = Math.min(gDim, width - x0), gh = Math.min(gDim, height - y0);
    rects.push({x0, y0, gw, gh});
    models.push(buildIndexModel(idx, width, y0 * width + x0, gw, gh));
  }
  const {palModel, palN, remap, commonCount} = buildOrderedPalette(uniqRgb, count, uY, uX, uB, models);
  for (const m of models) learnXybIndex(m, remap, commonCount, palN);
  const header = writeFrameHeader(width, height, alpha, shift), transforms = palTransform(palN);
  if (models.length === 1) {
    const w = new BitWriter(Math.max(1024, palN * 6 + models[0].count * 2));
    writeDequantPrefix(w, chosenD);
    writeCaptureStream(w, alpha ? [palModel, models[0], buildAlphaModel(rgba, width, 0, 0, width, height)] : [palModel, models[0]], ans, {transforms});
    return assembleCodestream(header, [w.finish()]);
  }
  const gw = new BitWriter(Math.max(1024, palN * 8));
  writeDequantPrefix(gw, chosenD);
  writeCaptureStream(gw, [palModel], ans, {transforms});
  const groupSections = models.map((m, i) => {
    const {x0, y0, gw: rw, gh: rh} = rects[i], bw = new BitWriter(Math.max(256, m.count * 2));
    writeCaptureStream(bw, alpha ? [m, buildAlphaModel(rgba, width, x0, y0, rw, rh)] : [m], ans);
    return bw.finish();
  });
  return assembleGroups(header, gw.finish(), width, height, gDim, groupSections);
}

function encodePerGroup(rgba, width, height, alpha, shift, ans, shared) {
  const gDim = 128 << shift, gxCount = Math.ceil(width / gDim), gyCount = Math.ceil(height / gDim);
  const sx = FALLBACK_D[0] / 128, sy = FALLBACK_D[1] / 128, sb = FALLBACK_D[2] / 128;
  const isx = 1 / sx, isy = 1 / sy, isb = 1 / sb;
  const header = writeFrameHeader(width, height, alpha, shift);
  const {cacheRgb, cacheXyb, tmpXyb, uniqRgb, uY, uX, uB} = shared;
  const onNew = (id, rgb) => {
    const cSlot = (Math.imul(rgb, 2654435761) >>> 16) & 65535, c3 = cSlot * 3;
    if (cacheRgb[cSlot] === rgb) {
      uY[id] = cacheXyb[c3]; uX[id] = cacheXyb[c3 + 1]; uB[id] = cacheXyb[c3 + 2];
    } else {
      if (rgbToXybScaled(rgb & 255, (rgb >>> 8) & 255, (rgb >>> 16) & 255, sx, sy, sb, isx, isy, isb, EXACT_TOLERANCE, tmpXyb) > EXACT_TOLERANCE) shared.inexact = true;
      cacheRgb[cSlot] = rgb;
      cacheXyb[c3] = uY[id] = tmpXyb[0]; cacheXyb[c3 + 1] = uX[id] = tmpXyb[1]; cacheXyb[c3 + 2] = uB[id] = tmpXyb[2];
    }
  };
  const encodeGroup = (gx, gy, isSingle) => {
    const x0 = gx * gDim, y0 = gy * gDim, gw = Math.min(gDim, width - x0), gh = Math.min(gDim, height - y0);
    const scan = scanPaletteRect(rgba, width, x0, y0, gw, gh, shared, onNew);
    if (!scan || shared.inexact) return null;
    const idxModel = buildIndexModel(scan.idx, gw, 0, gw, gh);
    const {palModel, palN, remap, commonCount} = buildOrderedPalette(uniqRgb, scan.count, uY, uX, uB, [idxModel]);
    learnXybIndex(idxModel, remap, commonCount, palN);
    const w = new BitWriter(Math.max(256, palN * 6 + idxModel.count * 2));
    if (isSingle) writeDequantPrefix(w, FALLBACK_D);
    writeCaptureStream(w, alpha ? [palModel, idxModel, buildAlphaModel(rgba, width, x0, y0, gw, gh)] : [palModel, idxModel], ans, {transforms: palTransform(palN)});
    return w.finish();
  };
  if (gxCount * gyCount === 1) {
    const s0 = encodeGroup(0, 0, true);
    return s0 ? assembleCodestream(header, [s0]) : null;
  }
  const globalW = new BitWriter(64);
  writeDequantPrefix(globalW, FALLBACK_D);
  writeModularHeader(globalW, {useGlobalTree: false, transforms: []});
  writeTree(globalW, leaf(0));
  writeHistograms(globalW, {contextMap: new Uint8Array(1), histograms: [{config: RESIDUAL_CONFIG, code: buildCode(Uint32Array.of(1))}]});
  const groupSections = [];
  for (let gy = 0; gy < gyCount; gy++) for (let gx = 0; gx < gxCount; gx++) {
    const sec = encodeGroup(gx, gy, false);
    if (!sec) return null;
    groupSections.push(sec);
  }
  return assembleGroups(header, globalW.finish(), width, height, gDim, groupSections);
}

export function encodeXybModularBase(rgba, width, height, alpha = false, ans = null) {
  const shared = {
    cacheRgb: new Uint32Array(65536).fill(0xffffffff),
    cacheXyb: new Int32Array(65536 * 3),
    tmpXyb: new Int32Array(3),
    hashKeys: new Uint32Array(32768),
    hashVals: new Uint16Array(32768),
    hashStamp: new Uint32Array(32768),
    uniqRgb: new Uint32Array(MAX_PALETTE),
    stamp: 1,
    uY: new Int32Array(MAX_PALETTE),
    uX: new Int32Array(MAX_PALETTE),
    uB: new Int32Array(MAX_PALETTE),
    inexact: false,
  };
  let bytes = encodeGlobalPalette(rgba, width, height, alpha, ans, shared);
  if (!bytes && !shared.inexact) bytes = encodePerGroup(rgba, width, height, alpha, 3, ans, shared);
  if (!bytes && !shared.inexact) bytes = encodePerGroup(rgba, width, height, alpha, 0, ans, shared);
  return shared.inexact ? null : bytes;
}
