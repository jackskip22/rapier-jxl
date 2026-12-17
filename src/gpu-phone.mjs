// SPDX-License-Identifier: MIT
import {INT_WGSL} from './int-ops.mjs';
import {gpuAutoSet, gpuAlloc, gpuDestroy, gpuScoped, gpuSize, gpuUni, gpuStep, gpuStage, gpuUpload} from './gpu-kit.mjs';
import {gpuS2Cells, gpuS2CellsPipelines, gpuS2CellsFits} from './gpu-s2-cells.mjs';
import {gpuMeterTwin, gpuMeterTwinFits, gpuMeterTwinPipelines, encodeGpuMeterTwin} from './gpu-meter-twin.mjs';
import {twinFromWords} from './meter-cell-twin.mjs';
import {
  IP_LIMITS, IP_SHAPE_IDS, IP_SMALL_IDS, IP_BIAS_Q22, IP_BLACK_Q22, ipBandPlan, ipGpuBindings, ipBasis15,
  ipGabWeightsQ20, ipForwardTables, ipSearchTables, ipReconTables, ipChooseLayout, ipBlockDeadZonesQ16, ipGabConfig,
  ipLlfFromDc, ipEpfCells, ipBlockFields, ipTileFields, ipRebuildSteps,
} from './int-phone.mjs';
import {mergedQuantField, isPooledQuantField} from './quant-field-block.mjs';
import {TRANSFORMS, naturalOrder} from './vardct-strategies.mjs';
import {strategyImage, strategyTables} from './varblock-core.mjs';

export const IP_FWD_SHADER =   `
struct FwdU {
  W: u32, bandH: u32, width: u32, height: u32,
  wy0: u32, by0: u32, by1: u32, stride: u32,
  rows: u32, tilesX: u32, cflScaleQ10: u32, count: u32,
  oLo: u32, oHi: u32, oB8: u32, boostQ16: u32,
}
@group(0) @binding(0) var<uniform> fu: FwdU;
@group(0) @binding(1) var<storage, read> fRgba: array<u32>;
@group(0) @binding(2) var<storage, read> fTbl: array<i32>;
@group(0) @binding(3) var<storage, read_write> fPX: array<i32>;
@group(0) @binding(4) var<storage, read_write> fPY: array<i32>;
@group(0) @binding(5) var<storage, read_write> fPB: array<i32>;

@group(0) @binding(1) var<storage, read> gOrig: array<i32>;
@group(0) @binding(2) var<storage, read> gSrc: array<i32>;
@group(0) @binding(3) var<storage, read_write> gDst: array<i32>;

@group(0) @binding(1) var<storage, read> mPX: array<i32>;
@group(0) @binding(2) var<storage, read> mPY: array<i32>;
@group(0) @binding(3) var<storage, read> mPB: array<i32>;
@group(0) @binding(4) var<storage, read> mTbl: array<i32>;
@group(0) @binding(5) var<storage, read_write> mDct: array<i32>;
@group(0) @binding(6) var<storage, read_write> mHf: array<u32>;

@group(0) @binding(1) var<storage, read> cDct: array<i32>;
@group(0) @binding(2) var<storage, read_write> cOut: array<i32>;

@group(0) @binding(1) var<storage, read> wHf: array<u32>;
@group(0) @binding(2) var<storage, read_write> wRaw: array<u32>;
@group(0) @binding(3) var<storage, read_write> wSum: array<atomic<u32>>;

@group(0) @binding(1) var<storage, read> nRaw: array<u32>;
@group(0) @binding(2) var<storage, read> nSum: array<u32>;
@group(0) @binding(3) var<storage, read_write> nMw: array<u32>;

${INT_WGSL}

fn udiv64(a: vec2u, b: vec2u) -> u32 {
  var rem = vec2u(0u, 0u);
  var q = 0u;
  for (var bitIdx = 63i; bitIdx >= 0i; bitIdx--) {
    var bit = 0u;
    if (bitIdx >= 32i) { bit = (a.y >> u32(bitIdx - 32i)) & 1u; }
    else { bit = (a.x >> u32(bitIdx)) & 1u; }
    rem = vec2u((rem.x << 1u) | bit, (rem.y << 1u) | (rem.x >> 31u));
    let ge = (rem.y > b.y) || (rem.y == b.y && rem.x >= b.x);
    if (ge) {
      let borrow = select(0u, 1u, rem.x < b.x);
      rem = vec2u(rem.x - b.x, rem.y - b.y - borrow);
      if (bitIdx < 32i) { q = q | (1u << u32(bitIdx)); }
    }
  }
  return q;
}

fn cflRoundDiv(numAbs: vec2u, neg: bool, denBase: vec2u) -> i32 {
  let twoDen = vec2u(denBase.x << 1u, (denBase.y << 1u) | (denBase.x >> 31u));
  let twoNum = vec2u(numAbs.x << 1u, (numAbs.y << 1u) | (numAbs.x >> 31u));
  let bias = select(denBase, add64(denBase, vec2u(0xffffffffu, 0xffffffffu)), neg);
  let lhs = add64(twoNum, bias);
  var k = 0u;
  var cur = twoDen;
  loop {
    if (k >= 129u) { break; }
    let gt = (lhs.y > cur.y) || (lhs.y == cur.y && lhs.x >= cur.x);
    if (!gt) { break; }
    k = k + 1u;
    cur = add64(cur, twoDen);
  }
  let res = select(i32(k), -i32(k), neg);
  return clamp(res, -128i, 127i);
}

fn flatId(wg: vec3u, nw: vec3u, lid: u32, sz: u32) -> u32 {
  return (wg.y * nw.x + wg.x) * sz + lid;
}

fn ipCbrt(v: i32) -> i32 {
  if (v < 65536i) { return fTbl[fu.oLo + u32(v)]; }
  let idx = u32(v >> 4u);
  let base = fTbl[fu.oHi + idx];
  return base + (((fTbl[fu.oHi + idx + 1u] - base) * (v & 15i) + 8i) >> 4u);
}

@compute @workgroup_size(256)
fn ip_xyb(@builtin(workgroup_id) wg: vec3u, @builtin(num_workgroups) nw: vec3u, @builtin(local_invocation_index) lid: u32) {
  let i = flatId(wg, nw, lid, 256u);
  if (i >= fu.W * fu.bandH) { return; }
  let x = min(i % fu.W, fu.width - 1u);
  let y = min(fu.wy0 + i / fu.W, fu.height - 1u);
  let px = fRgba[y * fu.width + x];
  let r = px & 255u;
  let g = (px >> 8u) & 255u;
  let b = (px >> 16u) & 255u;
  let l = ipCbrt(fTbl[r] + fTbl[256u + g] + fTbl[512u + b]);
  let m = ipCbrt(fTbl[768u + r] + fTbl[1024u + g] + fTbl[1280u + b]);
  let s = ipCbrt(fTbl[1536u + r] + fTbl[1792u + g] + fTbl[2048u + b]);
  let yVal = (255i * (l + m) + 256i) >> 9u;
  fPX[i] = (255i * (l - m) + 64i) >> 7u;
  fPY[i] = yVal;
  fPB[i] = ((255i * s + 128i) >> 8u) - yVal;
}

@compute @workgroup_size(256)
fn ip_gab(@builtin(workgroup_id) wg: vec3u, @builtin(num_workgroups) nw: vec3u, @builtin(local_invocation_index) lid: u32) {
  let i = flatId(wg, nw, lid, 256u);
  if (i >= fu.W * fu.bandH) { return; }
  let x = i % fu.W;
  let y = i / fu.W;
  let uRow = select(0u, y - 1u, y > 0u) * fu.W;
  let mRow = y * fu.W;
  let dRow = min(y + 1u, fu.bandH - 1u) * fu.W;
  let lCol = select(0u, x - 1u, x > 0u);
  let rCol = min(x + 1u, fu.W - 1u);
  let vM = gSrc[mRow + x];
  let vU = gSrc[uRow + x];
  let vD = gSrc[dRow + x];
  let vL = gSrc[mRow + lCol];
  let vR = gSrc[mRow + rCol];
  let vUL = gSrc[uRow + lCol];
  let vUR = gSrc[uRow + rCol];
  let vDL = gSrc[dRow + lCol];
  let vDR = gSrc[dRow + rCol];
  let gC = i32(fu.by0);
  let gA = i32(fu.by1);
  let gB = i32(fu.stride);
  let H = gC * (vM >> 11u) + gA * ((vU >> 11u) + (vD >> 11u) + (vL >> 11u) + (vR >> 11u)) +
          gB * ((vUL >> 11u) + (vUR >> 11u) + (vDL >> 11u) + (vDR >> 11u));
  let L = gC * (vM & 2047i) + gA * ((vU & 2047i) + (vD & 2047i) + (vL & 2047i) + (vR & 2047i)) +
          gB * ((vUL & 2047i) + (vUR & 2047i) + (vDL & 2047i) + (vDR & 2047i));
  let blur = (H + (L >> 11u) + 256i) >> 9u;
  let origVal = gOrig[i];
  let step = vM + origVal - blur;
  let boost = i32(fu.boostQ16);
  let diff = step - origVal;
  let bStep = origVal + (((diff >> 10u) * boost + (((diff & 1023i) * boost) >> 10u) + 32i) >> 6u);
  gDst[i] = select(bStep, step, boost == 65536i);
}

var<workgroup> mdTile: array<i32, 64>;
var<workgroup> mdRow: array<i32, 64>;
var<workgroup> mdEnergy: array<u32, 64>;

fn softMask(e: u32) -> u32 {
  let den = 256u + ((328u * e + 128u) >> 8u);
  return (e * 4096u + (den >> 1u)) / den;
}

@compute @workgroup_size(64)
fn ip_mask_dct8(@builtin(workgroup_id) wg: vec3u, @builtin(num_workgroups) nw: vec3u, @builtin(local_invocation_index) lid: u32) {
  let blk = wg.y * nw.x + wg.x;
  let bandBlocks = (fu.by1 - fu.by0) * fu.stride;
  let laneActive = blk < bandBlocks;
  let safeBlk = min(blk, bandBlocks - 1u);
  let bx = safeBlk % fu.stride;
  let by = fu.by0 + safeBlk / fu.stride;
  let px0 = bx * 8u;
  let py0 = by * 8u - fu.wy0;

  var term = 0u;
  if (lid < 49u) {
    let lx = lid % 7u;
    let ly = lid / 7u;
    let idx = (py0 + ly) * fu.W + px0 + lx;
    let dy1 = (mPY[idx + 1u] - mPY[idx] + 128i) >> 8u;
    let dy2 = (mPY[idx + fu.W] - mPY[idx] + 128i) >> 8u;
    let dd = (mPY[idx + fu.W + 1u] + mPY[idx] - mPY[idx + 1u] - mPY[idx + fu.W] + 128i) >> 8u;
    let dx = (mPX[idx + 1u] - mPX[idx] + 512i) >> 10u;
    let db = (mPB[idx + 1u] - mPB[idx] + 128i) >> 8u;
    let ey2 = u32(dy1 * dy1 + dy2 * dy2 + ((dd * dd + 1i) >> 1u));
    let ec2 = u32(4i * dx * dx + ((db * db + 2i) >> 2u));
    term = softMask(isqrt(ey2)) * 256u + softMask(isqrt(ec2)) * 90u;
  }
  mdEnergy[lid] = term;
  workgroupBarrier();
  for (var s = 32u; s > 0u; s >>= 1u) {
    if (lid < s) { mdEnergy[lid] += mdEnergy[lid + s]; }
    workgroupBarrier();
  }
  if (laneActive && lid == 0u) {
    mHf[by * fu.stride + bx] = (mdEnergy[0] + 6272u) / 12544u;
  }

  let u = lid % 8u;
  let v = lid / 8u;
  for (var c = 0u; c < 3u; c++) {
    let pIdx = (py0 + v) * fu.W + px0 + u;
    var sample = 0i;
    if (c == 0u) { sample = mPX[pIdx]; }
    else if (c == 1u) { sample = mPY[pIdx]; }
    else { sample = mPB[pIdx]; }
    mdTile[lid] = sample;
    workgroupBarrier();
    var rH = 0i;
    var rL = 0i;
    for (var x = 0u; x < 8u; x++) {
      let sv = mdTile[v * 8u + x];
      let b = mTbl[fu.oB8 + u * 8u + x];
      rH += (sv >> 11u) * b;
      rL += (sv & 2047i) * b;
    }
    let rShift = select(9u, 11u, c == 0u);
    let rHalf = select(256i, 1024i, c == 0u);
    mdRow[lid] = (rH + (rL >> 11u) + rHalf) >> rShift;
    workgroupBarrier();
    var cH = 0i;
    var cL = 0i;
    for (var y = 0u; y < 8u; y++) {
      let tv = mdRow[y * 8u + u];
      let b = mTbl[fu.oB8 + v * 8u + y];
      cH += (tv >> 11u) * b;
      cL += (tv & 2047i) * b;
    }
    let coef = (cH + (cL >> 11u) + 64i) >> 7u;
    if (laneActive) {
      mDct[safeBlk * 192u + c * 64u + u * 8u + v] = coef;
    }
    workgroupBarrier();
  }
}

var<workgroup> cfXY: array<vec2u, 64>;
var<workgroup> cfYY: array<vec2u, 64>;
var<workgroup> cfBY: array<vec2u, 64>;

@compute @workgroup_size(64)
fn ip_cfl(@builtin(workgroup_id) wg: vec3u, @builtin(num_workgroups) nw: vec3u, @builtin(local_invocation_index) lid: u32) {
  let tileIdx = wg.y * nw.x + wg.x;
  let ty0 = fu.by0 >> 3u;
  let ty1 = (fu.by1 + 7u) >> 3u;
  let bandTiles = (ty1 - ty0) * fu.tilesX;
  let laneActive = tileIdx < bandTiles;
  let safeTile = min(tileIdx, bandTiles - 1u);
  let tx = safeTile % fu.tilesX;
  let ty = ty0 + safeTile / fu.tilesX;
  let bi = tx * 8u + (lid % 8u);
  let bj = ty * 8u + (lid / 8u);

  var xy = vec2u(0u, 0u);
  var yy = vec2u(0u, 0u);
  var bySum = vec2u(0u, 0u);
  if (laneActive && bi < fu.stride && bj < fu.rows && bj < fu.by1) {
    let base = ((bj - fu.by0) * fu.stride + bi) * 192u;
    for (var k = 1u; k < 64u; k++) {
      let sx = (cDct[base + k] + 2i) >> 2u;
      let sy = (cDct[base + 64u + k] + 2i) >> 2u;
      let sb = (cDct[base + 128u + k] + 2i) >> 2u;
      xy = add64(xy, mulSS64(sx, sy));
      yy = add64(yy, mulSS64(sy, sy));
      bySum = add64(bySum, mulSS64(sb, sy));
    }
  }
  cfXY[lid] = xy;
  cfYY[lid] = yy;
  cfBY[lid] = bySum;
  workgroupBarrier();
  for (var s = 32u; s > 0u; s >>= 1u) {
    if (lid < s) {
      cfXY[lid] = add64(cfXY[lid], cfXY[lid + s]);
      cfYY[lid] = add64(cfYY[lid], cfYY[lid + s]);
      cfBY[lid] = add64(cfBY[lid], cfBY[lid + s]);
    }
    workgroupBarrier();
  }
  if (laneActive && lid == 0u) {
    let denPlus = add64(cfYY[0], vec2u(1024u, 0u));
    let sc = fu.cflScaleQ10 * 84u;
    let outIdx = (ty * fu.tilesX + tx) * 2u;
    for (var ch = 0u; ch < 2u; ch++) {
      let rawS = select(cfBY[0], cfXY[0], ch == 0u);
      let neg = (rawS.y & 0x80000000u) != 0u;
      let magS = select(rawS, neg64(rawS), neg);
      var cflD = denPlus;
      var cflM = magS;
      loop {
        if ((cflD.y | cflM.y) < 1024u) { break; }
        cflD = shr64u(cflD, 4u);
        cflM = shr64u(cflM, 4u);
      }
      if (cflD.x == 0u && cflD.y == 0u) { cflD.x = 1u; }
      let den1024 = vec2u(cflD.x << 10u, (cflD.y << 10u) | (cflD.x >> 22u));
      let loP = mul64(cflM.x, sc);
      let hiP = mul64(cflM.y, sc);
      let prod = vec2u(loP.x, loP.y + hiP.x);
      cOut[outIdx + ch] = cflRoundDiv(prod, neg, den1024);
    }
  }
}

@compute @workgroup_size(256)
fn ip_mw_raw(@builtin(workgroup_id) wg: vec3u, @builtin(num_workgroups) nw: vec3u, @builtin(local_invocation_index) lid: u32) {
  let i = flatId(wg, nw, lid, 256u);
  if (i >= fu.count) { return; }
  let bx = i32(i % fu.stride);
  let by = i32(i / fu.stride);
  var m0 = 0x7fffffffu;
  var m1 = 0x7fffffffu;
  var m2 = 0x7fffffffu;
  for (var dy = -1i; dy <= 1i; dy++) {
    let ry = u32(clamp(by + dy, 0i, i32(fu.rows) - 1i));
    for (var dx = -1i; dx <= 1i; dx++) {
      let rx = u32(clamp(bx + dx, 0i, i32(fu.stride) - 1i));
      let v = wHf[ry * fu.stride + rx];
      if (v < m0) { m2 = m1; m1 = m0; m0 = v; }
      else if (v < m1) { m2 = m1; m1 = v; }
      else if (v < m2) { m2 = v; }
    }
  }
  let er = (115u * m0 + 77u * m1 + 64u * m2 + 128u) >> 8u;
  let wi = 256u + (393216u + ((er + 1024u) >> 1u)) / (er + 1024u);
  wRaw[i] = wi;
  let prev = atomicAdd(&wSum[0], wi);
  if (prev + wi < prev) { atomicAdd(&wSum[1], 1u); }
}

@compute @workgroup_size(256)
fn ip_mw_norm(@builtin(workgroup_id) wg: vec3u, @builtin(num_workgroups) nw: vec3u, @builtin(local_invocation_index) lid: u32) {
  let i = flatId(wg, nw, lid, 256u);
  if (i >= fu.count) { return; }
  let sumLo = nSum[0];
  let sumHi = nSum[1];
  let twoSum = vec2u(sumLo << 1u, (sumHi << 1u) | (sumLo >> 31u));
  let nShift = vec2u(fu.count << 25u, fu.count >> 7u);
  let num = add64(nShift, vec2u(sumLo, sumHi));
  let norm = udiv64(num, twoSum);
  let prod = mul64(nRaw[i], norm);
  nMw[i] = shr64u(add64(prod, vec2u(32768u, 0u)), 16u).x;
}
`;

