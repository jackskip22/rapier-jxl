// SPDX-License-Identifier: BSD-3-Clause
/*!
 * Copyright (c) the JPEG XL Project Authors.
 * All rights reserved.
 * 
 * Redistribution and use in source and binary forms, with or without
 * modification, are permitted provided that the following conditions are met:
 * 
 * 1. Redistributions of source code must retain the above copyright notice, this
 *    list of conditions and the following disclaimer.
 * 
 * 2. Redistributions in binary form must reproduce the above copyright notice,
 *    this list of conditions and the following disclaimer in the documentation
 *    and/or other materials provided with the distribution.
 * 
 * 3. Neither the name of the copyright holder nor the names of its
 *    contributors may be used to endorse or promote products derived from
 *    this software without specific prior written permission.
 * 
 * THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS"
 * AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE
 * IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE
 * DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT HOLDER OR CONTRIBUTORS BE LIABLE
 * FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL
 * DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR
 * SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER
 * CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY,
 * OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE
 * OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
 */
import {kernelInstance, arenaHolder, takeArena, allocArenaTo, markArena, releaseArena, arenaTop} from './kernel-runtime.mjs';
import {fault} from './fault.mjs';
import {OPSIN, inverse, times} from './color-transform.mjs';
import {S2_MEMORY, s2ArenaPlan, ssimulacra2Layout} from './ssimulacra2-memory.mjs';
import {S2_FUSED} from './ssimulacra2-fused-bytes.mjs';
import {wasmBytes} from './wasm-text.mjs';
import {suppliedWasm, wasmModule} from './wasm-modules.mjs';
export {ssimulacra2WorkBytes} from './ssimulacra2-memory.mjs';

const {linear:LUT, gaussian:GAUSS} = S2_MEMORY, TRANSFORM_AT = LUT - 24576, BAND_ROWS = 128;
const TABLE_ARITHMETIC = GAUSS + 252;
let memory, kernel, lastTransform = null, lastGauss = null, tableArithmetic = -1, views, s2Holder = null;

const PROBE = GAUSS + 176, FAILED = GAUSS + 240, USE_FUSED = GAUSS + 244, u = 1 + 2 ** -12;
const PROBE_INPUT = (!(typeof __RAPIER_JXL_LIBJXL_S2__ === 'undefined' || __RAPIER_JXL_LIBJXL_S2__ === true) || (typeof __RAPIER_JXL_UPLOAD__ !== 'undefined' && __RAPIER_JXL_UPLOAD__ === true) || (typeof __RAPIER_JXL_CAPTURE_PHOTO__ !== 'undefined' && __RAPIER_JXL_CAPTURE_PHOTO__ === true)) ? null : [u, -u, 2 * u, u, u, u, u, -2 * u, -(1 + 2 ** -11), 1 + 2 ** -11, -(2 + 2 ** -10), 2 + 2 ** -10];
export const FUSED_PROBE = (!(typeof __RAPIER_JXL_LIBJXL_S2__ === 'undefined' || __RAPIER_JXL_LIBJXL_S2__ === true) || (typeof __RAPIER_JXL_UPLOAD__ !== 'undefined' && __RAPIER_JXL_UPLOAD__ === true) || (typeof __RAPIER_JXL_CAPTURE_PHOTO__ !== 'undefined' && __RAPIER_JXL_CAPTURE_PHOTO__ === true)) ? null : /* @__PURE__ */ Float32Array.from([...PROBE_INPUT, ...[0, 1, 2, 3].map(i => PROBE_INPUT[i] * PROBE_INPUT[4 + i] + PROBE_INPUT[8 + i])]);
let fusedState = 0, fusedAllowed = true;
const fusedBytes = (!(typeof __RAPIER_JXL_LIBJXL_S2__ === 'undefined' || __RAPIER_JXL_LIBJXL_S2__ === true) || (typeof __RAPIER_JXL_UPLOAD__ !== 'undefined' && __RAPIER_JXL_UPLOAD__ === true) || (typeof __RAPIER_JXL_CAPTURE_PHOTO__ !== 'undefined' && __RAPIER_JXL_CAPTURE_PHOTO__ === true)) ? null : () => wasmBytes(S2_FUSED);
const fusedModule = (!(typeof __RAPIER_JXL_LIBJXL_S2__ === 'undefined' || __RAPIER_JXL_LIBJXL_S2__ === true) || (typeof __RAPIER_JXL_UPLOAD__ !== 'undefined' && __RAPIER_JXL_UPLOAD__ === true) || (typeof __RAPIER_JXL_CAPTURE_PHOTO__ !== 'undefined' && __RAPIER_JXL_CAPTURE_PHOTO__ === true)) ? null : function fusedModule() {
  if (fusedState) return fusedState > 0 ? wasmModule('s2-fused', fusedBytes) : null;
  fusedState = -1;
  try {
    if (!fusedBytes || suppliedWasm() || !WebAssembly.validate(fusedBytes())) return null;
    const module = wasmModule('s2-fused', fusedBytes);
    fusedState = 1; return module;
  } catch { return null; }
}
export const fusedMetric = !(typeof __RAPIER_JXL_LIBJXL_S2__ === 'undefined' || __RAPIER_JXL_LIBJXL_S2__ === true) || (typeof __RAPIER_JXL_CAPTURE_PHOTO__ !== 'undefined' && __RAPIER_JXL_CAPTURE_PHOTO__ === true) ? null : function fusedMetric(allow = fusedAllowed) {
  fusedAllowed = allow;
  return allow && !!fusedModule();
};
const FUSED_OF = /* @__PURE__ */ new WeakMap();
const fusedOf = () => (kernel && FUSED_OF.get(kernel)) ?? null;

const TRANSFORM_TABLES = /* @__PURE__ */ new WeakMap();
export function transformTable(transform) {
  let entry = TRANSFORM_TABLES.get(transform);
  if (entry) return entry;
  const back = times(inverse(OPSIN), transform.lms), table = new Float64Array(3072);
  for (let k = 0; k < 3; k++) {
    const m0 = back[k], m1 = back[3 + k], m2 = back[6 + k], t = transform.tables[k];
    for (let i = 0; i < 256; i++) {
      const off = (k * 256 + i) * 4, v = t[i];
      table[off] = m0 * v; table[off + 1] = m1 * v; table[off + 2] = m2 * v;
    }
  }
  entry = {table, ok: table.every(v => Math.abs(v) < 1e30)};
  TRANSFORM_TABLES.set(transform, entry);
  return entry;
}

let base = S2_MEMORY.base, resident = null, dirtyEnd = base, metricArenaObserver = null;
export function observeMetricArena(fn) { const prev = metricArenaObserver; metricArenaObserver = fn; return prev; }
const liveArenas = new Set();
const isLiveArena = arena => !!(arena && liveArenas.has(arena) && memory && arena.memory === memory && arena.cap <= arenaTop());
const liveFloor = (skip = null) => { let m = 0; for (const a of liveArenas) if (a !== skip && a.cap > m) m = a.cap; return m; };
const liveTopArena = () => { let best = null; for (const a of liveArenas) if (!best || a.cap > best.cap) best = a; return best; };
const releaseAboveLive = mark => releaseArena(Math.max(mark, liveFloor()));

export function openMetricArena() {
  const savedMark = markArena();
  const previous = [resident, base, dirtyEnd];
  resident = null;
  ready();
  base = dirtyEnd = Math.max(S2_MEMORY.base, arenaTop());
  armProbe();
  let closed = false;
  return () => {
    if (closed) return;
    closed = true;
    try { clearProbe(); }
    finally {
      [resident, base, dirtyEnd] = previous;
      releaseAboveLive(savedMark);
    }
  };
}

