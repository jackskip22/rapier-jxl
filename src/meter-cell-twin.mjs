// SPDX-License-Identifier: MIT
import {planPyramid25, bandCurvesOf, exactLog2, exactExp2, unifiedMeterBands} from './unified-meter.mjs';
import {inCall, onCallEnd, onTransientDrop} from './call-scope.mjs';

const log2 = x => x > 0 && x < Infinity ? exactLog2(x) : Math.log2(x);
const pow = (x, q) => x > 0 && x < Infinity ? exactExp2(q * exactLog2(x)) : x ** q;

const RGB2DKL0 = [0.23320121074479758, 0.7288307890491413, 0.0889958693406463];
const RGB2DKL = [RGB2DKL0, [0.12762077123680748, -0.08706808759459367, -0.03677739061602718],
  [-0.21482250859101304, -0.6262536922063917, 0.8514033269512837]];
const PU_K = [0.01854402167877106, 0.03416694194322773, 0.05633176393657594, 0.08310853927786038,
  0.10971929421192511, 0.12961803070952713, 0.13702281648422548];
const MCS = 0.16014112700938743;
const PU_H = /* @__PURE__ */ Float64Array.from([...PU_K, ...PU_K.slice(0, 6).reverse()]);
const PU_H16 = /* @__PURE__ */ Float64Array.from(PU_H, v => v * (1 / 65536));
const PU_V = /* @__PURE__ */ Float64Array.from(PU_H, v => v * MCS);
const XCM = [0.8769089458834433, 0.01604034463545801, 0.05012429937984367, 5.919844938912757, 1.269329944731316,
  0.15181155885781344, 14.043563899807165, 0.49821121962186676, 0.697692072309742];
const MASK_P = 2.264355182647705, MASK_Q = [1.302622675895691, 2.8885908126831055, 3.6807713508605957];
const EPS_MASK_Q = [3.0682208759891406e-7, 3.6061678448558755e-15, 3.945874295190332e-19];
const D_MAX = 366.6447430102025, LMIN = -7.643856189774724, LINV = 1.4810165753861086, ASYM = 0.45;
const EPS = 1e-5, EPS_SQRT = 0.0031622776601683794, EPS_025 = 0.05623413251903491;
const BANDS = 4, GQ = 12, CQ = 16, CMAX = (1 << 23) - 1, INV65536 = 1 / 65536;
const LITTLE_ENDIAN = /* @__PURE__ */ (() => new Uint8Array(new Uint16Array([1]).buffer)[0] === 1)();
let lin = null, lum = null, T = null, POW2 = null, INV2E = null, INVC = null, POW_TABS = null;
function ensureTwin() {
  if (T) return T;
  lin = new Float64Array(256);
  lum = new Float64Array(256);
  for (let i = 0; i < 256; i++) {
    const v = i / 255, l = v > 0.04045 ? pow((v + 0.055) / 1.055, 2.4) : v / 12.92;
    lin[i] = l;
    lum[i] = (200 - 0.2) * l + 0.2 + (250 / Math.PI) * 0.005;
  }
  const dkl = [0, 1, 2].map(ch => {
    const t = new Int32Array(768), bias = ch ? [349526, 349525, 349525] : [0, 0, 0];
    for (let c = 0; c < 3; c++) for (let v = 0; v < 256; v++) t[c * 256 + v] = Math.round(RGB2DKL[ch][c] * lum[v] * (1 << GQ)) + bias[c];
    return t;
  });
  const logm = new Int32Array(256), expf = new Int32Array(256), soft = new Int32Array(4097), asym = new Int32Array(1025);
  for (let m = 0; m < 256; m++) logm[m] = Math.round(256 * log2(1 + m / 256));
  for (let f = 0; f < 256; f++) expf[f] = Math.round(32768 * exactExp2(f / 256));
  for (let x = 0; x < 4097; x++) soft[x] = Math.round(256 * log2(1 + exactExp2(-x / 256)));
  for (let r = 0; r < 1025; r++) { const rt = r / 1024; asym[r] = Math.round(256 * log2(1 - ASYM * (1 - rt * rt))); }
  POW2 = new Float64Array(47);
  for (let ei = 15; ei < 47; ei++) POW2[ei] = 2 ** (ei - 15);
  INV2E = new Float64Array(256); INVC = new Float64Array(256);
  for (let i = 0; i < 256; i++) { INV2E[i] = 2 ** -(i - 128); INVC[i] = 1 / (1 + (i + 0.5) / 256); }
  POW_TABS = MASK_Q.map(q => {
    const pow2q = new Float64Array(256), powCq = new Float64Array(256);
    for (let i = 0; i < 256; i++) { pow2q[i] = exactExp2((i - 128) * q); powCq[i] = pow(1 + (i + 0.5) / 256, q); }
    const t1 = q, t2 = t1 * (q - 1) * 0.5, t3 = t2 * (q - 2) / 3, t4 = t3 * (q - 3) * 0.25;
    return {pow2q, powCq, t1, t2, t3, t4};
  });
  return T = {dkl, logm, expf, soft, asym, p: Math.round(MASK_P * 4096), ldmax: Math.round(256 * log2(D_MAX))};
}
export const TWIN_TABLES = {
  get dkl() { return ensureTwin().dkl; },
  get logm() { return ensureTwin().logm; },
  get expf() { return ensureTwin().expf; },
  get soft() { return ensureTwin().soft; },
  get asym() { return ensureTwin().asym; },
  get p() { return ensureTwin().p; },
  get ldmax() { return ensureTwin().ldmax; },
};

const clz = Math.clz32;
const rflH = (x, w) => x < 0 ? -x - 1 : x >= w ? 2 * w - x - 1 : x;

function reduceInt(src, w, h, ring = null, out = new Int32Array(((w + 1) >> 1) * ((h + 1) >> 1))) {
  const wo = (w + 1) >> 1, ho = (h + 1) >> 1;
  const lx0 = rflH(-2, w), lx1 = rflH(-1, w), lx3 = rflH(1, w), lx4 = rflH(2, w);
  const lastX = (wo - 1) * 2;
  const rx0 = rflH(lastX - 2, w), rx1 = rflH(lastX - 1, w), rx3 = rflH(lastX + 1, w), rx4 = rflH(lastX + 2, w);
  const lim = wo - 1, tmp = ring && ring.length >= 8 * wo ? ring : new Int32Array(8 * wo);
  let filled = -1;
  const fillRow = y => {
    const r = y * w, d = (y & 7) * wo;
    tmp[d] = src[r + lx0] + 5 * (src[r + lx1] + src[r + lx3]) + 8 * src[r] + src[r + lx4];
    for (let xo = 1, p = r + 2; xo < lim; xo++, p += 2)
      tmp[d + xo] = src[p - 2] + 5 * (src[p - 1] + src[p + 1]) + 8 * src[p] + src[p + 2];
    if (wo > 1) tmp[d + lim] = src[r + rx0] + 5 * (src[r + rx1] + src[r + rx3]) + 8 * src[r + lastX] + src[r + rx4];
  };
  for (let yo = 0; yo < ho; yo++) {
    const y = yo * 2, need = Math.min(h - 1, Math.max(2, y + 2)), o = yo * wo;
    while (filled < need) fillRow(++filled);
    const r0 = (rflH(y - 2, h) & 7) * wo, r1 = (rflH(y - 1, h) & 7) * wo, r2 = (y & 7) * wo;
    const r3 = (rflH(y + 1, h) & 7) * wo, r4 = (rflH(y + 2, h) & 7) * wo;
    for (let xo = 0; xo < wo; xo++) {
      const s = tmp[r0 + xo] + 5 * (tmp[r1 + xo] + tmp[r3 + xo]) + 8 * tmp[r2 + xo] + tmp[r4 + xo];
      out[o + xo] = ((s + 200) * 0.0025) | 0;
    }
  }
  return out;
}