export const IP_BLK_SHADER =   `
struct BlkU {
  W: u32, wy0: u32, stride: u32, rows: u32,
  cflW: u32, count: u32, originsX: u32, oy0: u32,
  w: u32, h: u32, bw: u32, bh: u32,
  oBW: u32, oBH: u32, oOrder: u32, oHigh: u32,
  oRecip: u32, oDw1: u32, oDw0: u32, oLowM: u32,
  oRecon: u32, oRate: u32, rc0: u32, rc2: u32,
  rc3: u32, hasQf: u32, by0: u32, by1: u32,
  dcRecip0: u32, dcRecip1: u32, dcRecip2: u32, oDead: u32,
  small: u32, oB4: u32, pad0: u32, pad1: u32,
}
@group(0) @binding(0) var<uniform> bu: BlkU;
@group(0) @binding(1) var<storage, read> bPX: array<i32>;
@group(0) @binding(2) var<storage, read> bPY: array<i32>;
@group(0) @binding(3) var<storage, read> bPB: array<i32>;
@group(0) @binding(4) var<storage, read> bTbl: array<i32>;
@group(0) @binding(5) var<storage, read> bAux: array<i32>;
@group(0) @binding(6) var<storage, read_write> bOut: array<u32>;

${INT_WGSL}

var<workgroup> shTmp: array<i32, 1024>;
var<workgroup> shY: array<i32, 1024>;
var<workgroup> shD: array<vec2u, 64>;
var<workgroup> shR: array<u32, 64>;
var<workgroup> shNz: array<u32, 64>;
var<workgroup> shLast: array<u32, 64>;

fn log2Side(n: u32) -> u32 {
  if (n == 8u) { return 3u; }
  if (n == 16u) { return 4u; }
  return 5u;
}

fn bSample(c: u32, idx: u32) -> i32 {
  if (c == 0u) { return bPX[idx]; }
  if (c == 1u) { return bPY[idx]; }
  return bPB[idx];
}

fn smallIntoBuf(c: u32, px0: u32, py0: u32, lid: u32, intoY: bool) {
  let id = bu.small;
  let y = lid / 8u;
  let xc = lid % 8u;
  let qSh = select(1u, 0u, c == 0u);
  workgroupBarrier();
  if (id == 2u) {
    shTmp[lid] = bSample(c, (py0 + y) * bu.W + px0 + xc) << qSh;
    workgroupBarrier();
    if (lid < 16u) {
      let hy = lid / 4u;
      let hx = lid % 4u;
      let p = hy * 16u + hx * 2u;
      let a = shTmp[p];
      let b2 = shTmp[p + 1u];
      let c2 = shTmp[p + 8u];
      let d2 = shTmp[p + 9u];
      shTmp[64u + hy * 8u + hx] = (a + b2 + c2 + d2 + 2i) >> 2u;
      shTmp[64u + hy * 8u + hx + 4u] = (a + b2 - c2 - d2 + 2i) >> 2u;
      shTmp[64u + (hy + 4u) * 8u + hx] = (a - b2 + c2 - d2 + 2i) >> 2u;
      shTmp[64u + (hy + 4u) * 8u + hx + 4u] = (a - b2 - c2 + d2 + 2i) >> 2u;
    }
    workgroupBarrier();
    shTmp[lid] = shTmp[64u + lid];
    workgroupBarrier();
    if (lid < 4u) {
      let hy = lid / 2u;
      let hx = lid % 2u;
      let p = hy * 16u + hx * 2u;
      let a = shTmp[p];
      let b2 = shTmp[p + 1u];
      let c2 = shTmp[p + 8u];
      let d2 = shTmp[p + 9u];
      shTmp[64u + hy * 8u + hx] = (a + b2 + c2 + d2 + 2i) >> 2u;
      shTmp[64u + hy * 8u + hx + 2u] = (a + b2 - c2 - d2 + 2i) >> 2u;
      shTmp[64u + (hy + 2u) * 8u + hx] = (a - b2 + c2 - d2 + 2i) >> 2u;
      shTmp[64u + (hy + 2u) * 8u + hx + 2u] = (a - b2 - c2 + d2 + 2i) >> 2u;
    }
    workgroupBarrier();
    if (y < 4u && xc < 4u) { shTmp[lid] = shTmp[64u + lid]; }
    workgroupBarrier();
    if (lid == 0u) {
      let a = shTmp[0];
      let b2 = shTmp[1];
      let c2 = shTmp[8];
      let d2 = shTmp[9];
      shTmp[0] = (a + b2 + c2 + d2 + 2i) >> 2u;
      shTmp[1] = (a + b2 - c2 - d2 + 2i) >> 2u;
      shTmp[8] = (a - b2 + c2 - d2 + 2i) >> 2u;
      shTmp[9] = (a - b2 - c2 + d2 + 2i) >> 2u;
    }
    workgroupBarrier();
    if (intoY) { shY[lid] = shTmp[lid]; }
    workgroupBarrier();
    return;
  }
  if (id == 1u) {
    shTmp[64u + lid] = bSample(c, (py0 + y) * bu.W + px0 + xc) << qSh;
    workgroupBarrier();
    let by4 = y & 1u;
    let bx4 = xc & 1u;
    let sy = y >> 1u;
    let sx = xc >> 1u;
    let ctr = shTmp[64u + (by4 * 4u + 1u) * 8u + bx4 * 4u + 1u];
    var hVal = 0i;
    if (sy == 0u && sx == 0u) {
      var sSum = 0i;
      for (var ly = 0u; ly < 4u; ly++) {
        for (var lx = 0u; lx < 4u; lx++) {
          sSum += shTmp[64u + (by4 * 4u + ly) * 8u + bx4 * 4u + lx];
        }
      }
      hVal = (sSum + 8i) >> 4u;
    } else if (sy == 1u && sx == 1u) {
      hVal = shTmp[64u + (by4 * 4u) * 8u + bx4 * 4u] - ctr;
    } else {
      hVal = shTmp[64u + (by4 * 4u + sy) * 8u + bx4 * 4u + sx] - ctr;
    }
    if (intoY) { shY[lid] = hVal; } else { shTmp[lid] = hVal; }
    workgroupBarrier();
    if (lid == 0u) {
      var a = 0i;
      var b2 = 0i;
      var c2 = 0i;
      var d2 = 0i;
      if (intoY) { a = shY[0]; b2 = shY[1]; c2 = shY[8]; d2 = shY[9]; } else { a = shTmp[0]; b2 = shTmp[1]; c2 = shTmp[8]; d2 = shTmp[9]; }
      let m0 = (a + b2 + c2 + d2 + 2i) >> 2u;
      let m1 = (a + b2 - c2 - d2 + 2i) >> 2u;
      let m8 = (a - b2 + c2 - d2 + 2i) >> 2u;
      let m9 = (a - b2 - c2 + d2 + 2i) >> 2u;
      if (intoY) { shY[0] = m0; shY[1] = m1; shY[8] = m8; shY[9] = m9; } else { shTmp[0] = m0; shTmp[1] = m1; shTmp[8] = m8; shTmp[9] = m9; }
    }
    workgroupBarrier();
    return;
  }
  var H = 0i;
  var L = 0i;
  if (id == 12u) {
    let row = (py0 + y) * bu.W + px0;
    for (var x = 0u; x < 8u; x++) {
      let v = bSample(c, row + x);
      let b = bTbl[bu.oBW + xc * 8u + x];
      H += (v >> 11u) * b;
      L += (v & 2047i) * b;
    }
    let rSh = select(6u, 7u, c == 0u);
    let rHalf = select(32i, 64i, c == 0u);
    shTmp[lid] = (H + (L >> 11u) + rHalf) >> rSh;
  } else {
    let row = (py0 + y) * bu.W + px0 + (xc / 4u) * 4u;
    let u = xc % 4u;
    for (var x = 0u; x < 4u; x++) {
      let v = bSample(c, row + x);
      let b = bTbl[bu.oB4 + u * 4u + x];
      H += (v >> 11u) * b;
      L += (v & 2047i) * b;
    }
    let rSh = select(5u, 6u, c == 0u);
    let rHalf = select(16i, 32i, c == 0u);
    shTmp[lid] = (H + (L >> 11u) + rHalf) >> rSh;
  }
  workgroupBarrier();
  var H2 = 0i;
  var L2 = 0i;
  var val = 0i;
  var dst = 0u;
  if (id == 13u) {
    for (var yy = 0u; yy < 8u; yy++) {
      let tv = shTmp[yy * 8u + xc];
      let b = bTbl[bu.oBH + y * 8u + yy];
      H2 += (tv >> 11u) * b;
      L2 += (tv & 2047i) * b;
    }
    val = (H2 + (L2 >> 11u) + 64i) >> 7u;
    dst = ((xc / 4u) + (xc % 4u) * 2u) * 8u + y;
  } else {
    let half = y / 4u;
    let v = y % 4u;
    for (var yy = 0u; yy < 4u; yy++) {
      let tv = shTmp[(half * 4u + yy) * 8u + xc];
      let b = bTbl[bu.oB4 + v * 4u + yy];
      H2 += (tv >> 11u) * b;
      L2 += (tv & 2047i) * b;
    }
    val = (H2 + (L2 >> 11u) + 32i) >> 6u;
    if (id == 3u) {
      dst = (half + (xc % 4u) * 2u) * 8u + (xc / 4u) + v * 2u;
    } else {
      dst = (half + v * 2u) * 8u + xc;
    }
  }
  workgroupBarrier();
  if (intoY) { shY[dst] = val; } else { shTmp[dst] = val; }
  workgroupBarrier();
  if (lid == 0u) {
    var a = 0i;
    var b2 = 0i;
    var c2 = 0i;
    var d2 = 0i;
    if (intoY) { a = shY[0]; b2 = shY[1]; c2 = shY[8]; d2 = shY[9]; } else { a = shTmp[0]; b2 = shTmp[1]; c2 = shTmp[8]; d2 = shTmp[9]; }
    if (id == 3u) {
      let m0 = (a + b2 + c2 + d2 + 2i) >> 2u;
      let m1 = (a + b2 - c2 - d2 + 2i) >> 2u;
      let m8 = (a - b2 + c2 - d2 + 2i) >> 2u;
      let m9 = (a - b2 - c2 + d2 + 2i) >> 2u;
      if (intoY) { shY[0] = m0; shY[1] = m1; shY[8] = m8; shY[9] = m9; } else { shTmp[0] = m0; shTmp[1] = m1; shTmp[8] = m8; shTmp[9] = m9; }
    } else {
      let m0 = (a + c2 + 1i) >> 1u;
      let m8 = (a - c2 + 1i) >> 1u;
      if (intoY) { shY[0] = m0; shY[8] = m8; } else { shTmp[0] = m0; shTmp[8] = m8; }
    }
  }
  workgroupBarrier();
}

fn dctIntoBuf(c: u32, px0: u32, py0: u32, lid: u32, intoY: bool) {
  if (bu.small != 0u) {
    smallIntoBuf(c, px0, py0, lid, intoY);
    return;
  }
  let w = bu.w;
  let h = bu.h;
  let size = w * h;
  let shiftW = 4u + log2Side(w) - select(1u, 0u, c == 0u);
  let halfW = 1i << (shiftW - 1u);
  let shiftH = 4u + log2Side(h);
  let halfH = 1i << (shiftH - 1u);
  let tall = h >= w;
  workgroupBarrier();
  for (var i = lid; i < size; i += 64u) {
    let y = i / w;
    let u = i % w;
    let row = (py0 + y) * bu.W + px0;
    var H = 0i;
    var L = 0i;
    for (var x = 0u; x < w; x++) {
      let v = bSample(c, row + x);
      let b = bTbl[bu.oBW + u * w + x];
      H += (v >> 11u) * b;
      L += (v & 2047i) * b;
    }
    shTmp[y * w + u] = (H + (L >> 11u) + halfW) >> shiftW;
  }
  workgroupBarrier();
  var outVals: array<i32, 16>;
  var nOut = 0u;
  for (var i = lid; i < size; i += 64u) {
    let u = i % w;
    let v = i / w;
    var H = 0i;
    var L = 0i;
    for (var y = 0u; y < h; y++) {
      let tv = shTmp[y * w + u];
      let b = bTbl[bu.oBH + v * h + y];
      H += (tv >> 11u) * b;
      L += (tv & 2047i) * b;
    }
    outVals[nOut] = (H + (L >> 11u) + halfH) >> shiftH;
    nOut += 1u;
  }
  workgroupBarrier();
  var j = 0u;
  for (var i = lid; i < size; i += 64u) {
    let u = i % w;
    let v = i / w;
    let dstIdx = select(v * w + u, u * h + v, tall);
    if (intoY) { shY[dstIdx] = outVals[j]; }
    else { shTmp[dstIdx] = outVals[j]; }
    j += 1u;
  }
  workgroupBarrier();
}

fn ipRate(q: u32) -> u32 {
  if (q < 4096u) { return u32(bTbl[bu.oRate + q]); }
  let clz = countLeadingZeros(q);
  let s = 20u - clz;
  return u32(bTbl[bu.oRate + (q >> s)]) + bu.rc2 * s;
}

fn ipQuant(mag: u32, recip: u32, dead16: u32, F: u32, qShift: u32) -> vec2u {
  let prod = mul64(mag, recip);
  let sh = 20u + qShift;
  let rHalf = 1u << (sh - 1u);
  let pR = add64(prod, vec2u(rHalf, 0u));
  var v16 = select((pR.x >> sh) | (pR.y << (32u - sh)), 2147483647u, pR.y >= rHalf);
  if (F != 64u) {
    let pf = add64(mul64(v16, F), vec2u(32u, 0u));
    let sf = shr64u(pf, 6u);
    if (sf.y > 0u || sf.x > 2147483647u) { v16 = 2147483647u; }
    else { v16 = sf.x; }
  } else if (v16 > 2147483647u) {
    v16 = 2147483647u;
  }
  let v = (v16 + 32u) >> 6u;
  let q = select((v16 + 32767u + ((v16 >> 16u) & 1u)) >> 16u, 0u, v16 < dead16);
  return vec2u(v, q);
}

@compute @workgroup_size(64)
fn ip_price(@builtin(workgroup_id) wg: vec3u, @builtin(num_workgroups) nw: vec3u, @builtin(local_invocation_index) lid: u32) {
  let localIdx = wg.y * nw.x + wg.x;
  let laneActive = localIdx < bu.count;
  let safeIdx = min(localIdx, bu.count - 1u);
  let ox = safeIdx % bu.originsX;
  let oy = bu.oy0 + safeIdx / bu.originsX;
  let bx = ox * bu.bw;
  let by = oy * bu.bh;
  let outAt = (oy * bu.originsX + ox) * 3u;
  let valid = laneActive && (bx + bu.bw <= bu.stride) && (by + bu.bh <= bu.rows) && (by >= bu.by0) && (by < bu.by1);
  if (laneActive && !valid && lid == 0u) {
    bOut[outAt] = 0u;
    bOut[outAt + 1u] = 0u;
    bOut[outAt + 2u] = 0xffffffffu;
  }
  let safeBx = select(0u, bx, valid);
  let safeBy = select(bu.by0, by, valid);
  let px0 = safeBx * 8u;
  let py0 = safeBy * 8u - bu.wy0;
  let ti = (safeBy >> 3u) * bu.cflW + (safeBx >> 3u);
  let fx = bAux[ti * 2u];
  let fb = bAux[ti * 2u + 1u];
  var F = 64u;
  if (bu.hasQf != 0u && valid) {
    F = 0u;
    let qfBase = bu.cflW * ((bu.rows + 7u) >> 3u) * 2u;
    for (var dy = 0u; dy < bu.bh; dy++) {
      for (var dx = 0u; dx < bu.bw; dx++) {
        F = max(F, u32(bAux[qfBase + (safeBy + dy) * bu.stride + safeBx + dx]));
      }
    }
  }
  let size = bu.w * bu.h;
  let area = bu.bw * bu.bh;
  dctIntoBuf(1u, px0, py0, lid, true);

  var dTotal = vec2u(0u, 0u);
  var rTotal = 0u;
  for (var ci = 0u; ci < 3u; ci++) {
    let c = select(select(2u, 0u, ci == 1u), 1u, ci == 0u);
    if (c != 1u) { dctIntoBuf(c, px0, py0, lid, false); }
    let fc = select(select(0i, fb, c == 2u), fx * 2i, c == 0u);
    let qs = select(3u, 4u, c == 0u);
    var dLoc = vec2u(0u, 0u);
    var rLoc = 0u;
    var nzLoc = 0u;
    var lastLoc = 0u;
    for (var k = area + lid; k < size; k += 64u) {
      let pos = u32(bTbl[bu.oOrder + k]);
      let plVal = select(shTmp[pos], shY[pos], c == 1u);
      let num = 84i * plVal - fc * shY[pos];
      let recip = bitcast<u32>(bTbl[bu.oRecip + c * size + pos]);
      let dead = u32(bTbl[bu.oDead + c * 2u + u32(bTbl[bu.oHigh + pos])]);
      let vq = ipQuant(u32(abs(num)), recip, dead, F, qs);
      let v = i32(vq.x);
      let q = vq.y;
      var recon = 0i;
      if (q == 1u) { recon = bTbl[bu.oDead + 6u + c]; }
      else if (q > 1u && q < 4096u) { recon = bTbl[bu.oRecon + q]; }
      else if (q >= 4096u) { recon = i32(q * 1024u); }
      let e = v - recon;
      let e2 = u32(e * e);
      let dw = select(bitcast<u32>(bTbl[bu.oDw0 + c * size + pos]), bitcast<u32>(bTbl[bu.oDw1 + c * size + pos]), q != 0u);
      dLoc = add64(dLoc, mul64(e2, dw));
      if (q != 0u) {
        rLoc += ipRate(q);
        nzLoc += 1u;
        lastLoc = max(lastLoc, k + 1u);
      }
    }
    shD[lid] = dLoc;
    shR[lid] = rLoc;
    shNz[lid] = nzLoc;
    shLast[lid] = lastLoc;
    workgroupBarrier();
    for (var s = 32u; s > 0u; s >>= 1u) {
      if (lid < s) {
        shD[lid] = add64(shD[lid], shD[lid + s]);
        shR[lid] += shR[lid + s];
        shNz[lid] += shNz[lid + s];
        shLast[lid] = max(shLast[lid], shLast[lid + s]);
      }
      workgroupBarrier();
    }
    if (lid == 0u) {
      let zeros = select(0u, shLast[0] - area - shNz[0], shNz[0] > 0u);
      dTotal = add64(dTotal, shD[0]);
      rTotal += bu.rc0 + shR[0] + bu.rc3 * zeros;
    }
    workgroupBarrier();
  }
  if (valid && lid == 0u) {
    bOut[outAt] = dTotal.x;
    bOut[outAt + 1u] = dTotal.y;
    bOut[outAt + 2u] = rTotal;
  }
}

@compute @workgroup_size(64)
fn ip_levels(@builtin(workgroup_id) wg: vec3u, @builtin(num_workgroups) nw: vec3u, @builtin(local_invocation_index) lid: u32) {
  let itemIdx = wg.y * nw.x + wg.x;
  let laneActive = itemIdx < bu.count;
  let safeIdx = min(itemIdx, bu.count - 1u);
  let metaOff = bu.originsX + safeIdx * 12u;
  let bx = select(0u, u32(bAux[metaOff]), laneActive);
  let by = select(bu.by0, u32(bAux[metaOff + 1u]), laneActive);
  let lOff = u32(bAux[metaOff + 2u]);
  let dOff = u32(bAux[metaOff + 3u]);
  let rateIdx = u32(bAux[metaOff + 4u]);
  let px0 = bx * 8u;
  let py0 = by * 8u - bu.wy0;
  let ti = (by >> 3u) * bu.cflW + (bx >> 3u);
  let fx = bAux[ti * 2u];
  let fb = bAux[ti * 2u + 1u];
  var F = 64u;
  if (bu.hasQf != 0u && laneActive) {
    F = 0u;
    let qfBase = bu.oy0;
    for (var dy = 0u; dy < bu.bh; dy++) {
      for (var dx = 0u; dx < bu.bw; dx++) {
        F = max(F, u32(bAux[qfBase + (by + dy) * bu.stride + bx + dx]));
      }
    }
  }
  let size = bu.w * bu.h;
  let area = bu.bw * bu.bh;
  let lg = max(bu.bw, bu.bh);
  dctIntoBuf(1u, px0, py0, lid, true);

  var rTotal = 0u;
  for (var ci = 0u; ci < 3u; ci++) {
    let c = select(select(2u, 0u, ci == 1u), 1u, ci == 0u);
    if (c != 1u) { dctIntoBuf(c, px0, py0, lid, false); }
    let fc = select(select(0i, fb, c == 2u), fx * 2i, c == 0u);
    let qs = select(3u, 4u, c == 0u);
    let dcDiv = select(select(bu.dcRecip2, bu.dcRecip0, c == 0u), bu.dcRecip1, c == 1u);
    if (laneActive && lid < area) {
      var lowVal = 0i;
      if (area == 1u) {
        lowVal = select(shTmp[0], shY[0], c == 1u);
      } else {
        var sH = 0i;
        var sL = 0i;
        for (var j = 0u; j < area; j++) {
          let pPos = (j / lg) * (lg * 8u) + (j % lg);
          let co = select(shTmp[pPos], shY[pPos], c == 1u);
          let mj = bTbl[bu.oLowM + lid * area + j];
          sH += mj * (co >> 11u);
          sL += mj * (co & 2047i);
        }
        lowVal = (sH + (sL >> 11u) + 4i) >> 3u;
      }
      let uMag = u32(abs(lowVal));
      let q = uMag / dcDiv;
      let rem2 = (uMag % dcDiv) << 1u;
      let qDc = i32(q + select(0u, 1u, rem2 > dcDiv || (rem2 == dcDiv && (q & 1u) != 0u)));
      let sDc = select(qDc, -qDc, lowVal < 0i);
      bOut[bu.by1 + dOff + c * area + lid] = bitcast<u32>(sDc);
    }
    var rLoc = 0u;
    var nzLoc = 0u;
    var lastLoc = 0u;
    if (laneActive) {
      for (var k = lid; k < area; k += 64u) {
        let pos = u32(bTbl[bu.oOrder + k]);
        bOut[lOff + c * size + pos] = 0u;
      }
    }
    for (var k = area + lid; k < size; k += 64u) {
      let pos = u32(bTbl[bu.oOrder + k]);
      let plVal = select(shTmp[pos], shY[pos], c == 1u);
      let num = 84i * plVal - fc * shY[pos];
      let recip = bitcast<u32>(bTbl[bu.oRecip + c * size + pos]);
      let dead = u32(bAux[metaOff + 5u + c * 2u + u32(bTbl[bu.oHigh + pos])]);
      let vq = ipQuant(u32(abs(num)), recip, dead, F, qs);
      let q = vq.y;
      let clamped = i32(min(q, select(32767u, 32768u, num < 0i)));
      let sq = select(clamped, -clamped, num < 0i);
      if (laneActive) {
        bOut[lOff + c * size + pos] = bitcast<u32>(sq);
      }
      if (q != 0u) {
        rLoc += ipRate(q);
        nzLoc += 1u;
        lastLoc = max(lastLoc, k + 1u);
      }
    }
    shR[lid] = rLoc;
    shNz[lid] = nzLoc;
    shLast[lid] = lastLoc;
    workgroupBarrier();
    for (var s = 32u; s > 0u; s >>= 1u) {
      if (lid < s) {
        shR[lid] += shR[lid + s];
        shNz[lid] += shNz[lid + s];
        shLast[lid] = max(shLast[lid], shLast[lid + s]);
      }
      workgroupBarrier();
    }
    if (lid == 0u) {
      let zeros = select(0u, shLast[0] - area - shNz[0], shNz[0] > 0u);
      rTotal += bu.rc0 + shR[0] + bu.rc3 * zeros;
    }
    workgroupBarrier();
  }
  if (laneActive && lid == 0u) {
    bOut[bu.oRecon + rateIdx] = rTotal;
  }
}
`;