export function referenceArena(scales, pairs = [], channelMask = 7, reuse = null) {
  ready();
  let span = 0;
  const measure = bytes => { span += Math.ceil(bytes / 16) * 16; };
  for (const {width, height, keep} of scales) if (keep) {
    for (let c = 0; c < 3; c++) if (channelMask & (1 << c)) measure(width * height * (keep === 'p1' ? 4 : keep === 'y-ms' ? (c === 1 ? 12 : 4) : 12));
  }
  for (const width of pairs) if (width) {
    const rowBytes = ssimulacra2Layout(Math.abs(width), 1, {channels: channelMask}).rowBytes;
    measure(rowBytes); measure(144);
    if (width > 0) { measure(rowBytes); measure(144); }
  }
  const canReuse = !!(isLiveArena(reuse) && (reuse.cap - reuse.start >= span || arenaTop() === reuse.cap));
  if (reuse && !canReuse) releaseReferenceArena(reuse);
  const prevTop = arenaTop(), topLive = liveTopArena();
  const floor = canReuse ? reuse.floor : (topLive && prevTop === topLive.cap ? topLive.floor : prevTop);
  const start = canReuse ? reuse.start : (Math.max(S2_MEMORY.base, prevTop) + 65535) & ~65535;
  let cursor = start;
  const take = bytes => { const at = cursor; cursor += Math.ceil(bytes / 16) * 16; return at; };
  const planes = scales.map(({width, height, keep}) => {
    if (!keep) return null;
    return [0,1,2].map(c => channelMask & (1 << c) ? take(width * height * (keep === 'p1' ? 4 : keep === 'y-ms' ? (c === 1 ? 12 : 4) : 12)) : 0);
  });
  const planesEnd = cursor;
  const places = pairs.map(width => { if (!width) return null; const rowBytes = ssimulacra2Layout(Math.abs(width),1,{channels:channelMask}).rowBytes, p = {rowBytes, scratch0:take(rowBytes), sums0:take(144)}; return width < 0 ? p : {...p, scratch1:take(rowBytes), sums1:take(144)}; });
  const shrinkTop = canReuse && arenaTop() === reuse.cap && cursor < reuse.cap;
  let cap = canReuse ? Math.max(reuse.cap, cursor) : cursor;
  if (shrinkTop) {
    cap = Math.max(cursor, liveFloor(reuse));
    reuse.cap = cap;
    releaseArena(cap);
  } else allocArenaTo(cursor);
  refreshViews();
  const clearEnd = canReuse ? Math.min(views.u8.length, Math.max(cursor, reuse.base)) : cursor;
  if (canReuse && (reuse.lastTransform || lastTransform)) { views.u8.fill(0, TRANSFORM_AT, LUT); lastTransform = null; }
  if (clearEnd > start) views.u8.fill(0, start, clearEnd);
  if (canReuse) {
    Object.assign(reuse, {memory, lastTransform:null, cap, planes, planesEnd, places, base:cursor, dirtyEnd:cursor});
    return reuse;
  }
  const arena = {memory, lastTransform:null, floor, start, cap, planes, planesEnd, places, base:cursor, dirtyEnd:cursor};
  liveArenas.add(arena);
  return arena;
}

export function dropMetricPool() {}
export function shrinkMetricPool() {}
export function releaseMetricPool() {}

function refreshViews() {
  const buffer = memory.buffer;
  if (views?.u8.buffer !== buffer) views = {u8:new Uint8Array(buffer),i32:new Int32Array(buffer),f32:new Float32Array(buffer),f64:new Float64Array(buffer)};
}
function armProbe() { if ((typeof __RAPIER_JXL_LIBJXL_S2__ === 'undefined' || __RAPIER_JXL_LIBJXL_S2__ === true) && !((typeof __RAPIER_JXL_UPLOAD__ !== 'undefined' && __RAPIER_JXL_UPLOAD__ === true) || (typeof __RAPIER_JXL_CAPTURE_PHOTO__ !== 'undefined' && __RAPIER_JXL_CAPTURE_PHOTO__ === true)) && fusedOf()) views.f32.set(FUSED_PROBE,PROBE >> 2); }
function clearLowScratch() {
  if (!memory) return;
  takeArena(s2Holder);
  refreshViews();
  views.u8.fill(0, 512, 768);
  views.u8.fill(0, 3296, 3440);
}
function clearProbe() {
  clearLowScratch();
  if (lastTransform) { views.u8.fill(0, TRANSFORM_AT, LUT); lastTransform = null; }
}
export const clearReferenceProbe = ((typeof __RAPIER_JXL_UPLOAD__ !== 'undefined' && __RAPIER_JXL_UPLOAD__ === true) || (typeof __RAPIER_JXL_CAPTURE_PHOTO__ !== 'undefined' && __RAPIER_JXL_CAPTURE_PHOTO__ === true)) ? null : function clearReferenceProbe(arena) {
  if (!isLiveArena(arena)) return;
  if (arena.lastTransform || lastTransform) {
    takeArena(s2Holder);
    refreshViews();
    views.u8.fill(0, TRANSFORM_AT, LUT);
    lastTransform = null;
  }
  arena.lastTransform = null;
};
export function releaseReferenceArena(arena) {
  if (!arena) return;
  const live = isLiveArena(arena);
  liveArenas.delete(arena);
  const wasTop = live && arenaTop() === arena.cap;
  if (live) {
    if (arena.lastTransform || lastTransform) {
      takeArena(s2Holder);
      refreshViews();
      views.u8.fill(0, TRANSFORM_AT, LUT);
      lastTransform = null;
    }
    const u8 = new Uint8Array(arena.memory.buffer), end = Math.min(u8.length, arena.base);
    if (end > arena.start) u8.fill(0, arena.start, end);
  }
  if (wasTop) releaseArena(Math.max(arena.floor ?? arena.start, liveFloor()));
  arena.dirtyEnd = arena.base; arena.lastTransform = null;
  arena.memory = null;
}
export function useReferenceArena(arena, clear = true) {
  if (!isLiveArena(arena)) throw fault('JXL_INTERNAL', 'ssimulacra2-arithmetic:arena-retired');
  const savedMark = markArena();
  const previous = [resident, base, dirtyEnd];
  ready();
  if (!isLiveArena(arena)) throw fault('JXL_INTERNAL', 'ssimulacra2-arithmetic:arena-retired');
  resident = arena;
  const useBase = Math.max(arena.cap, arenaTop());
  base = dirtyEnd = useBase;
  armProbe();
  let closed = false;
  return () => {
    if (closed) return;
    closed = true;
    try {
      const spanEnd = arena.base + (dirtyEnd - useBase);
      if (spanEnd > (arena.dirtyEnd ?? arena.base)) arena.dirtyEnd = spanEnd;
      if (clear) {
        clearLowScratch();
        if (lastTransform) { views.u8.fill(0, TRANSFORM_AT, LUT); lastTransform = null; }
      }
      arena.lastTransform = lastTransform;
    } finally {
      [resident, base, dirtyEnd] = previous;
      releaseAboveLive(savedMark);
    }
  };
}

