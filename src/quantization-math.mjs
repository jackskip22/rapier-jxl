// SPDX-License-Identifier: MIT
import {float16Bits} from './bits.mjs';
import {fault} from './fault.mjs';

export function quantParamHalfValue(bits) {
  const sign = bits & 32768 ? -1 : 1, exponent = (bits >>> 10) & 31, mantissa = bits & 1023;
  let value = exponent ? 1024 + mantissa : mantissa, shift = exponent ? exponent - 25 : -24;
  while (shift < 0) { value /= 2; shift++; }
  while (shift > 0) { value *= 2; shift--; }
  return sign * value;
}

export function quantParamNumber(value, divisor, positive, library) {
  if (typeof value !== 'number' || !Number.isFinite(value) || positive && value <= 0)
    throw fault('JXL_INPUT', 'quantization params: finite positive');
  if (library) return value;
  if (Math.abs(value / divisor) >= 65520) throw fault('JXL_INPUT', 'quantization param: overflows float16');
  const decoded = quantParamHalfValue(float16Bits(value / divisor)) * divisor;
  if (positive && decoded <= 0) throw fault('JXL_INPUT', 'quantization param: underflows float16');
  return decoded;
}

export function quantParamInterpolate(bands, position) {
  if (bands.length === 1) return bands[0];
  const index = Math.min(bands.length - 2, Math.floor(position)), a = bands[index], b = bands[index + 1];
  return a * Math.pow(b / a, position - index);
}

export function quantParamVector(value, count, convert) {
  if ((!Array.isArray(value) && !ArrayBuffer.isView(value)) || value.length !== count)
    throw fault('JXL_INPUT', 'quantization vector length');
  return Array.from(value, convert);
}

export function quantParamTriplet(value, count, convert) {
  if (!Array.isArray(value) || value.length !== 3)
    throw fault('JXL_INPUT', 'quantization params: 3 vectors');
  return [0, 1, 2].map(i => quantParamVector(value[i], count, convert));
}

export function quantParamBands(value, library) {
  const count = value?.[0]?.length;
  if (!Number.isInteger(count) || count < 1 || count > 16)
    throw fault('JXL_INPUT', 'bands: 1-16 per channel');
  return quantParamTriplet(value, count, (v, i) => quantParamNumber(v, i ? 1 : 64, !i, library));
}

export function quantParamWeight(value) {
  if (!Number.isFinite(value) || value < 1e-8 || value >= 1e8)
    throw fault('JXL_INPUT', 'weights: 1e-8 to 1e8');
  return value;
}

export function quantParamExpandBands(parameters) {
  const bands = [quantParamWeight(parameters[0])];
  for (let i = 1; i < parameters.length; i++) {
    const delta = parameters[i];
    bands.push(quantParamWeight(bands.at(-1) * (delta > 0 ? 1 + delta : 1 / (1 - delta))));
  }
  return bands;
}

export const COEFF_LOOK_PACKET = ((typeof __RAPIER_JXL_SAMPLE__ !== 'undefined' && __RAPIER_JXL_SAMPLE__ === true) || (typeof __RAPIER_JXL_JPEG__ !== 'undefined' && __RAPIER_JXL_JPEG__ === true)) ? null : /* @__PURE__ */ Uint8Array.from(/* @__PURE__ */ atob("AUMpEAQAAAAGCBgfICInKS82ODlyc3R6e31/gIGCiJCbnJ2fo6msrbG0tba3uLm8wAAAAB4slj/Fm7VAjDs+QCIpKUKW1DlCc73bQTv1s0DwnDxBpV25P5F3HD9NBLo/TayaPzzQCz9SMEM/DZFYQdhkmUC0oG5AMVVeQERIYkLx9D5BjUGWQoEQLz5YUDxBgeYAPzzxxUJ7xC9B/f+OQ3r7HUM1j9dAWfvLQp3BHkK7xzdDp+1lRIh4pz7NaUZDIwSEQlLlnEOpwuBCTxIRPDetmj7xG4JANs2xtckIKTpUQrw6tV3/OiC/gTpu7Rk7Zif6tzloP7soj4w6UZ3IOjzmbroNsUe6M5lwuT2/BzuW0bA4SHPGumXGPzsu1Yo6nN+HO1i/NztZYYM7zQUQOodNNTviSBu67uqyucQ+2jn7lLM7L6aZOmBv3Tg393K5FcNaO5YyiDrbpws7aqkYO1uP/ro38eU63WeUOKar+bolY6c6MvR6OWY5fLkfYsi4090vOwr1NLkN3UG7kG9dO7pN9LqAhIi5ZRy3Ov3NfLsd07u6Ez8pO+5mNLk1XM65z3CjOA7t6roMxxk5/3a7umYcTbu0rcY66w/nuduf5TlmYMu5q8UvOzByArWN0Mw661bAOTLUHjkFEA05Et+dOk0EXbr9cek5rdLgvQ=="), c => c.charCodeAt(0));