function reduceRgbaCh(rgba, w, h, ch, srcRow, ring, out = new Int32Array(((w + 1) >> 1) * ((h + 1) >> 1))) {
  const wo = (w + 1) >> 1, ho = (h + 1) >> 1, dkl = T.dkl[ch];
  const lx0 = rflH(-2, w), lx1 = rflH(-1, w), lx3 = rflH(1, w), lx4 = rflH(2, w);
  const lastX = (wo - 1) * 2;
  const rx0 = rflH(lastX - 2, w), rx1 = rflH(lastX - 1, w), rx3 = rflH(lastX + 1, w), rx4 = rflH(lastX + 2, w);
  const lim = wo - 1;
  let filled = -1;
  const fillRow = y => {
    for (let x = 0, p = y * w * 4; x < w; x++, p += 4)
      srcRow[x] = dkl[rgba[p]] + dkl[256 + rgba[p + 1]] + dkl[512 + rgba[p + 2]];
    const d = (y & 7) * wo;
    ring[d] = srcRow[lx0] + 5 * (srcRow[lx1] + srcRow[lx3]) + 8 * srcRow[0] + srcRow[lx4];
    for (let xo = 1, p = 2; xo < lim; xo++, p += 2)
      ring[d + xo] = srcRow[p - 2] + 5 * (srcRow[p - 1] + srcRow[p + 1]) + 8 * srcRow[p] + srcRow[p + 2];
    if (wo > 1) ring[d + lim] = srcRow[rx0] + 5 * (srcRow[rx1] + srcRow[rx3]) + 8 * srcRow[lastX] + srcRow[rx4];
  };
  for (let yo = 0; yo < ho; yo++) {
    const y = yo * 2, need = Math.min(h - 1, Math.max(2, y + 2)), o = yo * wo;
    while (filled < need) fillRow(++filled);
    const r0 = (rflH(y - 2, h) & 7) * wo, r1 = (rflH(y - 1, h) & 7) * wo, r2 = (y & 7) * wo;
    const r3 = (rflH(y + 1, h) & 7) * wo, r4 = (rflH(y + 2, h) & 7) * wo;
    for (let xo = 0; xo < wo; xo++) {
      const s = ring[r0 + xo] + 5 * (ring[r1 + xo] + ring[r3 + xo]) + 8 * ring[r2 + xo] + ring[r4 + xo];
      out[o + xo] = ((s + 200) * 0.0025) | 0;
    }
  }
  return out;
}

function expandRow(src, wo, ho, w, y, rowTmp, out, outOff) {
  const ky = y >> 1, kym = ky > 0 ? ky - 1 : 0, kyp = ky + 1 < ho ? ky + 1 : ho - 1;
  if (y & 1) {
    const r0 = ky * wo, r1 = kyp * wo;
    for (let x = 0; x < wo; x++) rowTmp[x] = 5 * (src[r0 + x] + src[r1 + x]);
  } else {
    const rm = kym * wo, r0 = ky * wo, rp = kyp * wo;
    for (let x = 0; x < wo; x++) rowTmp[x] = src[rm + x] + 8 * src[r0 + x] + src[rp + x];
  }
  const t0 = rowTmp[0], t1 = wo > 1 ? rowTmp[1] : t0;
  out[outOff] = ((9 * t0 + t1 + 50) * 0.01) | 0;
  if (w > 1) out[outOff + 1] = ((5 * (t0 + t1) + 50) * 0.01) | 0;
  let x = 2;
  for (let k = 1, lim = wo - 1; k < lim; k++, x += 2) {
    const a = rowTmp[k - 1], b = rowTmp[k], c = rowTmp[k + 1];
    out[outOff + x] = ((a + 8 * b + c + 50) * 0.01) | 0;
    out[outOff + x + 1] = ((5 * (b + c) + 50) * 0.01) | 0;
  }
  for (; x < w; x++) {
    const k = x >> 1, km = k > 0 ? k - 1 : 0, kp = k + 1 < wo ? k + 1 : wo - 1;
    const s = x & 1 ? 5 * (rowTmp[k] + rowTmp[kp]) : rowTmp[km] + 8 * rowTmp[k] + rowTmp[kp];
    out[outOff + x] = ((s + 50) * 0.01) | 0;
  }
}

function expandAt(src, wo, ho, x, y) {
  const ky = y >> 1, kym = ky > 0 ? ky - 1 : 0, kyp = ky + 1 < ho ? ky + 1 : ho - 1;
  const kx = x >> 1, kxm = kx > 0 ? kx - 1 : 0, kxp = kx + 1 < wo ? kx + 1 : wo - 1;
  const hAt = r => { const b = r * wo; return x & 1 ? 5 * (src[b + kx] + src[b + kxp]) : src[b + kxm] + 8 * src[b + kx] + src[b + kxp]; };
  const s = y & 1 ? 5 * (hAt(ky) + hAt(kyp)) : hAt(kym) + 8 * hAt(ky) + hAt(kyp);
  return ((s + 50) * 0.01) | 0;
}

function dklInt3(rgba, n) {
  const g0 = new Int32Array(n), g1 = new Int32Array(n), g2 = new Int32Array(n);
  const d0 = T.dkl[0], d1 = T.dkl[1], d2 = T.dkl[2];
  for (let i = 0, p = 0; i < n; i++, p += 4) {
    const r = rgba[p], g = 256 + rgba[p + 1], b = 512 + rgba[p + 2];
    g0[i] = d0[r] + d0[g] + d0[b];
    g1[i] = d1[r] + d1[g] + d1[b];
    g2[i] = d2[r] + d2[g] + d2[b];
  }
  return [g0, g1, g2];
}

function dklInt0(rgba, n, g = new Int32Array(n)) {
  const d = T.dkl[0], n4 = n & ~3;
  let i = 0, p = 0;
  for (; i < n4; i += 4, p += 16) {
    g[i] = d[rgba[p]] + d[256 + rgba[p + 1]] + d[512 + rgba[p + 2]];
    g[i + 1] = d[rgba[p + 4]] + d[256 + rgba[p + 5]] + d[512 + rgba[p + 6]];
    g[i + 2] = d[rgba[p + 8]] + d[256 + rgba[p + 9]] + d[512 + rgba[p + 10]];
    g[i + 3] = d[rgba[p + 12]] + d[256 + rgba[p + 13]] + d[512 + rgba[p + 14]];
  }
  for (; i < n; i++, p += 4) g[i] = d[rgba[p]] + d[256 + rgba[p + 1]] + d[512 + rgba[p + 2]];
  return g;
}

