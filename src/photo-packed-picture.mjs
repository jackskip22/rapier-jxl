// SPDX-License-Identifier: MIT
import {TRANSFORMS, naturalOrder} from './vardct-strategies.mjs';
import {onCallEnd, dropTransientPools} from './call-scope.mjs';
import {COEFFICIENT_ORDER_BUCKETS} from './coefficient-orders.mjs';
import {seedLearnedOrderCounts} from './varblock-write.mjs';
import {offloading, offloadWorkers, callerIsSlow, noteCallerPace} from './offload.mjs';
import {journaling} from './step-journal.mjs';
import {scoreBandCapacity} from './photo-band-storage.mjs';
import {U8, I32, out, kernelCall} from './kernel-call.mjs';
import {turn} from './turn.mjs';

let scratch = /* @__PURE__ */ new U8(65536), compactGrid = /* @__PURE__ */ new I32(0), compactList = /* @__PURE__ */ new I32(1024);
const putVarint = bytes => (at, v) => {
  while (v >= 0x80) { bytes[at++] = v & 0x7f | 0x80; v >>>= 7; }
  bytes[at++] = v;
  return at;
};
const vbPack = (lv, sz, n, elems) => kernelCall(k => k.vbPack, [lv, sz, n, out(U8, elems * 10), out(I32, n)], true);
function packGroup(blocks, rowOffset = 0) {
  const n = blocks.length;
  let total = 0;
  for (const {size} of blocks) total += 3 * size;
  const [, body, ends] = n ? vbPack([I32, total, to => {
    let o = 0;
    for (const b of blocks) {
      const s = b.size;
      if (b.levels) to.set(b.levels, o);
      else for (let c = 0; c < 3; c++) to.set(b.coeffs[c], o + c * s);
      o += 3 * s;
    }
  }], [I32, n, to => { for (let i = 0; i < n; i++) to[i] = blocks[i].size; }], n, total) : [];
  const need = 8 + n * 18 + total * 10;
  if (scratch.length < need) scratch = new U8(need);
  const bytes = scratch, put = putVarint(bytes);
  let at = put(put(0, n), total), prev = 0;
  for (let i = 0; i < n; i++) {
    const b = blocks[i], end = ends[i];
    at = put(put(put(at, b.id), b.bx), b.by + rowOffset);
    bytes.set(body.subarray(prev, end), at); at += end - prev; prev = end;
  }
  return bytes.slice(0, at);
}

function packCompactRow(band, gy, rowOffset = 0) {
  const comps = band.components, stride = comps[0].stride, rows = comps[0].rows, groupsX = Math.ceil(stride / 32), sd = band.strategyData;
  const {meta, levels, by0, packed = null} = sd.compact, y0 = gy * 32, y1 = Math.min(rows, y0 + 32), span = y1 - y0;
  if (compactGrid.length < span * stride) compactGrid = new I32(span * stride);
  compactGrid.fill(-1, 0, span * stride);
  for (let p = 0; p < meta.length; p += 6) {
    const by = by0 + meta[p + 2];
    if (by >= y0 && by < y1) compactGrid[(by - y0) * stride + meta[p + 1]] = p;
  }
  const groups = new Array(groupsX);
  for (let gx = 0; gx < groupsX; gx++) {
    const x0 = gx * 32, x1 = Math.min(stride, x0 + 32);
    let count = 0, total = 0;
    for (let r = 0; r < span; r++) {
      const rOff = r * stride;
      for (let bx = x0; bx < x1; bx++) {
        const p = compactGrid[rOff + bx];
        if (p < 0) continue;
        if (count >= compactList.length) { const next = new I32(compactList.length * 2); next.set(compactList); compactList = next; }
        compactList[count++] = p;
        total += 3 * meta[p + 3] * meta[p + 4] * 64;
      }
    }
    const need = 8 + count * 18 + total * 10;
    if (scratch.length < need) scratch = new U8(need);
    const bytes = scratch, put = putVarint(bytes);
    let at = put(put(0, count), total);
    for (let i = 0; i < count; i++) {
      const p = compactList[i], size = meta[p + 3] * meta[p + 4] * 64, lOff = meta[p + 5], from = packed ? packed.start[p / 6] : -1;
      at = put(put(put(at, meta[p]), meta[p + 1]), rowOffset + by0 + meta[p + 2]);
      if (from >= 0) { const len = packed.len[p / 6]; bytes.set(packed.bytes.subarray(from, from + len), at); at += len; }
      else { const [len, body] = vbPack(levels.subarray(lOff, lOff + 3 * size), I32.of(size), 1, 3 * size); bytes.set(body.subarray(0, len), at); at += len; }
    }
    groups[gx] = bytes.slice(0, at);
  }
  const dcRow0 = comps[0].dcRow0 ?? 0, dcFrom = (y0 - dcRow0) * stride, dcTo = (y1 - dcRow0) * stride;
  const {strategyData: _s, components: _c, ...fields} = band;
  return {groups, dc: comps.map(c => c.dc.slice(dcFrom, dcTo)), tables: sd.tables, wide: !!band.wideCoefficients, fields, components: comps.map(({dc: _d, dcRow0: _r, ...c}) => c)};
}

