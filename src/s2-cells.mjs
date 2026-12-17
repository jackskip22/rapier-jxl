// SPDX-License-Identifier: MIT
import {onCallEnd, onTransientDrop} from './call-scope.mjs';
import {OPSIN} from './color-transform.mjs';
import {fault} from './fault.mjs';
import {s2ActiveWeights, finalCurve, meterThreeOn} from './ssimulacra2-weights.mjs';
import {srgbLevels} from './srgb-levels.mjs';
import {cbrtTables, IS_BIAS, BLACK} from './int-cbrt.mjs';
import {kernelHooks} from './kernel-hooks.mjs';

const R_HALF = Float64Array.from({length: 32}, (_, k) => k ? 2 ** (k - 1) : 0.5), R_INV = Float64Array.from({length: 32}, (_, k) => 2 ** -k);
const R = (s, k) => Math.floor((s + R_HALF[k]) * R_INV[k]);

const SCALES = 6, N = 4, TWO32 = 4294967296;
let lin;
export const s2cLin = () => lin ??= Int32Array.from(srgbLevels(), v => Math.round(v * 32768));
export const S2C_MIX = /* @__PURE__ */ Int32Array.from({length: 9}, (_, j) => j % 3 < 2 ? Math.round(OPSIN[j] * 16384)
  : 16384 - Math.round(OPSIN[j - 2] * 16384) - Math.round(OPSIN[j - 1] * 16384));
export const S2C_TAPS = Int32Array.of(617, 2360, 7165, 13954, 17344, 13954, 7165, 2360, 617);
let PREP_TABLES = null;
const prepTables = () => {
  if (PREP_TABLES) return PREP_TABLES;
  if (!kernelHooks.s2cPrep) kernelHooks.ensure?.();
  const {lo, hi} = cbrtTables(), linTbl = s2cLin();
  return PREP_TABLES = {bias: IS_BIAS, black: BLACK, mix: S2C_MIX, lin: linTbl,
    cones: Array.from({length: 9}, (_, j) => Int32Array.from(linTbl, v => S2C_MIX[j] * v)), lo, hi};
};
function prepCall(op, a0, a1, a2, a3, a4) {
  const tables = prepTables(), res = kernelHooks.s2cPrep?.(op, tables, a0, a1, a2, a3, a4);
  if (!res) throw fault('JXL_WASM', 'WebAssembly SIMD required');
  return res;
}
const linPlanes = (planes, n) => prepCall('lin3', planes, n);
const rgbaPlanes = (rgba, n) => prepCall('rgba3', rgba, n);
const rgbaChannel = (rgba, n, c, out) => prepCall('rgba1', rgba, n, c, out);

export function s2cScales(width, height) {
  const scales = [];
  for (let s = 0, w = width, h = height; s < SCALES; s++) {
    if (w < 8 || h < 8) break;
    if (s) { w = (w + 1) >> 1; h = (h + 1) >> 1; }
    scales.push({w, h});
  }
  return scales;
}

const down = (pic, pw, ph, w, h) => prepCall('down', pic, pw, ph, w, h);

function kernelSums(P1, P2, w, h, sh, stride, acc1, acc4, span = null) {
  if (!kernelHooks.s2cChannel?.(P1, P2, w, h, sh, stride, acc1, acc4, span, S2C_TAPS))
    throw fault('JXL_WASM', 'WebAssembly SIMD required');
}