function contrastOne(gv, ev, lv) {
  const num = gv - ev;
  if (!num) return 0;
  const den = lv > 41 ? lv : 41, a = num < 0 ? -num : num, a65 = a * 65536;
  const v = a65 >= CMAX * den ? CMAX : (a65 / den) | 0;
  return num < 0 ? -v : v;
}

function reflIdx(n) {
  const idx = new Int32Array(n + 12);
  for (let k = 0; k < n + 12; k++) {
    let i = k - 6;
    while (i < 0 || i >= n) i = i < 0 ? -i : 2 * n - 2 - i;
    idx[k] = i < 0 ? 0 : i;
  }
  return idx;
}

function expandContrast0(gb0, gc0, w, h, wo, ho, rowTmp, e0Buf, cr0) {
  for (let y = 0; y < h; y++) {
    const row = y * w;
    expandRow(gc0, wo, ho, w, y, rowTmp, e0Buf, row);
    for (let x = 0; x < w; x++) {
      const i = row + x, ev = e0Buf[i], num = gb0[i] - ev;
      if (!num) { cr0[i] = 0; continue; }
      const den = ev > 41 ? ev : 41, a = num < 0 ? -num : num, a65 = a * 65536;
      const v = a65 >= CMAX * den ? CMAX : (a65 / den) | 0;
      cr0[i] = num < 0 ? -v : v;
    }
  }
}

const clamp16 = r => r < -32767 ? -32767 : r > 32767 ? 32767 : r;
const logIdx = v => { const e = 31 - clz(v); return e * 256 + T.logm[e >= 8 ? (v >>> (e - 8)) & 255 : (v << (8 - e)) & 255]; };

function fillCsfTab(curvesB, csfTab) {
  for (let ch = 0; ch < 3; ch++) {
    const curve = curvesB[ch], tab = csfTab[ch];
    for (let v = 0; v < 8192; v++) {
      const ind = Math.min(31, Math.max(0, (v / 256 - GQ - LMIN) * LINV)), k = Math.floor(ind), fr = ind - k;
      tab[v] = exactExp2(curve[k] + (curve[k + 1] - curve[k]) * fr);
    }
  }
}

function blur13H(line, w, idxH, dst, dstOff) {
  const h0 = PU_H16[0], h1 = PU_H16[1], h2 = PU_H16[2], h3 = PU_H16[3], h4 = PU_H16[4], h5 = PU_H16[5], h6 = PU_H16[6];
  const h7 = PU_H16[7], h8 = PU_H16[8], h9 = PU_H16[9], h10 = PU_H16[10], h11 = PU_H16[11], h12 = PU_H16[12];
  for (let k = 0; k < 6; k++) { line[k] = line[6 + idxH[k]]; line[w + 6 + k] = line[6 + idxH[w + 6 + k]]; }
  for (let x = 0; x < w; x++) {
    dst[dstOff + x] = ((((((((((((h0 * line[x] + h1 * line[x + 1]) + h2 * line[x + 2]) + h3 * line[x + 3]) +
      h4 * line[x + 4]) + h5 * line[x + 5]) + h6 * line[x + 6]) + h7 * line[x + 7]) +
      h8 * line[x + 8]) + h9 * line[x + 9]) + h10 * line[x + 10]) + h11 * line[x + 11]) + h12 * line[x + 12]);
  }
}

function blur13VRow(bufH, mv, w, idxV, y, mask, dstRow, tileF64, tileI32, ch) {
  const v0 = PU_V[0], v1 = PU_V[1], v2 = PU_V[2], v3 = PU_V[3], v4 = PU_V[4], v5 = PU_V[5], v6 = PU_V[6];
  const v7 = PU_V[7], v8 = PU_V[8], v9 = PU_V[9], v10 = PU_V[10], v11 = PU_V[11], v12 = PU_V[12];
  const {pow2q, powCq, t1: p1, t2: p2, t3: p3, t4: p4} = POW_TABS[ch];
  const q = MASK_Q[ch], epsQ = EPS_MASK_Q[ch], xcm = XCM[ch * 3], fast = LITTLE_ENDIAN;
  const r0 = (mask ? idxV[y] & mask : idxV[y]) * w, r1 = (mask ? idxV[y + 1] & mask : idxV[y + 1]) * w;
  const r2 = (mask ? idxV[y + 2] & mask : idxV[y + 2]) * w, r3 = (mask ? idxV[y + 3] & mask : idxV[y + 3]) * w;
  const r4 = (mask ? idxV[y + 4] & mask : idxV[y + 4]) * w, r5 = (mask ? idxV[y + 5] & mask : idxV[y + 5]) * w;
  const r6 = (mask ? idxV[y + 6] & mask : idxV[y + 6]) * w, r7 = (mask ? idxV[y + 7] & mask : idxV[y + 7]) * w;
  const r8 = (mask ? idxV[y + 8] & mask : idxV[y + 8]) * w, r9 = (mask ? idxV[y + 9] & mask : idxV[y + 9]) * w;
  const r10 = (mask ? idxV[y + 10] & mask : idxV[y + 10]) * w, r11 = (mask ? idxV[y + 11] & mask : idxV[y + 11]) * w;
  const r12 = (mask ? idxV[y + 12] & mask : idxV[y + 12]) * w;
  for (let x0 = 0; x0 < w; x0 += 256) {
    const len = x0 + 256 < w ? 256 : w - x0, dst = dstRow + x0;
    for (let k = 0; k < len; k++) {
      const x = x0 + k;
      tileF64[k] = ((((((((((((v0 * bufH[r0 + x] + v1 * bufH[r1 + x]) + v2 * bufH[r2 + x]) + v3 * bufH[r3 + x]) +
        v4 * bufH[r4 + x]) + v5 * bufH[r5 + x]) + v6 * bufH[r6 + x]) + v7 * bufH[r7 + x]) +
        v8 * bufH[r8 + x]) + v9 * bufH[r9 + x]) + v10 * bufH[r10 + x]) + v11 * bufH[r11 + x]) + v12 * bufH[r12 + x]) + 1e-5;
    }
    for (let k = 0; k < len; k++) {
      const xv = tileF64[k];
      let mv1;
      if (fast && xv >= 1e-3 && xv < 1e15) {
        const hi = tileI32[2 * k + 1], eIdx = (hi >>> 20) - 895, idx = (hi >>> 12) & 255;
        const r = xv * INV2E[eIdx] * INVC[idx] - 1;
        mv1 = pow2q[eIdx] * powCq[idx] * (1 + r * (p1 + r * (p2 + r * (p3 + r * p4)))) - epsQ;
      } else mv1 = pow(xv, q) - epsQ;
      if (ch === 0) mv[dst + k] = mv1 > 0 ? xcm * mv1 : 0;
      else if (mv1 > 0) mv[dst + k] += xcm * mv1;
    }
  }
}