export const IP_REC_SHADER =   `
struct RecU {
  W: u32, rH: u32, ry0: u32, ry1: u32,
  y0: u32, y1: u32, width: u32, height: u32,
  stride: u32, cflW: u32, count: u32, hasQf: u32,
  w: u32, h: u32, bw: u32, bh: u32,
  oBW: u32, oBH: u32, oSteps: u32, oMeta: u32,
  oQf: u32, dcStep0: u32, dcStep1: u32, dcStep2: u32,
  fwC: i32, fwA: i32, fwB: i32, invSigma: u32,
  dBase: u32, oLlf: u32, yOff: u32, small: u32,
}
@group(0) @binding(0) var<uniform> ru: RecU;
@group(0) @binding(1) var<storage, read> rLev: array<i32>;
@group(0) @binding(2) var<storage, read> rTbl: array<i32>;
@group(0) @binding(3) var<storage, read> rAux: array<i32>;
@group(0) @binding(4) var<storage, read_write> rPX: array<i32>;
@group(0) @binding(5) var<storage, read_write> rPY: array<i32>;
@group(0) @binding(6) var<storage, read_write> rPB: array<i32>;

@group(0) @binding(1) var<storage, read> gfSrc: array<i32>;
@group(0) @binding(2) var<storage, read_write> gfDst: array<i32>;

@group(0) @binding(1) var<storage, read> ePX: array<i32>;
@group(0) @binding(2) var<storage, read> ePY: array<i32>;
@group(0) @binding(3) var<storage, read> ePB: array<i32>;
@group(0) @binding(4) var<storage, read> eTbl: array<i32>;
@group(0) @binding(5) var<storage, read_write> eRgba: array<u32>;
@group(0) @binding(6) var<storage, read> eCell: array<i32>;

var<workgroup> rTmp: array<i32, 1024>;
var<workgroup> rCoY: array<i32, 1024>;

${INT_WGSL}

fn ipDeqCorrection(st: i32, a: i32) -> i32 {
  let low = (u32(st) & 65535u) * 9503u;
  let high = (u32(st) >> 16u) * 9503u + (low >> 16u);
  let n = u32(a);
  let half = (n >> 1u) + select(0u, 1u, (n & 1u) != 0u && (low & 65535u) >= 32768u);
  return i32((high + half) / n);
}

@compute @workgroup_size(64)
fn ip_deq_idct(@builtin(workgroup_id) wg: vec3u, @builtin(num_workgroups) nw: vec3u, @builtin(local_invocation_index) lid: u32) {
  let item = wg.y * nw.x + wg.x;
  let laneActive = item < ru.count;
  let safeItem = min(item, ru.count - 1u);
  let mOff = ru.oMeta + safeItem * 4u;
  let bx = select(0u, u32(rAux[mOff]), laneActive);
  let by = select(ru.ry0 >> 3u, u32(rAux[mOff + 1u]), laneActive);
  let lOff = u32(rAux[mOff + 2u]);
  let dOff = u32(rAux[mOff + 3u]);
  let ti = (by >> 3u) * ru.cflW + (bx >> 3u);
  let fx = rAux[ti * 2u];
  let fb = rAux[ti * 2u + 1u];
  var F = 64i;
  if (ru.hasQf != 0u && laneActive) {
    var fm = 0i;
    for (var dy = 0u; dy < ru.bh; dy++) {
      for (var dx = 0u; dx < ru.bw; dx++) {
        fm = max(fm, rAux[ru.oQf + (by + dy) * ru.stride + bx + dx]);
      }
    }
    F = fm;
  }
  let w = ru.w;
  let h = ru.h;
  let size = w * h;
  let area = ru.bw * ru.bh;
  let lg = max(ru.bw, ru.bh);
  let sm = min(ru.bw, ru.bh);
  let lStr = lg * 8u;
  let tall = h >= w;

  let stepShift = ru.invSigma & 255u;
  let rawShX = ru.invSigma >> 8u;
  let stepShiftX = select(rawShX, stepShift, rawShX == 0u);
  let dcShift = ru.yOff;
  let keepQ13 = stepShift == 3u && dcShift >= 6u;
  let keepQ14X = keepQ13 && stepShiftX == 5u;
  let acShift = select(stepShift, 0u, keepQ13);
  let sMul = select(64u, 8u, acShift != 0u);
  let dcOutShift = select(dcShift, dcShift - 3u, keepQ13);
  let llfPreShift = select(0u, dcShift - 3u, dcShift >= 3u);
  let outShift = select(4u, 5u, keepQ13);
  let outHalf = select(8i, 16i, keepQ13);

  for (var ci = 0u; ci < 3u; ci++) {
    let c = select(select(2u, 0u, ci == 1u), 1u, ci == 0u);
    let isX14 = c == 0u && keepQ14X;
    let fc = select(select(0i, fb, c == 2u), select(fx, fx * 4i, isX14), c == 0u);
    let dcSt = i32(select(select(ru.dcStep2, ru.dcStep0, c == 0u), ru.dcStep1, c == 1u));
    workgroupBarrier();
    for (var k = lid; k < size; k += 64u) {
      let q = select(0i, rLev[lOff + c * size + k], laneActive);
      var val = 0i;
      if (q != 0i) {
        let a = abs(q);
        let st = rTbl[ru.oSteps + c * size + k];
        let one = select(select(973u, 968u, c == 0u), 952u, c == 1u);
        let uDeq = select(u32(a) * u32(st) - u32(ipDeqCorrection(st, a)), (u32(st) * one + 512u) >> 10u, a == 1i);
        let unscaled = select(i32(uDeq), i32((uDeq + 4u) >> 3u), acShift != 0u);
        let uF = u32(F);
        let fScaled = i32((uDeq / uF) * sMul + ((uDeq % uF) * sMul + (uF >> 1u)) / uF);
        let scaled = select(fScaled, unscaled, F == 64i);
        val = select(scaled, -scaled, q < 0i);
      }
      if (c != 1u && !((k / lStr) < sm && (k % lStr) < lg)) {
        let prod = fc * rCoY[k];
        let bias = select(-42i, 42i, prod >= 0i);
        val += (prod + bias) / 84i;
      }
      if (c == 1u) { rCoY[k] = val; }
      rTmp[k] = val;
    }
    workgroupBarrier();
    if (laneActive && lid == 0u) {
      let dOutSh = select(dcOutShift, dcShift - 5u, isX14);
      let dHalf = select(0i, 1i << select(0u, dOutSh - 1u, dOutSh > 0u), dOutSh > 0u);
      let lPreSh = select(llfPreShift, dcShift - 5u, isX14);
      let lPreHalf = select(0i, 1i << select(0u, lPreSh - 1u, lPreSh > 0u), lPreSh > 0u);
      if (area == 1u) {
        let rawDc = rLev[ru.dBase + dOff + c] * dcSt;
        let dv = select(rawDc, (rawDc + dHalf) >> dOutSh, dOutSh > 0u);
        if (c == 1u) { rCoY[0] = dv; }
        rTmp[0] = dv;
      } else {
        for (var jl = 0u; jl < area; jl++) {
          var dH = 0i;
          var dL = 0i;
          for (var m = 0u; m < area; m++) {
            let rawDc = rLev[ru.dBase + dOff + c * area + m] * dcSt;
            let dq = select(rawDc, (rawDc + lPreHalf) >> lPreSh, lPreSh > 0u);
            let g = rTbl[ru.oLlf + jl * area + m];
            dH += g * (dq >> 11u);
            dL += g * (dq & 2047i);
          }
          let pPos = (jl / lg) * (lg * 8u) + (jl % lg);
          let dv = select((dH + (dL >> 11u) + 4i) >> 3u, (dH + (dL >> 11u) + 32i) >> 6u, dcShift >= 3u && !keepQ13);
          if (c == 1u) { rCoY[pPos] = dv; }
          rTmp[pPos] = dv;
        }
      }
    }
    workgroupBarrier();
    if (ru.small != 0u) {
      if (lid == 0u) {
        let a = rTmp[0];
        let b = rTmp[1];
        let cc = rTmp[8];
        let d = rTmp[9];
        if (ru.small <= 3u) {
          rTmp[0] = a + b + cc + d;
          rTmp[1] = a + b - cc - d;
          rTmp[8] = a - b + cc - d;
          rTmp[9] = a - b - cc + d;
        } else {
          rTmp[0] = a + cc;
          rTmp[8] = a - cc;
        }
      }
      workgroupBarrier();
      let r = lid / 8u;
      let cx = lid % 8u;
      if (ru.small == 2u) {
        if (lid < 4u) {
          let hy = lid / 2u;
          let hx = lid % 2u;
          let wa = rTmp[hy * 8u + hx];
          let wb = rTmp[hy * 8u + hx + 2u];
          let wc = rTmp[(hy + 2u) * 8u + hx];
          let wd = rTmp[(hy + 2u) * 8u + hx + 2u];
          let p = hy * 8u + hx * 2u;
          rTmp[64u + p] = wa + wb + wc + wd;
          rTmp[64u + p + 1u] = wa + wb - wc - wd;
          rTmp[64u + p + 4u] = wa - wb + wc - wd;
          rTmp[64u + p + 5u] = wa - wb - wc + wd;
        }
        workgroupBarrier();
        if (r < 4u && cx < 4u) { rTmp[lid] = rTmp[64u + r * 4u + cx]; }
        workgroupBarrier();
        let hy2 = r >> 1u;
        let hx2 = cx >> 1u;
        let wa = rTmp[hy2 * 8u + hx2];
        let wb = rTmp[hy2 * 8u + hx2 + 4u];
        let wc = rTmp[(hy2 + 4u) * 8u + hx2];
        let wd = rTmp[(hy2 + 4u) * 8u + hx2 + 4u];
        let qIdx = ((r & 1u) << 1u) | (cx & 1u);
        var pxRaw = 0i;
        if (qIdx == 0u) { pxRaw = wa + wb + wc + wd; }
        else if (qIdx == 1u) { pxRaw = wa + wb - wc - wd; }
        else if (qIdx == 2u) { pxRaw = wa - wb + wc - wd; }
        else { pxRaw = wa - wb - wc + wd; }
        let pxSmall = select(pxRaw, (pxRaw + 1i) >> 1u, keepQ13);
        let gyS = by * 8u + r;
        if (laneActive && gyS >= ru.ry0 && gyS < ru.ry1) {
          let outAt = (gyS - ru.ry0) * ru.W + bx * 8u + cx;
          if (c == 0u) { rPX[outAt] = pxSmall; }
          else if (c == 1u) { rPY[outAt] = pxSmall; }
          else { rPB[outAt] = pxSmall; }
        }
        workgroupBarrier();
        continue;
      }
      if (ru.small == 1u) {
        let by4 = r / 4u;
        let bx4 = cx / 4u;
        let ly = r % 4u;
        let lx = cx % 4u;
        var resSum = 0i;
        for (var kk = 1u; kk < 16u; kk++) {
          resSum += rTmp[(by4 + (kk >> 2u) * 2u) * 8u + bx4 + (kk & 3u) * 2u];
        }
        let ctr = rTmp[by4 * 8u + bx4] - ((resSum + 8i) >> 4u);
        var pVal = 0i;
        if (ly == 1u && lx == 1u) { pVal = 0i; }
        else if (ly == 0u && lx == 0u) { pVal = rTmp[(by4 + 2u) * 8u + bx4 + 2u]; }
        else { pVal = rTmp[(by4 + ly * 2u) * 8u + bx4 + lx * 2u]; }
        let pxRaw = pVal + ctr;
        let pxSmall = select(pxRaw, (pxRaw + 1i) >> 1u, keepQ13);
        let gyS = by * 8u + r;
        if (laneActive && gyS >= ru.ry0 && gyS < ru.ry1) {
          let outAt = (gyS - ru.ry0) * ru.W + bx * 8u + cx;
          if (c == 0u) { rPX[outAt] = pxSmall; }
          else if (c == 1u) { rPY[outAt] = pxSmall; }
          else { rPB[outAt] = pxSmall; }
        }
        workgroupBarrier();
        continue;
      }
      var sH = 0i;
      var sL = 0i;
      if (ru.small == 3u) {
        for (var v = 0u; v < 4u; v++) {
          let co = rTmp[((r / 4u) + (cx % 4u) * 2u) * 8u + (cx / 4u) + v * 2u];
          let b = rTbl[ru.oLlf + v * 4u + r % 4u];
          sH += (co >> 11u) * b;
          sL += (co & 2047i) * b;
        }
      } else if (ru.small == 12u) {
        for (var v = 0u; v < 4u; v++) {
          let co = rTmp[((r / 4u) + v * 2u) * 8u + cx];
          let b = rTbl[ru.oLlf + v * 4u + r % 4u];
          sH += (co >> 11u) * b;
          sL += (co & 2047i) * b;
        }
      } else {
        for (var v = 0u; v < 8u; v++) {
          let co = rTmp[((cx / 4u) + (cx % 4u) * 2u) * 8u + v];
          let b = rTbl[ru.oBH + v * 8u + r];
          sH += (co >> 11u) * b;
          sL += (co & 2047i) * b;
        }
      }
      let colVal = (sH + (sL >> 11u) + 8i) >> 4u;
      workgroupBarrier();
      rTmp[lid] = colVal;
      workgroupBarrier();
      var tH = 0i;
      var tL = 0i;
      if (ru.small == 12u) {
        for (var u = 0u; u < 8u; u++) {
          let tv = rTmp[r * 8u + u];
          let b = rTbl[ru.oBW + u * 8u + cx];
          tH += (tv >> 11u) * b;
          tL += (tv & 2047i) * b;
        }
      } else {
        for (var u = 0u; u < 4u; u++) {
          let tv = rTmp[r * 8u + (cx / 4u) * 4u + u];
          let b = rTbl[ru.oLlf + u * 4u + cx % 4u];
          tH += (tv >> 11u) * b;
          tL += (tv & 2047i) * b;
        }
      }
      let pxSmall = (tH + (tL >> 11u) + outHalf) >> outShift;
      let gyS = by * 8u + r;
      if (laneActive && gyS >= ru.ry0 && gyS < ru.ry1) {
        let outAt = (gyS - ru.ry0) * ru.W + bx * 8u + cx;
        if (c == 0u) { rPX[outAt] = pxSmall; }
        else if (c == 1u) { rPY[outAt] = pxSmall; }
        else { rPB[outAt] = pxSmall; }
      }
      workgroupBarrier();
      continue;
    }
    var colOut: array<i32, 16>;
    var nCol = 0u;
    for (var i = lid; i < size; i += 64u) {
      let u = i % w;
      let y = i / w;
      var H = 0i;
      var L = 0i;
      for (var v = 0u; v < h; v++) {
        let co = rTmp[select(v * w + u, u * h + v, tall)];
        let b = rTbl[ru.oBH + v * h + y];
        H += (co >> 11u) * b;
        L += (co & 2047i) * b;
      }
      colOut[nCol] = (H + (L >> 11u) + 8i) >> 4u;
      nCol += 1u;
    }
    workgroupBarrier();
    var j = 0u;
    for (var i = lid; i < size; i += 64u) {
      rTmp[i] = colOut[j];
      j += 1u;
    }
    workgroupBarrier();
    for (var i = lid; i < size; i += 64u) {
      let y = i / w;
      let x = i % w;
      var H = 0i;
      var L = 0i;
      for (var u = 0u; u < w; u++) {
        let tv = rTmp[y * w + u];
        let b = rTbl[ru.oBW + u * w + x];
        H += (tv >> 11u) * b;
        L += (tv & 2047i) * b;
      }
      let pxVal = (H + (L >> 11u) + outHalf) >> outShift;
      let gy = by * 8u + y;
      if (laneActive && gy >= ru.ry0 && gy < ru.ry1) {
        let outAt = (gy - ru.ry0) * ru.W + bx * 8u + x;
        if (c == 0u) { rPX[outAt] = pxVal; }
        else if (c == 1u) { rPY[outAt] = pxVal; }
        else { rPB[outAt] = pxVal; }
      }
    }
    workgroupBarrier();
  }
}

@compute @workgroup_size(256)
fn ip_gab_fwd(@builtin(workgroup_id) wg: vec3u, @builtin(num_workgroups) nw: vec3u, @builtin(local_invocation_index) lid: u32) {
  let i = (wg.y * nw.x + wg.x) * 256u + lid;
  if (i >= ru.W * ru.rH) { return; }
  let x = i % ru.W;
  let y = i / ru.W;
  let uRow = select(0u, y - 1u, y > 0u) * ru.W;
  let mRow = y * ru.W;
  let dRow = min(y + 1u, ru.rH - 1u) * ru.W;
  let lCol = select(0u, x - 1u, x > 0u);
  let rCol = min(x + 1u, ru.W - 1u);
  let vM = gfSrc[mRow + x];
  let vU = gfSrc[uRow + x];
  let vD = gfSrc[dRow + x];
  let vL = gfSrc[mRow + lCol];
  let vR = gfSrc[mRow + rCol];
  let vUL = gfSrc[uRow + lCol];
  let vUR = gfSrc[uRow + rCol];
  let vDL = gfSrc[dRow + lCol];
  let vDR = gfSrc[dRow + rCol];
  let H = ru.fwC * (vM >> 11u) + ru.fwA * ((vU >> 11u) + (vD >> 11u) + (vL >> 11u) + (vR >> 11u)) +
          ru.fwB * ((vUL >> 11u) + (vUR >> 11u) + (vDL >> 11u) + (vDR >> 11u));
  let L = ru.fwC * (vM & 2047i) + ru.fwA * ((vU & 2047i) + (vD & 2047i) + (vL & 2047i) + (vR & 2047i)) +
          ru.fwB * ((vUL & 2047i) + (vUR & 2047i) + (vDL & 2047i) + (vDR & 2047i));
  gfDst[i] = (H + (L >> 11u) + 256i) >> 9u;
}

fn toQ22(v14: i32) -> i32 {
  let av = u32(abs(v14));
  let q = i32((av + 127u) / 255u);
  return v14 + select(q, -q, v14 < 0i) + ${IP_BLACK_Q22}i;
}

fn cubeQ22(r22: i32) -> i32 {
  let clamped = clamp(r22, -4194304i, 6291456i);
  let a = u32(abs(clamped));
  let a2 = shr64u(add64(mul64(a, a), vec2u(2097152u, 0u)), 22u).x;
  let a3 = i32(shr64u(add64(mul64(a2, a), vec2u(2097152u, 0u)), 22u).x);
  return (select(a3, -a3, clamped < 0i) - ${IP_BIAS_Q22}i + 2i) >> 2u;
}

fn mulInv(o: u32, cl: i32, cm: i32, cs: i32) -> i32 {
  let a0 = eTbl[o];
  let a1 = eTbl[o + 1u];
  let a2 = eTbl[o + 2u];
  let H = a0 * (cl >> 11u) + a1 * (cm >> 11u) + a2 * (cs >> 11u);
  let L = a0 * (cl & 2047i) + a1 * (cm & 2047i) + a2 * (cs & 2047i);
  return (H + (L >> 11u) + 8i) >> 4u;
}

fn toSrgb8(v: i32) -> u32 {
  if (v <= 0i) { return 0u; }
  if (v >= eTbl[9u + 254u]) { return 255u; }
  var lo = 0u;
  for (var step = 128u; step > 0u; step >>= 1u) {
    if (v >= eTbl[9u + lo + step]) { lo += step; }
  }
  return select(lo, lo + 1u, v >= eTbl[9u + lo]);
}

fn eAt(x: i32, ly: i32) -> u32 {
  return u32(clamp(ly, 0i, i32(ru.rH) - 1i)) * ru.W + u32(clamp(x, 0i, i32(ru.W) - 1i));
}
fn eSad(x: i32, ly: i32, nx: i32, ny: i32, wX: i32) -> u32 {
  let ox = array<i32, 5>(0i, -1i, 1i, 0i, 0i);
  let oy = array<i32, 5>(0i, 0i, 0i, -1i, 1i);
  var s = 0i;
  for (var t = 0u; t < 5u; t++) {
    let a = eAt(x + ox[t], ly + oy[t]);
    let b = eAt(x + ox[t] + nx, ly + oy[t] + ny);
    let ba = ePB[a] + ePY[a];
    let bb = ePB[b] + ePY[b];
    s += wX * abs(ePX[a] - ePX[b]) + 10i * abs(ePY[a] - ePY[b]) + 7i * abs(ba - bb);
  }
  return u32(s);
}

@compute @workgroup_size(256)
fn ip_epf_srgb(@builtin(workgroup_id) wg: vec3u, @builtin(num_workgroups) nw: vec3u, @builtin(local_invocation_index) lid: u32) {
  let i = (wg.y * nw.x + wg.x) * 256u + lid;
  let outRows = min(ru.height, ru.y1) - ru.y0;
  if (i >= outRows * ru.width) { return; }
  let row = i / ru.width;
  let x = i % ru.width;
  let gy = ru.y0 + row;
  let ly = gy - ru.ry0;
  let uRow = select(0u, ly - 1u, ly > 0u) * ru.W;
  let mRow = ly * ru.W;
  let dRow = min(ly + 1u, ru.rH - 1u) * ru.W;
  var vx = ePX[mRow + x];
  var vy = ePY[mRow + x];
  var vb = ePB[mRow + x] + vy;
  let gyG = gy + ru.yOff;
  let edge = (gyG & 7u) == 0u || (gyG & 7u) == 7u || (x & 7u) == 0u || (x & 7u) == 7u;
  let epfOn = (ru.invSigma & 1u) != 0u;
  let q12 = (ru.invSigma & 2u) != 0u;
  let q14X = (ru.invSigma & 4u) != 0u;
  var k = 0u;
  if (epfOn) {
    k = u32(eCell[((gyG >> 3u) * ru.stride + (x >> 3u)) * 2u + select(0u, 1u, edge)]);
  }
  if (k > 0u) {
    let lim = (0x7fffffffu / k) + 1u;
    let lCol = select(0u, x - 1u, x > 0u);
    let rCol = min(x + 1u, ru.W - 1u);
    let nbs = array<u32, 4>(uRow + x, dRow + x, mRow + lCol, mRow + rCol);
    let ix = i32(x);
    let iy = i32(ly);
    let wX = select(80i, 20i, q14X);
    let sads = array<u32, 4>(eSad(ix, iy, 0i, -1i, wX), eSad(ix, iy, 0i, 1i, wX), eSad(ix, iy, -1i, 0i, wX), eSad(ix, iy, 1i, 0i, wX));
    var dx = 0i;
    var dy = 0i;
    var db = 0i;
    var wSum = 512i;
    for (var n = 0u; n < 4u; n++) {
      let sad = sads[n];
      if (sad < lim) {
        let wt = 512i - i32((sad * k) >> 22u);
        if (wt > 0i) {
          let nb = nbs[n];
          dx += wt * (ePX[nb] - vx);
          dy += wt * (ePY[nb] - vy);
          db += wt * ((ePB[nb] + ePY[nb]) - vb);
          wSum += wt;
        }
      }
    }
    let halfSum = wSum >> 1u;
    vx += select(dx - halfSum, dx + halfSum, dx >= 0i) / wSum;
    vy += select(dy - halfSum, dy + halfSum, dy >= 0i) / wSum;
    vb += select(db - halfSum, db + halfSum, db >= 0i) / wSum;
  }
  let vx14 = select(select(vx << 4u, vx << 2u, q12), vx, q14X);
  let vy14 = select(vy << 4u, vy << 2u, q12);
  let vb14 = select(vb << 4u, vb << 2u, q12);
  let cl = cubeQ22(toQ22(vy14 + vx14));
  let cm = cubeQ22(toQ22(vy14 - vx14));
  let cs = cubeQ22(toQ22(vb14));
  let r8 = toSrgb8(mulInv(0u, cl, cm, cs));
  let g8 = toSrgb8(mulInv(3u, cl, cm, cs));
  let b8 = toSrgb8(mulInv(6u, cl, cm, cs));
  eRgba[(ru.y0 * ru.width) + i] = r8 | (g8 << 8u) | (b8 << 16u) | 0xff000000u;
}
`;