const NATURAL_ORDERS = /* @__PURE__ */ (() => {
  const arr = new Array(TRANSFORMS.length);
  for (let i = 0; i < TRANSFORMS.length; i++) {
    Object.defineProperty(arr, i, {
      configurable: true, enumerable: true,
      get() {
        const t = TRANSFORMS[i], v = naturalOrder(t.width >> 3, t.height >> 3);
        Object.defineProperty(arr, i, {value: v, writable: false, enumerable: true, configurable: true});
        return v;
      }
    });
  }
  return arr;
})();
const makeBlock = () => ({id: -1, bx: 0, by: 0, bw: 0, bh: 0, area: 0, size: 0, order: null, _buf: null, _from: -1, _levels: null, _coeffs: null,
  get levels() { return this._levels ??= this._buf.subarray(this._from, this._from + 3 * this.size); },
  get coeffs() {
    return this._coeffs ??= [this._buf.subarray(this._from, this._from + this.size),
      this._buf.subarray(this._from + this.size, this._from + 2 * this.size),
      this._buf.subarray(this._from + 2 * this.size, this._from + 3 * this.size)];
  }});
const AP = Array.prototype;
function makeGroupArray(count) {
  const arr = new Array(count);
  Object.defineProperties(arr, {
    _fill: {value: null, writable: true},
    [Symbol.iterator]: {value() { this._fill?.(); return AP[Symbol.iterator].call(this); }},
    map: {value(fn, arg) { this._fill?.(); return AP.map.call(this, fn, arg); }},
    flat: {value(d) { this._fill?.(); return AP.flat.call(this, d); }},
    forEach: {value(fn, arg) { this._fill?.(); return AP.forEach.call(this, fn, arg); }},
    filter: {value(fn, arg) { this._fill?.(); return AP.filter.call(this, fn, arg); }},
    some: {value(fn, arg) { this._fill?.(); return AP.some.call(this, fn, arg); }},
    every: {value(fn, arg) { this._fill?.(); return AP.every.call(this, fn, arg); }},
  });
  return arr;
}
let unpackDims = null;
function unpackGroup(bytes, slot = null) {
  let at = 0;
  const get = () => {
    const b0 = bytes[at++];
    if (b0 < 0x80) return b0;
    const b1 = bytes[at++];
    if (b1 < 0x80) return (b0 & 0x7f) | (b1 << 7);
    let v = (b0 & 0x7f) | ((b1 & 0x7f) << 7), shift = 14, b;
    do { b = bytes[at++]; v += (b & 0x7f) * 2 ** shift; shift += 7; } while (b & 0x80);
    return v;
  };
  const count = get(), total = get();
  let levels, blocks;
  if (slot) {
    if (slot.levels.length < total) slot.levels = new Int32Array(Math.max(total, 3 * 65536));
    else if (!count && total) slot.levels.fill(0, 0, total);
    levels = slot.levels;
    blocks = slot.arrays.get(count);
    if (!blocks) slot.arrays.set(count, blocks = makeGroupArray(count));
  } else {
    levels = new Int32Array(total);
    blocks = new Array(count);
  }
  const pool = slot?.pool;
  let meta = slot?.meta;
  if (!meta || meta.length < count * 7) { meta = new Int32Array(Math.max(count * 7, 7 * 1024)); if (slot) slot.meta = meta; }
  if (count) {
    unpackDims ??= Uint8Array.from({length: TRANSFORMS.length * 2}, (_, i) => {
      const t = TRANSFORMS[i >> 1];
      return i & 1 ? t.height >> 3 : t.width >> 3;
    });
    kernelCall(k => k.vbUnpack, [bytes.subarray(at), count, unpackDims, out(I32, meta, 0, count * 7), out(I32, levels, 0, total), total]);
  }
  if (pool) {
    blocks._fill = count ? () => {
      blocks._fill = null;
      for (let i = 0, from = 0; i < count; i++) {
        const m = i * 7, id = meta[m], bx = meta[m + 1], by = meta[m + 2], bw = meta[m + 3], bh = meta[m + 4], area = meta[m + 5], size = meta[m + 6];
        let b = pool[i];
        if (!b) b = pool[i] = makeBlock();
        if (b._buf !== levels || b._from !== from || b.size !== size) {
          b._buf = levels; b._from = from; b._levels = null; b._coeffs = null;
        }
        b.id = id; b.bx = bx; b.by = by; b.bw = bw; b.bh = bh; b.area = area; b.size = size; b.order = NATURAL_ORDERS[id];
        blocks[i] = b;
        from += 3 * size;
      }
    } : null;
  } else {
    for (let i = 0, from = 0; i < count; i++) {
      const m = i * 7, id = meta[m], bx = meta[m + 1], by = meta[m + 2], bw = meta[m + 3], bh = meta[m + 4], area = meta[m + 5], size = meta[m + 6];
      blocks[i] = {id, bx, by, bw, bh, area, size, order: NATURAL_ORDERS[id], levels: levels.subarray(from, from + 3 * size),
        coeffs: [levels.subarray(from, from + size), levels.subarray(from + size, from + 2 * size), levels.subarray(from + 2 * size, from + 3 * size)]};
      from += 3 * size;
    }
  }
  blocks._meta = meta.subarray(0, count * 7); blocks._slab = levels.subarray(0, total); blocks._orders = NATURAL_ORDERS;
  return blocks;
}