export function s2CellStream(reference, width, height, yOnly = false, cacheRef = true, direct = false, meter = meterThreeOn(), reuseDirect = false) {
  const scales = s2cScales(width, height), stride = Math.ceil(width / 8), rows = Math.ceil(height / 8);
  const raw = cacheRef ? reference.rgba : null, prev = raw && ArrayBuffer.isView(raw) ? (reference.s2c?.raw === raw ? reference.s2c : S2C_REFS.get(raw)) : null;
  const cachedRef = raw && ArrayBuffer.isView(raw) ? (prev?.raw === raw && prev.width === width && prev.height === height ? prev
    : {raw, rgba: raw, width, height, p0: [null, null, null], below: []}) : null;
  if (cachedRef) { S2C_REFS.set(raw, cachedRef); reference.s2c = cachedRef; cachedRef.p0 ??= [null, null, null]; }
  const ref = {rgba: reference.rgba, y: 0}, held = scales.map(() => ({next: 0, have: 0, a: null, b: null}));
  meter = !!meter;
  const terms = termsForScales(scales, yOnly, meter), termsId = termsKey(terms);
  let directOut = null, sP1 = null, sP2 = null, sAcc = null;
  if (direct) {
    if (reuseDirect && directPool && directPool.width === width && directPool.height === height && directPool.yOnly === yOnly && directPool.termsId === termsId) {
      directOut = directPool.out;
      for (const sc of directOut) for (const term of sc.sums) term.sum.fill(0);
    } else {
      directOut = scales.map(({w, h}, s) => ({w, h, sums: terms[s].map(term => ({...term, sum: new Uint32Array((term.p === 1 ? 1 : 2) * (s <= 3 ? stride * rows : w * h))}))}));
      if (reuseDirect) directPool = {width, height, yOnly, termsId, out: directOut};
    }
  }
  let prevBand = null, streamRaw = false, seamCandScratch = null;
  const ensureSeamCand = n => {
    if (!seamCandScratch || seamCandScratch.length < n) seamCandScratch = new Uint8Array(n);
    return seamCandScratch.length === n ? seamCandScratch : seamCandScratch.subarray(0, n);
  };
  const addDirect = (s, cell, sums) => sums.forEach((add, i) => {
    const {p, sum} = directOut[s].sums[i];
    if (p === 1) { for (let j = 0; j < add.length; j++) sum[cell + j] += add[j]; return; }
    for (let j = 0; j < add.length; j += 2) {
      const at = 2 * cell + j;
      let lo = sum[at] + add[j], hi = sum[at + 1] + add[j + 1];
      if (lo >= TWO32) { lo -= TWO32; hi += 1; }
      sum[at] = lo; sum[at + 1] = hi;
    }
  });
  const xybRows = (pic, w, from, to, c, out) => {
    const count = (to - from) * w, off = (from - pic.y) * w;
    if (pic.rgba) return rgbaChannel(pic.rgba.subarray(off * 4, (off + count) * 4), count, c, out);
    const planes = linPlanes([pic.lin[0].subarray(off, off + count), pic.lin[1].subarray(off, off + count), pic.lin[2].subarray(off, off + count)], count);
    out.set(planes[c]);
    return out;
  };
  const halve = (pic, pw, ph, w, y, n) => {
    const sy0 = 2 * y - pic.y, shRows = Math.min(ph - 2 * y, 2 * n);
    const sub = pic.rgba
      ? {rgba: pic.rgba.subarray(sy0 * pw * 4, (sy0 + shRows) * pw * 4)}
      : {lin: pic.lin.map(p => p.subarray(sy0 * pw, (sy0 + shRows) * pw))};
    return {y, rows: n, lin: down(sub, pw, shRows, w, n).lin};
  };
  const join = (old, add, w, keep) => {
    if (!old) return add;
    const drop = Math.max(0, keep - old.y), left = old.rows - drop, per = old.rgba ? w * 4 : w;
    const cat = (x, y) => { const out = new x.constructor((left + add.rows) * per); out.set(x.subarray(drop * per)); out.set(y, left * per); return out; };
    return old.rgba ? {y: old.y + drop, rows: left + add.rows, rgba: cat(old.rgba, add.rgba)}
      : {y: old.y + drop, rows: left + add.rows, lin: old.lin.map((x, c) => cat(x, add.lin[c]))};
  };
  const cellRow = (s, y) => s <= 3 ? (y >> (3 - s)) * stride : y * scales[s].w;
  const feed = (s, part) => {
    const {w, h} = scales[s], at = held[s], sh = s <= 3 ? 3 - s : -1, limit = at.have >= h ? h : Math.max(at.next, at.have - N);
    if (limit > at.next) {
      const from = Math.max(0, at.next - N), to = Math.min(h, limit + N), c0 = cellRow(s, at.next), c1 = cellRow(s, limit - 1) + (s <= 3 ? stride : w);
      if (cachedRef && s && !cachedRef.below[s]) {
        const p = scales[s - 1], src = s === 1 ? cachedRef : cachedRef.below[s - 1];
        const made = down(src, p.w, p.h, w, h);
        made.xyb = linPlanes(made.lin, w * h);
        if (s > 1 && cachedRef.below[s - 1]) cachedRef.below[s - 1].lin = null;
        cachedRef.below[s] = made;
      }
      const a = s ? at.a : ref, nPix = (to - from) * w, sums = [];
      let P1 = null, P2;
      if (directOut) {
        if (!cachedRef) { if (!sP1 || sP1.length < nPix) sP1 = new Int16Array(nPix); P1 = sP1.subarray(0, nPix); }
        if (!sP2 || sP2.length < nPix) sP2 = new Int16Array(nPix);
        P2 = sP2.subarray(0, nPix);
      } else {
        P1 = cachedRef ? null : new Int16Array(nPix);
        P2 = new Int16Array(nPix);
      }
      let accIdx = 0;
      for (let c = 0; c < 3; c++) {
        const active = terms[s].filter(term => term.c === c);
        if (!active.length) continue;
        const acc1 = [null, null, null], acc4 = [null, null, null];
        for (const term of active) {
          const len = term.p === 1 ? c1 - c0 : 2 * (c1 - c0);
          let buf;
          if (directOut) {
            sAcc ??= [];
            let slot = sAcc[accIdx];
            if (!slot || slot.length < len) slot = sAcc[accIdx] = new Uint32Array(len);
            buf = slot.subarray(0, len);
            buf.fill(0);
            accIdx++;
          } else buf = new Uint32Array(len);
          sums.push((term.p === 1 ? acc1 : acc4)[term.t] = buf);
        }
        let refSlice;
        if (cachedRef) {
          const fullPlane = s ? cachedRef.below[s].xyb[c] : (cachedRef.p0[c] ??= rgbaChannel(cachedRef.rgba, w * h, c, new Int16Array(w * h)));
          refSlice = fullPlane.subarray(from * w, to * w);
        } else refSlice = xybRows(a, w, from, to, c, P1);
        kernelSums(refSlice, xybRows(at.b, w, from, to, c, P2), w, h, sh, stride, acc1, acc4, {y0: at.next, y1: limit, from, cellRow0: c0});
      }
      if (directOut) addDirect(s, c0, sums); else part.push({s, cell: c0, sums});
      at.next = limit;
    }
    if (s + 1 < scales.length) {
      const below = held[s + 1], {w: nw, h: nh} = scales[s + 1], end = at.have >= h ? nh : at.have >> 1;
      if (end > below.have) {
        const y = below.have, n = end - y;
        if (!cachedRef) below.a = join(below.a, halve(s ? at.a : ref, w, h, nw, y, n), nw, Math.max(0, below.next - N));
        below.b = join(below.b, halve(at.b, w, h, nw, y, n), nw, Math.max(0, below.next - N));
        below.have = end;
        feed(s + 1, part);
      }
    }
    const keep = Math.max(0, Math.min(at.next - N, 2 * (held[s + 1]?.have ?? h)));
    if (s && !cachedRef) at.a = join(at.a, {y: at.a.y + at.a.rows, rows: 0, lin: [0, 1, 2].map(() => new Uint16Array(0))}, w, keep);
    at.b = join(at.b, at.b.rgba ? {y: at.b.y + at.b.rows, rows: 0, rgba: new Uint8Array(0)} : {y: at.b.y + at.b.rows, rows: 0, lin: [0, 1, 2].map(() => new Uint16Array(0))}, w, keep);
  };
  return {
    meter, termsId,
    push(y, n, rgba) {
      const top = held[0];
      if (y !== top.have) throw fault('JXL_INTERNAL', 's2-cells:order');
      top.b = join(top.b, {y, rows: n, rgba}, width, Math.max(0, top.next - N));
      top.have += n;
      const part = [];
      feed(0, part);
      return part;
    },
    pushBand(part) {
      if (!directOut) throw fault('JXL_INTERNAL', 's2-cells:direct');
      if (part.terms !== termsId || part.meter !== meter || part.yOnly !== !!yOnly) throw fault('JXL_INTERNAL', 's2-cells:terms');
      const buf = part.buffer;
      if (scales.length < 4 || streamRaw) {
        streamRaw = true;
        this.push(part.y0, part.y1 - part.y0, part.cand);
        if (held[0].b?.rgba?.buffer === buf) held[0].b.rgba = held[0].b.rgba.slice();
        detachPartBuffer(buf);
        return;
      }
      if (part.y0 === 0 && part.short) {
        streamRaw = true;
        this.push(part.y0, part.y1 - part.y0, part.cand);
        if (held[0].b?.rgba?.buffer === buf) held[0].b.rgba = held[0].b.rgba.slice();
        detachPartBuffer(buf);
        return;
      }
      let cur = part;
      if (part.short) {
        const ph0 = part.y1 - part.y0, bRef0 = ref.rgba.subarray(part.y0 * width * 4, part.y1 * width * 4), bCand0 = part.cand;
        let rPic = {rgba: bRef0}, cPic = {rgba: bCand0}, pw = width, ph = ph0;
        const edges = [null];
        for (let s = 1; s <= 3; s++) {
          const nw = scales[s].w, nh = (ph + 1) >> 1;
          rPic = down(rPic, pw, ph, nw, nh);
          cPic = down(cPic, pw, ph, nw, nh);
          const sy0 = part.y0 >> s, sy1 = sy0 + nh;
          if (s <= 2) {
            const rXyb = linPlanes(rPic.lin, nw * nh), cXyb = linPlanes(cPic.lin, nw * nh);
            edges[s] = {sy0, sy1, inY0: scales[s].h, inY1: scales[s].h, tRows: nh, bRows: 0, nw, topR: rXyb, botR: null, topC: cXyb, botC: null};
          } else {
            edges[3] = {sy0, sy1, nh, nw, rLin: rPic.lin, cLin: cPic.lin};
          }
          pw = nw; ph = nh;
        }
        cur = {short: false, y0: part.y0, y1: part.y1, s0y0: height, s0y1: height, spans: [], edges, topCand: bCand0, botCand: null};
      }
      for (const {s, cell, sums} of cur.spans) {
        if (!directOut[s] || sums.length !== directOut[s].sums.length) throw fault('JXL_INTERNAL', 's2-cells:schema');
        addDirect(s, cell, sums);
      }
      const runDirectSpan = (s, refSlice, candSlice, from, sy0, sy1) => {
        if (sy1 <= sy0) return;
        const {w, h} = scales[s], sh = 3 - s;
        const c0 = (sy0 >> sh) * stride, c1 = ((sy1 - 1) >> sh) * stride + stride;
        const sums = [];
        for (let c = 0; c < 3; c++) {
          const active = terms[s].filter(term => term.c === c);
          if (!active.length) continue;
          const acc1 = [null, null, null], acc4 = [null, null, null];
          for (const term of active) sums.push((term.p === 1 ? acc1 : acc4)[term.t] = new Uint32Array(term.p === 1 ? c1 - c0 : 2 * (c1 - c0)));
          kernelSums(refSlice[c], candSlice[c], w, h, sh, stride, acc1, acc4, {y0: sy0, y1: sy1, from, cellRow0: c0});
        }
        addDirect(s, c0, sums);
      };
      if (prevBand) {
        const seamY0 = prevBand.s0y1, seamY1 = cur.s0y0;
        if (seamY1 > seamY0) {
          const f0 = Math.max(0, seamY0 - N), t0 = Math.min(height, seamY1 + N), cnt = (t0 - f0) * width;
          const splitY = prevBand.y1, nA = splitY - f0, nB = t0 - splitY;
          const seamCand = ensureSeamCand(cnt * 4);
          seamCand.set(prevBand.botCand.subarray(prevBand.botCandLen - nA * width * 4, prevBand.botCandLen), 0);
          seamCand.set(cur.topCand.subarray(0, nB * width * 4), nA * width * 4);
          const seamRef = ref.rgba.subarray(f0 * width * 4, t0 * width * 4);
          const rP = [0, 1, 2].map(c => yOnly && c !== 1 ? null : rgbaChannel(seamRef, cnt, c, takeCellScratch(c, cnt)));
          const cP = [0, 1, 2].map(c => yOnly && c !== 1 ? null : rgbaChannel(seamCand, cnt, c, takeCellScratch(3 + c, cnt)));
          runDirectSpan(0, rP, cP, f0, seamY0, seamY1);
        }
        for (let s = 1; s <= 2; s++) {
          const eA = prevBand.edges[s], eB = cur.edges[s], sy0 = eA.inY1, sy1 = eB.inY0, nw = scales[s].w;
          if (sy1 > sy0) {
            const fs = Math.max(0, sy0 - N), ts = Math.min(scales[s].h, sy1 + N), rowsS = ts - fs;
            const splitS = eA.sy1, nA = splitS - fs, nB = ts - splitS;
            const rP = [0, 1, 2].map(c => {
              const p = new Int16Array(rowsS * nw);
              p.set(eA.botR[c].subarray(eA.botLen - nA * nw, eA.botLen), 0);
              p.set(eB.topR[c].subarray(0, nB * nw), nA * nw);
              return p;
            });
            const cP = [0, 1, 2].map(c => {
              const p = new Int16Array(rowsS * nw);
              p.set(eA.botC[c].subarray(eA.botLen - nA * nw, eA.botLen), 0);
              p.set(eB.topC[c].subarray(0, nB * nw), nA * nw);
              return p;
            });
            runDirectSpan(s, rP, cP, fs, sy0, sy1);
          }
        }
      }
      const e3 = cur.edges[3], at3 = held[3];
      if (e3.sy0 !== at3.have) throw fault('JXL_INTERNAL', 's2-cells:order');
      at3.a = join(at3.a, {y: e3.sy0, rows: e3.nh, lin: e3.rLin}, e3.nw, Math.max(0, at3.next - N));
      at3.b = join(at3.b, {y: e3.sy0, rows: e3.nh, lin: e3.cLin}, e3.nw, Math.max(0, at3.next - N));
      at3.have += e3.nh;
      feed(3, null);
      if (cur.y1 < height && cur.botCand) {
        prevBand = savePrevSeam(prevBand, cur);
      } else {
        prevBand = null;
        seamCandScratch = null;
      }
      detachPartBuffer(buf);
    },
    save() { return held.map(({next, have, a, b}) => ({next, have, a, b: b && {y: b.y, rows: b.rows, ...(b.rgba ? {rgba: b.rgba} : {lin: b.lin})}})); },
    restore(saved) { saved.forEach((place, s) => Object.assign(held[s], place)); },
    finish(parts) {
      prevBand = seamCandScratch = sP1 = sP2 = sAcc = null;
      if (directOut) {
        for (const h of held) h.a = h.b = null;
        return {scales: directOut.map(({w, h, sums}) => ({w, h, sums: [0, 1, 2].flatMap(c => sums.filter(term => term.c === c))})), stride, rows};
      }
      const out = scales.map(({w, h}, s) => ({w, h, sums: terms[s].map(term => ({...term, sum: new Uint32Array((term.p === 1 ? 1 : 2) * (s <= 3 ? stride * rows : w * h))}))}));
      for (const part of parts) for (const {s, cell, sums} of part) sums.forEach((add, i) => {
        const {p, sum} = out[s].sums[i];
        if (p === 1) { for (let j = 0; j < add.length; j++) sum[cell + j] += add[j]; return; }
        for (let j = 0; j < add.length; j += 2) {
          const at = 2 * cell + j;
          let lo = sum[at] + add[j], hi = sum[at + 1] + add[j + 1];
          if (lo >= TWO32) { lo -= TWO32; hi += 1; }
          sum[at] = lo; sum[at + 1] = hi;
        }
      });
      return {scales: out.map(({w, h, sums}) => ({w, h, sums: [0, 1, 2].flatMap(c => sums.filter(term => term.c === c))})), stride, rows};
    },
  };
}