function ready() {
  const inst = kernelInstance();
  s2Holder ??= arenaHolder(
    () => { lastGauss = null; lastTransform = null; tableArithmetic = -1; },
    () => { if (memory) refreshViews(); },
    () => { if (memory) { clearLowScratch(); armProbe(); } },
    () => { for (const a of liveArenas) a.memory = null; liveArenas.clear(); memory = kernel = views = lastGauss = lastTransform = null; tableArithmetic = -1; },
    newTop => { for (const a of liveArenas) if (a.cap > newTop) { liveArenas.delete(a); a.memory = null; } }
  );
  if (memory !== inst.memory || kernel !== inst.exports) {
    memory = inst.memory; kernel = inst.exports;
    lastGauss = null; lastTransform = null; tableArithmetic = -1;
    takeArena(s2Holder);
    refreshViews(); clearLowScratch();
    if ((typeof __RAPIER_JXL_LIBJXL_S2__ === 'undefined' || __RAPIER_JXL_LIBJXL_S2__ === true) && !((typeof __RAPIER_JXL_UPLOAD__ !== 'undefined' && __RAPIER_JXL_UPLOAD__ === true) || (typeof __RAPIER_JXL_CAPTURE_PHOTO__ !== 'undefined' && __RAPIER_JXL_CAPTURE_PHOTO__ === true)) && !FUSED_OF.has(kernel)) {
      const fast = fusedModule();
      if (kernel.s2Fused && fast) {
        views.f32.set(FUSED_PROBE, PROBE >> 2);
        const leaf = new WebAssembly.Instance(fast, {env: {memory}}).exports;
        if (leaf.s2FusedRow) kernel.s2Fused.set(0, leaf.s2FusedRow);
        kernel.s2Fused.set(1, leaf.s2FusedBlur4); kernel.s2Fused.set(2, leaf.s2FusedVertRow);
        FUSED_OF.set(kernel, leaf);
      }
    }
  } else {
    takeArena(s2Holder);
    refreshViews();
  }
  if (tableArithmetic < 0) syncArithmetic(false);
}

function runWithFused(fn, args) {
  if (!(typeof __RAPIER_JXL_LIBJXL_S2__ === 'undefined' || __RAPIER_JXL_LIBJXL_S2__ === true) || (typeof __RAPIER_JXL_UPLOAD__ !== 'undefined' && __RAPIER_JXL_UPLOAD__ === true) || (typeof __RAPIER_JXL_CAPTURE_PHOTO__ !== 'undefined' && __RAPIER_JXL_CAPTURE_PHOTO__ === true)) return fn(...args);
  const fused = fusedOf();
  if (fused && fusedAllowed && fusedState > 0) {
    const failed = FAILED >> 2, use = USE_FUSED >> 2;
    views.i32[failed] = 0; views.i32[use] = 1;
    let out;
    try { out = fn(...args); } finally { views.i32[use] = 0; }
    if (views.i32[failed]) { fusedState = -2; FUSED_OF.delete(kernel); }
    return out;
  }
  if (views) views.i32[USE_FUSED >> 2] = 0;
  return fn(...args);
}
const wholeScale = !(typeof __RAPIER_JXL_LIBJXL_S2__ === 'undefined' || __RAPIER_JXL_LIBJXL_S2__ === true) ? null : function (w,h,mask,reference,refKind,distorted,distKind,c0,c1,c2,bits,scratch,terms,edgeTerms,sums) {
  runWithFused(kernel.s2MetricScale, [w,h,mask,reference,refKind,distorted,distKind,LUT,GAUSS,c0,c1,c2,bits,scratch,terms,edgeTerms,sums]);
};
function metricBand(libjxl,w,h,first,end,inY,inH,ref,refKind,dist,distKind,lin,g,scratch,sums,c0,c1,c2,cmask) {
  return (typeof __RAPIER_JXL_LIBJXL_S2__ === 'undefined' || __RAPIER_JXL_LIBJXL_S2__ === true) && libjxl
    ? runWithFused(kernel.s2LibjxlBand, [w,h,first,end,inY,inH,ref,refKind,dist,distKind,lin,g,scratch,sums,c0,c1,c2,cmask])
    : kernel.s2MetricBand(w,h,first,end,inY,inH,ref,refKind,dist,distKind,lin,g,scratch,sums,c0,c1,c2,cmask);
}
const metricBand2 = (typeof __RAPIER_JXL_UPLOAD__ !== 'undefined' && __RAPIER_JXL_UPLOAD__ === true) || (typeof __RAPIER_JXL_SAMPLE__ !== 'undefined' && __RAPIER_JXL_SAMPLE__ === true) ? null
  : function metricBand2(w,h,first,end,inY,inH,ref,refKind,dist0,dist0Kind,dist1,dist1Kind,lin,g,scratch0,sums0,scratch1,sums1,c0,c1,c2,cmask) {
    return kernel.s2MetricBand2 ? kernel.s2MetricBand2(w,h,first,end,inY,inH,ref,refKind,dist0,dist0Kind,dist1,dist1Kind,lin,g,scratch0,sums0,scratch1,sums1,c0,c1,c2,cmask) : null;
  };
function callStart() {
  ready();
  return Math.max(base, arenaTop());
}
function reserve(plan, startAt = base) {
  ready();
  if (plan.arenaBytes > (S2_MEMORY.maximumPages * 65536)) throw fault('JXL_MEMORY', 'SSIMULACRA2: out of memory');
  allocArenaTo(plan.arenaBytes);
  refreshViews();
  dirtyEnd = Math.max(dirtyEnd, plan.arenaBytes);
  if (metricArenaObserver) metricArenaObserver(plan.arenaBytes - startAt + S2_MEMORY.base, resident);
}
const inputBytes = (input,n) => input.rgba ? n * 4 : n * 12;
const inputKind = input => input?.transform ? 2 : input?.rgba ? 0 : 1;
const unwrapView = v => v?.arenaHandle ? v.view() : v;
function syncTransform(tr = null) {
  if (tr === lastTransform) return;
  if (!((typeof __RAPIER_JXL_UPLOAD__ !== 'undefined' && __RAPIER_JXL_UPLOAD__ === true) || (typeof __RAPIER_JXL_CAPTURE_PHOTO__ !== 'undefined' && __RAPIER_JXL_CAPTURE_PHOTO__ === true)) && tr) views.f64.set(transformTable(tr).table, TRANSFORM_AT >> 3);
  lastTransform = tr;
}
function writeInput(input,at,n) {
  if (!at || !input) return;
  if (input.rgba) {
    const rgba = unwrapView(input.rgba);
    if (rgba.buffer === memory.buffer) views.u8.copyWithin(at, rgba.byteOffset, rgba.byteOffset + n * 4);
    else views.u8.set(rgba.subarray(0,n * 4),at);
  } else for (let c = 0; c < 3; c++) {
    const ch = unwrapView(input[c]);
    if (ch.buffer === memory.buffer) views.u8.copyWithin(at + c * n * 4, ch.byteOffset, ch.byteOffset + n * 4);
    else views.f32.set(ch.subarray(0,n),(at >> 2) + c * n);
  }
}
function writeInputRows(input,at,w,y0,rows) {
  if (!at || !input) return;
  const off = y0 * w, n = rows * w;
  if (input.rgba) {
    const rgba = unwrapView(input.rgba);
    if (rgba.buffer === memory.buffer) views.u8.copyWithin(at, rgba.byteOffset + off * 4, rgba.byteOffset + (off + n) * 4);
    else views.u8.set(rgba.subarray(off * 4,(off + n) * 4),at);
  } else for (let c = 0; c < 3; c++) {
    const ch = unwrapView(input[c]);
    if (ch.buffer === memory.buffer) views.u8.copyWithin(at + c * n * 4, ch.byteOffset + off * 4, ch.byteOffset + (off + n) * 4);
    else views.f32.set(ch.subarray(off,off + n),(at >> 2) + c * n);
  }
}
const inArenaRgba = input => {
  if (!input?.rgba) return -1;
  if (input.rgba.arenaHandle) return input.rgba.offset;
  return input.rgba.buffer === memory.buffer ? input.rgba.byteOffset : -1;
};

