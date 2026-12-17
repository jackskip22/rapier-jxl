// SPDX-License-Identifier: MIT
import {kernelCall, room, rows2d, rowsOut} from './kernel-call.mjs';
import {wasmRequired} from './capture-wasm-error.mjs';
import {fault} from './fault.mjs';

const BAND_CELLS = 256, BAND_PIXELS = 262144, AUX_OFF = BAND_PIXELS * 4;
const OUTPUT_OFF = 4224 * BAND_CELLS, SCRATCH_OFF = OUTPUT_OFF + BAND_CELLS;

function withArena(bytes, work) {
  try { return kernelCall(k => base => work(k, new Uint8Array(k.memory.buffer), base), [room(bytes)])[0]; }
  catch (e) { throw e?.code ? e : wasmRequired(e); }
}

function runCells(pad, needScratch, data, width, minX, minY, maxX, maxY, classified, outStride, invoke) {
  if (minX > maxX || minY > maxY) return 0;
  const spanX = maxX - minX + 1, spanY = maxY - minY + 1, strideOut = outStride ?? spanX;
  if (!(data instanceof Uint8Array || data instanceof Uint8ClampedArray) ||
      ![width, minX, minY, maxX, maxY].every(Number.isSafeInteger) || width < 1 || minX < 0 || minY < 0 ||
      (maxX + 1) * 32 > width || ((maxY + 1) * 32 - 1) * width * 4 + (maxX + 1) * 128 > data.length ||
      classified !== undefined && (!(classified instanceof Int8Array) ||
        (outStride === undefined ? classified.length !== spanX * spanY
          : !Number.isSafeInteger(outStride) || outStride < spanX || (spanY - 1) * outStride + spanX > classified.length)))
    throw fault('JXL_INTERNAL', 'screen-photo-kernels');
  return withArena(needScratch ? SCRATCH_OFF + 8200 : OUTPUT_OFF + BAND_CELLS, (k, bytes, base) => {
    const stepY = Math.max(1, BAND_CELLS / spanX | 0), output = base + OUTPUT_OFF, scratch = base + SCRATCH_OFF;
    let total = 0;
    for (let ty = minY; ty <= maxY; ty += stepY) {
      const rows = Math.min(maxY - ty + 1, stepY);
      for (let tx = minX; tx <= maxX; tx += BAND_CELLS) {
        const cols = Math.min(BAND_CELLS, maxX - tx + 1), stride = cols * 128 + pad;
        for (let py = 0, from = (ty * 32 * width + tx * 32) * 4; py < rows * 32; py++, from += width * 4)
          bytes.set(data.subarray(from, Math.min(data.length, from + stride)), base + py * stride);
        total += invoke(k, base, stride, cols, rows, classified ? output : 0, scratch);
        if (classified) rowsOut(classified, bytes, strideOut, tx - minX, ty - minY, cols, rows, 1, output);
      }
    }
    return total;
  });
}

export const textTiles = (data, width, minX, minY, maxX, maxY, classified, outStride) =>
  runCells(0, 0, data, width, minX, minY, maxX, maxY, classified, outStride,
    (k, base, stride, cols, rows, out) => k.photoTextTiles(base, stride, cols, rows, out));

export const supportTiles = (data, width, minX, minY, maxX, maxY, classified, outStride) =>
  runCells(4, 1, data, width, minX, minY, maxX, maxY, classified, outStride,
    (k, base, stride, cols, rows, out, scratch) => k.photoSupportTiles(base, stride, cols, rows, out, scratch));

function pixelBands(data, width, x0, y0, w, h, size, maxCols, rowAlign, each) {
  if (w > 0 && h > 0) withArena(size, (k, bytes, base) => {
    const aux = base + AUX_OFF;
    for (let cx = 0; cx < w; cx += maxCols) {
      const cols = Math.min(maxCols, w - cx), stepY = Math.max(rowAlign, (BAND_PIXELS / cols | 0) & ~(rowAlign - 1));
      for (let cy = 0; cy < h; cy += stepY) {
        const rows = Math.min(stepY, h - cy);
        rows2d(bytes, data, width, x0 + cx, y0 + cy, cols, rows, 4, base);
        if (each(k, bytes, base, aux, cx, cy, cols, rows)) return;
      }
    }
  });
}

export function hiddenColor(data, width, x0, y0, w, h) {
  let hit = false;
  pixelBands(data, width, x0, y0, w, h, AUX_OFF, BAND_PIXELS, 1, (k, _, base, _aux, _cx, _cy, cols, rows) =>
    hit = Boolean(k.photoHiddenColor(base, cols * 4, cols, rows)));
  return hit;
}

export function paletteKind(data, width, x0, y0, w, h) {
  let init = 1, kind = -1;
  pixelBands(data, width, x0, y0, w, h, AUX_OFF + 5128, BAND_PIXELS, 1, (k, _, base, aux, _cx, _cy, cols, rows) =>
    (kind = k.photoPaletteBand(base, cols * 4, cols, rows, aux, init), init = 0, kind === 0));
  return kind;
}

export function flattenGutter(rgba, width, height, exact, r, g, b) {
  const rgb = (r & 255) | (g & 255) << 8 | (b & 255) << 16;
  pixelBands(rgba, width, 0, 0, width, height, AUX_OFF + BAND_PIXELS, 32768, 8, (k, bytes, base, aux, cx, cy, cols, rows) => {
    rows2d(bytes, exact, width, cx, cy, cols, rows, 1, aux);
    k.photoFlattenGutter(base, aux, cols, rows, rgb);
    rowsOut(rgba, bytes, width, cx, cy, cols, rows, 4, base);
  });
}

export function grayTiles(data, width, height) {
  const tilesX = Math.ceil(width / 64), tilesY = Math.ceil(height / 64), out = new Uint8Array(tilesX * tilesY);
  if (width > 0 && height > 0) withArena(AUX_OFF + 64, (k, bytes, base) => {
    const aux = base + AUX_OFF;
    for (let tx = 0; tx < tilesX; tx += 64)
      for (let ty = 0, tCols = Math.min(64, tilesX - tx), stepY = Math.max(1, 64 / tCols | 0); ty < tilesY; ty += stepY) {
        const tRows = Math.min(stepY, tilesY - ty), bw = Math.min(width - tx * 64, tCols * 64), bh = Math.min(height - ty * 64, tRows * 64);
        rows2d(bytes, data, width, tx * 64, ty * 64, bw, bh, 4, base);
        k.photoGrayTiles(base, bw * 4, bw, bh, tCols, tRows, aux);
        rowsOut(out, bytes, tilesX, tx, ty, tCols, tRows, 1, aux);
      }
  });
  return out;
}

export function drawnTiles(data, width, cols, support, minX, minY, maxX, maxY, mask = 7) {
  const d = maxX - minX > 1 && maxY - minY > 1, t = [];
  for (let y = minY + d; y <= maxY - d; y++) for (let x = minX + d; x <= maxX - d; x++)
    if ((support[y * cols + x] & mask) > 0) t.push(x * 32, y * 32);
  return t.length > 0 && withArena(131072, (k, bytes, base) => {
    let m = 0;
    for (let i = 0, s = Math.ceil(t.length / 32) * 2; i < t.length; i += s)
      rows2d(bytes, data, width, t[i], t[i + 1], 32, 32, 4, base + m++ * 4096);
    return Boolean(k.photoDrawnTiles(base, m, base + 65536));
  });
}