const S2C_REFS = new WeakMap();
let directPool = null;
onCallEnd(() => { directPool = null; }, () => { directPool = null; });
export function dropS2CellRef(reference) {
  directPool = null;
  if (!reference) return;
  const raw = reference.rgba ?? reference.lin?.[0];
  if (raw && ArrayBuffer.isView(raw)) S2C_REFS.delete(raw);
  reference.s2c = null;
}
export const dropCellReference = dropS2CellRef;
export function s2CellSums(reference, candidate, width, height, yOnly = false) {
  const scales = s2cScales(width, height), stride = Math.ceil(width / 8), rows = Math.ceil(height / 8), out = [];
  const raw = reference.rgba ?? reference.lin?.[0], held = reference.s2c?.raw === raw ? reference.s2c : S2C_REFS.get(raw);
  const kept = held?.raw === raw && held.width === width && held.height === height ? held
    : {raw, ...(reference.rgba ? {rgba: raw} : {lin: reference.lin}), width, height, p0: [null, null, null], below: []};
  if (ArrayBuffer.isView(raw)) S2C_REFS.set(raw, kept);
  reference.s2c = kept;
  kept.p0 ??= [null, null, null];
  let a = kept, b = {rgba: candidate.rgba};
  for (const [s, {w, h}] of scales.entries()) {
    if (s) {
      const p = scales[s - 1];
      if (!kept.below[s]) { const made = down(a, p.w, p.h, w, h); made.xyb = linPlanes(made.lin, w * h); if (kept.below[s - 1]) kept.below[s - 1].lin = null; kept.below[s] = made; }
      a = kept.below[s]; b = down(b, p.w, p.h, w, h);
    }
    const n = s <= 3 ? stride * rows : w * h, sh = s <= 3 ? 3 - s : -1, sums = [];
    const keepP0 = w * h <= 524288 || !kept.rgba;
    if (!s && !yOnly && keepP0) {
      if (!kept.p0[0] || !kept.p0[1] || !kept.p0[2]) { const [rx, ry, rb] = kept.rgba ? rgbaPlanes(kept.rgba, w * h) : linPlanes(kept.lin, w * h); kept.p0[0] ??= rx; kept.p0[1] ??= ry; kept.p0[2] ??= rb; }
      b.xyb = rgbaPlanes(b.rgba, w * h);
    } else if (s) {
      a.xyb ??= linPlanes(a.lin, w * h);
      b.xyb ??= linPlanes(b.lin, w * h);
    }
    let P1 = null, P2 = null;
    const wTable = s2ActiveWeights();
    for (let c = yOnly && !s ? 1 : 0; c < (yOnly && !s ? 2 : 3); c++) {
      const acc1 = [null, null, null], acc4 = [null, null, null], active = [];
      for (let t = 0; t < 3; t++) for (const p of [1, 4]) {
        const k = c * 36 + s * 6 + t + (p === 4 ? 3 : 0);
        if (!wTable[k]) continue;
        const sum = new Uint32Array(p === 1 ? n : 2 * n);
        (p === 1 ? acc1 : acc4)[t] = sum; active.push({k, c, t, p, sum});
      }
      if (!active.length) continue;
      const refP = s ? a.xyb[c] : keepP0 ? (kept.p0[c] ??= kept.rgba ? rgbaChannel(kept.rgba, w * h, c, new Int16Array(w * h)) : linPlanes(kept.lin, w * h)[c])
        : rgbaChannel(kept.rgba, w * h, c, P1 ??= new Int16Array(w * h));
      const candP = b.xyb ? b.xyb[c] : rgbaChannel(b.rgba, w * h, c, P2 ??= new Int16Array(w * h));
      kernelSums(refP, candP, w, h, sh, stride, acc1, acc4);
      sums.push(...active);
    }
    if (!s) b.xyb = null;
    out.push({w, h, sums});
  }
  return {scales: out, stride, rows};
}