function quadCsf(e0, r0, r1, w, wq, csfTab, Sq0, Sq1, Sq2, dstOff, scale) {
  const t0 = csfTab[0], t1 = csfTab[1], t2 = csfTab[2];
  for (let qx = 0; qx < wq; qx++) {
    const x0 = qx * 2, x1 = x0 + 1 < w ? x0 + 1 : w - 1;
    const v00 = e0[r0 + x0] > 41 ? e0[r0 + x0] : 41, v01 = e0[r0 + x1] > 41 ? e0[r0 + x1] : 41;
    const v10 = e0[r1 + x0] > 41 ? e0[r1 + x0] : 41, v11 = e0[r1 + x1] > 41 ? e0[r1 + x1] : 41;
    const lg00 = logIdx(v00), lg01 = logIdx(v01), lg10 = logIdx(v10), lg11 = logIdx(v11);
    const qi = dstOff + qx;
    Sq0[qi] = scale * (t0[lg00] + t0[lg01] + t0[lg10] + t0[lg11]);
    Sq1[qi] = scale * (t1[lg00] + t1[lg01] + t1[lg10] + t1[lg11]);
    Sq2[qi] = scale * (t2[lg00] + t2[lg01] + t2[lg10] + t2[lg11]);
  }
}

function buildCsfQuads(e0Buf, w, h, wq, hq, curvesB, csfTab, Sq0, Sq1, Sq2) {
  fillCsfTab(curvesB, csfTab);
  for (let qy = 0; qy < hq; qy++) {
    const y0 = qy * 2, y1 = y0 + 1 < h ? y0 + 1 : h - 1;
    quadCsf(e0Buf, y0 * w, y1 * w, w, wq, csfTab, Sq0, Sq1, Sq2, qy * wq, 0.25);
  }
}

function blurHoriz0(cr0, Sq0, w, h, wq, idxH, line, bufH) {
  const w2 = w & ~1;
  for (let y = 0; y < h; y++) {
    const row = y * w, qr = (y >> 1) * wq;
    for (let x = 0, qi = qr; x < w2; x += 2, qi++) {
      const s = Sq0[qi], c0 = cr0[row + x], c1 = cr0[row + x + 1];
      line[6 + x] = (c0 < 0 ? -c0 : c0) * s;
      line[7 + x] = (c1 < 0 ? -c1 : c1) * s;
    }
    if (w & 1) { const c0 = cr0[row + w2]; line[6 + w2] = (c0 < 0 ? -c0 : c0) * Sq0[qr + (w2 >> 1)]; }
    blur13H(line, w, idxH, bufH, row);
  }
}

function blurHorizC(gbc, gcc, e0Buf, Sqc, w, h, wo, ho, wq, idxH, rowTmp, ecRow, line, bufH) {
  for (let y = 0; y < h; y++) {
    const row = y * w, qr = (y >> 1) * wq;
    expandRow(gcc, wo, ho, w, y, rowTmp, ecRow, 0);
    for (let x = 0; x < w; x++) {
      const i = row + x, cv = contrastOne(gbc[i], ecRow[x], e0Buf[i]);
      line[6 + x] = (cv < 0 ? -cv : cv) * Sqc[qr + (x >> 1)];
    }
    blur13H(line, w, idxH, bufH, row);
  }
}

function blurVertPow(bufH, mv, w, h, idxV, tileF64, tileI32, ch) {
  for (let y = 0; y < h; y++) blur13VRow(bufH, mv, w, idxV, y, 0, y * w, tileF64, tileI32, ch);
}

function exactQuadMv(qx, qy, w, h, wo, ho, wq, g, b, rgba, cr0, e0Ring, SqRing, idxH, idxV) {
  const y0 = qy * 2, y1 = y0 + 1 < h ? y0 + 1 : h - 1, x0 = qx * 2, x1 = x0 + 1 < w ? x0 + 1 : w - 1;
  const pts = [[y0, x0], [y0, x1], [y1, x0], [y1, x1]];
  let total = 0;
  for (const [py, px] of pts) {
    let pmv = 0;
    for (let ch = 0; ch < 3; ch++) {
      const Sqc = SqRing[ch], gbc = g[ch][b], gcc = g[ch][b + 1], dkl = T.dkl[ch];
      let bl = 0;
      for (let tv = 0; tv < 13; tv++) {
        const ry = idxV[py + tv], qr = ((ry >> 1) & 15) * wq, eRow = (ry & 15) * w;
        let hb = 0;
        for (let th = 0; th < 13; th++) {
          const rx = idxH[px + th], idx = ry * w + rx;
          let cv;
          if (ch === 0) cv = cr0[idx];
          else {
            const p = idx * 4;
            const gv = b === 0 ? dkl[rgba[p]] + dkl[256 + rgba[p + 1]] + dkl[512 + rgba[p + 2]] : gbc[idx];
            cv = contrastOne(gv, expandAt(gcc, wo, ho, rx, ry), e0Ring[eRow + rx]);
          }
          hb += PU_H[th] * ((cv < 0 ? -cv : cv) * INV65536 * Sqc[qr + (rx >> 1)]);
        }
        bl += PU_V[tv] * hb;
      }
      const mqv = Math.max(0, pow(bl + 1e-5, MASK_Q[ch]) - EPS_MASK_Q[ch]);
      pmv += XCM[ch * 3] * mqv;
    }
    total += pmv;
  }
  return 0.25 * total;
}

