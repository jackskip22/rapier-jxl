// SPDX-License-Identifier: MIT
import {fault} from './fault.mjs';
import {RECON_MARGIN, SCORE_RECON_ROWS, SCORE_BAND_ROWS} from './band-geometry.mjs';
export {SCORE_BAND_ROWS};
export const scoreBandEdge = (k, height, stepRows = SCORE_BAND_ROWS) => Math.min(height, k ? k * stepRows + RECON_MARGIN : 0);
export const scoreBandCount = (height, stepRows = SCORE_BAND_ROWS) => Math.max(1, Math.ceil((height - RECON_MARGIN) / stepRows));
const SOURCE_ABOVE = 144, SOURCE_BELOW = 144;
const bandSourceRows = (y0, height, stepRows = SCORE_BAND_ROWS) => {
  const start = Math.floor(y0 / stepRows) * stepRows;
  return [Math.max(0, start - SOURCE_ABOVE), Math.min(height, start + stepRows + SOURCE_BELOW)];
};

export function scoreBandCapacity(width, height, alpha = false, stepRows = SCORE_BAND_ROWS) {
  const reconRows = stepRows + 4 * 64, srcRows = stepRows + SOURCE_ABOVE + SOURCE_BELOW;
  const w = Math.ceil(width / 8) * 8, h = Math.min(Math.ceil(height / 8) * 8, reconRows), p = w * h, blocks = p / 64;
  const tiles = Math.ceil(w / 64) * Math.ceil(h / 64), sourceBytes = 4 * width * Math.min(height, srcRows);
  return {sourceBytes, inputBytes: sourceBytes + (alpha ? 4 * p : 0) + 40 * blocks + 8 * tiles + 65536,
    outputBytes: 4 * width * scoreBandEdge(1, height, stepRows)};
}

function activeBytes({width, height, y0, y1, rated, stepRows = SCORE_BAND_ROWS}) {
  const k = Math.floor(y0 / stepRows);
  const edge = rated ? i => Math.min(height, i * stepRows) : i => scoreBandEdge(i, height, stepRows);
  if (!Number.isSafeInteger(y0) || y0 < 0 || y0 >= height || y0 !== edge(k) || y1 !== edge(k + 1))
    throw fault('JXL_INTERNAL', 'photo-band-storage:band');
  return 4 * width * (y1 - y0);
}

const byteView = (view, length, bytes) => view instanceof Uint8Array && view.byteOffset === 0 && view.length === length &&
  view.buffer instanceof ArrayBuffer && view.buffer.byteLength === bytes;

export const s2cPartMatches = (part, {yOnly, meter, terms}) => !!part && part.meter === meter && part.yOnly === !!yOnly && part.terms === terms;

export function scoreBandReply(task, result) {
  if (!result) return false;
  const {inputBytes, outputBytes} = scoreBandCapacity(task.width, task.height, !!task.alpha, task.stepRows ?? SCORE_BAND_ROWS), bytes = activeBytes(task);
  const {input, pack, own, s2cPart, s2cParts} = result;
  const partOk = part => part?.buffer instanceof ArrayBuffer && s2cPartMatches(part, task.s2c);
  if (task.s2c) {
    if (task.recipe?.scaleOptions) {
      if (!Array.isArray(s2cParts) || s2cParts.length !== task.recipe.scaleOptions.length || !s2cParts.every(partOk)) return false;
    } else if (!partOk(s2cPart)) return false;
  }
  return input instanceof ArrayBuffer && input.byteLength === inputBytes && byteView(pack, bytes, outputBytes) &&
    byteView(own, bytes, outputBytes) && pack.buffer !== own.buffer && pack.buffer !== input && own.buffer !== input;
}

export function scoreBandTransfers(task) {
  const stepRows = task.stepRows ?? SCORE_BAND_ROWS;
  const {input, rows, into, width, height, y0, y1, recipe} = task, {inputBytes, outputBytes} = scoreBandCapacity(width, height, !!task.alpha, stepRows);
  const [top, end] = bandSourceRows(y0, height, stepRows), bytes = activeBytes(task);
  const hasShared = !!(recipe?.sharedDct || recipe?.sharedPlanes);
  const expectTop = hasShared && task.s2c ? y0 : top;
  const expectRows = hasShared ? (task.s2c ? (y1 - y0) * width * 4 : 0) : (end - top) * width * 4;
  if (!(input instanceof ArrayBuffer) || input.byteLength !== inputBytes || task.top !== expectTop ||
      !byteView(rows, expectRows, inputBytes) || rows.buffer !== input ||
      !byteView(into?.package, bytes, outputBytes) || !byteView(into?.native, bytes, outputBytes) ||
      into.package.buffer === into.native.buffer || into.package.buffer === input || into.native.buffer === input)
    throw fault('JXL_INTERNAL', 'photo-band-storage:slabs');
  const check = value => {
    if (ArrayBuffer.isView(value)) {
      if (value.buffer !== input && !(typeof SharedArrayBuffer === 'function' && value.buffer instanceof SharedArrayBuffer))
        throw fault('JXL_INTERNAL', 'photo-band-storage:view');
    } else if (value && typeof value === 'object') for (const child of Object.values(value)) check(child);
  };
  check(recipe);
  return [input, into.package.buffer, into.native.buffer];
}