export function s2CellMap({scales, stride, rows}, width, height, at = null) {
  const wTable = s2ActiveWeights(), cells = new Float64Array(stride * rows), norms = [];
  let total = 0;
  for (const [s, {w, h, sums}] of scales.entries()) {
    const n = w * h, per = s <= 3 ? -1 : s - 3;
    for (const {k, p, sum} of sums) {
      const weight = wTable[k], m = p === 1 ? sum.length : sum.length / 2;
      let t = 0;
      if (p === 1) for (let i = 0; i < m; i++) t += sum[i];
      else for (let i = 0; i < m; i++) t += sum[2 * i + 1] * TWO32 + sum[2 * i];
      const norm = p === 1 ? t / n / 65536 : Math.sqrt(Math.sqrt(t / n)) / 4096, ref = at ? at.norms[norms.length] : norm;
      norms.push(norm);
      total += weight * norm;
      const coef = p === 1 ? weight / n / 65536 : ref > 0 ? weight / (4 * n * ref * ref * ref) / 281474976710656 : 0;
      if (per < 0) {
        if (p === 1) for (let i = 0; i < m; i++) cells[i] += coef * sum[i];
        else for (let i = 0; i < m; i++) cells[i] += coef * (sum[2 * i + 1] * TWO32 + sum[2 * i]);
      } else {
        const f = coef / 4 ** per;
        for (let cy = 0; cy < rows; cy++) for (let cx = 0; cx < stride; cx++) {
          const i = (cy >> per) * w + (cx >> per);
          cells[cy * stride + cx] += f * (p === 1 ? sum[i] : sum[2 * i + 1] * TWO32 + sum[2 * i]);
        }
      }
    }
  }
  return {cells, score: finalCurve(total), norms};
}