function syncArithmetic(libjxl) {
  if (!(typeof __RAPIER_JXL_LIBJXL_S2__ === 'undefined' || __RAPIER_JXL_LIBJXL_S2__ === true)) {
    if (tableArithmetic === 0 && views.i32[TABLE_ARITHMETIC >> 2] === 0) return;
    kernel.s2MetricInit(LUT);
    views.i32[TABLE_ARITHMETIC >> 2] = tableArithmetic = 0;
    return;
  }
  const want = libjxl ? 1 : 0;
  if (tableArithmetic === want && views.i32[TABLE_ARITHMETIC >> 2] === want) return;
  if (!(typeof __RAPIER_JXL_CAPTURE_PHOTO__ !== 'undefined' && __RAPIER_JXL_CAPTURE_PHOTO__ === true) && libjxl && !kernel.s2LibjxlInit) throw fault('JXL_INTERNAL','ssimulacra2-arithmetic:upload');
  ((!(typeof __RAPIER_JXL_CAPTURE_PHOTO__ !== 'undefined' && __RAPIER_JXL_CAPTURE_PHOTO__ === true) && libjxl) ? kernel.s2LibjxlInit : kernel.s2MetricInit)(LUT);
  views.i32[TABLE_ARITHMETIC >> 2] = tableArithmetic = want;
}
const arithmeticFlag = libjxl => { syncArithmetic(libjxl); if ((typeof __RAPIER_JXL_LIBJXL_S2__ === 'undefined' || __RAPIER_JXL_LIBJXL_S2__ === true)) views.i32[(GAUSS + 248) >> 2] = libjxl ? 1 : 0; };
function copyGauss(g) {
  if (g === lastGauss) return;
  if ((typeof __RAPIER_JXL_LIBJXL_S2__ === 'undefined' || __RAPIER_JXL_LIBJXL_S2__ === true)) views.f32.set([...g.n2,...g.d1,...g.coefficients.flatMap(p => [...p.input,...p.previous,...p.previous2])],GAUSS >> 2);
  views.f32.set(g.taps,(GAUSS + 256) >> 2);
  lastGauss = g;
}

let linearLookup = null;
export function s2LinearTable() {
  if (!linearLookup) {
    const close = openMetricArena();
    try { ready(); refreshViews(); syncArithmetic(false); linearLookup = new Float32Array(memory.buffer,LUT,256).slice(); } finally { close(); }
  }
  return linearLookup.slice();
}

let deviceTables = null;
export const s2DeviceTables = (typeof __RAPIER_JXL_CAPTURE_PHOTO__ !== 'undefined' && __RAPIER_JXL_CAPTURE_PHOTO__ === true) ? null : function s2DeviceTables(g) {
  if (deviceTables) return deviceTables;
  const close = openMetricArena();
  try {
    ready(); refreshViews(); syncArithmetic(false);
    const words = new Uint32Array(512);
    words.set(new Uint32Array(memory.buffer,LUT,256));
    words.set(new Uint32Array(g.taps.buffer, g.taps.byteOffset, 5),256);
    return deviceTables = words;
  } finally { close(); }
};

export function downsample(input,width,height,into = null,libjxl = false) {
  const mark = markArena();
  try {
    const startAt = callStart(), w = Math.ceil(width / 2), h = Math.ceil(height / 2), n = width * height, m = w * h;
    const plan = s2ArenaPlan({base: startAt}), source = plan.take(inputBytes(input,n)), output = plan.take(m * 12);
    reserve(plan, startAt); syncArithmetic(libjxl); syncTransform((typeof __RAPIER_JXL_UPLOAD__ !== 'undefined' && __RAPIER_JXL_UPLOAD__ === true) ? null : (input.transform ?? null)); writeInput(input,source,n);
    kernel.s2MetricDown(width,height,source,inputKind(input),LUT,output);
    const planes = into ? into.map(p => (p?.arenaHandle ? p.view() : p).subarray(0,m)) : [0,1,2].map(() => new Float32Array(m));
    for (let c = 0; c < 3; c++) planes[c].set(new Float32Array(memory.buffer,output + c * m * 4,m));
    return {planes,width:w,height:h};
  } finally { releaseAboveLive(mark); }
}

const onePlane = x => !!x?.rgba;

const bandCacheMask = mode => mode === true ? 7 : mode === 'y-ms' ? 42 : mode === 'p1' ? 56 : mode === 'fill-p1' ? 64 : mode === 'fill-y-ms' ? 704 : 0;
const runBand = ((typeof __RAPIER_JXL_CAPTURE_PHOTO__ !== 'undefined' && __RAPIER_JXL_CAPTURE_PHOTO__ === true) || (typeof __RAPIER_JXL_UPLOAD__ !== 'undefined' && __RAPIER_JXL_UPLOAD__ === true)) ? null : function runBand(a,b0,b1,w,h,g,first,end,p0,p1,from,libjxl,place,planes,cached,boundMask,channelMask) {
  const mark = markArena();
  try {
    const startAt = callStart(), pair = !!b1;
    if (pair && (((typeof __RAPIER_JXL_LIBJXL_S2__ === 'undefined' || __RAPIER_JXL_LIBJXL_S2__ === true) && libjxl) || !metricBand2 || !kernel.s2MetricBand2)) return null;
    const inputY = from ?? Math.min(h,Math.ceil((first + 4) / 4) * 4);
    const inputEnd = Math.min(h,Math.ceil((end + 4) / 4) * 4), inputH = inputEnd - inputY, heldRef = cached === true || cached === 'y-ms' || cached === 'p1';
    const plan = ssimulacra2Layout(w,Math.max(1,inputH),{channels:channelMask,cached:cached === true ? 7 : cached === 'y-ms' ? 2 : 0,cachedP1:cached === 'p1' || cached === 'y-ms' ? 7 : 0,resident:!!planes,place:!!place,referenceRgba:!heldRef && onePlane(a),distortedRgba:onePlane(b0),base:startAt});
    if (place && place.rowBytes < plan.rowBytes || !place && (p0?.resident || p1?.resident))
      throw fault('JXL_INTERNAL','ssimulacra2-arithmetic:scale');
    let distorted1 = 0, scratch1 = 0, sums1 = 0, arenaBytes = plan.arenaBytes;
    if (pair) {
      const more = s2ArenaPlan({base:arenaBytes});
      distorted1 = more.take(inputBytes(b1,w * inputH));
      scratch1 = place ? place.scratch1 : more.take(plan.rowBytes);
      sums1 = place ? place.sums1 : more.take(144);
      arenaBytes = more.arenaBytes;
    }
    if (place) { plan.scratch = place.scratch0; plan.sums = place.sums0; }
    const tr = (!heldRef && a?.transform) || b0.transform || b1?.transform || null;
    reserve({arenaBytes}, startAt); copyGauss(g); syncTransform(tr);
    writeInput(a,plan.reference,w * inputH); writeInput(b0,plan.distorted,w * inputH);
    if (pair) writeInput(b1,distorted1,w * inputH);
    const slots = pair ? [[p0,plan.scratch,plan.sums],[p1,scratch1,sums1]] : [[p0,plan.scratch,plan.sums]];
    for (const [previous,scratch,sums] of slots) if (previous && !previous.resident) {
      if (previous.states) {
        const rows = new Float32Array(memory.buffer,scratch,plan.rowBytes >> 2);
        for (let i = 0; i < 15; i++) rows.set(previous.states.subarray(i * 6 * w,(i + 1) * 6 * w),stateAt(i,w));
      } else new Uint8Array(memory.buffer,scratch,plan.rowBytes).set(previous.scratch);
      new Float64Array(memory.buffer,sums,18).set(previous.sums);
    }
    arithmeticFlag(libjxl);
    const [c0,c1,c2] = planes ?? [0,0,0], cm = bandCacheMask(cached) | (boundMask & 1 ? 10240 : channelMask << 10) | (boundMask & 2 ? 16384 : 0);
    const made = pair && metricBand2
      ? metricBand2(w,h,first,end,inputY,inputH,plan.reference,inputKind(a),plan.distorted,inputKind(b0),distorted1,inputKind(b1),LUT,GAUSS,plan.scratch,plan.sums,scratch1,sums1,c0,c1,c2,cm)
      : metricBand(libjxl,w,h,first,end,inputY,inputH,plan.reference,inputKind(a),plan.distorted,inputKind(b0),LUT,GAUSS,plan.scratch,plan.sums,c0,c1,c2,cm);
    if (pair && made === null) return null;
    if (made !== inputEnd) throw fault('JXL_INTERNAL','ssimulacra2-arithmetic:rows-' + (pair ? 2 : 1));
    const out = slots.map(([,scratch,sums],k) => {
      const s = new Float64Array(memory.buffer,sums,18).slice();
      return place ? {resident:true,output:k,sums:s,...(pair && {pair:true})} : {scratch:new Uint8Array(memory.buffer,scratch,plan.rowBytes).slice(),sums:s,...(pair && {pair:true})};
    });
    return pair ? out : out[0];
  } finally { releaseAboveLive(mark); }
};
export const scaleBand = ((typeof __RAPIER_JXL_UPLOAD__ !== 'undefined' && __RAPIER_JXL_UPLOAD__ === true) || (typeof __RAPIER_JXL_CAPTURE_PHOTO__ !== 'undefined' && __RAPIER_JXL_CAPTURE_PHOTO__ === true)) ? function scaleBand(a,b,w,h,g,first,end,place,sparse) {
    const mark = markArena();
    try {
      const startAt = callStart(), inputY = Math.min(h,Math.ceil((first + 4) / 4) * 4), inputEnd = Math.min(h,Math.ceil((end + 4) / 4) * 4), inputH = inputEnd - inputY;
      const plan = ssimulacra2Layout(w,Math.max(1,inputH),{place:true,referenceRgba:!!a.rgba,distortedRgba:!!b.rgba,base:startAt});
      reserve(plan, startAt); copyGauss(g); syncTransform(null);
      writeInput(a,plan.reference,w * inputH); writeInput(b,plan.distorted,w * inputH); arithmeticFlag(false);
      if (metricBand(false,w,h,first,end,inputY,inputH,plan.reference,a.rgba ? 0 : 1,plan.distorted,b.rgba ? 0 : 1,LUT,GAUSS,place.scratch0,place.sums0,0,0,0,sparse ? 16384 : 0) !== inputEnd)
        throw fault('JXL_INTERNAL','ssimulacra2-arithmetic:rows-1');
      return new Float64Array(memory.buffer,place.sums0,18).slice();
    } finally { releaseAboveLive(mark); }
  }
  : (a,b,w,h,g,first,end,previous = null,from = null,libjxl = false,place = null,planes = null,cached = false,boundMask = 0,channelMask = 7) =>
    runBand(a,b,null,w,h,g,first,end,previous,null,from,libjxl,place,planes,cached,boundMask,channelMask);

