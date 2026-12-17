// SPDX-License-Identifier: MIT
import {journalFact, FACTS} from './step-journal.mjs';
import {inCall, onCallEnd} from './call-scope.mjs';
import {kernelInstance, arenaHolder, takeArena, growArena, kernelsSupported, ARENA_FLOOR, arenaTop} from './kernel-runtime.mjs';
import {align16} from './kernel-call.mjs';
import {wasmRequired} from './capture-wasm-error.mjs';
let screenMemo = /* @__PURE__ */ new WeakMap();
onCallEnd(() => { screenMemo = new WeakMap(); }, () => { screenMemo = new WeakMap(); });
function screenEntry(rgba, width, height) {
  if (!true || !inCall() || !(rgba && typeof rgba === 'object')) return null;
  let e = screenMemo.get(rgba);
  if (!e || e.width !== width || e.height !== height) screenMemo.set(rgba, e = {width, height});
  return e;
}
export const CAPTURE_FLAT = 64;
export function flatSamples(rgba, width, height, min = 0, stride = width, x0 = 0, y0 = 0, from = 0, to = 256) {
  if (width < 32 || height < 32) return 0;
  const memo = min === 0 && stride === width && !x0 && !y0 && from === 0 && to === 256 ? screenEntry(rgba, width, height) : null;
  const visible = arguments[9] === true;
  const memoKey = visible ? 'flatVisible' : 'flat';
  if (memo && memo[memoKey] !== undefined) return memo[memoKey];
  const flags = stride === width && !x0 && !y0 ? journalFact(rgba, FACTS)?.flats : undefined;
  let flat = 0;
  for (let s = from; s < to; s++) {
    const f = flags ? flags[s] : flatSampleAt(rgba, width, height, s, stride, x0, y0);
    flat += visible ? ((f & (FLAT | HOLE)) === FLAT ? 1 : 0) : f & FLAT;
    if (flat + 255 - s < min) return 0;
  }
  if (memo) memo[memoKey] = flat;
  return flat;
}
export function sharedFlatSamples(rgba, width, height) {
  if (width < 32 || height < 32) return 0;
  const memo = screenEntry(rgba, width, height);
  if (memo && memo.shared !== undefined) return memo.shared;
  const flags = journalFact(rgba, FACTS)?.flats, seen = new Map();
  for (let s = 0; s < 256; s++) {
    if (!((flags ? flags[s] : flatSampleAt(rgba, width, height, s)) & FLAT)) continue;
    const p = (flatSampleY(height, s) * width + flatSampleX(width, s)) * 4;
    const color = (rgba[p] << 24 | rgba[p + 1] << 16 | rgba[p + 2] << 8 | rgba[p + 3]) >>> 0;
    seen.set(color, (seen.get(color) ?? 0) + 1);
  }
  let shared = 0;
  for (const n of seen.values()) if (n > 1) shared += n;
  if (memo) memo.shared = shared;
  return shared;
}
export const flatSampleX = (width, s) => Math.min(width - 2, Math.floor((((s % 16) * 16 + ((s * 13) & 15)) * width) / 256));
export const flatSampleY = (height, s) => Math.min(height - 2, Math.floor((((s >> 4) * 16 + ((s * 7) & 15)) * height) / 256));
export const FLAT = 1, HOLE = 2;
export function flatSampleAt(rgba, width, height, s, stride = width, x0 = 0, y0 = 0, row0 = 0) {
  const x = flatSampleX(width, s), y = flatSampleY(height, s);
  const p = ((y0 + y - row0) * stride + x0 + x) * 4, q = p + 4, r = p + stride * 4;
  return (rgba[p] === rgba[q] && rgba[p + 1] === rgba[q + 1] && rgba[p + 2] === rgba[q + 2] && rgba[p + 3] === rgba[q + 3] &&
    rgba[p] === rgba[r] && rgba[p + 1] === rgba[r + 1] && rgba[p + 2] === rgba[r + 2] && rgba[p + 3] === rgba[r + 3] ? FLAT : 0) |
    (!(rgba[p + 3] | rgba[q + 3] | rgba[r + 3]) ? HOLE : 0);
}
export function screenFromFlags(flags) {
  let flat = 0, shown = 0, shownFlat = 0;
  for (let s = 0; s < 256; s++) {
    const f = flags[s];
    flat += f & FLAT;
    if (!(f & HOLE)) { shown++; shownFlat += f & FLAT; }
  }
  return shown >= 16 ? shownFlat * 4 >= shown * 3 : flat >= 192;
}
export function screenLike(rgba, width, height) {
  if (width < 32 || height < 32) return false;
  const memo = screenEntry(rgba, width, height);
  if (memo && memo.screen !== undefined) return memo.screen;
  const flags = new Uint8Array(256);
  const journal = journalFact(rgba, FACTS)?.flats;
  for (let s = 0; s < 256; s++) flags[s] = journal ? journal[s] : flatSampleAt(rgba, width, height, s);
  const ans = screenFromFlags(flags);
  if (memo) memo.screen = ans;
  return ans;
}
export function flatSurround(rgba, width, height) {
  if (width < 32 || height < 32) return false;
  const memo = screenEntry(rgba, width, height);
  if (memo && memo.surround !== undefined) return memo.surround;
  const flags = journalFact(rgba, FACTS)?.flats;
  let flat = 0;
  for (let s = 0; s < 256; s++) if ((flags ? flags[s] : flatSampleAt(rgba, width, height, s)) & FLAT) flat++;
  const ans = flat >= 192;
  if (memo) memo.surround = ans;
  return ans;
}