let detachChannel = null;
function detachPartBuffer(buf) {
  if (!(buf instanceof ArrayBuffer) || buf.byteLength === 0) return;
  if (typeof buf.transfer === 'function') { buf.transfer(0); return; }
  if (typeof MessageChannel === 'function') {
    if (!detachChannel) {
      detachChannel = new MessageChannel();
      detachChannel.port2.onmessage = () => {};
      detachChannel.port1.unref?.();
      detachChannel.port2.unref?.();
    }
    detachChannel.port1.postMessage(null, [buf]);
  }
}

function savePrevSeam(reuse, cur) {
  const botLen0 = cur.botCand.length;
  const state = reuse ?? {
    y1: 0, s0y1: 0, botCandLen: 0, botCand: new Uint8Array(botLen0),
    edges: [null, {sy1: 0, inY1: 0, botLen: 0, botR: [null, null, null], botC: [null, null, null]}, {sy1: 0, inY1: 0, botLen: 0, botR: [null, null, null], botC: [null, null, null]}],
  };
  if (state.botCand.length < botLen0) state.botCand = new Uint8Array(botLen0);
  state.botCand.set(cur.botCand, 0);
  state.botCandLen = botLen0;
  state.y1 = cur.y1;
  state.s0y1 = cur.s0y1;
  for (let s = 1; s <= 2; s++) {
    const src = cur.edges[s], dst = state.edges[s], len = src.botR[0].length;
    dst.sy1 = src.sy1; dst.inY1 = src.inY1; dst.botLen = len;
    for (let c = 0; c < 3; c++) {
      if (!dst.botR[c] || dst.botR[c].length < len) dst.botR[c] = new Int16Array(len);
      if (!dst.botC[c] || dst.botC[c].length < len) dst.botC[c] = new Int16Array(len);
      dst.botR[c].set(src.botR[c], 0);
      dst.botC[c].set(src.botC[c], 0);
    }
  }
  return state;
}