const refs = new WeakMap();
let callBufRefs = new WeakMap();
function twinHash(rgba) {
  const n = rgba.length >>> 0;
  let a = 0x811c9dc5 | 0, b = n | 0, i = 0;
  if (rgba.BYTES_PER_ELEMENT === 1 && (rgba.byteOffset & 3) === 0) {
    const w = new Uint32Array(rgba.buffer, rgba.byteOffset, n >>> 2);
    for (let k = 0; k < w.length; k++) { const v = w[k]; a = Math.imul(a ^ v, 16777619); b = (Math.imul(b, 31) + v) | 0; }
    i = w.length << 2;
  }
  for (; i < n; i++) { const v = rgba[i]; a = Math.imul(a ^ v, 16777619); b = (Math.imul(b, 31) + v) | 0; }
  return [a, b];
}
export function twinReference(rgba, width, height) {
  ensureTwin();
  const known = refs.get(rgba);
  if (known && known.width === width && known.height === height) return known;
  const useBuf = inCall() && ArrayBuffer.isView(rgba) && rgba.buffer;
  let hash = null;
  if (useBuf) {
    const list = callBufRefs.get(rgba.buffer);
    if (list) {
      for (let i = 0; i < list.length; i++) {
        const e = list[i];
        if (e.off !== rgba.byteOffset || e.len !== rgba.byteLength || e.width !== width || e.height !== height) continue;
        hash ??= twinHash(rgba);
        if (e.h0 === hash[0] && e.h1 === hash[1]) {
          refs.set(rgba, e.made);
          return e.made;
        }
      }
    }
  }
  const made = buildReference(rgba, width, height);
  refs.set(rgba, made);
  if (useBuf) {
    hash ??= twinHash(rgba);
    const rec = {off: rgba.byteOffset, len: rgba.byteLength, width, height, h0: hash[0], h1: hash[1], made};
    const list = callBufRefs.get(rgba.buffer);
    if (list) { list.unshift(rec); if (list.length > 4) list.length = 4; }
    else callBufRefs.set(rgba.buffer, [rec]);
  }
  return made;
}
export function dropTwinReference(rgba) {
  if (rgba) refs.delete(rgba);
  dropTwinCandScratch();
}
function buildReference(rgba, width, height) {
  const {pyrHeight, numBands, freqSlots, shapes} = planPyramid25(width, height);
  const curves = bandCurvesOf(numBands, pyrHeight, freqSlots);
  let bands = Math.min(BANDS, pyrHeight);
  while (bands > 0 && Math.min(...shapes[bands - 1]) < 3) bands--;
  const levels = [];
  if (!bands) return {width, height, shapes, bands, levels};
  const wq0 = (width + 1) >> 1;
  const srcRow = new Int32Array(width), redRing = new Int32Array(8 * wq0);
  const g = [[null], [null], [null]];
  for (let ch = 0; ch < 3; ch++) {
    g[ch].push(reduceRgbaCh(rgba, width, height, ch, srcRow, redRing));
    for (let b = 1; b < bands; b++) g[ch].push(reduceInt(g[ch][b], shapes[b][1], shapes[b][0], redRing));
  }
  const e0Ring = new Int32Array(16 * width), rowTmp = new Int32Array(wq0), ecRow = new Int32Array(width);
  const line = new Float64Array(width + 12), mv2 = new Float64Array(2 * width);
  const bufHRing = [new Float64Array(16 * width), new Float64Array(16 * width), new Float64Array(16 * width)];
  const SqRing = [new Float64Array(16 * wq0), new Float64Array(16 * wq0), new Float64Array(16 * wq0)];
  const tileBuf = new ArrayBuffer(256 * 8), tileF64 = new Float64Array(tileBuf), tileI32 = new Int32Array(tileBuf);
  const csfTab = [new Float64Array(8192), new Float64Array(8192), new Float64Array(8192)];

  for (let b = 0; b < bands; b++) {
    const [h, w] = shapes[b], [ho, wo] = shapes[b + 1], m = w * h;
    const wq = (w + 1) >> 1, hq = (h + 1) >> 1, mq = wq * hq, w2 = w & ~1;
    fillCsfTab(curves[b], csfTab);
    const idxH = reflIdx(w), idxV = reflIdx(h);
    const cr0 = new Int32Array(m), qp = new Int32Array(mq), sq = new Int32Array(mq);
    const fillContrast0Row = y => {
      const row = y * w, eOff = (y & 15) * w;
      expandRow(g[0][b + 1], wo, ho, w, y, rowTmp, e0Ring, eOff);
      if (b === 0) {
        const d0 = T.dkl[0];
        for (let x = 0, p = row * 4; x < w; x++, p += 4) {
          const gv = d0[rgba[p]] + d0[256 + rgba[p + 1]] + d0[512 + rgba[p + 2]];
          const ev = e0Ring[eOff + x], num = gv - ev;
          if (!num) { cr0[row + x] = 0; continue; }
          const den = ev > 41 ? ev : 41, a = num < 0 ? -num : num, a65 = a * 65536;
          const v = a65 >= CMAX * den ? CMAX : (a65 / den) | 0;
          cr0[row + x] = num < 0 ? -v : v;
        }
      } else {
        const gb0 = g[0][b];
        for (let x = 0; x < w; x++) {
          const i = row + x, ev = e0Ring[eOff + x], num = gb0[i] - ev;
          if (!num) { cr0[i] = 0; continue; }
          const den = ev > 41 ? ev : 41, a = num < 0 ? -num : num, a65 = a * 65536;
          const v = a65 >= CMAX * den ? CMAX : (a65 / den) | 0;
          cr0[i] = num < 0 ? -v : v;
        }
      }
    };
    const fillQuad = q => {
      const y0 = q * 2, y1 = y0 + 1 < h ? y0 + 1 : h - 1;
      fillContrast0Row(y0);
      if (y1 > y0) fillContrast0Row(y1);
      quadCsf(e0Ring, (y0 & 15) * w, (y1 & 15) * w, w, wq, csfTab, SqRing[0], SqRing[1], SqRing[2], (q & 15) * wq, 0.25);
    };
    const fillBlurRow = y => {
      const row = y * w, qr = ((y >> 1) & 15) * wq, dstOff = (y & 15) * w;
      const Sq0 = SqRing[0];
      for (let x = 0, qi = qr; x < w2; x += 2, qi++) {
        const s = Sq0[qi], c0 = cr0[row + x], c1 = cr0[row + x + 1];
        line[6 + x] = (c0 < 0 ? -c0 : c0) * s;
        line[7 + x] = (c1 < 0 ? -c1 : c1) * s;
      }
      if (w & 1) { const c0 = cr0[row + w2]; line[6 + w2] = (c0 < 0 ? -c0 : c0) * Sq0[qr + (w2 >> 1)]; }
      blur13H(line, w, idxH, bufHRing[0], dstOff);
      for (let ch = 1; ch < 3; ch++) {
        expandRow(g[ch][b + 1], wo, ho, w, y, rowTmp, ecRow, 0);
        const Sqc = SqRing[ch];
        if (b === 0) {
          const dkl = T.dkl[ch];
          for (let x = 0, p = row * 4; x < w; x++, p += 4) {
            const gv = dkl[rgba[p]] + dkl[256 + rgba[p + 1]] + dkl[512 + rgba[p + 2]];
            const cv = contrastOne(gv, ecRow[x], e0Ring[dstOff + x]);
            line[6 + x] = (cv < 0 ? -cv : cv) * Sqc[qr + (x >> 1)];
          }
        } else {
          const gbc = g[ch][b];
          for (let x = 0; x < w; x++) {
            const cv = contrastOne(gbc[row + x], ecRow[x], e0Ring[dstOff + x]);
            line[6 + x] = (cv < 0 ? -cv : cv) * Sqc[qr + (x >> 1)];
          }
        }
        blur13H(line, w, idxH, bufHRing[ch], dstOff);
      }
    };
    let computedQ = -1, computedY = -1;
    for (let qy = 0; qy < hq; qy++) {
      const y0 = qy * 2, y1 = y0 + 1 < h ? y0 + 1 : h - 1;
      const maxNeedY = h <= 16 ? h - 1 : Math.min(h - 1, Math.max(6, y1 + 6)), maxNeedQ = maxNeedY >> 1;
      while (computedQ < maxNeedQ) fillQuad(++computedQ);
      while (computedY < maxNeedY) fillBlurRow(++computedY);
      for (let ch = 0; ch < 3; ch++) blur13VRow(bufHRing[ch], mv2, w, idxV, y0, 15, 0, tileF64, tileI32, ch);
      if (y1 > y0) for (let ch = 0; ch < 3; ch++) blur13VRow(bufHRing[ch], mv2, w, idxV, y1, 15, w, tileF64, tileI32, ch);
      const r1 = y1 > y0 ? w : 0, qr = qy * wq, qRing = (qy & 15) * wq, Sq0 = SqRing[0];
      for (let qx = 0; qx < wq; qx++) {
        const x0 = qx * 2, x1 = x0 + 1 < w ? x0 + 1 : w - 1, qi = qr + qx;
        const sv = Sq0[qRing + qx], lsv = clamp16(Math.round(256 * log2(sv)));
        const sqv = Math.round(sv * 256);
        sq[qi] = sqv > 1048576 ? 1048576 : sqv;
        const mvq = 0.25 * (mv2[x0] + mv2[x1] + mv2[r1 + x0] + mv2[r1 + x1]);
        let lmv = -32768;
        if (mvq > 0) {
          let lv = 256 * log2(mvq);
          const frac = lv - Math.floor(lv);
          if (frac > 0.4999999 && frac < 0.5000001) {
            const exact = exactQuadMv(qx, qy, w, h, wo, ho, wq, g, b, rgba, cr0, e0Ring, SqRing, idxH, idxV);
            lv = exact > 0 ? 256 * log2(exact) : NaN;
          }
          if (lv === lv) lmv = clamp16(Math.round(lv));
        }
        qp[qi] = (lsv & 0xffff) | (lmv << 16);
      }
    }
    levels.push({w, h, wq, hq, chans: [{cr: cr0, qp, sq}]});
  }
  return {width, height, shapes, bands, levels};
}