export const scaleBandPair = ((typeof __RAPIER_JXL_CAPTURE_PHOTO__ !== 'undefined' && __RAPIER_JXL_CAPTURE_PHOTO__ === true) || (typeof __RAPIER_JXL_UPLOAD__ !== 'undefined' && __RAPIER_JXL_UPLOAD__ === true) || (typeof __RAPIER_JXL_SAMPLE__ !== 'undefined' && __RAPIER_JXL_SAMPLE__ === true)) ? null
  : (a,b0,b1,w,h,g,first,end,previous0 = null,previous1 = null,from = null,place = null,libjxl = false,planes = null,cached = false,boundMask = 0,channelMask = 7) =>
    runBand(a,b0,b1,w,h,g,first,end,previous0,previous1,from,libjxl,place,planes,cached,boundMask,channelMask);

export const streamBandCascade = ((typeof __RAPIER_JXL_CAPTURE_PHOTO__ !== 'undefined' && __RAPIER_JXL_CAPTURE_PHOTO__ === true) || (typeof __RAPIER_JXL_UPLOAD__ !== 'undefined' && __RAPIER_JXL_UPLOAD__ === true)) ? null : function streamBandCascade(scales, sFrom, sTo, y0, rows, height, a, b0, b1, g, places, planes, cacheModes, bMask0, chMask, libjxl) {
  const mark = markArena();
  try {
    const startAt = callStart(), pair = !!b1;
    if (pair && (((typeof __RAPIER_JXL_LIBJXL_S2__ === 'undefined' || __RAPIER_JXL_LIBJXL_S2__ === true) && libjxl) || !metricBand2 || !kernel.s2MetricBand2)) return false;
    const y1 = y0 + rows, last = y1 === height, w0 = scales[0].w, n0 = w0 * rows;
    let lastRefScale = -1;
    for (let s = sFrom; s <= sTo; s++) {
      const m = cacheModes[s];
      if (!(m === true || m === 'y-ms' || m === 'p1')) lastRefScale = s;
    }
    const needAnyRef = lastRefScale >= 0 && !!a;
    const refBase = needAnyRef ? inArenaRgba(a) : -1;
    const b0Base = inArenaRgba(b0);
    const b1Base = pair ? inArenaRgba(b1) : -1;
    const plan = s2ArenaPlan({base: startAt});
    const refIn0 = needAnyRef && refBase < 0 ? plan.take(inputBytes(a, n0)) : 0;
    const dist0In0 = b0Base < 0 ? plan.take(inputBytes(b0, n0)) : 0;
    const dist1In0 = pair && b1Base < 0 ? plan.take(inputBytes(b1, n0)) : 0;
    const maxH1 = sTo >= 1 ? Math.ceil(rows / 2) : 0, maxN1 = sTo >= 1 ? scales[1].w * maxH1 : 0;
    const maxH2 = sTo >= 2 ? Math.ceil(maxH1 / 2) : 0, maxN2 = sTo >= 2 ? scales[2].w * maxH2 : 0;
    const refPing = lastRefScale >= 1 && needAnyRef ? [plan.take(maxN1 * 12), maxN2 ? plan.take(maxN2 * 12) : 0] : null;
    const dist0Ping = sTo >= 1 ? [plan.take(maxN1 * 12), maxN2 ? plan.take(maxN2 * 12) : 0] : null;
    const dist1Ping = pair && sTo >= 1 ? [plan.take(maxN1 * 12), maxN2 ? plan.take(maxN2 * 12) : 0] : null;
    reserve(plan, startAt); copyGauss(g);
    syncTransform((needAnyRef && a?.transform) || b0.transform || b1?.transform || null);
    arithmeticFlag(libjxl);
    if (needAnyRef && refBase < 0) writeInput(a, refIn0, n0);
    if (b0Base < 0) writeInput(b0, dist0In0, n0);
    if (pair && b1Base < 0) writeInput(b1, dist1In0, n0);
    let curRef = refBase >= 0 ? refBase : refIn0, curRefKind = inputKind(a), curB0 = b0Base >= 0 ? b0Base : dist0In0, curB0Kind = inputKind(b0), curB1 = pair ? (b1Base >= 0 ? b1Base : dist1In0) : 0, curB1Kind = pair ? inputKind(b1) : 0, prevW = w0, prevH = rows;
    for (let s = 0; s <= sTo; s++) {
      const sc = scales[s], inY = y0 >> s, inEnd = last ? sc.h : (y1 >> s), inH = inEnd - inY;
      if (s > 0) {
        const slot = (s - 1) & 1;
        if (needAnyRef && s <= lastRefScale) {
          const nextRef = refPing[slot];
          kernel.s2MetricDown(prevW, prevH, curRef, curRefKind, LUT, nextRef);
          curRef = nextRef; curRefKind = 1;
        }
        const nextB0 = dist0Ping[slot];
        kernel.s2MetricDown(prevW, prevH, curB0, curB0Kind, LUT, nextB0);
        curB0 = nextB0; curB0Kind = 1;
        if (pair) {
          const nextB1 = dist1Ping[slot];
          kernel.s2MetricDown(prevW, prevH, curB1, curB1Kind, LUT, nextB1);
          curB1 = nextB1; curB1Kind = 1;
        }
        prevW = sc.w; prevH = inH;
      }
      sc.have = inEnd;
      sc.ref = {y: inEnd, rows: 0};
      sc.out = sc.out.map(() => ({y: inEnd, rows: 0}));
      if (s < sFrom) continue;
      const end = last ? sc.h : inEnd - 4, place = places[s], [c0, c1, c2] = planes[s] ?? [0, 0, 0];
      const m = cacheModes[s], heldRef = m === true || m === 'y-ms' || m === 'p1', bm = !s ? bMask0 : 0;
      const cm = bandCacheMask(m) | (bm & 1 ? 10240 : chMask << 10) | (bm & 2 ? 16384 : 0);
      const refPtr = heldRef ? 0 : curRef;
      const made = pair && metricBand2
        ? metricBand2(sc.w, sc.h, sc.first, end, inY, inH, refPtr, curRefKind, curB0, curB0Kind, curB1, curB1Kind, LUT, GAUSS, place.scratch0, place.sums0, place.scratch1, place.sums1, c0, c1, c2, cm)
        : metricBand(libjxl, sc.w, sc.h, sc.first, end, inY, inH, refPtr, curRefKind, curB0, curB0Kind, LUT, GAUSS, place.scratch0, place.sums0, c0, c1, c2, cm);
      if (made !== inEnd) throw fault('JXL_INTERNAL', 'ssimulacra2-arithmetic:stream-cascade');
      sc.first = end;
      sc.state[0] = {resident: true, output: 0, sums: new Float64Array(memory.buffer, place.sums0, 18).slice(), ...(pair && {pair: true})};
      if (pair) sc.state[1] = {resident: true, output: 1, sums: new Float64Array(memory.buffer, place.sums1, 18).slice(), pair: true};
    }
    return true;
  } finally { releaseAboveLive(mark); }
};

