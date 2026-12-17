// SPDX-License-Identifier: MIT
import {TRANSFORMS, basis, basisT, llfDivisors} from './vardct-bases.mjs';
import {scaledBasis, inverseBlock} from './vardct-inverse.mjs';
export {blockTables, prepareLF, epfSigma, xybKernelConstants} from './vardct-render-base.mjs';

const WIRE_ORDER = [1, 0, 2];
const fail = message => { throw Object.assign(new Error(message), {code: 'JXL_DECODE'}); };

function blockTable(ctx, key, values) {
  const K = ctx.blocks;
  let at = K.bases.get(key);
  if (at === undefined) {
    const v = values(); at = K.next; K.next += v.byteLength;
    if (K.next > K.tables + 65536) fail('block tables: over 64 KiB');
    K.bases.set(key, at); new v.constructor(ctx.kernels.buffer, at, v.length).set(v);
  }
  return at;
}
export function cflMaps(ctx, lfGroup) {
  const K = ctx.blocks, group = ctx.group(lfGroup);
  if (!K.maps.has(lfGroup)) { const at = K.cfl + lfGroup * 8192, i32 = ctx.kernels.i32; i32.set(group.xFromY, at / 4); i32.set(group.bFromY, at / 4 + 1024); K.maps.set(lfGroup, at); }
  return K.maps.get(lfGroup);
}

export function loadQuant(ctx, table, size) {
  const K = ctx.weights, at = K.offsets[table];
  if (!K.loaded[table]) {
    const q = ctx.quant(table);
    for (let k = 0; k < 3; k++) new Float32Array(ctx.kernels.buffer, at + k * size * 4, size).set(q[k]);
    K.loaded[table] = true;
  }
  return at;
}

export function varBlockMeta(ctx, id) {
  const K = ctx.blocks, key = 512 + id;
  let at = K.bases.get(key);
  if (at === undefined) {
    const s = TRANSFORMS[id], bw = s.width >> 3, bh = s.height >> 3, size = s.width * s.height;
    const wMax = Math.max(bw, bh), hMin = Math.min(bw, bh), qOff = loadQuant(ctx, s.table, size);
    const bt = blockTable(ctx, bw, () => basisT(bw)), bb = blockTable(ctx, 64 + bh, () => basis(bh));
    const div = blockTable(ctx, 128 + (wMax << 4) + hMin, () => llfDivisors(wMax, hMin));
    const basisW = ctx.kernels.basis(s.width, () => scaledBasis(s.width)), basisH = ctx.kernels.basis(s.height, () => scaledBasis(s.height));
    at = blockTable(ctx, key, () => new Int32Array([size, qOff, qOff + size * 4, qOff + size * 8, bw, bh, bt, bb, div, Math.max(s.width, s.height), s.width, s.height, basisW, basisH]));
  }
  return at;
}