function transduceBand(gb, rgba, gc, cr, qp, sq, w, h, wo, ho, wq, cw, chh, shift, rowTmp, rowE) {
  const cells = new Float64Array(cw * chh), step = 1 << shift, d0 = T.dkl[0];
  const logm = T.logm, soft = T.soft, asym = T.asym, expf = T.expf, tpP = T.p, ldmax = T.ldmax, pow2 = POW2;
  const cqOff = CQ * 256;
  for (let y = 0; y < h; y++) {
    expandRow(gc, wo, ho, w, y, rowTmp, rowE, 0);
    const rowOff = y * w, qRow = (y >> 1) * wq, cellRow = (y >> shift) * cw;
    for (let cx = 0, x0 = 0; x0 < w; cx++, x0 += step) {
      const x1 = x0 + step < w ? x0 + step : w;
      let cellSum = 0;
      for (let x = x0; x < x1; x++) {
        const i = rowOff + x, crv = cr[i], ev = rowE[x];
        const gv = gb ? gb[i] : d0[rgba[i * 4]] + d0[256 + rgba[i * 4 + 1]] + d0[512 + rgba[i * 4 + 2]];
        const num = gv - ev;
        let ct = 0;
        if (num) {
          const den = ev > 41 ? ev : 41, a = num < 0 ? -num : num;
          if (a < 32768 && a < 127 * den) ct = ((a << 16) / den) | 0;
          else { const a65 = a * 65536; ct = a65 >= CMAX * den ? CMAX : (a65 / den) | 0; }
          if (num < 0) ct = -ct;
        } else if (!crv) continue;
        const d = ct - crv;
        if (!d) continue;
        const ad = d < 0 ? -d : d;
        const qi = qRow + (x >> 1), pk = qp[qi], lSv = (pk << 16) >> 16;
        let lm = pk >> 16, lB = 0;
        const e = 31 - clz(ad);
        const lda = lSv + (e << 8) + logm[e >= 8 ? (ad >>> (e - 8)) & 255 : (ad << (8 - e)) & 255] - cqOff;
        const lA = (tpP * lda) >> 12;
        if (lm > -32768) {
          const act = ct < 0 ? -ct : ct, acr = crv < 0 ? -crv : crv;
          if (act < acr) {
            const sqv = sq[qi];
            let rv = ((sqv * (acr >>> 12)) >>> 4) + ((sqv * (acr & 4095)) >>> 16);
            let tp = ((sqv * (act >>> 12)) >>> 4) + ((sqv * (act & 4095)) >>> 16);
            if (rv >= 1048576) { const down = 12 - clz(rv); rv >>= down; tp >>= down; }
            const rt = (((tp + 256) << 10) / (rv + 256)) | 0;
            lm += asym[rt > 1024 ? 1024 : rt];
          }
          const am = lm < 0 ? -lm : lm;
          lB = (lm > 0 ? lm : 0) + (am > 4096 ? 0 : soft[am]);
        }
        const u = lB - lA + ldmax, au = u < 0 ? -u : u;
        const lde = ldmax - ((u > 0 ? u : 0) + (au > 4096 ? 0 : soft[au]));
        let le = (lde << 1) + 7168;
        if (le < 0) continue;
        if (le > 11776) le = 11776;
        const ei = le >> 8, f = le & 255;
        cellSum += ei >= 15 ? expf[f] * pow2[ei] : expf[f] >>> (15 - ei);
      }
      if (cellSum) cells[cellRow + cx] += cellSum;
    }
  }
  return cells;
}

let twinCandScratch = null;
const dropTwinCandScratch = () => { twinCandScratch = null; callBufRefs = new WeakMap(); };
onCallEnd(dropTwinCandScratch, dropTwinCandScratch);
onTransientDrop(dropTwinCandScratch);

export function twinCandidate(ref, rgba) {
  ensureTwin();
  const {width, height, shapes, bands, levels} = ref;
  const cw = Math.ceil(width / 8), chh = Math.ceil(height / 8), out = [[], [], []];
  if (!bands) return out;
  let sc = inCall() ? twinCandScratch : null;
  if (!sc || sc.width !== width || sc.height !== height || sc.bands !== bands) {
    const wq0 = (width + 1) >> 1;
    sc = {
      width, height, bands,
      g: Array.from({length: bands + 1}, (_, b) => b === 0 ? null : new Int32Array(shapes[b][0] * shapes[b][1])),
      redRing: new Int32Array(8 * wq0),
      rowTmp: new Int32Array(wq0),
      rowE: new Int32Array(width),
    };
    if (inCall()) twinCandScratch = sc;
  }
  const {g, redRing, rowTmp, rowE} = sc;
  reduceRgbaCh(rgba, width, height, 0, rowE, redRing, g[1]);
  for (let b = 1; b < bands; b++) reduceInt(g[b], shapes[b][1], shapes[b][0], redRing, g[b + 1]);
  for (let b = 0; b < bands; b++) {
    const {w, h, wq, chans} = levels[b], [ho, wo] = shapes[b + 1], {cr, qp, sq} = chans[0];
    out[0].push(transduceBand(g[b], rgba, g[b + 1], cr, qp, sq, w, h, wo, ho, wq, cw, chh, 3 - b, rowTmp, rowE));
  }
  return out;
}

export function twinField(ref, chCells, only = null) {
  ensureTwin();
  const {shapes} = ref, q = chCells.map(bands => bands.map((c, b) => {
    let s = 0; for (const v of c) s += v;
    return Math.sqrt(s / 2 ** 28 / (shapes[b][0] * shapes[b][1]) + EPS) - EPS_SQRT;
  }));
  const qSc = q.map(qs => Math.sqrt(Math.sqrt(qs.reduce((a, v) => a + (v + EPS) ** 4 - 1e-20, 0) + EPS)) - EPS_025);
  const qTc = Math.sqrt(Math.sqrt(qSc.reduce((a, v) => a + (v + EPS) ** 4 - 1e-20, 0) + EPS)) - EPS_025;
  const tcDen = Math.max(qTc + EPS_025, 1e-6), n = chCells[0][0]?.length ?? Math.ceil(ref.width / 8) * Math.ceil(ref.height / 8), field = new Float64Array(n);
  for (let cc = 0; cc < 3; cc++) {
    if (only !== null && cc !== only) continue;
    const chRatio = (qSc[cc] + EPS) / tcDen, scDen = Math.max(qSc[cc] + EPS_025, 1e-6);
    for (let b = 0; b < chCells[cc].length; b++) {
      const qb = q[cc][b], bRatio = (qb + EPS) / scDen;
      const weight = chRatio ** 3 * bRatio ** 3 / (2 * shapes[b][0] * shapes[b][1] * (qb + EPS_SQRT)) / 2 ** 28, c = chCells[cc][b];
      for (let i = 0; i < n; i++) field[i] += weight * c[i];
    }
  }
  return field;
}