function termsForScales(scales, yOnly, meter = meterThreeOn()) {
  const weights = s2ActiveWeights(meter);
  return scales.map((_, s) => {
    const list = [];
    for (let c = yOnly && !s ? 1 : 0; c < (yOnly && !s ? 2 : 3); c++) for (let t = 0; t < 3; t++) for (const p of [1, 4]) {
      const k = c * 36 + s * 6 + t + (p === 4 ? 3 : 0);
      if (weights[k]) list.push({k, c, t, p});
    }
    return list;
  });
}

const termsKey = terms => terms.map(list => list.map(t => t.k).join('.')).join('|');


let cellBandScratch = null;
onCallEnd(() => { cellBandScratch = null; }, () => { cellBandScratch = null; });
onTransientDrop(() => { cellBandScratch = null; });
function takeCellScratch(slot, n) {
  cellBandScratch ??= [];
  let arr = cellBandScratch[slot];
  if (!arr || arr.length < n) arr = cellBandScratch[slot] = new Int16Array(n);
  return arr.length === n ? arr : arr.subarray(0, n);
}

export function s2CellBandRef(refRows, width, height, y0, y1, yOnly = false, meter = meterThreeOn()) {
  const scales = s2cScales(width, height), stride = Math.ceil(width / 8), ph0 = y1 - y0;
  meter = !!meter;
  const terms = termsForScales(scales, yOnly, meter), termsId = termsKey(terms), made = {meter, terms: termsId};
  const isFirst = y0 === 0, isLast = y1 === height;
  if (scales.length < 4 || ph0 < 64 || (y0 & 7) !== 0 || (!isLast && (y1 & 7) !== 0)) {
    return {short: true, width, height, y0, y1, ph0, yOnly: !!yOnly, made};
  }
  const bRef0 = refRows.subarray(0, ph0 * width * 4);
  const s0y0 = isFirst ? 0 : y0 + 8, s0y1 = isLast ? height : Math.floor((y1 - 4) / 8) * 8;
  let s0From = 0, s0To = 0, rP = null;
  if (s0y1 > s0y0) {
    s0From = isFirst ? 0 : s0y0 - 4; s0To = isLast ? height : s0y1 + 4;
    const cnt = (s0To - s0From) * width;
    rP = [0, 1, 2].map(c => yOnly && c !== 1 ? null : rgbaChannel(bRef0.subarray((s0From - y0) * width * 4, (s0To - y0) * width * 4), cnt, c, takeCellScratch(6 + c, cnt)));
  }
  const top0Rows = isFirst ? 0 : Math.min(ph0, 16), bot0Rows = isLast ? 0 : Math.min(ph0, 16);
  let rPic = {rgba: bRef0}, pw = width, ph = ph0;
  const edgeMeta = [], rScales = [null];
  for (let s = 1; s <= 3; s++) {
    const nw = scales[s].w, nh = (ph + 1) >> 1;
    rPic = down(rPic, pw, ph, nw, nh);
    const sy0 = y0 >> s, sy1 = sy0 + nh, cellH = 1 << (3 - s);
    if (s <= 2) {
      const inY0 = isFirst ? 0 : Math.ceil((sy0 + 4) / cellH) * cellH;
      const inY1 = isLast ? scales[s].h : Math.floor((sy1 - 4) / cellH) * cellH;
      const rXyb = linPlanes(rPic.lin, nw * nh);
      const tRows = isFirst ? 0 : Math.min(nh, 8), bRows = isLast ? 0 : Math.min(nh, 8);
      edgeMeta[s] = {sy0, sy1, inY0, inY1, tRows, bRows, nw};
      rScales[s] = {
        xyb: rXyb,
        topR: tRows ? rXyb.map(p => p.subarray(0, tRows * nw)) : null,
        botR: bRows ? rXyb.map(p => p.subarray((nh - bRows) * nw, nh * nw)) : null,
      };
    } else {
      edgeMeta[3] = {sy0, sy1, nh, nw};
      rScales[3] = {rLin: rPic.lin};
    }
    pw = nw; ph = nh;
  }
  return {short: false, scales, stride, width, height, y0, y1, ph0, isFirst, isLast, yOnly: !!yOnly, made, terms, s0y0, s0y1, s0From, s0To, top0Rows, bot0Rows, rP, rScales, edgeMeta};
}