export function packRow(band, gy, rowOffset = 0) {
  const sd = band.strategyData;
  if (sd.compact) return packCompactRow(band, gy, rowOffset);
  const comps = band.components, stride = comps[0].stride, rows = comps[0].rows, groupsX = Math.ceil(stride / 32);
  const dcRow0 = comps[0].dcRow0 ?? 0, from = (gy * 32 - dcRow0) * stride, to = (Math.min(rows, gy * 32 + 32) - dcRow0) * stride, groups = [];
  for (let gx = 0; gx < groupsX; gx++) groups.push(packGroup(sd.groups[gy * groupsX + gx], rowOffset));
  const {strategyData: _s, components: _c, ...fields} = band;
  return {groups, dc: comps.map(c => c.dc.slice(from, to)), tables: sd.tables, wide: !!band.wideCoefficients, fields, components: comps.map(({dc: _d, dcRow0: _r, ...c}) => c)};
}
export function packRows(band, by0, by1, packed) {
  const rows = band.components[0].rows;
  for (let gy = Math.ceil(by0 / 32); gy * 32 < Math.min(rows, by1); gy++)
    if (!packed[gy] && Math.min(rows, gy * 32 + 32) <= by1) packed[gy] = packRow(band, gy);
}

const BUCKET = /* @__PURE__ */ TRANSFORMS.map(t => COEFFICIENT_ORDER_BUCKETS.find(b => b.strategies.includes(t.name)));
const RANKS = /* @__PURE__ */ TRANSFORMS.map(t => { const order = naturalOrder(t.width >> 3, t.height >> 3), out = new Int32Array(order.length); for (let k = 0; k < order.length; k++) out[order[k]] = k; return out; });
const PACKED_OF = new WeakMap();
export function* packedPictureSteps(image, bandRecipe) {
  const lazyKey = image?.lazyStrategy;
  if (lazyKey && PACKED_OF.has(lazyKey)) return PACKED_OF.get(lazyKey);
  const comps = image.components, rows = comps[0].rows, groupsY = Math.ceil(rows / 32);
  const srcRgba = image.recipe?.base?.sourceRgba, shared = typeof SharedArrayBuffer === 'function' && image.recipe?.base?.planes?.[0]?.buffer instanceof SharedArrayBuffer;
  if (!journaling() && offloading('score-band') && offloadWorkers() >= 1 && groupsY >= 2 && image.recipe && !image.recipe.base?.alpha && !image.recipe.gaborish?.transform && (srcRgba || shared)) {
    const held = image.lazyStrategy.packed ?? (image.lazyStrategy.packed = []);
    const missing = [];
    for (let gy = 0; gy < groupsY; gy++) if (!held[gy]) missing.push(gy);
    if (missing.length >= 2) {
      const {width, height} = image, {sourceBytes, inputBytes} = scoreBandCapacity(width, height, false);
      const W = offloadWorkers(), ahead = Math.min(missing.length, W + 1), free = Array.from({length: ahead}, () => new ArrayBuffer(inputBytes));
      const look = {};
      const makeTask = idx => {
        const gy = missing[idx], y0 = gy * 256, y1 = Math.min(height, y0 + 256), input = free.pop();
        let at = shared ? 0 : sourceBytes;
        const alloc = (Type, len) => {
          const sz = Type.BYTES_PER_ELEMENT;
          at = Math.ceil(at / sz) * sz;
          const out = new Type(input, at, len); at += len * sz;
          return out;
        };
        const built = bandRecipe(image.recipe, y0, y1, alloc, 0);
        const top = Math.max(0, y0 - 96), end = Math.min(height, y0 + 384);
        const needRows = !built.sharedPlanes;
        const rowsBuf = new Uint8Array(input, 0, needRows ? (end - top) * width * 4 : 0);
        if (needRows) rowsBuf.set(srcRgba.subarray(top * width * 4, end * width * 4));
        return {kind: 'pack-band', look, input, inputBytes, rows: rowsBuf, recipe: built, top, width, height, gy};
      };
      const {planeRows: _r, devicePlanes: _d, planes: _p, dctPack: _dp, ...baseFields} = image;
      const baseComps = comps.map(({dc: _dc, dcRow0: _dr, ...c}) => ({...c, rows}));
      const inFlight = [];
      let nextIdx = 0, callerAllowed = !callerIsSlow(), callerSum = 0, callerN = 0, helperSum = 0, helperN = 0;
      const refill = () => {
        const added = [];
        while (inFlight.length < ahead && nextIdx < missing.length) {
          const task = makeTask(nextIdx++);
          inFlight.push(task);
          added.push(task);
        }
        return added;
      };
      const finishOne = (idx, reply) => {
        const task = inFlight.splice(idx, 1)[0];
        if (reply?.packed?.groups && reply.input instanceof ArrayBuffer && reply.input.byteLength === inputBytes) {
          free.push(reply.input);
          held[task.gy] = {...reply.packed, fields: {...baseFields, ...(reply.packed.perceptual && {perceptual: true})}, components: baseComps};
          if (reply.workMs > 0) { helperSum += reply.workMs; helperN++; }
        } else {
          free.push(task.input.byteLength === inputBytes ? task.input : new ArrayBuffer(inputBytes));
        }
        const more = refill();
        return more.length ? more : null;
      };
      function* drainReady() {
        while (inFlight.length > 0) {
          const hit = yield {offload: 'race', tasks: inFlight, poll: true};
          if (!hit) break;
          const more = finishOne(hit.idx, hit.result);
          if (more) yield {offload: 'prefetch', tasks: more};
        }
      }
      function* waitOne() {
        const hit = yield {offload: 'race', tasks: inFlight};
        let idx = 0, result;
        if (hit && typeof hit.idx === 'number') { idx = hit.idx; result = hit.result; }
        else result = yield {offload: 'run', task: inFlight[0]};
        const more = finishOne(idx, result);
        if (more) yield {offload: 'prefetch', tasks: more};
      }
      try {
        const init = refill();
        if (init.length) yield {offload: 'prefetch', tasks: init};
        while (inFlight.length > 0 || nextIdx < missing.length) {
          yield* drainReady();
          if (callerAllowed && nextIdx < missing.length && inFlight.length >= W) {
            yield {await: turn()};
            yield* drainReady();
            if (callerAllowed && nextIdx < missing.length && inFlight.length >= W) {
              const gy = missing[nextIdx++], t0 = performance.now();
              const band = image.lazyStrategy.rows(gy * 32, gy * 32 + 32, true);
              held[gy] = held[gy] ?? packRow(band, gy);
              callerSum += performance.now() - t0; callerN++;
              if (helperN >= W && noteCallerPace(callerSum / callerN, helperSum / helperN)) callerAllowed = false;
            }
            yield {await: turn()};
            yield* drainReady();
          } else if (inFlight.length > 0) {
            yield* waitOne();
            if (callerAllowed && callerN >= 1 && helperN >= W && noteCallerPace(callerSum / callerN, helperSum / helperN)) callerAllowed = false;
          } else {
            const more = refill();
            if (more.length) yield {offload: 'prefetch', tasks: more};
            else break;
          }
        }
      } finally { free.length = 0; inFlight.length = 0; if (callerN > 0) dropTransientPools(); }
    }
  }
  return packedPicture(image);
}
let sharedUnpackSlots = null, sharedUnpackOwner = null;
const resetPackedScratch = () => {
  sharedUnpackSlots = sharedUnpackOwner = null;
  if (scratch.length > 65536) scratch = new U8(65536);
  if (compactGrid.length) compactGrid = new I32(0);
};
onCallEnd(resetPackedScratch, resetPackedScratch);