export function twinCellMap(refRgba, candRgba, width, height) {
  ensureTwin();
  const ref = twinReference(refRgba, width, height);
  if (!ref.bands) return new Float64Array(Math.ceil(width / 8) * Math.ceil(height / 8));
  return twinField(ref, twinCandidate(ref, candRgba));
}

export const TWIN_AT = /* @__PURE__ */ Object.freeze({dkl: 0, logm: 2304, expf: 2560, soft: 2816, asym: 6913, end: 7938});
export function twinTableWords() {
  ensureTwin();
  const out = new Int32Array(TWIN_AT.end);
  T.dkl.forEach((t, ch) => out.set(t, ch * 768));
  out.set(T.logm, TWIN_AT.logm); out.set(T.expf, TWIN_AT.expf); out.set(T.soft, TWIN_AT.soft); out.set(T.asym, TWIN_AT.asym);
  return out;
}
export function twinUpload(ref) {
  ensureTwin();
  const {levels} = ref, cr = [], qp = [], sq = [], at = [];
  let crAt = 0, qAt = 0;
  for (const {w, h, wq, hq, chans} of levels) {
    const m = w * h, mq = wq * hq, row = {cr: [], q: []};
    for (const {cr: c, qp: p, sq: s} of chans) {
      cr.push(c); row.cr.push(crAt); crAt += m;
      qp.push(p); sq.push(s); row.q.push(qAt); qAt += mq;
    }
    at.push(row);
  }
  const join = (list, size) => { const o = new Int32Array(size); let k = 0; for (const a of list) { o.set(a, k); k += a.length; } return o; };
  return {cr: join(cr, crAt), qp: join(qp, qAt), sq: join(sq, qAt), at};
}
export function twinFromWords(ref, words) {
  ensureTwin();
  const cells = Math.ceil(ref.width / 8) * Math.ceil(ref.height / 8), out = [[], [], []];
  for (let b = 0; b < ref.bands; b++) for (let ch = 0; ch < 1; ch++) {
    const c = new Float64Array(cells), base = b * cells * 2;
    for (let k = 0; k < cells; k++) c[k] = words[base + 2 * k + 1] * 4294967296 + words[base + 2 * k];
    out[ch].push(c);
  }
  return out;
}

function bf16SoftplusQ8(u) {
  if (!(u > 0 && u < 32768)) return 0;
  const exp = (u >>> 7) - 127;
  if (exp < -126) return 0;
  const lm = exp * 256 + T.logm[(u & 127) << 1];
  const am = lm < 0 ? -lm : lm;
  return (lm > 0 ? lm : 0) + (am > 4096 ? 0 : T.soft[am]);
}

function edgeMasksFromRgba(rgba, width, height, pyrHeight, shapes) {
  const stripMode = pyrHeight > 3;
  const m = unifiedMeterBands(width, height, stripMode
    ? {bandRows: 64, top: 3, rows: [0, height], wantMasks: true}
    : {bandRows: 64, keepMasks: true});
  try {
    for (let y = 0; y < height; y += 64) {
      const cnt = Math.min(64, height - y);
      const sl = rgba.subarray(y * width * 4, (y + cnt) * width * 4);
      m.push(y, cnt, sl, sl);
    }
    const res = m.finish();
    if (!stripMode) {
      const m1 = m.refMaskM0(1), m2 = m.refMaskM0(2);
      return m1 && m2 ? [m1, m2] : null;
    }
    const extract = b => {
      const [hb, wb] = shapes[b], quad = hb > 6 && wb > 6 ? 1 : 0;
      const w = quad ? (wb + 1) >> 1 : wb, h = quad ? (hb + 1) >> 1 : hb, rowU16 = (w + 7) & ~7;
      const planeB = h * rowU16 * 2, raw = res.masks[b];
      return {data: new Uint16Array(raw.buffer, raw.byteOffset + 3 * planeB, h * rowU16).slice(), w, h, rowU16};
    };
    return [extract(1), extract(2)];
  } finally { m.release(); }
}

export const edgeQfOn = (effort = 7) => effort >= 6 && effort <= 8 && !((typeof __RAPIER_JXL_TEACH__ === 'undefined' || __RAPIER_JXL_TEACH__ === true) && globalThis.__RAPIER_JXL_EDGE_QF === false);

const QF_RUNGS = [59, 64, 70, 76];
const QF_LOG = Float64Array.from(QF_RUNGS, q => exactLog2(q * 0.015625));

function viterbiSmoothRungs(rawLog, switchCost) {
  const n = rawLog.length, L = QF_LOG.length;
  const cost = new Float64Array(L), next = new Float64Array(L), back = new Uint8Array(n * L);
  for (let l = 0; l < L; l++) { const d = rawLog[0] - QF_LOG[l]; cost[l] = d * d; }
  for (let i = 1; i < n; i++) {
    let minPrev = cost[0], minIdx = 0;
    for (let l = 1; l < L; l++) if (cost[l] < minPrev) { minPrev = cost[l]; minIdx = l; }
    const x = rawLog[i], row = i * L;
    for (let l = 0; l < L; l++) {
      const stay = cost[l], jump = minPrev + switchCost, d = x - QF_LOG[l], d2 = d * d;
      if (stay <= jump) { next[l] = stay + d2; back[row + l] = l; }
      else { next[l] = jump + d2; back[row + l] = minIdx; }
    }
    cost.set(next);
  }
  let best = 1;
  for (let l = 0; l < L; l++) if (cost[l] < cost[best]) best = l;
  const out = new Uint8Array(n);
  out[n - 1] = best;
  for (let i = n - 1; i > 0; i--) out[i - 1] = back[i * L + out[i]];
  return out;
}