const TILE = 256, TILES_SCRATCH = 65536;
let tileEngine = null, tileHolder = null, tileBuf = null, tileU8 = null;
function syncTileArena() {
  if (!tileEngine || tileBuf === tileEngine.memory.buffer) return;
  tileBuf = tileEngine.memory.buffer;
  tileU8 = new Uint8Array(tileBuf);
}
export function tilesFit(data, width, height) {
  if (!data || data.BYTES_PER_ELEMENT !== 1 || width < 1 || height < 1 || data.length !== width * height * 4) return false;
  const memo = screenEntry(data, width, height);
  if (memo && memo.tiles !== undefined) return memo.tiles;
  if (!tileEngine) {
    if (!kernelsSupported()) throw wasmRequired();
    tileEngine = kernelInstance();
    tileHolder ??= arenaHolder(() => {}, syncTileArena, syncTileArena, () => { tileEngine = tileBuf = tileU8 = null; });
  }
  takeArena(tileHolder);
  const scratchAt = arenaTop() > ARENA_FLOOR ? align16(arenaTop()) : TILES_SCRATCH, pixelsAt = scratchAt + 65552;
  const across = Math.ceil(width / TILE), tiles = across * Math.ceil(height / TILE);
  const stripBytes = Math.min(TILE, height) * width * 4;
  if (pixelsAt + stripBytes > tileEngine.memory.buffer.byteLength) growArena(pixelsAt + stripBytes);
  syncTileArena();
  tileU8.fill(0, scratchAt, scratchAt + 32768);
  new Uint32Array(tileBuf, scratchAt + 65536, 1)[0] = 0;
  let fit = 0, checked = 0, ans = false;
  for (let ty = 0; ty < height; ty += TILE) {
    const rows = Math.min(TILE, height - ty), rowOff = ty * width * 4;
    tileU8.set(data.subarray(rowOff, rowOff + rows * width * 4), pixelsAt);
    const step = tileEngine.exports.tilesFitStrip(pixelsAt, width, rows, fit, checked, tiles, scratchAt);
    if (step === 1) { ans = true; break; }
    if (step < 0) { ans = false; break; }
    fit = step >>> 1;
    checked += across;
  }
  if (memo) memo.tiles = ans;
  return ans;
}

export const screenFlatShortCircuit = () =>
  (typeof __RAPIER_JXL_TEACH__ === 'undefined' || __RAPIER_JXL_TEACH__ === true) &&
  globalThis.__RAPIER_JXL_SCREEN_FLAT_SHORT_CIRCUIT === true;

export const screenCardPeel = () =>
  (typeof __RAPIER_JXL_TEACH__ === 'undefined' || __RAPIER_JXL_TEACH__ === true) &&
  globalThis.__RAPIER_JXL_SCREEN_CARD_PEEL === true;