function makeRecordView(recWords, totalBlocks) {
  const decodeAt = idx => {
    const w0 = recWords[idx * 3], id = w0 & 255, bx = recWords[idx * 3 + 1], by = recWords[idx * 3 + 2];
    const t = TRANSFORMS[id], bw = t.width >> 3, bh = t.height >> 3, area = bw * bh;
    return {id, bx, by, bw, bh, area, size: area * 64, lumaAC: (w0 & 256) !== 0};
  };
  const methods = {
    length: totalBlocks,
    *[Symbol.iterator]() { for (let i = 0; i < totalBlocks; i++) yield decodeAt(i); },
    filter(fn) { const out = []; for (let i = 0; i < totalBlocks; i++) { const b = decodeAt(i); if (fn(b, i)) out.push(b); } return out; },
    map(fn) { const out = new Array(totalBlocks); for (let i = 0; i < totalBlocks; i++) out[i] = fn(decodeAt(i), i); return out; },
    every(fn) { for (let i = 0; i < totalBlocks; i++) if (!fn(decodeAt(i), i)) return false; return true; },
    some(fn) { for (let i = 0; i < totalBlocks; i++) if (fn(decodeAt(i), i)) return true; return false; },
    forEach(fn) { for (let i = 0; i < totalBlocks; i++) fn(decodeAt(i), i); },
  };
  return new Proxy(methods, {
    get(target, prop) {
      if (prop in target) return target[prop];
      if (typeof prop === 'string') {
        const n = Number(prop);
        if (Number.isInteger(n) && n >= 0 && n < totalBlocks) return decodeAt(n);
      }
      return undefined;
    },
  });
}