const FWD_ENTRIES = [
  ['ip_xyb', 256], ['ip_gab', 256], ['ip_mask_dct8', 64],
  ['ip_cfl', 64], ['ip_mw_raw', 256], ['ip_mw_norm', 256],
];
const BLK_ENTRIES = [['ip_price', 64], ['ip_levels', 64]];
const REC_ENTRIES = [['ip_deq_idct', 64], ['ip_gab_fwd', 256], ['ip_epf_srgb', 256]];

export const gpuPhonePipelines = async device => {
  const [fwd, blk, rec] = await Promise.all([
    gpuAutoSet(device, 'ip_fwd', IP_FWD_SHADER, FWD_ENTRIES),
    gpuAutoSet(device, 'ip_blk', IP_BLK_SHADER, BLK_ENTRIES),
    gpuAutoSet(device, 'ip_rec', IP_REC_SHADER, REC_ENTRIES),
  ]);
  return {...fwd, ...blk, ...rec};
};

export function gpuPhonePrewarm(device) {
  Promise.all([gpuPhonePipelines(device), gpuS2CellsPipelines(device), gpuMeterTwinPipelines(device)]).catch(() => {});
}

const fwdTableCache = new WeakMap(), recTableCache = new WeakMap();
function getDeviceTable(cache, device, makeArray) {
  let b = cache.get(device);
  if (b) return b;
  const arr = makeArray(), size = gpuSize(arr.byteLength);
  const st = (globalThis.GPUBufferUsage?.STORAGE ?? 128) | (globalThis.GPUBufferUsage?.COPY_DST ?? 8);
  b = device.createBuffer({size, usage: st, mappedAtCreation: true});
  try {
    new Uint8Array(b.getMappedRange(0, size)).set(new Uint8Array(arr.buffer, arr.byteOffset, arr.byteLength));
    b.unmap();
  } catch (err) { b.destroy(); throw err; }
  cache.set(device, b);
  return b;
}