export function renderVarBlockFast(ctx, block, targets, tops) {
  const {kernels, lf, widths, heights, bias, numerator, qmScale, global, dcWidth, ox, hshift, vshift, cflBlock} = ctx;
  const {id, area, multiplier, bw, bh} = block, held = block.coefficients;
  if (kernels.varBlock && cflBlock && area > 1 && (id >= 4 && id <= 11 || id >= 18) &&
      held[0] != null && held[1] != null && held[2] != null &&
      hshift[0] === 0 && hshift[1] === 0 && hshift[2] === 0 && vshift[0] === 0 && vshift[1] === 0 && vshift[2] === 0 &&
      tops[0] === tops[1] && tops[1] === tops[2] &&
      (block.x >> 3) === ((block.x + bw - 1) >> 3) && (block.y >> 3) === ((block.y + bh - 1) >> 3)) {
    const shape = TRANSFORMS[id], group = ctx.group(block.lfGroup), m = varBlockMeta(ctx, id) >> 2, i32 = kernels.i32;
    const tile = ((block.y >> 3) - (group.by >> 3)) * group.width + (block.x >> 3) - (group.bx >> 3);
    const corrx = global.correlation.baseX + group.xFromY[tile] / global.correlation.factor;
    const corrb = global.correlation.baseB + group.bFromY[tile] / global.correlation.factor;
    const bx = block.x - ox, by = block.y, x0 = bx * 8, y0 = by * 8, w = widths[0], arena = block.arena.byteOffset;
    const xs = Math.min(shape.width, w - x0), ys = Math.min(shape.height, heights[0] - y0), dstOff = ((y0 - tops[0]) * w + x0) * 4;
    const ga = kernels.args >> 2;
    i32[ga] = arena + held[0] * 4; i32[ga + 1] = arena + held[1] * 4; i32[ga + 2] = arena + held[2] * 4;
    i32.copyWithin(ga + 3, m, m + 14);
    i32[ga + 17] = lf[0].byteOffset; i32[ga + 18] = lf[1].byteOffset; i32[ga + 19] = lf[2].byteOffset;
    i32[ga + 20] = dcWidth[0]; i32[ga + 21] = ctx.blocks.tables + 65536; i32[ga + 22] = w * 4;
    i32[ga + 23] = bx; i32[ga + 24] = by;
    i32[ga + 25] = targets[0].byteOffset + dstOff; i32[ga + 26] = targets[1].byteOffset + dstOff; i32[ga + 27] = targets[2].byteOffset + dstOff;
    i32[ga + 28] = xs; i32[ga + 29] = ys; i32[ga + 30] = 7;
    const scale = 65536 / (global.globalScale * multiplier);
    kernels.varBlock(kernels.args, scale * qmScale[0], scale * qmScale[1], scale * qmScale[2], bias[0], bias[1], bias[2], numerator, corrx, corrb);
    block.coefficients = block.arena = null;
    return;
  }
  renderVarBlock(ctx, block, targets, tops);
}