export function packedPicture(image) {
  const lazyKey = image?.lazyStrategy;
  if (lazyKey && PACKED_OF.has(lazyKey)) return PACKED_OF.get(lazyKey);
  const comps = image.components, stride = comps[0].stride, rows = comps[0].rows, groupsY = Math.ceil(rows / 32);
  const dc = comps.map(() => new Int32Array(stride * rows)), at = new Int32Array(stride * rows).fill(-1), held = image.lazyStrategy.packed;
  const packed = [], tables = new Array(17).fill(null), counts = new Array(COEFFICIENT_ORDER_BUCKETS.length);
  let recWords = new Uint32Array(Math.min(stride * rows, 65536) * 3), recCount = 0;
  const groupStart = [];
  let top = null, wide = false;
  for (let gy = 0; gy < groupsY; gy++) {
    let row = held?.[gy];
    if (!row) { const band = image.lazyStrategy.rows(gy * 32, gy * 32 + 32, true); row = held?.[gy] ?? packRow(band, gy); }
    top ??= row;
    wide ||= row.wide;
    for (let c = 0; c < dc.length; c++) dc[c].set(row.dc[c], gy * 32 * stride);
    row.tables.forEach((table, family) => { if (table && !tables[family]) tables[family] = table; });
    for (const bytes of row.groups) {
      groupStart.push(recCount);
      packed.push(bytes);
      let k = 0;
      const get = () => { let b = bytes[k++]; if (b < 0x80) return b; let v = b & 0x7f, shift = 7; do { b = bytes[k++]; v += (b & 0x7f) * 2 ** shift; shift += 7; } while (b & 0x80); return v; };
      const count = get();
      get();
      if ((recCount + count) * 3 > recWords.length) {
        const grown = new Uint32Array(Math.max((recCount + count) * 3, recWords.length * 2));
        grown.set(recWords.subarray(0, recCount * 3));
        recWords = grown;
      }
      for (let n = count; n > 0; n--) {
        const id = get(), bx = get(), by = get(), t = TRANSFORMS[id], bw = t.width >> 3, bh = t.height >> 3, area = bw * bh, size = area * 64;
        for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) at[(by + y) * stride + bx + x] = -2;
        const idx = recCount++;
        at[by * stride + bx] = idx;
        let lumaAC = false;
        const bucket = BUCKET[id], ranks = RANKS[id], counted = bucket && bucket.id !== 1;
        let c3 = counted ? counts[bucket.id] : null;
        if (counted && !c3) counts[bucket.id] = c3 = [new Uint32Array(size), new Uint32Array(size), new Uint32Array(size)];
        for (let c = 0; c < 3; c++) for (let m = get(), place = 0; m > 0; m--) {
          if (c === 1) lumaAC = true;
          const g0 = bytes[k++];
          place += g0 < 0x80 ? g0 : (k--, get());
          const u0 = bytes[k++];
          if (u0 >= 0x80) { k--; get(); }
          if (c3) { const rank = ranks[place]; if (rank >= area) c3[c][rank]++; }
          place++;
        }
        recWords[idx * 3] = id | (lumaAC ? 256 : 0);
        recWords[idx * 3 + 1] = bx;
        recWords[idx * 3 + 2] = by;
      }
    }
  }
  if (held) held.length = 0;
  dropTransientPools();
  recWords = recWords.slice(0, recCount * 3);
  const groupsX = Math.ceil(stride / 32), groupEnd = groupStart.map((_, g) => g + 1 < groupStart.length ? groupStart[g + 1] : recCount);
  const regionBlocks = (x0, y0, rw, rh) => {
    const out = [], gx0 = Math.max(0, x0 >> 5), gx1 = Math.min(groupsX, Math.ceil((x0 + rw) / 32));
    const gy0 = Math.max(0, y0 >> 5), gy1 = Math.min(groupsY, Math.ceil((y0 + rh) / 32));
    for (let gy = gy0; gy < gy1; gy++) for (let gx = gx0; gx < gx1; gx++) {
      const g = gy * groupsX + gx;
      for (let idx = groupStart[g], end = groupEnd[g]; idx < end; idx++) {
        const bx = recWords[idx * 3 + 1], by = recWords[idx * 3 + 2];
        if (bx >= x0 && bx < x0 + rw && by >= y0 && by < y0 + rh) {
          const w0 = recWords[idx * 3], id = w0 & 255, t = TRANSFORMS[id], bw = t.width >> 3, bh = t.height >> 3, area = bw * bh;
          out.push({id, bx, by, bw, bh, area, size: area * 64, lumaAC: (w0 & 256) !== 0});
        }
      }
    }
    return out;
  };
  const owner = {}, kept = new Map(), group = g => {
    if (sharedUnpackOwner !== owner) { kept.clear(); sharedUnpackOwner = owner; }
    let entry = kept.get(g);
    if (!entry) {
      sharedUnpackSlots ??= Array.from({length: 2}, () => ({levels: new Int32Array(0), pool: [], arrays: new Map()}));
      let slot;
      if (kept.size >= 2) { const first = kept.keys().next().value; slot = kept.get(first).slot; kept.delete(first); }
      else slot = sharedUnpackSlots[kept.size];
      entry = {blocks: unpackGroup(packed[g], slot), slot};
      kept.set(g, entry);
    }
    return entry.blocks;
  };
  const groups = new Array(packed.length);
  for (let g = 0; g < packed.length; g++) Object.defineProperty(groups, g, {get: () => group(g), enumerable: true});
  const picture = {...top.fields, components: top.components.map((c, i) => ({...c, dc: dc[i]})), wideCoefficients: wide,
    strategyData: {groups, blocks: makeRecordView(recWords, recCount), regionBlocks, at, tables, stride, packed: true}};
  Object.defineProperty(picture, '_packedRaw', {
    value: {packed, dc, at, blockRecords: picture.strategyData.blocks, tables, fields: top.fields, components: top.components, wide, counts, stride},
    enumerable: false,
  });
  seedLearnedOrderCounts(picture, counts);
  if (lazyKey) PACKED_OF.set(lazyKey, picture);
  return picture;
}