function recordBandPlanes(device, encoder, pass, pipelines, alloc, rgba, width, height, W, wy0, wy1, fwdTblBuf, pX, pY, pB, tmpA, tmpB, gaborish = null) {
  const {oLo, oHi, oB8} = ipForwardTables();
  const bandH = wy1 - wy0, n = W * bandH;
  const srcY0 = Math.min(height - 1, wy0), srcRows = Math.max(1, Math.min(height, wy1) - srcY0);
  const subRgba = new Uint8Array(rgba.buffer, rgba.byteOffset + srcY0 * width * 4, srcRows * width * 4);
  const rgbaBuf = gpuUpload(device, alloc, subRgba);
  const uXyb = gpuUni(device, alloc, [W, bandH, width, srcRows, 0, 0, 0, 0, 0, 0, 0, 0, oLo, oHi, oB8, 65536], null, undefined, 64);
  gpuStep(device, pass, pipelines.ip_xyb, [uXyb, rgbaBuf, fwdTblBuf, pX, pY, pB], n);
  const chPlanes = [pX, pY, pB];
  for (let c = 0; c < 3; c++) {
    const p = chPlanes[c], {iters, boostQ16, weights: [gC, gA, gB]} = ipGabConfig(gaborish, c);
    if (!iters) continue;
    const u0 = gpuUni(device, alloc, [W, bandH, width, srcRows, 0, gC >>> 0, gA >>> 0, gB >>> 0, 0, 0, 0, 0, oLo, oHi, oB8, boostQ16], null, undefined, 64);
    const u1 = boostQ16 === 65536 ? u0 : gpuUni(device, alloc, [W, bandH, width, srcRows, 0, gC >>> 0, gA >>> 0, gB >>> 0, 0, 0, 0, 0, oLo, oHi, oB8, 65536], null, undefined, 64);
    gpuStep(device, pass, pipelines.ip_gab, [u0, p, p, tmpA], n);
    if (iters === 2) {
      gpuStep(device, pass, pipelines.ip_gab, [u1, p, tmpA, tmpB], n);
    } else {
      gpuStep(device, pass, pipelines.ip_gab, [u1, p, tmpA, tmpB], n);
      gpuStep(device, pass, pipelines.ip_gab, [u1, p, tmpB, tmpA], n);
      gpuStep(device, pass, pipelines.ip_gab, [u1, p, tmpA, tmpB], n);
    }
    pass.end();
    encoder.copyBufferToBuffer(tmpB, 0, p, 0, n * 4);
    pass = encoder.beginComputePass();
  }
  return pass;
}