export function s2CellBandWithRef(ref, candRows) {
  const {width, height, y0, y1, ph0, yOnly, made} = ref;
  if (ref.short) {
    const raw = new Uint8Array(ph0 * width * 4);
    raw.set(candRows.subarray(0, ph0 * width * 4));
    return {short: true, y0, y1, yOnly, ...made, buffer: raw.buffer, cand: raw};
  }
  const {scales, stride, isFirst, isLast, terms, s0y0, s0y1, s0From, s0To, top0Rows, bot0Rows, rP, rScales, edgeMeta} = ref;
  const spans = [];
  const runSpan = (s, refSlice, candSlice, from, sy0, sy1) => {
    if (sy1 <= sy0) return;
    const {w, h} = scales[s], sh = 3 - s;
    const c0 = (sy0 >> sh) * stride, c1 = ((sy1 - 1) >> sh) * stride + stride;
    const sums = [];
    for (let c = 0; c < 3; c++) {
      const active = terms[s].filter(term => term.c === c);
      if (!active.length) continue;
      const acc1 = [null, null, null], acc4 = [null, null, null];
      for (const term of active) sums.push((term.p === 1 ? acc1 : acc4)[term.t] = new Uint32Array(term.p === 1 ? c1 - c0 : 2 * (c1 - c0)));
      kernelSums(refSlice[c], candSlice[c], w, h, sh, stride, acc1, acc4, {y0: sy0, y1: sy1, from, cellRow0: c0});
    }
    spans.push({s, cell: c0, sums});
  };
  const bCand0 = candRows.subarray(0, ph0 * width * 4);
  if (s0y1 > s0y0) {
    const cnt = (s0To - s0From) * width;
    const cP = [0, 1, 2].map(c => yOnly && c !== 1 ? null : rgbaChannel(bCand0.subarray((s0From - y0) * width * 4, (s0To - y0) * width * 4), cnt, c, takeCellScratch(3 + c, cnt)));
    runSpan(0, rP, cP, s0From, s0y0, s0y1);
  }
  let cPic = {rgba: bCand0}, pw = width, ph = ph0;
  const edgeViews = [];
  for (let s = 1; s <= 3; s++) {
    const nw = scales[s].w, nh = (ph + 1) >> 1;
    cPic = down(cPic, pw, ph, nw, nh);
    if (s <= 2) {
      const {sy0, inY0, inY1, tRows, bRows} = edgeMeta[s], rS = rScales[s];
      const cXyb = linPlanes(cPic.lin, nw * nh);
      if (inY1 > inY0) {
        const fs = isFirst ? 0 : inY0 - 4, ts = isLast ? scales[s].h : inY1 + 4;
        runSpan(s, rS.xyb.map(p => p.subarray((fs - sy0) * nw, (ts - sy0) * nw)), cXyb.map(p => p.subarray((fs - sy0) * nw, (ts - sy0) * nw)), fs, inY0, inY1);
      }
      edgeViews[s] = {
        topR: rS.topR,
        botR: rS.botR,
        topC: tRows ? cXyb.map(p => p.subarray(0, tRows * nw)) : null,
        botC: bRows ? cXyb.map(p => p.subarray((nh - bRows) * nw, nh * nw)) : null,
      };
    } else {
      edgeViews[3] = {rLin: rScales[3].rLin, cLin: cPic.lin};
    }
    pw = nw; ph = nh;
  }
  let bytes = 0;
  const align = (n, a) => Math.ceil(n / a) * a;
  for (const sp of spans) for (const arr of sp.sums) bytes = align(bytes, 4) + arr.byteLength;
  for (let s = 1; s <= 2; s++) {
    const {tRows, bRows, nw} = edgeMeta[s];
    if (tRows) bytes = align(bytes, 2) + 6 * tRows * nw * 2;
    if (bRows) bytes = align(bytes, 2) + 6 * bRows * nw * 2;
  }
  bytes = align(bytes, 2) + 6 * edgeMeta[3].nh * edgeMeta[3].nw * 2;
  bytes += (top0Rows + bot0Rows) * width * 4;
  const buffer = new ArrayBuffer(bytes);
  let at = 0;
  const put = (Type, src) => {
    at = align(at, Type.BYTES_PER_ELEMENT);
    const dst = new Type(buffer, at, src.length);
    dst.set(src);
    at += dst.byteLength;
    return dst;
  };
  const packedSpans = spans.map(({s, cell, sums}) => ({s, cell, sums: sums.map(a => put(Uint32Array, a))}));
  const packedEdges = [null];
  for (let s = 1; s <= 2; s++) {
    const v = edgeViews[s], m = edgeMeta[s];
    packedEdges[s] = {
      ...m,
      topR: v.topR ? v.topR.map(p => put(Int16Array, p)) : null,
      botR: v.botR ? v.botR.map(p => put(Int16Array, p)) : null,
      topC: v.topC ? v.topC.map(p => put(Int16Array, p)) : null,
      botC: v.botC ? v.botC.map(p => put(Int16Array, p)) : null,
    };
  }
  packedEdges[3] = {
    ...edgeMeta[3],
    rLin: edgeViews[3].rLin.map(p => put(Uint16Array, p)),
    cLin: edgeViews[3].cLin.map(p => put(Uint16Array, p)),
  };
  const topCand = top0Rows ? put(Uint8Array, bCand0.subarray(0, top0Rows * width * 4)) : null;
  const botCand = bot0Rows ? put(Uint8Array, bCand0.subarray((ph0 - bot0Rows) * width * 4, ph0 * width * 4)) : null;
  return {short: false, y0, y1, s0y0, s0y1, yOnly, ...made, buffer, spans: packedSpans, edges: packedEdges, topCand, botCand};
}

export function s2CellBand(refRows, candRows, width, height, y0, y1, yOnly = false, meter = meterThreeOn()) {
  return s2CellBandWithRef(s2CellBandRef(refRows, width, height, y0, y1, yOnly, meter), candRows);
}
