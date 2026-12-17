// SPDX-License-Identifier: MIT
export const STRIP_ROWS = 512;
export const HALO_ROWS = 48;
export const TOP_LEVEL = 3;
export const PUSH_ROWS = 64;

const integer = (n, low, high, name) => {
  if (!Number.isSafeInteger(n) || n < low || n > high) throw new RangeError(name);
  return n;
};
function dimensions(width, height) {
  integer(width, 1, 0x7fffffff, 'width');
  integer(height, 1, 0x7fffffff, 'height');
  integer(width * height * 4, 1, Number.MAX_SAFE_INTEGER, 'RGBA size');
}
export function copyStripLayout(layout, width, height) {
  dimensions(width, height);
  integer(layout?.pyrHeight, 0, 30, 'pyrHeight');
  if (!Array.isArray(layout.shapes) || layout.shapes.length !== layout.pyrHeight + 1) throw new TypeError('shapes');
  const shapes = layout.shapes.map((shape, level) => {
    if (!Array.isArray(shape) || shape.length !== 2 ||
        shape[0] !== Math.ceil(height / 2 ** level) || shape[1] !== Math.ceil(width / 2 ** level)) {
      throw new RangeError('shapes must be the supplied half-resolution pyramid dimensions');
    }
    return Object.freeze([...shape]);
  });
  return Object.freeze({pyrHeight: layout.pyrHeight, shapes: Object.freeze(shapes)});
}
export function copyStripOptions(options = {}) {
  const seen = new Set();
  const copy = value => {
    if (value === undefined || value === null || typeof value === 'string' || typeof value === 'boolean') return value;
    if (typeof value === 'number' && Number.isFinite(value)) return value;
    if (typeof value !== 'object' || seen.has(value)) throw new TypeError('strip options must be finite plain data');
    if (!Array.isArray(value) && Object.getPrototypeOf(value) !== Object.prototype) throw new TypeError('strip options must be plain data');
    seen.add(value);
    const out = Array.isArray(value) ? value.map(copy) : Object.fromEntries(Object.entries(value).map(([k, v]) => [k, copy(v)]));
    seen.delete(value);
    return Object.freeze(out);
  };
  if (!options || Array.isArray(options) || Object.getPrototypeOf(options) !== Object.prototype) throw new TypeError('options');
  if (Object.hasOwn(options, 'rows') || Object.hasOwn(options, 'top') || Object.hasOwn(options, 'bottom')) throw new TypeError('rows, top and bottom are owned by strip orchestration');
  if (Object.hasOwn(options, 'bandRows') && options.bandRows !== PUSH_ROWS) throw new RangeError('bandRows is owned at 64');
  return copy(options);
}
export function stripSpan(width, height, from, to) {
  dimensions(width, height);
  integer(from, 0, height - 1, 'from');
  if (from % STRIP_ROWS !== 0 || to !== Math.min(height, from + STRIP_ROWS)) throw new RangeError('fixed 512-row strip bounds');
  const inputY0 = Math.max(0, from - HALO_ROWS), inputY1 = Math.min(height, to + HALO_ROWS);
  const rowBytes = width * 4, planeBytes = (inputY1 - inputY0) * rowBytes;
  integer(planeBytes * 2, 1, Number.MAX_SAFE_INTEGER, 'strip input size');
  return {width, height, from, to, inputY0, inputY1, rowBytes, planeBytes, inputBytes: planeBytes * 2};
}
export function stripRanges(height) {
  integer(height, 1, 0x7fffffff, 'height');
  const ranges = [];
  for (let from = 0; from < height; from += STRIP_ROWS) ranges.push({from, to: Math.min(height, from + STRIP_ROWS)});
  return ranges;
}
function byteRows(value, bytes, name) {
  if (!(value instanceof Uint8Array || value instanceof Uint8ClampedArray) || value.byteLength !== bytes) throw new TypeError(name);
}
function descriptor(value, requirePayload = false) {
  const span = stripSpan(value.width, value.height, value.from, value.to);
  const layout = copyStripLayout(value.layout, value.width, value.height);
  if (layout.pyrHeight <= TOP_LEVEL) throw new RangeError('whole-picture backend required for pyrHeight <= 3');
  if (value.inputY0 !== span.inputY0 || value.inputY1 !== span.inputY1) throw new RangeError('halo span');
  const views = value.views ?? 1, maskLengths = value.maskLengths ?? [];
  if ((views !== 1 && views !== 2) || !Array.isArray(maskLengths) || (maskLengths.length && maskLengths.length !== TOP_LEVEL) ||
      !maskLengths.every(n => Number.isSafeInteger(n) && n > 0)) throw new RangeError('strip views or masks');
  const inputBytes = span.planeBytes * (1 + views) + maskLengths.reduce((sum, n) => sum + n, 0);
  if (requirePayload && (value.kind !== 'unified-meter-strip' || value.version !== 1 || value.inputBytes !== inputBytes ||
      !(value.payload instanceof ArrayBuffer) || value.payload.byteLength !== inputBytes)) throw new TypeError('owned strip payload');
  return {span, layout, views, maskLengths, inputBytes};
}
export function makeStripTask({referenceRows, pictureRows, pictureRows2 = null, masks = null, wantMasks = false,
  width, height, from, to, inputY0, inputY1, layout, options = {}}) {
  const views = pictureRows2 ? 2 : 1, maskLengths = masks ? masks.map(m => m?.length) : [];
  const checked = descriptor({width, height, from, to, inputY0, inputY1, layout, views, maskLengths}), n = checked.span.planeBytes;
  byteRows(referenceRows, n, 'referenceRows');
  byteRows(pictureRows, n, 'pictureRows');
  if (pictureRows2) byteRows(pictureRows2, n, 'pictureRows2');
  const payload = new ArrayBuffer(checked.inputBytes), bytes = new Uint8Array(payload);
  bytes.set(referenceRows); bytes.set(pictureRows, n);
  if (pictureRows2) bytes.set(pictureRows2, 2 * n);
  let at = (1 + views) * n;
  for (const m of masks ?? []) { if (!(m instanceof Uint8Array)) throw new TypeError('masks'); bytes.set(m, at); at += m.length; }
  return Object.freeze({kind: 'unified-meter-strip', version: 1, width, height, from, to, inputY0, inputY1,
    inputBytes: checked.inputBytes, payload, layout: checked.layout, options: copyStripOptions(options),
    views, maskLengths: Object.freeze(maskLengths), wantMasks: !!wantMasks && !masks});
}
export function pictureStripRows(reference, picture, width, height, from, to, layout, options = {}) {
  dimensions(width, height);
  byteRows(reference, width * height * 4, 'reference');
  byteRows(picture, width * height * 4, 'picture');
  const span = stripSpan(width, height, from, to);
  return {width, height, from, to, inputY0: span.inputY0, inputY1: span.inputY1, layout, options,
    referenceRows: reference.subarray(span.inputY0 * span.rowBytes, span.inputY1 * span.rowBytes),
    pictureRows: picture.subarray(span.inputY0 * span.rowBytes, span.inputY1 * span.rowBytes)};
}
export function stripWireTask(task) {
  descriptor(task, true);
  return {kind: task.kind, version: task.version, width: task.width, height: task.height, from: task.from, to: task.to,
    inputY0: task.inputY0, inputY1: task.inputY1, inputBytes: task.inputBytes, payload: task.payload,
    layout: task.layout, options: task.options, views: task.views ?? 1, maskLengths: task.maskLengths ?? [], wantMasks: !!task.wantMasks};
}
export function stripTransfers(task) {
  descriptor(task, true);
  return [task.payload];
}
function rowRange(part, layout, level) {
  const first = part.from >> level;
  const end = part.to === part.height ? layout.shapes[level][0] : part.to >> level;
  return {first, end, count: end - first};
}
function ownedFinite(value, Type, length, owners, forbidden) {
  if (!(value instanceof Type) || value.length !== length || value.byteOffset !== 0 ||
      !(value.buffer instanceof ArrayBuffer) || value.buffer.byteLength !== value.byteLength ||
      owners.has(value.buffer) || forbidden.has(value.buffer)) throw new TypeError('independent owned reply array');
  for (let i = 0; i < value.length; i++) if (!Number.isFinite(value[i])) throw new TypeError('finite row or coarse sample');
  owners.add(value.buffer);
}
export function assertStripPart(task, part, forbiddenBuffers = []) {
  const {layout, views} = descriptor(task);
  if (!part || part.from !== task.from || part.to !== task.to || part.y !== (task.from >> TOP_LEVEL) ||
      !Array.isArray(part.rowSums) || part.rowSums.length !== TOP_LEVEL) throw new TypeError('strip reply coordinates');
  const owners = new Set(), forbidden = new Set(forbiddenBuffers);
  const coarse = rowRange(task, layout, TOP_LEVEL), samples = 3 * coarse.count * layout.shapes[TOP_LEVEL][1];
  const totals = sums => { for (let level = 0; level < TOP_LEVEL; level++) ownedFinite(sums[level], Float64Array, 3 * rowRange(task, layout, level).count, owners, forbidden); };
  const columns = task.options?.poolTiles?.xs?.length ?? 0;
  const tileTotals = cols => {
    if (!Array.isArray(cols) || cols.length !== TOP_LEVEL) throw new TypeError('strip reply tile totals');
    cols.forEach((level, b) => {
      if (!Array.isArray(level) || level.length !== columns) throw new TypeError('strip reply tile totals');
      for (const rows of level) ownedFinite(rows, Float64Array, 3 * rowRange(task, layout, b).count, owners, forbidden);
    });
  };
  ownedFinite(part.ref, Float32Array, samples, owners, forbidden);
  ownedFinite(part.dist, Float32Array, samples, owners, forbidden);
  totals(part.rowSums);
  if (columns) tileTotals(part.tileRows);
  if (views === 2) {
    if (!Array.isArray(part.rowSums2) || part.rowSums2.length !== TOP_LEVEL) throw new TypeError('strip reply second view');
    ownedFinite(part.dist2, Float32Array, samples, owners, forbidden);
    totals(part.rowSums2);
    if (columns) tileTotals(part.tileRows2);
  }
  if (part.masks !== undefined) {
    if (!task.wantMasks || !Array.isArray(part.masks) || part.masks.length !== TOP_LEVEL) throw new TypeError('strip reply masks');
    for (const m of part.masks) ownedFinite(m, Uint8Array, m?.length, owners, forbidden);
  }
  return part;
}
export function stripReplyValid(task, part) {
  if (part === undefined) return true;
  try { assertStripPart(task, part); return true; } catch { return false; }
}
export function stripReplyTransfers(part) {
  return part === undefined ? [] : [part.ref.buffer, part.dist.buffer, ...part.rowSums.map(rows => rows.buffer),
    ...(part.dist2 ? [part.dist2.buffer, ...part.rowSums2.map(rows => rows.buffer)] : []), ...(part.masks ?? []).map(m => m.buffer),
    ...[part.tileRows, part.tileRows2].flatMap(cols => (cols ?? []).flat().map(rows => rows.buffer))];
}
export function runStripRows(value, backend) {
  const {span, views} = descriptor(value), two = views === 2;
  byteRows(value.referenceRows, span.planeBytes, 'referenceRows');
  byteRows(value.pictureRows, span.planeBytes, 'pictureRows');
  if (two) byteRows(value.pictureRows2, span.planeBytes, 'pictureRows2');
  if (typeof backend?.unifiedMeterBands !== 'function') return undefined;
  const options = copyStripOptions(value.options);
  const stream = backend.unifiedMeterBands(value.width, value.height, {...options, rows: [value.from, value.to], top: TOP_LEVEL, bandRows: PUSH_ROWS,
    ...(two && {views: 2}), ...(value.masks?.length && {masks: value.masks}), ...(value.wantMasks && {wantMasks: true})});
  if (stream === undefined) return undefined;
  const release = typeof stream?.release === 'function' ? stream.release.bind(stream) : null;
  let part, failed = false;
  try {
    if (!release || typeof stream.push !== 'function' || typeof stream.finish !== 'function' ||
        stream.first !== span.inputY0 || stream.end !== span.inputY1 || stream.rows !== stream.first) throw new TypeError('unified meter streaming backend contract, including initial rows');
    for (let y = stream.first; y < stream.end;) {
      const n = Math.min(PUSH_ROWS, stream.end - y), start = (y - span.inputY0) * span.rowBytes, end = start + n * span.rowBytes;
      const result = stream.push(y, n, value.referenceRows.subarray(start, end), value.pictureRows.subarray(start, end),
        two ? value.pictureRows2.subarray(start, end) : undefined);
      if (result?.then) throw new TypeError('unified meter push must be synchronous');
      if (stream.rows !== y + n) throw new TypeError('unified meter stream.rows must advance by exactly n');
      y += n;
    }
    part = stream.finish();
  } catch (error) {
    failed = true;
    throw error;
  } finally {
    try { release?.(); }
    catch (error) { if (!failed) throw error; }
  }
  if (part === undefined) return undefined;
  assertStripPart(value, part, [value.referenceRows.buffer, value.pictureRows.buffer]);
  return {from: part.from, to: part.to, y: part.y, ref: part.ref, dist: part.dist, rowSums: [...part.rowSums],
    ...(two && {dist2: part.dist2, rowSums2: [...part.rowSums2]}), ...(part.masks && {masks: [...part.masks]}),
    ...(part.tileRows && {tileRows: part.tileRows.map(cols => [...cols])}), ...(part.tileRows2 && {tileRows2: part.tileRows2.map(cols => [...cols])})};
}
export function runStripTask(task, backend) {
  const {span, views, maskLengths} = descriptor(task, true), n = span.planeBytes;
  let at = (1 + views) * n;
  const masks = maskLengths.map(length => new Uint8Array(task.payload, (at += length) - length, length));
  return runStripRows({...task, referenceRows: new Uint8Array(task.payload, 0, n), pictureRows: new Uint8Array(task.payload, n, n),
    ...(views === 2 && {pictureRows2: new Uint8Array(task.payload, 2 * n, n)}), masks}, backend);
}
export function orderedStripParts(parts, width, height, layout) {
  const ranges = stripRanges(height);
  if (!Array.isArray(parts) || parts.length !== ranges.length) throw new RangeError('complete strip coverage');
  const ordered = [...parts].sort((a, b) => a.from - b.from), owners = new Set();
  for (let i = 0; i < ranges.length; i++) {
    const span = stripSpan(width, height, ranges[i].from, ranges[i].to);
    assertStripPart({...span, layout}, ordered[i]);
    for (const array of [ordered[i].ref, ordered[i].dist, ...ordered[i].rowSums]) {
      if (owners.has(array.buffer)) throw new TypeError('reply buffers shared across strips');
      owners.add(array.buffer);
    }
  }
  return ordered;
}