export const residentScratch = ((typeof __RAPIER_JXL_CAPTURE_PHOTO__ !== 'undefined' && __RAPIER_JXL_CAPTURE_PHOTO__ === true) || (typeof __RAPIER_JXL_UPLOAD__ !== 'undefined' && __RAPIER_JXL_UPLOAD__ === true)) ? null : function residentScratch(arena,place,k) {
  if (!isLiveArena(arena)) throw fault('JXL_INTERNAL', 'ssimulacra2-arithmetic:arena-retired');
  return new Uint8Array(arena.memory.buffer,k ? place.scratch1 : place.scratch0,place.rowBytes).slice();
};

export const pairState = ((typeof __RAPIER_JXL_CAPTURE_PHOTO__ !== 'undefined' && __RAPIER_JXL_CAPTURE_PHOTO__ === true) || (typeof __RAPIER_JXL_UPLOAD__ !== 'undefined' && __RAPIER_JXL_UPLOAD__ === true)) ? null : function pairState(first,second,w) {
  const states = second.states.slice();
  for (let c = 0; c < 3; c++) for (const k of [0,2]) states.set(first.states.subarray((c * 5 + k) * 6 * w,(c * 5 + k + 1) * 6 * w),(c * 5 + k) * 6 * w);
  return {states,sums:second.sums};
};

const BAND_RING = 16, stateAt = (i,w) => (6 * BAND_RING + 8 + i * (BAND_RING + 7) + BAND_RING) * w;
export const bandState = ((typeof __RAPIER_JXL_CAPTURE_PHOTO__ !== 'undefined' && __RAPIER_JXL_CAPTURE_PHOTO__ === true) || (typeof __RAPIER_JXL_UPLOAD__ !== 'undefined' && __RAPIER_JXL_UPLOAD__ === true)) ? null : function bandState({scratch,sums},w) {
  const all = new Float32Array(scratch.buffer,scratch.byteOffset,scratch.byteLength >> 2), states = new Float32Array(15 * 6 * w);
  for (let i = 0; i < 15; i++) states.set(all.subarray(stateAt(i,w),stateAt(i,w) + 6 * w),i * 6 * w);
  return {states,sums};
};

function residentMaskFor(keep, heldBits, mask) {
  if (!keep) return {cachedMs: 0, cachedP1: 0, cMask: 0};
  if (keep === 'p1') {
    const p1 = heldBits & mask, fill = (mask & ~heldBits);
    return {cachedMs: 0, cachedP1: p1, cMask: (p1 << 3) | (fill ? 64 | (fill === 7 ? 0 : fill << 7) : 0)};
  }
  if (keep === 'y-ms') {
    const ms = heldBits & 2 & mask, p1 = heldBits & 5 & mask, fillP1 = (mask & ~heldBits) & 5;
    return {cachedMs: ms, cachedP1: ms | p1, cMask: ms | (p1 << 3) | (fillP1 ? 64 | (fillP1 << 7) : 0)};
  }
  const ms = heldBits & mask;
  return {cachedMs: ms, cachedP1: ms, cMask: ms};
}

export const scaleComplete = ch => ch?.length === 3 && !ch.some(c => !c || c.partial);
const channelCacheBytes = (keep, c, n) => keep === 'p1' ? n * 4 : keep === 'y-ms' ? (c === 1 ? n * 12 : n * 4) : n * 12;

function recordResidentCache(fixed, channels, keep, fullMask, n, boundD = false) {
  if (!fixed || !keep || !channels) return;
  for (let c = 0; c < 3; c++) {
    if ((fullMask & (1 << c)) && !channels[c]) {
      const partial = boundD && c !== 1 && keep === true;
      const entry = {resident: true, bytes: channelCacheBytes(partial ? 'p1' : keep, c, n), partial};
      channels[c] = entry;
      fixed.cacheBytes += entry.bytes;
    }
  }
}