const GRP5 = [[0, 1], [1, 3], [3, 5], [5, 7], [7, 10]];
const BAND_OFF = [30, 60, 90, 120, 270];
const XM_XL = [114, 116, 120, 126, 155, 156, 174, 184];
const F32 = Math.fround;
const p4 = (sum, inv) => F32(Math.sqrt(Math.sqrt(sum * inv)));

let unpackedCoeffModel = null;
function coeffModel() {
  if (unpackedCoeffModel) return unpackedCoeffModel;
  const p = COEFF_LOOK_PACKET;
  if (p[0] !== 1 || p[1] !== 0x43) throw fault('JXL_INTERNAL', 'quantization-math:coeff-packet');
  const nnz = p[2], Dm = p[3], H = p[4];
  const idxEnd = 8 + ((nnz + 3) & ~3);
  const idx = p.subarray(8, 8 + nnz);
  const f32 = new Float32Array(p.buffer, p.byteOffset + idxEnd, nnz + Dm * H + 2 * H + 1);
  const reach = new Uint8Array(193);
  for (let j = 0; j < nnz; j++) reach[idx[j]] = 1;
  for (let j = 0; j < 8; j++) reach[XM_XL[j]] = 1;
  const grp = [], cross = [], iBlk = [], iC2 = [], iC4 = [];
  for (let id = 0; id < 75; id++) {
    if (!reach[id]) continue;
    const f = (id / 15) | 0, cg = id - f * 15, c = (cg / 5) | 0, g = cg - c * 5;
    const a = c * 10 + GRP5[g][0], b = c * 10 + GRP5[g][1];
    grp.push(id, BAND_OFF[f] + a, BAND_OFF[f] + b, (f === 1 || f >= 3) ? 1 : 0, F32(1 / (b - a)));
  }
  for (let id = 75; id < 95; id++) {
    if (!reach[id]) continue;
    const t = id - 75, c = t >= 10 ? 2 : 0, rem = t >= 10 ? t - 10 : t, g = rem >> 1;
    const a = c * 10 + GRP5[g][0], b = c * 10 + GRP5[g][1];
    cross.push(id, a, b, rem & 1, F32(1 / (b - a)));
  }
  for (let i = 0; i < 54; i++) if (reach[95 + i]) iBlk.push(i);
  for (let i = 0; i < 18; i++) if (reach[149 + i]) iC2.push(i);
  for (let i = 0; i < 18; i++) if (reach[167 + i]) iC4.push(i);
  const bitsBuf = new ArrayBuffer(4);
  unpackedCoeffModel = {
    nnz, Dm, H, idx,
    wp: f32.subarray(0, nnz),
    W1: f32.subarray(nnz, nnz + Dm * H),
    b1: f32.subarray(nnz + Dm * H, nnz + Dm * H + H),
    W2: f32.subarray(nnz + Dm * H + H, nnz + Dm * H + 2 * H),
    b2: f32[nnz + Dm * H + 2 * H],
    grp, cross,
    iBlk: Uint8Array.from(iBlk),
    iC2: Uint8Array.from(iC2),
    iC4: Uint8Array.from(iC4),
    xl: new Float32Array(193),
    xm: new Float32Array(16),
    fv: new Float32Array(bitsBuf),
    iv: new Int32Array(bitsBuf),
  };
  return unpackedCoeffModel;
}

function f32Log2Pos(m, x) {
  m.fv[0] = F32(x);
  const u = m.iv[0], e = ((u >>> 23) & 255) - 127;
  m.iv[0] = (u & 0x7fffff) | 0x3f800000;
  const man = m.fv[0], t = F32(F32(man - 1) / F32(man + 1)), t2 = F32(t * t);
  return F32(F32(e) + F32(F32(F32(2.88539004) * t) * F32(1 + F32(t2 * F32(F32(0.33333334) + F32(t2 * F32(F32(0.2) + F32(t2 * F32(0.1445)))))))));
}

function f32Log1pPos(m, x) {
  const v = F32(1 + x);
  return v > 1 ? F32(f32Log2Pos(m, v) * F32(0.6931472)) : F32(0);
}