const deviceLimit = device => Math.min(device.limits?.maxStorageBufferBindingSize ?? IP_LIMITS.maxBufferBytes, device.limits?.maxBufferSize ?? IP_LIMITS.maxBufferBytes);
function deviceCap(device, customCap) {
  return Math.min(deviceLimit(device), customCap ?? IP_LIMITS.bandCapBytes);
}
const phoneFits = (device, plan) => ipGpuBindings(plan) <= deviceLimit(device);
export const gpuPhoneFits = (device, width, height, capBytes) => phoneFits(device, ipBandPlan(width, height, deviceCap(device, capBytes)));

function phoneStage(device, alloc, encoder, sources) {
  const limit = device.limits?.maxBufferSize ?? IP_LIMITS.maxBufferBytes, stages = [];
  let group = [], bytes = 0;
  for (const source of sources) {
    const size = Math.ceil(source[2] / 8) * 8;
    if (group.length && gpuSize(bytes + size) > limit) {
      stages.push(gpuStage(device, alloc, encoder, group)); group = []; bytes = 0;
    }
    group.push(source); bytes += size;
  }
  if (group.length) stages.push(gpuStage(device, alloc, encoder, group));
  if (stages.length === 1) return stages[0];
  return [() => Promise.all(stages.map(([map]) => map())), () => stages.flatMap(([, take]) => take())];
}

export async function gpuPhoneForward(device, {rgba, width, height, cflScale = 1, gaborish = null, capBytes, signal}) {
  if (signal?.aborted) return null;
  const cap = deviceCap(device, capBytes), plan = ipBandPlan(width, height, cap);
  if (!phoneFits(device, plan)) return null;
  const {stride, rows, W, bands} = plan;
  const tilesX = Math.ceil(stride / 8), tiles = tilesX * Math.ceil(rows / 8), blocks = stride * rows;
  const made = [], alloc = gpuAlloc(device, made);
  try {
    return await gpuScoped(device, 'phone-forward', async seal => {
      const pipelines = await gpuPhonePipelines(device);
      if (signal?.aborted) return null;
      const fwdTbl = getDeviceTable(fwdTableCache, device, () => ipForwardTables().table);
      const {oLo, oHi, oB8} = ipForwardTables();
      const maxBandH = bands.reduce((m, b) => Math.max(m, b.ipBandH), 0);
      const maxBandBlocks = bands.reduce((m, b) => Math.max(m, (b.by1 - b.by0) * stride), 0);
      const pX = alloc(W * maxBandH * 4), pY = alloc(W * maxBandH * 4), pB = alloc(W * maxBandH * 4);
      const tmpA = alloc(W * maxBandH * 4), tmpB = alloc(W * maxBandH * 4);
      const dct8Buf = alloc(maxBandBlocks * 192 * 4);
      const hfBuf = alloc(blocks * 4), cflBuf = alloc(tiles * 8);
      const wRawBuf = alloc(blocks * 4), wSumBuf = alloc(16), mwBuf = alloc(blocks * 4);
      const cflScaleQ10 = Math.round(cflScale * 1024);
      const encoder = device.createCommandEncoder();
      encoder.clearBuffer(wSumBuf, 0, 16);
      let pass = encoder.beginComputePass();
      for (const band of bands) {
        pass = recordBandPlanes(device, encoder, pass, pipelines, alloc, rgba, width, height, W, band.wy0, band.wy1, fwdTbl, pX, pY, pB, tmpA, tmpB, gaborish);
        const bandBlocks = (band.by1 - band.by0) * stride;
        const bandTiles = (Math.ceil(band.by1 / 8) - (band.by0 >> 3)) * tilesX;
        const u = gpuUni(device, alloc, [W, band.ipBandH, width, height, band.wy0, band.by0, band.by1, stride, rows, tilesX, cflScaleQ10, blocks, oLo, oHi, oB8, 0], null, undefined, 64);
        gpuStep(device, pass, pipelines.ip_mask_dct8, [u, pX, pY, pB, fwdTbl, dct8Buf, hfBuf], bandBlocks * 64);
        gpuStep(device, pass, pipelines.ip_cfl, [u, dct8Buf, cflBuf], bandTiles * 64);
      }
      const uMw = gpuUni(device, alloc, [W, 0, width, height, 0, 0, 0, stride, rows, tilesX, cflScaleQ10, blocks, oLo, oHi, oB8, 0], null, undefined, 64);
      gpuStep(device, pass, pipelines.ip_mw_raw, [uMw, hfBuf, wRawBuf, wSumBuf], blocks);
      gpuStep(device, pass, pipelines.ip_mw_norm, [uMw, wRawBuf, wSumBuf, mwBuf], blocks);
      pass.end();
      const [map, take] = phoneStage(device, alloc, encoder, [[cflBuf, 0, tiles * 8], [mwBuf, 0, blocks * 4], [hfBuf, 0, blocks * 4]]);
      device.queue.submit([encoder.finish()]);
      seal();
      await map();
      const [cflBytes, mwBytes, hfBytes] = take();
      const cflI32 = new Int32Array(cflBytes), cflX = new Int8Array(tiles), cflB = new Int8Array(tiles);
      for (let i = 0; i < tiles; i++) { cflX[i] = cflI32[i * 2]; cflB[i] = cflI32[i * 2 + 1]; }
      const mwU32 = new Uint32Array(mwBytes), ipMw = new Uint16Array(blocks);
      for (let i = 0; i < blocks; i++) ipMw[i] = mwU32[i];
      return {cfl: {width: tilesX, x: cflX, b: cflB}, ipMw, ipHf: new Uint32Array(hfBytes)};
    });
  } finally { gpuDestroy(made); }
}