export function scoreBands(a, b0, b1, width, height, g, fixed, libjxl = false, sparse0 = false, startScale = 0, only0 = false, boundD = false, channelMask = 7) {
  const mark = markArena();
  try {
    const startAt = callStart();
    if (b1 && (((typeof __RAPIER_JXL_LIBJXL_S2__ === 'undefined' || __RAPIER_JXL_LIBJXL_S2__ === true) && libjxl) || !metricBand2 || !kernel.s2MetricBand2)) {
      const out0 = scoreBands(a, b0, null, width, height, g, fixed, libjxl, sparse0, startScale, only0, boundD, channelMask);
      let needRef2 = !fixed;
      if (fixed) for (let s = startScale; s < (only0 ? 1 : fixed.scales.length); s++) if (!scaleComplete(fixed.scales[s])) { needRef2 = true; break; }
      const out1 = scoreBands(needRef2 ? a : null, b1, null, width, height, g, fixed, libjxl, sparse0, startScale, only0, boundD, channelMask);
      return [out0, out1];
    }
    const mask = only0 ? (boundD ? 2 : channelMask) : 7, fullMask = only0 && boundD ? 7 : mask;
    const boundBit = only0 ? (boundD ? 10240 : mask !== 7 ? mask << 10 : 0) : 0;
    const dims = [];
    for (let s = 0, sw = width, sh = height; s < (only0 ? 1 : 6); s++) {
      if (!only0 && (sw < 8 || sh < 8)) break;
      if (s) { sw = (sw + 1) >> 1; sh = (sh + 1) >> 1; }
      const ch = fixed?.scales[s] ?? null, keep = fixed ? fixed.sizes[s].keep : false;
      let heldBits = 0;
      for (let c = 0; c < 3; c++) if (ch?.[c]) heldBits |= 1 << c;
      const res = resident?.planes[s] ?? null;
      const {cachedMs, cachedP1, cMask} = res ? residentMaskFor(keep, heldBits, fullMask) : {cachedMs: 0, cachedP1: 0, cMask: 0};
      const activeScale = s >= startScale;
      const needRef = activeScale && ((fullMask & ~cachedP1) !== 0);
      const useSparse = s === 0 && sparse0 && (only0 || scaleComplete(ch) || keep !== true);
      let active = 0;
      for (let c = 0; c < 3; c++) if (fullMask & (1 << c)) active += (cachedMs & (1 << c)) ? 3 : 5;
      const rowBytes = activeScale ? ((needRef ? 48 : 0) + 80 + 24 * active) * sw * 4 : 0;
      dims.push({s, w: sw, h: sh, n: sw * sh, ch, keep, res, cMask: cMask | (useSparse ? 16384 : 0) | boundBit, needRef, rowBytes,
        at: res ? [0, 1, 2].map(c => (fullMask & (1 << c)) && (keep || (heldBits & (1 << c))) ? res[c] : 0) : [0, 0, 0],
        scratch0: 0, sums0: 0, scratch1: 0, sums1: 0});
    }
    let lastRefScale = -1;
    for (let s = startScale; s < dims.length; s++) if (dims[s].needRef) lastRefScale = s;
    const needAnyRef = lastRefScale >= 0;
    const maxBand0 = Math.min(height, BAND_ROWS), maxN0 = width * maxBand0;
    const plan = s2ArenaPlan({base: startAt});
    for (let s = startScale; s < dims.length; s++) {
      const d = dims[s];
      d.scratch0 = plan.take(d.rowBytes); d.sums0 = plan.take(144);
      if (b1) { d.scratch1 = plan.take(d.rowBytes); d.sums1 = plan.take(144); }
    }
    const refBase = needAnyRef ? inArenaRgba(a) : -1;
    const b0Base = inArenaRgba(b0);
    const b1Base = b1 ? inArenaRgba(b1) : -1;
    const refIn0 = needAnyRef && refBase < 0 ? plan.take(inputBytes(a, maxN0)) : 0;
    const dist0In0 = b0Base < 0 ? plan.take(inputBytes(b0, maxN0)) : 0;
    const dist1In0 = b1 && b1Base < 0 ? plan.take(inputBytes(b1, maxN0)) : 0;
    const maxH1 = dims.length > 1 ? Math.ceil(maxBand0 / 2) : 0, maxN1 = dims.length > 1 ? dims[1].w * maxH1 : 0;
    const maxH2 = dims.length > 2 ? Math.ceil(maxH1 / 2) : 0, maxN2 = dims.length > 2 ? dims[2].w * maxH2 : 0;
    const refPing = lastRefScale >= 1 ? [plan.take(maxN1 * 12), maxN2 ? plan.take(maxN2 * 12) : 0] : null;
    const dist0Ping = dims.length > 1 ? [plan.take(maxN1 * 12), maxN2 ? plan.take(maxN2 * 12) : 0] : null;
    const dist1Ping = b1 && dims.length > 1 ? [plan.take(maxN1 * 12), maxN2 ? plan.take(maxN2 * 12) : 0] : null;
    reserve(plan, startAt); copyGauss(g);
    syncTransform((needAnyRef && a?.transform) || b0.transform || b1?.transform || null);
    arithmeticFlag(libjxl);
    const aKind0 = inputKind(a), b0Kind0 = inputKind(b0), b1Kind0 = b1 ? inputKind(b1) : 0;

    for (let y0 = 0; y0 < height; y0 += BAND_ROWS) {
      const y1 = Math.min(height, y0 + BAND_ROWS), last = y1 === height, h0 = y1 - y0, rowOff = y0 * width * 4;
      let curRef = refBase >= 0 ? refBase + rowOff : refIn0;
      let curB0 = b0Base >= 0 ? b0Base + rowOff : dist0In0;
      let curB1 = b1 ? (b1Base >= 0 ? b1Base + rowOff : dist1In0) : 0;
      if (needAnyRef && refBase < 0) writeInputRows(a, refIn0, width, y0, h0);
      if (b0Base < 0) writeInputRows(b0, dist0In0, width, y0, h0);
      if (b1 && b1Base < 0) writeInputRows(b1, dist1In0, width, y0, h0);

      let curRefKind = aKind0, curB0Kind = b0Kind0, curB1Kind = b1Kind0, prevW = width, prevH = h0;
      for (let s = 0; s < dims.length; s++) {
        const d = dims[s], inY = y0 >> s, inEnd = last ? d.h : (y1 >> s), inH = inEnd - inY;
        if (s > 0) {
          const slot = (s - 1) & 1;
          if (s <= lastRefScale) {
            const nextRef = refPing[slot];
            kernel.s2MetricDown(prevW, prevH, curRef, curRefKind, LUT, nextRef);
            curRef = nextRef; curRefKind = 1;
          }
          const nextB0 = dist0Ping[slot];
          kernel.s2MetricDown(prevW, prevH, curB0, curB0Kind, LUT, nextB0);
          curB0 = nextB0; curB0Kind = 1;
          if (b1) {
            const nextB1 = dist1Ping[slot];
            kernel.s2MetricDown(prevW, prevH, curB1, curB1Kind, LUT, nextB1);
            curB1 = nextB1; curB1Kind = 1;
          }
          prevW = d.w; prevH = inH;
        }
        if (s < startScale) continue;
        const first = y0 === 0 ? -4 : inY - 4, end = last ? d.h : inEnd - 4, refPtr = d.needRef ? curRef : 0;
        const made = b1 && metricBand2
          ? metricBand2(d.w, d.h, first, end, inY, inH, refPtr, curRefKind, curB0, curB0Kind, curB1, curB1Kind,
              LUT, GAUSS, d.scratch0, d.sums0, d.scratch1, d.sums1, d.at[0], d.at[1], d.at[2], d.cMask)
          : metricBand(libjxl, d.w, d.h, first, end, inY, inH, refPtr, curRefKind, curB0, curB0Kind,
              LUT, GAUSS, d.scratch0, d.sums0, d.at[0], d.at[1], d.at[2], d.cMask);
        if (made !== inEnd) throw fault('JXL_INTERNAL', 'ssimulacra2-arithmetic:band-cascade');
      }
    }
    const out0 = [], out1 = b1 ? [] : null;
    for (let s = startScale; s < dims.length; s++) {
      const d = dims[s];
      if (d.res) recordResidentCache(fixed, d.ch, d.keep, fullMask, d.n, boundD);
      out0.push({w: d.w, h: d.h, n: d.n, sums: views.f64.slice(d.sums0 >> 3, (d.sums0 >> 3) + 18)});
      if (b1) out1.push({w: d.w, h: d.h, n: d.n, sums: views.f64.slice(d.sums1 >> 3, (d.sums1 >> 3) + 18)});
    }
    return b1 ? [out0, out1] : out0;
  } finally { releaseAboveLive(mark); }
}

