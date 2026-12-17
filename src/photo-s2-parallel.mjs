// SPDX-License-Identifier: MIT
import {sharing} from './offload.mjs';
import {s2Dims, scoresFromSums} from './photo-s2-stream.mjs';
import {meterThreeOn, toolWeightsOn} from './ssimulacra2.mjs';

let nextId = 0;
const ctl = (u, n) => ({offload: 'run', task: {kind: 'm', ...(u ? {u} : {}), ...(n !== undefined ? {n} : {})}});

export function* openParallelS2(reference, width, height, outputs, libjxl, rc, minScore, maxLease, bounded = false) {
  if (width < 16 || height < 16 || !sharing('score-band') || !reference?.rgba) return null;
  let leased = yield ctl(null, maxLease);
  if (!leased || leased.length < 2) { if (leased?.length) yield ctl(leased); return null; }
  const dims = s2Dims(width, height), nS = dims.length, w = leased.length, o2 = outputs > 1;
  const m3 = !libjxl && meterThreeOn();
  const useBound = !!(bounded && !libjxl && !m3 && nS >= 6);
  const defs = useBound
    ? (o2 ? (w >= 3 ? [2, 10, 16] : [18, 16]) : [2, 0])
    : (o2 ? (w >= 6 ? [2, 10, 17, 20, 0, 8] : w >= 5 ? [2, 10, 21, 0, 8] : w >= 3 ? [7, 15, 16] : [23, 16])
      : w >= 4 ? [2, 1, 4, 0] : w >= 3 ? [2, 5, 0] : [7, 0]);
  const parts = defs.map((v, i) => [v > 15 ? [0, 1] : [v >> 3], (v & 7) || 7, v & 7 ? 0 : 1, leased[i]]);
  const tr = reference.transform, maxR = Math.min(height, 128), nImg = 1 + outputs, px = width * maxR, srcB = px * 4, per = nImg * srcB;
  const rcKey = rc ? [width, height, outputs, +libjxl, +useBound, +m3, ...parts.map(p => p[3].member.id)].join() : '';
  const warmRest = !!(rc && rc._k === rcKey), warm = warmRest && width * height <= 2097152, rcId = rc ? (rc._i ??= ++nextId) : 0;
  const buf = rc?._b?.byteLength >= 2 * per ? rc._b : new SharedArrayBuffer(2 * per);
  if (rc) rc._b = buf;
  const send = (h, d) => h.send({ticket: ++nextId, task: {kind: 'm', d}}, []);
  let si = 0, open = 0, prev = null, state = 0, up = null, sums = null;
  function* wait() {
    if (!prev) return 1;
    const p = prev; prev = null;
    const r = yield {await: Promise.all(p).catch(() => null)};
    return !r || r.some(v => !v?.r) ? (state = -1, 0) : r;
  }
  function* end(u) {
    yield* wait();
    if (open) { open = 0; yield {await: Promise.all(parts.map(p => send(p[3], [0, 0, 0, 0, 0, 1]))).catch(() => null)}; }
    if (u && leased) { yield ctl(leased); leased = null; }
  }
  return {
    leased: w,
    workers: parts.length,
    *push(y, rows, pictures) {
      if (state) return state > 0;
      const w4 = width * 4;
      for (let off = 0; off < rows && !state; ) {
        const subR = Math.min(maxR, rows - off), subY = y + off, last = subY + subR === height, n0 = subR * width, at = si * per;
        const srcs = [];
        for (let k = warm ? 1 : 0; k < nImg; k++) {
          const src = k ? (pictures[k - 1]?.rgba ?? pictures[k - 1]) : reference.rgba, base = k ? off : subY;
          (srcs[k] = new Uint8Array(buf, at + k * srcB, n0 * 4)).set(src.subarray(base * w4, (base + subR) * w4));
        }
        if (!(yield* wait())) return false;
        const inp = k => {
          const t = k ? pictures[k - 1]?.transform : tr;
          return t ? {rgba: srcs[k], transform: t} : {rgba: srcs[k]};
        };
        const want = last || (off + subR === rows && minScore !== undefined && (warmRest || !rc) && subY + subR >= 68), first = !open;
        open = 1;
        prev = parts.map(([os, m, a, h]) => send(h, [
          subY, subR, (a ? warmRest : warm) ? null : inp(0), os.map(o => inp(1 + o)), want, last,
          first && [width, height, os.length, libjxl, [m, a, a ? nS - 1 : 0], useBound && !a, m3], first && rcId,
        ]));
        si ^= 1; off += subR;
        if (want) {
          const br = yield* wait();
          if (!br) return false;
          const merged = pictures.map(() => dims.map(() => new Float64Array(18)));
          parts.forEach(([os, m, a], i) => os.forEach((o, oi) => br[i].r[oi].forEach((src, j) => {
            if (src) for (let c = 0; c < 3; c++) if ((useBound && !a) || (m & (1 << c))) merged[o][a + j].set(src.subarray(c * 6, c * 6 + 6), c * 6);
          })));
          if (last) {
            open = 0; sums = merged;
            up = useBound ? scoresFromSums(dims, merged, true) : scoresFromSums(dims, merged, false, toolWeightsOn(libjxl));
            if (rc) rc._k = rcKey;
          } else {
            const uppers = scoresFromSums(dims, merged, useBound).map(v => useBound ? v[1] : v + 1e-11);
            if (Math.min(...uppers) < minScore) { state = 1; up = uppers; yield* end(); }
          }
        }
      }
      return state >= 0;
    },
    *finish() { return state < 0 ? null : state > 0 ? up.map(u => u - 1e-11) : useBound ? up.map(v => v[0] + 1e-11) : up; },
    finishBounds() {
      if (state < 0) return null;
      if (state > 0) return up.map(u => [u - 1e-11, u]);
      if (useBound) return up;
      return up.map(u => [u, u]);
    },
    get sums() { return sums; },
    get done() { return state > 0; },
    *release() { yield* end(1); },
  };
}