function buildShapeTableBuffer(T, input, id) {
  const t = input.transforms.get(id), {w, h, bw, bh, order, high} = t, size = w * h, area = bw * bh;
  const bwArr = ipBasis15(w), bhArr = ipBasis15(h), recip = T.recip.get(id), dw1 = T.dw1.get(id), dw0 = T.dw0.get(id), lowM = T.lowM.get(id);
  const oBW = 0, oBH = oBW + w * w, oOrder = oBH + h * h, oHigh = oOrder + size;
  const oRecip = oHigh + size, oDw1 = oRecip + 3 * size, oDw0 = oDw1 + 3 * size, oLowM = oDw0 + 3 * size;
  const oDead = oLowM + area * area, oRecon = oDead + 9, oRate = oRecon + 4096, oB4 = oRate + 4096, small = IP_SMALL_IDS.includes(id) ? id : 0;
  const total = oB4 + (small ? 16 : 0);
  const buf = new Int32Array(total);
  if (small) buf.set(ipBasis15(4), oB4);
  const uView = new Uint32Array(buf.buffer);
  buf.set(bwArr, oBW);
  buf.set(bhArr, oBH);
  for (let k = 0; k < size; k++) { buf[oOrder + k] = order[k]; buf[oHigh + k] = high[k]; }
  for (let c = 0; c < 3; c++) {
    uView.set(recip[c], oRecip + c * size);
    uView.set(dw1[c], oDw1 + c * size);
    uView.set(dw0[c], oDw0 + c * size);
  }
  buf.set(lowM, oLowM);
  uView.set(T.deadQ16, oDead);
  buf.set(T.one, oDead + 6);
  buf.set(T.recon, oRecon);
  uView.set(T.rate, oRate);
  return {buf, oBW, oBH, oOrder, oHigh, oRecip, oDw1, oDw0, oLowM, oDead, oRecon, oRate, oB4, small};
}

export async function gpuPhonePrice(device, {rgba, width, height, input, searchOpts, cfl, ipMw, quantFields = null, ids = IP_SHAPE_IDS, pruneRare = true, gaborish = null, capBytes, signal}) {
  if (signal?.aborted) return null;
  const cap = deviceCap(device, capBytes), plan = ipBandPlan(width, height, cap);
  if (!phoneFits(device, plan)) return null;
  const {stride, rows, W, bands} = plan;
  const T = ipSearchTables(input, searchOpts);
  const activeIds = [...new Set([0, ...ids])].filter(id => input.transforms.has(id));
  const made = [], alloc = gpuAlloc(device, made);
  try {
    return await gpuScoped(device, 'phone-price', async seal => {
      const pipelines = await gpuPhonePipelines(device);
      if (signal?.aborted) return null;
      const fwdTbl = getDeviceTable(fwdTableCache, device, () => ipForwardTables().table);
      const maxBandH = bands.reduce((m, b) => Math.max(m, b.ipBandH), 0);
      const pX = alloc(W * maxBandH * 4), pY = alloc(W * maxBandH * 4), pB = alloc(W * maxBandH * 4);
      const tmpA = alloc(W * maxBandH * 4), tmpB = alloc(W * maxBandH * 4);
      const tiles = cfl.x.length, qfLen = quantFields ? quantFields.length : 0, pool = !!quantFields && mergedQuantField(searchOpts, null);
      const auxOf = (bw, bh) => {
        const auxArr = new Int32Array(tiles * 2 + qfLen);
        for (let i = 0; i < tiles; i++) { auxArr[i * 2] = cfl.x[i]; auxArr[i * 2 + 1] = cfl.b[i]; }
        if (quantFields) auxArr.set(ipTileFields(quantFields, stride, rows, bw, bh, pool), tiles * 2);
        return gpuUpload(device, alloc, auxArr);
      };

      const shapes = activeIds.map(id => {
        const t = input.transforms.get(id), originsX = Math.ceil(stride / t.bw), originsY = Math.ceil(rows / t.bh);
        const st = buildShapeTableBuffer(T, input, id);
        return {id, t, originsX, originsY, tblBuf: gpuUpload(device, alloc, st.buf), st, outBuf: alloc(originsX * originsY * 12), auxBuf: auxOf(t.bw, t.bh)};
      });

      const encoder = device.createCommandEncoder();
      let pass = encoder.beginComputePass();
      for (const band of bands) {
        pass = recordBandPlanes(device, encoder, pass, pipelines, alloc, rgba, width, height, W, band.wy0, band.wy1, fwdTbl, pX, pY, pB, tmpA, tmpB, gaborish);
        for (const s of shapes) {
          const {t, originsX, tblBuf, st, outBuf, auxBuf} = s;
          const oy0 = Math.floor(band.by0 / t.bh), oy1 = Math.floor((band.by1 + t.bh - 1) / t.bh);
          const count = Math.max(0, (oy1 - oy0) * originsX);
          if (!count) continue;
          const u = gpuUni(device, alloc, [
            W, band.wy0, stride, rows, cfl.width, count, originsX, oy0,
            t.w, t.h, t.bw, t.bh, st.oBW, st.oBH, st.oOrder, st.oHigh,
            st.oRecip, st.oDw1, st.oDw0, st.oLowM, st.oRecon, st.oRate, T.rc0, T.rc2,
            T.rc3Area ? T.rc3Area[t.bw * t.bh] : T.rc3, quantFields ? 1 : 0, band.by0, band.by1, 0, 0, 0, st.oDead,
            st.small, st.oB4, 0, 0,
          ], null, undefined, 144);
          gpuStep(device, pass, pipelines.ip_price, [u, pX, pY, pB, tblBuf, auxBuf, outBuf], count * 64);
        }
      }
      pass.end();
      const sources = shapes.map(s => [s.outBuf, 0, s.originsX * s.originsY * 12]);
      const [map, take] = phoneStage(device, alloc, encoder, sources);
      device.queue.submit([encoder.finish()]);
      seal();
      await map();
      const readSlices = take();
      const ipShapeWords = new Map();
      shapes.forEach((s, idx) => ipShapeWords.set(s.id, new Uint32Array(readSlices[idx])));
      return {layout: ipChooseLayout(ipShapeWords, ipMw, T, input, stride, rows, activeIds, pruneRare, searchOpts?.teachPruneStrategies === true, quantFields, pool, searchOpts?.edgeMask ?? null, (searchOpts?.edgeMask && searchOpts?.smallChroma ? (searchOpts.smallChroma[2] ?? 1) : 0), isPooledQuantField(searchOpts, null), searchOpts?.calm32 || 0), ipShapeWords};
    });
  } finally { gpuDestroy(made); }
}

export async function gpuPhoneLevels(device, {rgba, width, height, base, layout, input, options = {}, capBytes, signal}) {
  if (signal?.aborted) return null;
  const cap = deviceCap(device, capBytes), plan = ipBandPlan(width, height, cap);
  if (!phoneFits(device, plan)) return null;
  const {stride, rows, W, bands} = plan;
  const T = ipSearchTables(input, options);
  const comps = base.components;
  const dcDivs = Uint32Array.from([0, 1, 2], c => (c === 0 ? 8 : 4) * comps[c].quant[0]);
  const deadQ16 = ipBlockDeadZonesQ16(layout, stride, input.dead, options.deadzoneMap, options.gentleChromaDz || false, !!options.maskChroma);
  let totalLevels = 0, totalDc = 0;
  const meta = layout.map(({id, bx, by}, idx) => {
    const t = input.transforms.get(id);
    const m = {idx, id, bx, by, w: t.w, h: t.h, bw: t.bw, bh: t.bh, lOff: totalLevels, dOff: totalDc};
    totalLevels += 3 * t.w * t.h;
    totalDc += 3 * t.bw * t.bh;
    return m;
  });

  const made = [], alloc = gpuAlloc(device, made);
  try {
    return await gpuScoped(device, 'phone-levels', async seal => {
      const pipelines = await gpuPhonePipelines(device);
      if (signal?.aborted) return null;
      const fwdTbl = getDeviceTable(fwdTableCache, device, () => ipForwardTables().table);
      const maxBandH = bands.reduce((m, b) => Math.max(m, b.ipBandH), 0);
      const pX = alloc(W * maxBandH * 4), pY = alloc(W * maxBandH * 4), pB = alloc(W * maxBandH * 4);
      const tmpA = alloc(W * maxBandH * 4), tmpB = alloc(W * maxBandH * 4);
      const shapeTbls = new Map();
      for (const id of new Set(meta.map(m => m.id))) {
        const st = buildShapeTableBuffer(T, input, id);
        shapeTbls.set(id, {st, tblBuf: gpuUpload(device, alloc, st.buf)});
      }
      const tiles = base.cfl.x.length, qf = base.quantFields && ipBlockFields(base.quantFields, stride, meta, mergedQuantField(options, base)), qfLen = qf ? qf.length : 0;
      const headerLen = tiles * 2 + qfLen;

      const encoder = device.createCommandEncoder();
      let pass = encoder.beginComputePass();
      const banded = [];
      for (const band of bands) {
        const sub = meta.filter(b => b.by >= band.by0 && b.by < band.by1);
        if (!sub.length) continue;
        let bandLevels = 0, bandDc = 0;
        const local = new Map();
        for (let i = 0; i < sub.length; i++) {
          const m = sub[i];
          local.set(m, {lo: bandLevels, do: bandDc, ri: i});
          bandLevels += 3 * m.w * m.h; bandDc += 3 * m.bw * m.bh;
        }
        const bandWords = bandLevels + bandDc + sub.length, outBuf = alloc(Math.max(16, bandWords * 4));
        banded.push({sub, local, bandLevels, bandDc, bandWords, outBuf});
        pass = recordBandPlanes(device, encoder, pass, pipelines, alloc, rgba, width, height, W, band.wy0, band.wy1, fwdTbl, pX, pY, pB, tmpA, tmpB, base._ipGab ?? null);
        const byId = new Map();
        for (const m of sub) { let arr = byId.get(m.id); if (!arr) byId.set(m.id, arr = []); arr.push(m); }
        for (const [id, list] of byId) {
          const {st, tblBuf} = shapeTbls.get(id), t = input.transforms.get(id);
          const aux = new Int32Array(headerLen + list.length * 12);
          for (let i = 0; i < tiles; i++) { aux[i * 2] = base.cfl.x[i]; aux[i * 2 + 1] = base.cfl.b[i]; }
          if (qf) aux.set(qf, tiles * 2);
          for (let i = 0; i < list.length; i++) {
            const m = list[i], o = headerLen + i * 12, at = local.get(m);
            aux[o] = m.bx; aux[o + 1] = m.by; aux[o + 2] = at.lo; aux[o + 3] = at.do; aux[o + 4] = at.ri;
            for (let k = 0; k < 6; k++) aux[o + 5 + k] = deadQ16[m.idx * 6 + k];
          }
          const auxBuf = gpuUpload(device, alloc, aux);
          const u = gpuUni(device, alloc, [
            W, band.wy0, stride, rows, base.cfl.width, list.length, headerLen, tiles * 2,
            t.w, t.h, t.bw, t.bh, st.oBW, st.oBH, st.oOrder, st.oHigh,
            st.oRecip, st.oDw1, st.oDw0, st.oLowM, bandLevels + bandDc, st.oRate, T.rc0, T.rc2,
            T.rc3Area ? T.rc3Area[t.bw * t.bh] : T.rc3, qf ? 1 : 0, band.by0, bandLevels, dcDivs[0], dcDivs[1], dcDivs[2], st.oDead,
            st.small, st.oB4, 0, 0,
          ], null, undefined, 144);
          gpuStep(device, pass, pipelines.ip_levels, [u, pX, pY, pB, tblBuf, auxBuf, outBuf], list.length * 64);
        }
      }
      pass.end();
      const [map, take] = phoneStage(device, alloc, encoder, banded.map(b => [b.outBuf, 0, b.bandWords * 4]));
      device.queue.submit([encoder.finish()]);
      seal();
      await map();
      const slices = take();
      const levelsOut = new Int32Array(totalLevels), dcOut = new Int32Array(totalDc), ratesOut = new Uint32Array(layout.length);
      banded.forEach(({sub, local, bandLevels, bandDc}, k) => {
        const i32 = new Int32Array(slices[k]), u32 = new Uint32Array(slices[k]);
        for (const m of sub) {
          const at = local.get(m), size = 3 * m.w * m.h, area = 3 * m.bw * m.bh;
          levelsOut.set(i32.subarray(at.lo, at.lo + size), m.lOff);
          dcOut.set(i32.subarray(bandLevels + at.do, bandLevels + at.do + area), m.dOff);
          ratesOut[m.idx] = u32[bandLevels + bandDc + at.ri];
        }
      });

      const tables = strategyTables(base, new Set([0, ...layout.map(b => b.id)]), options);
      const chosen = meta.map(b => {
        const size = b.w * b.h, area = b.bw * b.bh, order = naturalOrder(b.bw, b.bh);
        const subL = levelsOut.subarray(b.lOff, b.lOff + 3 * size);
        return {
          id: b.id, bx: b.bx, by: b.by, bw: b.bw, bh: b.bh, area, size, order,
          coeffs: [subL.subarray(0, size), subL.subarray(size, 2 * size), subL.subarray(2 * size, 3 * size)],
          dc: [dcOut.subarray(b.dOff, b.dOff + area), dcOut.subarray(b.dOff + area, b.dOff + 2 * area), dcOut.subarray(b.dOff + 2 * area, b.dOff + 3 * area)],
          levels: subL,
        };
      });
      const built = strategyImage(base, chosen, tables, !!options.perceptual, true, mergedQuantField(options, base));
      if (options.rated) {
        const rArr = built.image.rates = options.ratesOut ?? new Float64Array(stride * rows);
        for (let i = 0; i < meta.length; i++) rArr[meta[i].by * stride + meta[i].bx] = ratesOut[i] / (1 << (T.rateShift ?? 8));
      }
      built.image._ipPacked = {meta, levelsOut, dcOut, ratesOut, input};
      return built.image;
    });
  } finally { gpuDestroy(made); }
}