export function scoreBandStorage(width, height, count, recipeAt, alpha = false, stepRows = SCORE_BAND_ROWS, maxScales = 1) {
  const {sourceBytes, inputBytes, outputBytes} = scoreBandCapacity(width, height, alpha, stepRows);
  if (![width, height, count, inputBytes, outputBytes].every(n => Number.isSafeInteger(n) && n > 0) || count > Math.ceil(height / stepRows) * maxScales)
    throw fault('JXL_INTERNAL', 'photo-band-storage:geometry');
  const inputs = Array.from({length: count}, () => new ArrayBuffer(inputBytes));
  const outputs = Array.from({length: count + 1}, () => ({pack: new ArrayBuffer(outputBytes), own: new ArrayBuffer(outputBytes)}));
  const pending = new Map(), held = new Map();
  let closed = false;
  const open = () => { if (closed) throw fault('JXL_INTERNAL', 'photo-band-storage:closed'); };
  const entry = task => {
    open();
    const value = pending.get(task);
    if (!value) throw fault('JXL_INTERNAL', 'photo-band-storage:task');
    return value;
  };
  const hold = (task, result) => {
    const pair = entry(task);
    pending.delete(task);
    inputs.push(result.input);
    pair.pack = result.pack.buffer; pair.own = result.own.buffer;
    held.set(result, pair);
    return result;
  };
  return {count, alpha, stepRows, maxScales, inputBytes, outputBytes,
    take({data, recipe, look, y0, y1, rated = false, s2c = null, extraOptions = null}) {
      open();
      const bytes = activeBytes({width, height, y0, y1, rated, stepRows});
      if (!inputs.length || !outputs.length) throw fault('JXL_INTERNAL', 'photo-band-storage:slots');
      const input = inputs.pop(), pair = outputs.pop();
      try {
        const canShare = typeof SharedArrayBuffer === 'function' && (recipe.base?.dctPack?.planes?.[0]?.buffer instanceof SharedArrayBuffer || recipe.base?.planes?.[0]?.buffer instanceof SharedArrayBuffer);
        const s2cRows = canShare && s2c ? (y1 - y0) * width * 4 : 0;
        let at = canShare ? s2cRows : sourceBytes;
        const allocate = (Type, length) => {
          const size = Type.BYTES_PER_ELEMENT;
          if (!Number.isSafeInteger(length) || length < 0 || ![1, 2, 4, 8].includes(size))
            throw fault('JXL_INTERNAL', 'photo-band-storage:type');
          at = Math.ceil(at / size) * size;
          const end = at + length * size;
          if (!Number.isSafeInteger(end) || end > inputBytes) throw fault('JXL_INTERNAL', 'photo-band-storage:overflow');
          const out = new Type(input, at, length); at = end;
          return out;
        };
        const [top, end] = bandSourceRows(y0, height, stepRows), builtRecipe = recipeAt(recipe, y0, y1, allocate, undefined, extraOptions);
        const hasShared = !!(builtRecipe.sharedDct || builtRecipe.sharedPlanes);
        const rowTop = hasShared && s2c ? y0 : top;
        const rowEnd = hasShared && s2c ? y1 : end;
        const needRows = !hasShared || !!s2c;
        const rows = new Uint8Array(input, 0, needRows ? (rowEnd - rowTop) * width * 4 : 0);
        if (needRows) rows.set(data.subarray(rowTop * width * 4, rowEnd * width * 4));
        const task = {kind: 'score-band', look, ...(stepRows !== SCORE_BAND_ROWS && {stepRows}), ...(rated && {rated}), ...(s2c && {s2c}), ...(alpha && {alpha: true}), input, rows, recipe: builtRecipe, top: rowTop, width, height, y0, y1,
          into: {package: new Uint8Array(pair.pack, 0, bytes), native: new Uint8Array(pair.own, 0, bytes)}};
        pending.set(task, pair);
        return task;
      } catch (error) { inputs.push(input); outputs.push(pair); throw error; }
    },
    receive(task, result) {
      entry(task);
      if (!scoreBandReply(task, result)) throw fault('JXL_INTERNAL', 'photo-band-storage:reply');
      return hold(task, result);
    },
    release(result) {
      open();
      const pair = held.get(result);
      if (!pair) throw fault('JXL_INTERNAL', 'photo-band-storage:output');
      held.delete(result); outputs.push(pair);
    },
    lost(task) {
      const pair = entry(task), bytes = activeBytes({...task, stepRows});
      const input = task.input.byteLength === inputBytes ? task.input : new ArrayBuffer(inputBytes);
      if (pair.pack.byteLength !== outputBytes) pair.pack = new ArrayBuffer(outputBytes);
      if (pair.own.byteLength !== outputBytes) pair.own = new ArrayBuffer(outputBytes);
      return hold(task, {input, pack: new Uint8Array(pair.pack, 0, bytes), own: new Uint8Array(pair.own, 0, bytes)});
    },
    destroy() { closed = true; inputs.length = outputs.length = 0; pending.clear(); held.clear(); },
  };
}
