// SPDX-License-Identifier: MIT
import {lowFrequencies} from './vardct-strategies.mjs';
import {inRange} from './int-ops.mjs';
import {IS_BIAS, cbrtTables, BLACK} from './int-cbrt.mjs';
export {IS_BIAS, cbrtTables, BLACK};

export const R = (s, k) => Math.floor((s + 2 ** (k - 1)) / 2 ** k);
export const ISR = /* @__PURE__ */ Object.freeze({planeX: 2 ** 16, planeYB: 2 ** 18, planes: 2 ** 20, gaborish: 2 ** 36, split: 2 ** 31, coef: 2 ** 21, dctSum: 2 ** 41,
  u32: 2 ** 32, i32: 2 ** 31, num: 2 ** 29, level: 2 ** 21, dsum: 2 ** 53, rate: 2 ** 26, cost: 2 ** 48, hf: 2 ** 13, mw: 641, low: 2 ** 22});

const Q20 = 1 << 20;
const LINEAR = /* @__PURE__ */ Float64Array.from({length: 256}, (_, i) => {
  const v = i / 255;
  if (i <= 10) return v / 12.92;
  const base = (v + 0.055) / 1.055, square = base * base;
  let fifth = Math.sqrt(Math.sqrt(square));
  for (let n = 0; n < 12; n++) fifth = (4 * fifth + square / (fifth * fifth * fifth * fifth)) / 5;
  return square * fifth;
});
const MIX = [0.3, 0.622, 0.078, 0.23, 0.692, 0.078, 0.24342268924547819, 0.20476744424496821, 0.5518098665095536];
export const IS_CONE = /* @__PURE__ */ Int32Array.from({length: 9 * 256}, (_, j) => Math.round(MIX[j >> 8] * LINEAR[j & 255] * Q20));

export function isTables(input, opts = {}) {
  const {rate = [4, 3, 2, 0.6], detailWeight = 1.25, lambda = 1, inhom = 0.08} = opts;
  const T = {recip: new Map(), dw1: new Map(), dw0: new Map(), lowM: new Map()}, u32 = (v, what) => inRange(v, 0, 2 ** 32 - 1, what);
  for (const [id, t] of input.transforms) {
    const recip = [], dw1 = [], dw0 = [], size = t.w * t.h;
    for (let c = 0; c < 3; c++) {
      recip[c] = Uint32Array.from(t.steps[c], step => inRange(Math.round(2 ** 37 / (84 * step)), 1, 2 ** 32 - 1, 'recip'));
      const w = Float64Array.from(t.steps[c], (step, k) => input.norm[c] * (step / 2048) ** 2 * 4096 * (t.pixel ? t.pixel[k] : 1));
      dw1[c] = Uint32Array.from(w, v => u32(Math.round(v), 'dw1')); dw0[c] = Uint32Array.from(w, v => u32(Math.round(v * detailWeight), 'dw0'));
    }
    T.recip.set(id, recip); T.dw1.set(id, dw1); T.dw0.set(id, dw0);
    const area = t.bw * t.bh, long = Math.max(t.bw, t.bh), M = new Int32Array(area * area);
    for (let j = 0; j < area; j++) {
      const e = new Float64Array(size); e[Math.floor(j / long) * long * 8 + j % long] = 1;
      const dc = lowFrequencies(e, t.bw, t.bh);
      for (let i = 0; i < area; i++) M[i * area + j] = inRange(Math.round(dc[i] * 16384), -32768, 32767, 'lowM');
    }
    T.lowM.set(id, M);
  }
  T.recip0 = Uint32Array.from(input.dcSteps, s => inRange(Math.round(2 ** 31 / (s * 256)), 1, 2 ** 32 - 1, 'recip0'));
  T.dead = Int32Array.from(input.dead ?? [0.5, 0.5, 0.5, 0.5, 0.5, 0.5], v => inRange(Math.round(v * 1024), 0, 1024, 'dead'));
  T.one = Int32Array.from(input.one, v => Math.round(v * 1024));
  T.recon = Int32Array.from({length: 4096}, (_, q) => q < 2 ? 0 : Math.round(1024 * (q - 0.145 / q)));
  T.rate = Uint32Array.from({length: 4096}, (_, q) => q ? Math.round(256 * (rate[1] + rate[2] * Math.log2(q))) : 0);
  T.rc0 = Math.round(256 * rate[0]); T.rc2 = Math.round(256 * rate[2]); T.rc3 = Math.round(256 * rate[3]);
  if (opts.zeroRate) T.rc3Area = Int32Array.from({length: 17}, (_, a) => opts.zeroRate[a] !== undefined ? Math.round(256 * opts.zeroRate[a]) : T.rc3);
  T.lambda = Math.round(256 * lambda); T.lambdaQ16 = Math.round(65536 * lambda); T.inhom = Math.round(inhom * lambda * 4096); T.inhomQ16 = Math.round(inhom * lambda * 65536);
  return T;
}