export const scoreDualBands = !(typeof __RAPIER_JXL_LIBJXL_S2__ === 'undefined' || __RAPIER_JXL_LIBJXL_S2__ === true) ? null : function scoreDualBands(a, b, width, height, g) {
  const mark = markArena();
  try {
    const startAt = callStart(), plan = s2ArenaPlan({base: startAt}), dims = [];
    for (let w = width, h = height; dims.length < 6 && w >= 8 && h >= 8;) {
      if (dims.length) { w = (w + 1) >> 1; h = (h + 1) >> 1; }
      const rowBytes = (48 + 80 + 24 * 15) * w * 4;
      dims.push({w, h, n: w * h, scratch: [plan.take(rowBytes), plan.take(rowBytes)], sums: [plan.take(144), plan.take(144)]});
    }
    const rows = Math.min(height, BAND_ROWS), inputN = rows * width;
    const inputs = [a, b], kinds = inputs.map(inputKind), source = inputs.map(input => plan.take(inputBytes(input, inputN)));
    const ping = inputs.map((input, i) => {
      const sizes = [1, 2].map(s => dims[s] ? dims[s].w * Math.ceil(rows / (1 << s)) * 12 : 0);
      const first = sizes.map(bytes => bytes ? plan.take(bytes) : 0);
      return [first, kinds[i] === 0 ? sizes.map(bytes => bytes ? plan.take(bytes) : 0) : first];
    });
    const libLut = plan.take(1024);
    reserve(plan, startAt); copyGauss(g); syncTransform(null); syncArithmetic(false);
    kernel.s2LibjxlInit(libLut);
    const lut = [LUT, libLut];
    for (let y = 0; y < height; y += BAND_ROWS) {
      const until = Math.min(height, y + BAND_ROWS), last = until === height;
      for (let i = 0; i < 2; i++) writeInputRows(inputs[i], source[i], width, y, until - y);
      const current = source.map(at => [at, at]);
      let prevW = width, prevH = until - y;
      for (let s = 0; s < dims.length; s++) {
        const d = dims[s], inY = y >> s, inEnd = last ? d.h : until >> s, inH = inEnd - inY;
        if (s) {
          const slot = (s - 1) & 1;
          for (let i = 0; i < 2; i++) {
            const kind = s === 1 ? kinds[i] : 1;
            kernel.s2MetricDown(prevW, prevH, current[i][0], kind, LUT, ping[i][0][slot]);
            if (ping[i][1] !== ping[i][0]) kernel.s2MetricDown(prevW, prevH, current[i][1], kind, libLut, ping[i][1][slot]);
            for (let k = 0; k < 2; k++) current[i][k] = ping[i][k][slot];
          }
        }
        const first = y === 0 ? -4 : inY - 4, end = last ? d.h : inEnd - 4;
        const made = runWithFused(kernel.s2MetricBandDual, [d.w, d.h, first, end, inY, inH,
          current[0][0], current[1][0], current[0][1], current[1][1], s ? 1 : kinds[0], s ? 1 : kinds[1],
          ...lut, GAUSS, d.scratch[0], d.sums[0], d.scratch[1], d.sums[1]]);
        if (made !== inEnd) throw fault('JXL_INTERNAL', 'ssimulacra2-arithmetic:dual-band');
        prevW = d.w; prevH = inH;
      }
    }
    return [0, 1].map(k => dims.map(d => ({w: d.w, h: d.h, n: d.n,
      sums: views.f64.slice(d.sums[k] >> 3, (d.sums[k] >> 3) + 18)})));
  } finally { releaseAboveLive(mark); }
}

export function scoreScale0Bands(a, b0, b1, w, h, g, fixed, libjxl = false, sparse0 = false, boundD = false, channelMask = 7) {
  const r = scoreBands(a, b0, b1, w, h, g, fixed, libjxl, sparse0, 0, true, boundD, channelMask);
  return b1 ? [r[0][0].sums, r[1][0].sums] : r[0].sums;
}

export function scaleSums(a,b,w,h,g,channels,keep,_colors,channel = null,terms = null,scale = 0,libjxl = false,sparse0 = false,boundD = false) {
  const mark = markArena();
  try {
    const startAt = callStart();
    const mask = boundD ? 2 : channel === null ? 7 : 1 << channel;
    const sparseBit = sparse0 && !terms ? 16384 : 0, boundBit = boundD && !terms ? 8192 : 0;
    let heldBits = 0;
    for (let c = 0; c < 3; c++) if (channels?.[c]) heldBits |= 1 << c;
    const planes = resident?.planes[scale] ?? null;
    if (planes) return residentSums(a,b,w,h,g,channels,keep,mask,heldBits,terms,planes,libjxl,sparseBit | boundBit,boundD,startAt);
    const plan = ssimulacra2Layout(w,h,{channels:boundD ? 7 : mask,cached:heldBits,retain:keep ? (boundD ? 7 : mask) : 0,map:!!terms,
      referenceRgba:!!a?.rgba,distortedRgba:!!b.rgba,base:startAt});
    const n = plan.pixels;
    reserve(plan, startAt); copyGauss(g); syncTransform(null);
    writeInput(a,plan.reference,n); writeInput(b,plan.distorted,n);
    for (let c = 0; c < 3; c++) if (plan.caches[c] && channels?.[c])
      for (const [k,key] of ['p1','mu1','s11'].entries())
        if (channels[c][key]) new Float32Array(memory.buffer,plan.caches[c] + k * n * 4,n).set(channels[c][key]);
    arithmeticFlag(libjxl);
    wholeScale(w,h,mask,plan.reference,a?.rgba ? 0 : 1,plan.distorted,b.rgba ? 0 : 1,
      ...plan.caches,plan.cachedMask | sparseBit | boundBit,plan.scratch,plan.terms,plan.edgeTerms,plan.sums);
    if (terms) {
      terms.d.set(new Float64Array(memory.buffer,plan.terms,n));
      terms.dd.set(new Float64Array(memory.buffer,plan.edgeTerms,n));
    }
    return [0,1,2].map(c => ({sums:views.f64.slice((plan.sums >> 3) + c * 6,(plan.sums >> 3) + (c + 1) * 6),
      reference:keep && (mask & (1 << c)) && !channels?.[c]
        ? Object.fromEntries(['p1','mu1','s11'].map((key,k) => [key,new Float32Array(memory.buffer,plan.caches[c] + k * n * 4,n).slice()]))
        : null}));
  } finally { releaseAboveLive(mark); }
}

function residentSums(a,b,w,h,g,channels,keep,mask,heldBits,terms,planes,libjxl,extraMask = 0,boundD = false,startAt = callStart()) {
  const fullMask = boundD ? 7 : mask;
  const {cachedMs, cachedP1, cMask} = residentMaskFor(keep, heldBits, fullMask);
  const plan = ssimulacra2Layout(w,h,{channels:fullMask,cached:cachedMs,cachedP1,map:!!terms,referenceRgba:!!a?.rgba,distortedRgba:!!b.rgba,
    base:startAt,resident:true});
  const n = plan.pixels;
  reserve(plan, startAt); copyGauss(g); syncTransform(null);
  writeInput(a,plan.reference,n); writeInput(b,plan.distorted,n);
  const at = [0,1,2].map(c => fullMask & (1 << c) && (keep || heldBits & (1 << c)) ? planes[c] : 0);
  arithmeticFlag(libjxl);
  wholeScale(w,h,mask,plan.reference,a?.rgba ? 0 : 1,plan.distorted,b.rgba ? 0 : 1,
    ...at,cMask | extraMask,plan.scratch,plan.terms,plan.edgeTerms,plan.sums);
  if (terms) {
    terms.d.set(new Float64Array(memory.buffer,plan.terms,n));
    terms.dd.set(new Float64Array(memory.buffer,plan.edgeTerms,n));
  }
  return [0,1,2].map(c => ({sums:views.f64.slice((plan.sums >> 3) + c * 6,(plan.sums >> 3) + (c + 1) * 6),
    reference:keep && (fullMask & (1 << c)) && !channels?.[c]
      ? {resident:true,bytes:channelCacheBytes(boundD && c !== 1 && keep === true ? 'p1' : keep, c, n), partial: boundD && c !== 1 && keep === true}
      : null}));
}

export function gaussianCoefficients(gauss) {
  if (!(typeof __RAPIER_JXL_LIBJXL_S2__ === 'undefined' || __RAPIER_JXL_LIBJXL_S2__ === true)) return {radius: gauss.radius, taps: Float32Array.from(gauss.taps)};
  const f32 = Math.fround;
  return {radius: gauss.radius, taps: Float32Array.from(gauss.taps), n2: gauss.n2.map(f32), d1: gauss.d1.map(f32),
    coefficients: gauss.d1.map((d, i) => {
      const n = gauss.n2[i], d2 = d * d;
      return {input: [n, -d * n, d2 * n - n, -d2 * d * n + 2 * d * n].map(f32),
        previous: [-d, d2 - 1, -d2 * d + 2 * d, d2 * d2 - 3 * d2 + 1].map(f32),
        previous2: [-1, d, -d2 + 1, d2 * d - 2 * d].map(f32)};
    })};
}