function sumGroupAcBits(bytes, by0, by1) {
  let k = 0, bits = 0;
  const get = () => {
    const b0 = bytes[k++];
    if (b0 < 0x80) return b0;
    const b1 = bytes[k++];
    if (b1 < 0x80) return (b0 & 0x7f) | (b1 << 7);
    let v = (b0 & 0x7f) | ((b1 & 0x7f) << 7), shift = 14, b;
    do { b = bytes[k++]; v += (b & 0x7f) * 2 ** shift; shift += 7; } while (b & 0x80);
    return v;
  };
  const count = get(); get();
  for (let i = 0; i < count; i++) {
    const id = get(); get(); const by = get();
    const t = TRANSFORMS[id], area = (t.width >> 3) * (t.height >> 3), inBand = by >= by0 && by < by1;
    for (let c = 0; c < 3; c++) for (let m = get(), place = 0; m > 0; m--) {
      const g0 = bytes[k++];
      place += g0 < 0x80 ? g0 : (k--, get());
      const u0 = bytes[k++], u = u0 < 0x80 ? u0 : (k--, get());
      if (inBand && place >= area) bits += 33 - Math.clz32((u + 1) >>> 1);
      place++;
    }
  }
  return bits;
}

export function packedAcBits(image, by0, by1) {
  const lazy = image?.lazyStrategy;
  if (!lazy || by0 >= by1) return -1;
  const gy0 = by0 >> 5, gy1 = (by1 - 1) >> 5;
  const cached = PACKED_OF.get(lazy)?._packedRaw;
  if (cached) {
    const gxN = Math.ceil(cached.stride / 32);
    let bits = 0;
    for (let gy = gy0; gy <= gy1; gy++)
      for (let gx = 0; gx < gxN; gx++) bits += sumGroupAcBits(cached.packed[gy * gxN + gx], by0, by1);
    return bits;
  }
  const held = lazy.packed;
  if (!held) return -1;
  for (let gy = gy0; gy <= gy1; gy++) if (!held[gy]?.groups) return -1;
  let bits = 0;
  for (let gy = gy0; gy <= gy1; gy++)
    for (const bytes of held[gy].groups) bits += sumGroupAcBits(bytes, by0, by1);
  return bits;
}
packedPicture.acBits = packedAcBits;