const qfCache = new WeakMap();
export function twinQuantField(rgba, width, height, givenMasks = null) {
  ensureTwin();
  if (!rgba || width < 32 || height < 32) return null;
  const cached = qfCache.get(rgba);
  if (cached && cached.width === width && cached.height === height) return cached.field;
  const {pyrHeight, shapes} = planPyramid25(width, height);
  if (pyrHeight < 3 || Math.min(...shapes[2]) < 3) { qfCache.set(rgba, {width, height, field: null}); return null; }
  const masks = givenMasks?.[0] && givenMasks?.[1] ? givenMasks : edgeMasksFromRgba(rgba, width, height, pyrHeight, shapes);
  if (!masks) { qfCache.set(rgba, {width, height, field: null}); return null; }
  const [m1, m2] = masks;
  const stride = Math.ceil(width / 8), rows = Math.ceil(height / 8), n = stride * rows;
  const m1d = m1.data, m2d = m2.data, smW1 = m1.w, smH1 = m1.h, row1 = m1.rowU16, smW2 = m2.w, smH2 = m2.h, row2 = m2.rowU16;
  const q1Step = shapes[1][0] > 6 && shapes[1][1] > 6 ? 2 : 4;
  const q2Step = shapes[2][0] > 6 && shapes[2][1] > 6 ? 1 : 2;
  const lB2 = new Int32Array(n), qMax = new Int32Array(n), qMin = new Int32Array(n), qAvg = new Int32Array(n);
  let calmB2 = 0;
  for (let by = 0; by < rows; by++) {
    const r2 = Math.min(by * q2Step, smH2 - 1) * row2;
    const qy0 = Math.min(by * q1Step, smH1 - 1), qy1 = Math.min(qy0 + 1, smH1 - 1);
    const r10 = qy0 * row1, r11 = qy1 * row1, br = by * stride;
    for (let bx = 0; bx < stride; bx++) {
      const ci = br + bx;
      const b2 = bf16SoftplusQ8(m2d[r2 + Math.min(bx * q2Step, smW2 - 1)]);
      lB2[ci] = b2;
      if (b2 < 950) calmB2++;
      const qx0 = Math.min(bx * q1Step, smW1 - 1), qx1 = Math.min(qx0 + 1, smW1 - 1);
      const a = bf16SoftplusQ8(m1d[r10 + qx0]), b = bf16SoftplusQ8(m1d[r10 + qx1]);
      const c = bf16SoftplusQ8(m1d[r11 + qx0]), d = bf16SoftplusQ8(m1d[r11 + qx1]);
      qMax[ci] = a > b ? (a > c ? (a > d ? a : d) : (c > d ? c : d)) : (b > c ? (b > d ? b : d) : (c > d ? c : d));
      qMin[ci] = a < b ? (a < c ? (a < d ? a : d) : (c < d ? c : d)) : (b < c ? (b < d ? b : d) : (c < d ? c : d));
      qAvg[ci] = (a + b + c + d) >> 2;
    }
  }
  if (calmB2 * 100 < n * 9) { qfCache.set(rgba, {width, height, field: null}); return null; }

  const texRaw = new Uint8Array(n), edgeLevel = new Uint8Array(n), edgeJump = new Int32Array(n), edgeList = [];
  for (let by = 0; by < rows; by++) {
    for (let bx = 0; bx < stride; bx++) {
      const ci = by * stride + bx;
      let c0 = 32767, c1 = 32767, c2 = 32767;
      let qm0 = 32767, qm1 = 32767, qm2 = 32767;
      let m0 = 32767, m1v = 32767, m2v = 32767;
      let busyCnt = 0;
      for (let dy = -1; dy <= 1; dy++) {
        const ny = by + dy < 0 ? 0 : by + dy >= rows ? rows - 1 : by + dy, nr = ny * stride;
        for (let dx = -1; dx <= 1; dx++) {
          const nx = bx + dx < 0 ? 0 : bx + dx >= stride ? stride - 1 : bx + dx, ni = nr + nx;
          const qa = qAvg[ni];
          if (qa < c0) { c2 = c1; c1 = c0; c0 = qa; }
          else if (qa < c1) { c2 = c1; c1 = qa; }
          else if (qa < c2) c2 = qa;
          const qn = qMin[ni];
          if (qn < qm0) { qm2 = qm1; qm1 = qm0; qm0 = qn; }
          else if (qn < qm1) { qm2 = qm1; qm1 = qn; }
          else if (qn < qm2) qm2 = qn;
          const mv = lB2[ni];
          if (mv < m0) { m2v = m1v; m1v = m0; m0 = mv; }
          else if (mv < m1v) { m2v = m1v; m1v = mv; }
          else if (mv < m2v) m2v = mv;
          if (qMax[ni] > 1100) busyCnt++;
        }
      }
      const calmBg = (c0 + c1 + c2) / 3;
      const erQMin = (9 * qm0 + 6 * qm1 + 5 * qm2) * 0.05;
      const erMask = (9 * m0 + 6 * m1v + 5 * m2v) * 0.05;
      if (calmBg < 520 && c2 < 640 && busyCnt <= 6 && qMax[ci] > 1050 && qMax[ci] - calmBg > 650) {
        const sharp = qMax[ci] >= 1250 && calmBg < 420 && qMax[ci] - calmBg > 850 && busyCnt <= 5;
        edgeLevel[ci] = sharp ? 3 : 2;
        edgeJump[ci] = (qMax[ci] - calmBg) | 0;
        edgeList.push(ci);
      } else if (erQMin > 880 && erMask > 920) {
        texRaw[ci] = 1;
      }
    }
  }
  const texAligned = new Uint8Array(n);
  let texBlocks = 0;
  for (let by = 0; by < rows; by += 2) {
    for (let bx = 0; bx < stride; bx += 2) {
      let cnt = 0, cells = 0;
      for (let dy = 0; dy < 2 && by + dy < rows; dy++) {
        for (let dx = 0; dx < 2 && bx + dx < stride; dx++) {
          cells++;
          if (texRaw[(by + dy) * stride + bx + dx]) cnt++;
        }
      }
      if (cnt * 4 >= cells * 3) {
        for (let dy = 0; dy < 2 && by + dy < rows; dy++) {
          for (let dx = 0; dx < 2 && bx + dx < stride; dx++) {
            texAligned[(by + dy) * stride + bx + dx] = 1;
            texBlocks++;
          }
        }
      }
    }
  }
  const minTex = Math.min(360, Math.max(48, (n * 0.043) | 0));
  if (texBlocks < minTex) { qfCache.set(rgba, {width, height, field: null}); return null; }
  const maxEdges = Math.floor((texBlocks - 16) * 0.5);
  if (edgeList.length > maxEdges) {
    edgeList.sort((a, b) => (edgeJump[b] - edgeJump[a]) || (a - b));
    for (let k = Math.max(0, maxEdges); k < edgeList.length; k++) edgeLevel[edgeList[k]] = 0;
  }
  const rawLog = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    rawLog[i] = edgeLevel[i] ? QF_LOG[edgeLevel[i]] : texAligned[i] ? QF_LOG[0] : 0;
  }
  const idx = viterbiSmoothRungs(rawLog, 0.013);
  for (let by = 0; by + 1 < rows; by += 2) {
    for (let bx = 0; bx + 1 < stride; bx += 2) {
      const i00 = by * stride + bx, i01 = i00 + 1, i10 = i00 + stride, i11 = i10 + 1;
      const u00 = idx[i00], u01 = idx[i01], u10 = idx[i10], u11 = idx[i11];
      if (u00 <= 1 && u01 <= 1 && u10 <= 1 && u11 <= 1) {
        const v = (u00 === 0) + (u01 === 0) + (u10 === 0) + (u11 === 0) >= 3 ? 0 : 1;
        idx[i00] = idx[i01] = idx[i10] = idx[i11] = v;
      }
    }
  }
  let anyNon64 = false;
  const field = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const qv = QF_RUNGS[idx[i]];
    if (qv !== 64) anyNon64 = true;
    field[i] = qv * 0.015625;
  }
  const result = anyNon64 ? field : null;
  qfCache.set(rgba, {width, height, field: result});
  return result;
}