export async function gpuPhoneRebuildCells(device, {image, reference, yOnly = false, held = null, wantRgba = false, capBytes, signal, twin = null}) {
  if (signal?.aborted) return null;
  const {width, height, cfl, quantFields: rawFields} = image;
  const cap = deviceCap(device, capBytes), plan = ipBandPlan(width, height, cap);
  if (!phoneFits(device, plan) || !wantRgba && (twin ? !gpuMeterTwinFits(device, twin) : !gpuS2CellsFits(device, width, height))) return null;
  const {stride, W, bands} = plan;
  const limit = Math.min(device.limits?.maxStorageBufferBindingSize ?? IP_LIMITS.maxBufferBytes, device.limits?.maxBufferSize ?? IP_LIMITS.maxBufferBytes);
  const singleOut = width * height * 4 <= limit && (!capBytes || width * height * 4 <= capBytes);

  let meta, levelsOut, dcOut;
  if (image._ipPacked) {
    ({meta, levelsOut, dcOut} = image._ipPacked);
  } else {
    const blocks = image.strategyData?.blocks ?? [];
    let lTot = 0, dTot = 0;
    meta = blocks.map((b, idx) => {
      const t = TRANSFORMS[b.id], w = t.width, h = t.height, m = {idx, id: b.id, bx: b.bx, by: b.by, w, h, bw: b.bw, bh: b.bh, lOff: lTot, dOff: dTot};
      lTot += 3 * w * h; dTot += 3 * b.area;
      return m;
    });
    levelsOut = new Int32Array(lTot); dcOut = new Int32Array(dTot);
    blocks.forEach((b, i) => {
      const m = meta[i], sz = m.w * m.h, ar = m.bw * m.bh;
      for (let c = 0; c < 3; c++) { levelsOut.set(b.coeffs[c], m.lOff + c * sz); dcOut.set(b.dc[c], m.dOff + c * ar); }
    });
  }
  const {stepById, dcStep, stepShift, dcShift, stepShiftX} = ipRebuildSteps(image, meta);
  const dcStepU32 = Uint32Array.from(dcStep);
  const keepQ12 = stepShift === 3 && dcShift >= 6;
  const keepQ14X = keepQ12 && stepShiftX === 5;
  const epfCells = ipEpfCells(image, meta, stride, Math.ceil(height / 8), keepQ12);
  const epfFlags = (epfCells ? 1 : 0) | (keepQ12 ? 2 : 0) | (keepQ14X ? 4 : 0);
  const quantFields = rawFields ? ipBlockFields(rawFields, stride, meta, mergedQuantField(null, image)) : rawFields;
  const {table: recTable, fwC, fwA, fwB} = ipReconTables();

  const made = [], alloc = gpuAlloc(device, made);
  const fuseTwin = singleOut && !wantRgba && !!twin;
  let undoHeld = null;
  try {
    return await gpuScoped(device, 'phone-rebuild', async seal => {
      const [pipelines, twinPipelines] = fuseTwin
        ? await Promise.all([gpuPhonePipelines(device), gpuMeterTwinPipelines(device)])
        : [await gpuPhonePipelines(device), null];
      if (signal?.aborted) return null;
      const eTblBuf = getDeviceTable(recTableCache, device, () => recTable);
      const cellBuf = gpuUpload(device, alloc, epfCells ?? new Int32Array(2));

      const shapeRecTbls = new Map();
      for (const [id, st3] of stepById) {
        const w = TRANSFORMS[id].width, h = TRANSFORMS[id].height, size = w * h;
        const oBW = 0, oBH = w * w, oSteps = oBH + h * h, oLlf = oSteps + 3 * size, llf = IP_SMALL_IDS.includes(id) ? ipBasis15(4) : ipLlfFromDc(w >> 3, h >> 3);
        const sb = new Int32Array(oLlf + llf.length);
        sb.set(ipBasis15(w), oBW);
        sb.set(ipBasis15(h), oBH);
        for (let c = 0; c < 3; c++) sb.set(st3[c], oSteps + c * size);
        sb.set(llf, oLlf);
        shapeRecTbls.set(id, {oBW, oBH, oSteps, oLlf, small: IP_SMALL_IDS.includes(id) ? id : 0, buf: gpuUpload(device, alloc, sb)});
      }

      const maxRH = bands.reduce((m, b) => Math.max(m, b.ipBandH), 0);
      const pX = alloc(W * maxRH * 4), pY = alloc(W * maxRH * 4), pB = alloc(W * maxRH * 4);
      const gX = alloc(W * maxRH * 4), gY = alloc(W * maxRH * 4), gB = alloc(W * maxRH * 4);
      const tiles = cfl.x.length, qfLen = quantFields ? quantFields.length : 0, hdrLen = tiles * 2 + qfLen;
      const rgbaBuf = singleOut ? alloc(width * height * 4) : null;
      const bandOuts = [];

      const encoder = device.createCommandEncoder();
      const pass = encoder.beginComputePass();
      for (const band of bands) {
        if (band.y0 >= height) break;
        const ry0 = band.wy0, ry1 = band.wy1, rH = ry1 - ry0;
        const outRows = Math.min(height, band.y1) - band.y0;
        const sub = meta.filter(b => b.by * 8 < ry1 && (b.by + b.bh) * 8 > ry0);
        let bandLevels = 0, bandDc = 0;
        const local = new Map();
        for (const m of sub) { local.set(m, {lo: bandLevels, do: bandDc}); bandLevels += 3 * m.w * m.h; bandDc += 3 * m.bw * m.bh; }
        const levDc = new Int32Array(Math.max(4, bandLevels + bandDc));
        for (const m of sub) {
          const at = local.get(m), size = 3 * m.w * m.h, area = 3 * m.bw * m.bh;
          levDc.set(levelsOut.subarray(m.lOff, m.lOff + size), at.lo);
          levDc.set(dcOut.subarray(m.dOff, m.dOff + area), bandLevels + at.do);
        }
        const levBuf = gpuUpload(device, alloc, levDc);
        const byId = new Map();
        for (const m of sub) { let arr = byId.get(m.id); if (!arr) byId.set(m.id, arr = []); arr.push(m); }
        for (const [id, list] of byId) {
          const {oBW, oBH, oSteps, oLlf, small, buf: sBuf} = shapeRecTbls.get(id);
          const t = TRANSFORMS[id], w = t.width, h = t.height, bw = w >> 3, bh = h >> 3;
          const aux = new Int32Array(hdrLen + list.length * 4);
          for (let i = 0; i < tiles; i++) { aux[i * 2] = cfl.x[i]; aux[i * 2 + 1] = cfl.b[i]; }
          if (quantFields) aux.set(quantFields, tiles * 2);
          for (let i = 0; i < list.length; i++) {
            const m = list[i], o = hdrLen + i * 4, at = local.get(m);
            aux[o] = m.bx; aux[o + 1] = m.by; aux[o + 2] = at.lo; aux[o + 3] = at.do;
          }
          const auxBuf = gpuUpload(device, alloc, aux);
          const u = gpuUni(device, alloc, [
            W, rH, ry0, ry1, band.y0, band.y1, width, height,
            stride, cfl.width, list.length, quantFields ? 1 : 0, w, h, bw, bh,
            oBW, oBH, oSteps, hdrLen, tiles * 2, dcStepU32[0], dcStepU32[1], dcStepU32[2],
            fwC >>> 0, fwA >>> 0, fwB >>> 0, stepShift | (stepShiftX << 8), bandLevels, oLlf, dcShift, small,
          ], null, undefined, 128);
          gpuStep(device, pass, pipelines.ip_deq_idct, [u, levBuf, sBuf, auxBuf, pX, pY, pB], list.length * 64);
        }
        const localY0 = singleOut ? band.y0 : (band.y0 - ry0);
        const localY1 = localY0 + outRows;
        const localH = singleOut ? height : localY1;
        const localRy0 = singleOut ? ry0 : 0;
        const targetBuf = singleOut ? rgbaBuf : alloc(localY1 * width * 4);
        if (!singleOut) bandOuts.push([targetBuf, localY0 * width * 4, outRows * width * 4]);
        const chIn = [pX, pY, pB], chOut = image.gab ? [gX, gY, gB] : chIn;
        let uPost = null;
        if (image.gab) {
          for (let ch = 0; ch < 3; ch++) {
            const [cC, cA, cB] = Array.isArray(image.gab[ch]) ? ipGabWeightsQ20(image.gab[ch]) : [fwC, fwA, fwB];
            uPost = gpuUni(device, alloc, [
              W, rH, localRy0, localRy0 + rH, localY0, localY1, width, localH,
              stride, cfl.width, 0, 0, 0, 0, 0, 0,
              0, 0, 0, 0, 0, 0, 0, 0,
              cC >>> 0, cA >>> 0, cB >>> 0, epfFlags, levelsOut.length, 0, singleOut ? 0 : ry0, 0,
            ], null, undefined, 128);
            gpuStep(device, pass, pipelines.ip_gab_fwd, [uPost, chIn[ch], chOut[ch]], W * rH);
          }
        } else {
          uPost = gpuUni(device, alloc, [
            W, rH, localRy0, localRy0 + rH, localY0, localY1, width, localH,
            stride, cfl.width, 0, 0, 0, 0, 0, 0,
            0, 0, 0, 0, 0, 0, 0, 0,
            fwC >>> 0, fwA >>> 0, fwB >>> 0, epfFlags, levelsOut.length, 0, singleOut ? 0 : ry0, 0,
          ], null, undefined, 128);
        }
        gpuStep(device, pass, pipelines.ip_epf_srgb, [uPost, chOut[0], chOut[1], chOut[2], eTblBuf, targetBuf, cellBuf], outRows * width);
      }
      if (fuseTwin) {
        const {out, outWords, twinReadSize, undo} = encodeGpuMeterTwin(device, {pipelines: twinPipelines, buf: alloc, made, pass, ref: twin, frames: [rgbaBuf], held});
        undoHeld = undo;
        pass.end();
        const [map, take] = gpuStage(device, alloc, encoder, [[out, 0, twinReadSize]]);
        device.queue.submit([encoder.finish()]);
        seal();
        await map();
        let words = null;
        take((m, at) => { words = new Uint32Array(m, at[0], outWords).slice(); });
        undoHeld = null;
        return twinFromWords(twin, words);
      }
      pass.end();

      if (singleOut && !wantRgba) {
        device.queue.submit([encoder.finish()]);
        seal();
        return await gpuS2Cells(device, {reference: reference.rgba ?? reference, decodedBuffer: rgbaBuf, width, height, yOnly, held, signal});
      }
      const sources = singleOut ? [[rgbaBuf, 0, width * height * 4]] : bandOuts;
      const [map, take] = phoneStage(device, alloc, encoder, sources);
      device.queue.submit([encoder.finish()]);
      seal();
      await map();
      const slices = take();
      const rgba = new Uint8ClampedArray(width * height * 4);
      let dstAt = 0;
      for (const ab of slices) { rgba.set(new Uint8Array(ab), dstAt); dstAt += ab.byteLength; }
      if (wantRgba) return rgba;
      if (twin) return await gpuMeterTwin(device, {ref: twin, rgba, held, signal});
      return await gpuS2Cells(device, {reference: reference.rgba ?? reference, decoded: rgba, width, height, yOnly, held, signal});
    });
  } finally { gpuDestroy(made); undoHeld?.(); }
}