export const evalCoeffLookFromAcc = ((typeof __RAPIER_JXL_SAMPLE__ !== 'undefined' && __RAPIER_JXL_SAMPLE__ === true) || (typeof __RAPIER_JXL_JPEG__ !== 'undefined' && __RAPIER_JXL_JPEG__ === true)) ? null : function evalCoeffLookFromAcc(acc64, width, height, flat, is90, epf, powFn) {
  const m = coeffModel();
  const nBlocks = acc64[390], n2x2 = acc64[391], n4x4 = acc64[392];
  if (!(nBlocks > 0 && n2x2 > 0 && n4x4 > 0)) return 100;
  const invB = 1 / nBlocks, inv2 = 1 / n2x2, inv4 = 1 / n4x4;
  const {xl, xm, grp, cross, iBlk, iC2, iC4} = m;

  for (let j = 0; j < grp.length; j += 5) {
    const start = grp[j + 1], end = grp[j + 2], isP4 = grp[j + 3];
    let s = F32(0);
    for (let k = start; k < end; k++) s = F32(s + (isP4 ? p4(acc64[k], invB) : F32(acc64[k] * invB)));
    xl[grp[j]] = F32(s * grp[j + 4]);
  }
  for (let j = 0; j < cross.length; j += 5) {
    const a = cross[j + 1], b = cross[j + 2], isP4 = cross[j + 3];
    let s = F32(0);
    for (let k = a; k < b; k++) {
      const d = isP4 ? F32(p4(acc64[180 + k], invB) - p4(acc64[240 + k], invB)) : F32(F32(acc64[150 + k] * invB) - F32(acc64[210 + k] * invB));
      if (d > 0) s = F32(s + d);
    }
    xl[cross[j]] = F32(s * cross[j + 4]);
  }
  for (let j = 0; j < iBlk.length; j++) { const i = iBlk[j]; xl[95 + i] = (i & 1) ? p4(acc64[300 + i], invB) : F32(acc64[300 + i] * invB); }
  for (let j = 0; j < iC2.length; j++) { const i = iC2[j]; xl[149 + i] = (i & 1) ? p4(acc64[354 + i], inv2) : F32(acc64[354 + i] * inv2); }
  for (let j = 0; j < iC4.length; j++) { const i = iC4[j]; xl[167 + i] = (i & 1) ? p4(acc64[372 + i], inv4) : F32(acc64[372 + i] * inv4); }

  let yMid = F32(0), yHf = F32(0), xAc = F32(0), bAc = F32(0);
  for (let k = 11; k < 16; k++) yMid = F32(yMid + F32(acc64[k] * invB));
  let yAc = yMid;
  for (let k = 16; k < 20; k++) { const v = F32(acc64[k] * invB); yAc = F32(yAc + v); yHf = F32(yHf + v); }
  for (let k = 1; k < 10; k++) xAc = F32(xAc + F32(acc64[k] * invB));
  for (let k = 21; k < 30; k++) bAc = F32(bAc + F32(acc64[k] * invB));
  const denY = F32(F32(2040) + F32(Math.sqrt(yAc)));
  const hfY = F32(F32(Math.sqrt(yHf)) / denY);
  const midY = F32(F32(Math.sqrt(yMid)) / denY);
  const chS = F32(F32(F32(F32(Math.sqrt(xAc)) * F32(14)) + F32(Math.sqrt(bAc))) / denY);
  const fFlat = flat ? F32(1) : F32(0), f90 = is90 ? F32(1) : F32(0), fNot90 = F32(1 - f90);
  const fEpf = F32(epf);

  xl[185] = F32(1);
  xl[186] = fNot90;
  xl[187] = fFlat;
  xl[188] = hfY;
  xl[189] = F32(hfY * fNot90);
  xl[190] = F32(hfY * fFlat);
  xl[191] = F32(fEpf * F32(0.01));
  xl[192] = F32(F32(fEpf * hfY) * F32(0.01));

  let u = F32(0);
  for (let j = 0; j < m.nnz; j++) u = F32(u + F32(xl[m.idx[j]] * m.wp[j]));
  if (u < 0) u = F32(0);
  const s0 = F32(u * F32(0.95623826));
  const s02 = F32(s0 * s0);
  const s = F32(F32(F32(2.3267656) * s0) - F32(F32(0.020884521) * s02) + F32(F32(6.2484966e-5) * F32(s02 * s0)));
  const baseScore = s <= F32(1e-20) ? F32(100) : F32(F32(100) - F32(F32(10) * F32(powFn(s))));

  let urHi = F32(0);
  for (let k = 15; k < 20; k++) urHi = F32(urHi + p4(acc64[270 + k], invB));
  urHi = F32(urHi * F32(0.2));
  const logArea = F32(F32(0.5) * f32Log2Pos(m, F32((width * height) / 589824)));
  xm[0] = F32(xl[114] * F32(20)); xm[1] = F32(xl[116] * F32(50));
  xm[2] = F32(xl[120] * F32(20)); xm[3] = F32(xl[126] * F32(20));
  xm[4] = F32(xl[155] * F32(100)); xm[5] = F32(xl[156] * F32(40));
  xm[6] = F32(xl[174] * F32(40));  xm[7] = F32(xl[184] * F32(100));
  xm[8] = F32(urHi * F32(10));
  xm[9] = hfY; xm[10] = midY; xm[11] = chS;
  xm[12] = F32(f32Log1pPos(m, fEpf) * F32(0.25));
  xm[13] = f90; xm[14] = fFlat; xm[15] = logArea;

  let ds = m.b2;
  for (let h = 0; h < m.H; h++) {
    let pre = m.b1[h];
    for (let d = 0; d < m.Dm; d++) pre = F32(pre + F32(xm[d] * m.W1[d * m.H + h]));
    if (pre > 0) ds = F32(ds + F32(pre * m.W2[h]));
  }
  return F32(baseScore + ds);
}