export function renderVarBlock(ctx, block, targets, tops) {
  const {kernels, lf, widths, heights, bias, numerator, qmScale, global, dcWidth, ox, hshift, vshift, cflBlock} = ctx, group = ctx.group(block.lfGroup);
  const {id, area, multiplier, bw, bh} = block, shape = TRANSFORMS[id], size = area * 64;
  const transpose = !(id === 1 || id === 2 || id === 3 || id >= 12 && id <= 17) && shape.height >= shape.width;
  const held = block.coefficients, arena = block.arena?.byteOffset, table = shape.table;
  const wide = Math.max(shape.width, shape.height), coefficients = ctx.blockPlanes, i32 = kernels.i32, tiles = ctx.blocks.tables;
  coefficients[0] = coefficients[1] = coefficients[2] = null;
  if (cflBlock) {
    const columns = size / wide;
    for (let u = 0; u < wide; u++) { const px = block.x * 8 + (transpose ? 0 : u), py = block.y * 8 + (transpose ? u : 0); i32[tiles / 4 + u] = transpose ? Math.floor(py / 64) - (group.by >> 3) : Math.floor(px / 64) - (group.bx >> 3); }
    for (let v = 0; v < columns; v++) { const px = block.x * 8 + (transpose ? v : 0), py = block.y * 8 + (transpose ? 0 : v); i32[tiles / 4 + 256 + v] = transpose ? Math.floor(px / 64) - (group.bx >> 3) : Math.floor(py / 64) - (group.by >> 3); }
  }
  for (let wire = 0; wire < 3; wire++) {
    const c = WIRE_ORDER[wire], h = held[c]; if (h == null) continue;
    const values = kernels.coefficients[c], factor = 65536 / (global.globalScale * multiplier) * qmScale[c];
    const qOff = loadQuant(ctx, table, size);
    kernels.dequant(arena + h * 4, size, qOff + c * size * 4, factor, bias[c], numerator, values.byteOffset);
    if (c !== 1 && cflBlock) {
      const maps = cflMaps(ctx, block.lfGroup), base = c === 0 ? global.correlation.baseX : global.correlation.baseB, map = c === 0 ? maps : maps + 4096, luma = coefficients[1];
      if (size === 64) {
        const ci = transpose ? i32[tiles / 4] * group.width + i32[tiles / 4 + 256] : i32[tiles / 4 + 256] * group.width + i32[tiles / 4];
        kernels.cfl64(values.byteOffset, luma.byteOffset, base + i32[map / 4 + ci] / global.correlation.factor);
      } else kernels.cfl(values.byteOffset, luma.byteOffset, size, wide, tiles, tiles + 1024, transpose ? 1 : 0, group.width, map, base, global.correlation.factor);
    }
    const bx = (block.x - ox) >> hshift[c], by = block.y >> vshift[c], plane = lf[c], stride = dcWidth[c];
    if (area === 1) values[0] = 0 + plane[by * stride + bx];
    else {
      const w = Math.max(bw, bh), h2 = Math.min(bw, bh);
      i32.set([values.byteOffset, plane.byteOffset, stride, bx, by, bw, bh, blockTable(ctx, bw, () => basisT(bw)), blockTable(ctx, 64 + bh, () => basis(bh)),
        blockTable(ctx, 128 + (w << 4) + h2, () => llfDivisors(w, h2)), wide, tiles + 65536], kernels.args / 4);
      kernels.llf(kernels.args);
    }
    coefficients[c] = values;
  }
  block.coefficients = block.arena = null;
  for (let c = 0; c < 3; c++) if (coefficients[c]) {
    const values = coefficients[c], x0 = ((block.x - ox) >> hshift[c]) * 8, y0 = (block.y >> vshift[c]) * 8;
    inverseBlock(kernels, values.byteOffset, shape);
    const w = widths[c], xs = Math.min(shape.width, w - x0), ys = Math.min(shape.height, heights[c] - y0);
    if (xs > 0 && ys > 0) kernels.store(shape.width, targets[c], (y0 - tops[c]) * w + x0, w, xs, ys);
  }
}

export function renderBlock8(ctx, block, targets, tops) {
  const {kernels, lf, widths, heights, bias, numerator, qmScale, global, dcWidth, ox, cflBlock} = ctx, held = block.coefficients;
  if (block.id !== 0 || !cflBlock || !held.every(h => typeof h === 'number')) return false;
  const group = ctx.group(block.lfGroup), {multiplier} = block, arena = block.arena.byteOffset;
  const scale = 65536 / (global.globalScale * multiplier), qOff = loadQuant(ctx, 0, 64);
  const tile = (Math.floor(block.y * 8 / 64) - (group.by >> 3)) * group.width + Math.floor(block.x * 8 / 64) - (group.bx >> 3), at = block.y * dcWidth[0] + block.x - ox;
  const x0 = (block.x - ox) * 8, y0 = block.y * 8, w = widths[0], xs = Math.min(8, w - x0), ys = Math.min(8, heights[0] - y0);
  kernels.block8(arena + held[0] * 4, arena + held[1] * 4, arena + held[2] * 4, qOff, scale * qmScale[0], scale * qmScale[1], scale * qmScale[2],
    bias[0], bias[1], bias[2], numerator, global.correlation.baseX + group.xFromY[tile] / global.correlation.factor,
    global.correlation.baseB + group.bFromY[tile] / global.correlation.factor, lf[0][at], lf[1][at], lf[2][at],
    targets[0].byteOffset + ((y0 - tops[0]) * w + x0) * 4, targets[1].byteOffset + ((y0 - tops[1]) * w + x0) * 4, targets[2].byteOffset + ((y0 - tops[2]) * w + x0) * 4,
    w * 4, xs, ys, kernels.basis(8, () => scaledBasis(8)));
  block.coefficients = block.arena = null;
  return true;
}