const HYDRATED_CACHE = new WeakMap();
let sharedHydrateSlots = null, sharedHydrateOwner = null;
const sharedHydrateKept = new Map();
export function dropHydrateSlots() {
  sharedHydrateSlots = sharedHydrateOwner = null;
  sharedHydrateKept.clear();
}
export function hydratePackedPicture(payload) {
  if (!payload) return null;
  const hit = HYDRATED_CACHE.get(payload);
  if (hit) return hit;
  const {packed, dc, at, blockMeta, tables, fields, components, wide, counts, stride} = payload;
  const n = blockMeta.length / 4, records = new Array(n);
  for (let i = 0; i < n; i++) {
    const id = blockMeta[i * 4], t = TRANSFORMS[id], bw = t.width >> 3, bh = t.height >> 3, area = bw * bh;
    records[i] = {id, bx: blockMeta[i * 4 + 1], by: blockMeta[i * 4 + 2], bw, bh, area, size: area * 64, lumaAC: blockMeta[i * 4 + 3] === 1};
  }
  const owner = {};
  const group = g => {
    if (sharedHydrateOwner !== owner) { sharedHydrateOwner = owner; sharedHydrateKept.clear(); }
    let entry = sharedHydrateKept.get(g);
    if (!entry) {
      const slots = sharedHydrateSlots ??= Array.from({length: 4}, () => ({levels: new Int32Array(0), pool: [], arrays: new Map()}));
      let slot;
      if (sharedHydrateKept.size >= 4) { const first = sharedHydrateKept.keys().next().value; slot = sharedHydrateKept.get(first).slot; sharedHydrateKept.delete(first); }
      else slot = slots[sharedHydrateKept.size];
      entry = {blocks: unpackGroup(packed[g], slot), slot};
      sharedHydrateKept.set(g, entry);
    }
    return entry.blocks;
  };
  const groups = new Array(packed.length);
  for (let g = 0; g < packed.length; g++) Object.defineProperty(groups, g, {get: () => group(g), enumerable: true});
  const empty = new Int16Array(0);
  const picture = {...fields, components: components.map((c, i) => ({...c, coeffs: empty, dc: dc[i]})), wideCoefficients: wide,
    strategyData: {groups, blocks: records, at, tables, stride, packed: true}};
  seedLearnedOrderCounts(picture, counts);
  HYDRATED_CACHE.set(payload, picture);
  return picture;
}
