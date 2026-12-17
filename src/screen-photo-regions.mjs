// SPDX-License-Identifier: MIT
import {textTiles, supportTiles, drawnTiles} from './screen-photo-kernels.mjs';
import {photoKernels} from './capture-kernels.mjs';
import {gradientRegions} from './screen-gradient-regions.mjs';

const TILE = 32, MAX_RECTS = 256;

function opaque(data, width, tx, ty, tw, th) {
  const kernels = photoKernels();
  kernels.ready();
  return kernels.opaque(data, width, tx * TILE, ty * TILE, tw * TILE, th * TILE);
}

const CELLS = new WeakMap();
export function photoCells(data, width, height) {
  const had = CELLS.get(data);
  if (had && had.width === width && had.height === height) return had;
  const cols = Math.floor(width / TILE), rows = Math.floor(height / TILE);
  const cells = {cols, rows, kind: new Int8Array(cols * rows).fill(-1), text: new Int8Array(cols * rows).fill(-1), data, width, height};
  CELLS.set(data, cells);
  return cells;
}

function cacheCells(arr, fn, cells, minX, minY, maxX, maxY) {
  if (minX > maxX || minY > maxY) return;
  const {cols, data, width} = cells;
  let bx0 = maxX + 1, by0 = maxY + 1, bx1 = -1, by1 = -1, missing = 0;
  for (let ty = minY; ty <= maxY; ty++) {
    const row = ty * cols;
    for (let tx = minX; tx <= maxX; tx++) if (arr[row + tx] < 0) {
      if (tx < bx0) bx0 = tx;
      if (tx > bx1) bx1 = tx;
      if (ty < by0) by0 = ty;
      by1 = ty;
      missing++;
    }
  }
  if (!missing) return;
  if (missing === (bx1 - bx0 + 1) * (by1 - by0 + 1)) {
    fn(data, width, bx0, by0, bx1, by1, arr.subarray(by0 * cols + bx0), cols);
    return;
  }
  for (let ty = by0; ty <= by1; ty++) {
    const row = ty * cols, r = [];
    for (let tx = bx0; tx <= bx1; tx++) if (arr[row + tx] < 0) {
      const s = tx;
      while (tx < bx1 && arr[row + tx + 1] < 0) tx++;
      r.push(s, tx);
    }
    if (r.length === 2) {
      let yEnd = ty;
      while (yEnd < by1) {
        const nextRow = (yEnd + 1) * cols;
        let ok = true;
        for (let tx = bx0; tx <= bx1; tx++) if ((arr[nextRow + tx] < 0) !== (tx >= r[0] && tx <= r[1])) { ok = false; break; }
        if (!ok) break;
        yEnd++;
      }
      fn(data, width, r[0], ty, r[1], yEnd, arr.subarray(row + r[0]), cols);
      ty = yEnd;
    } else for (let i = 0; i < r.length; i += 2) fn(data, width, r[i], ty, r[i + 1], ty, arr.subarray(row + r[i]), cols);
  }
}

const cacheKind = (cells, minX, minY, maxX, maxY) => cacheCells(cells.kind, supportTiles, cells, minX, minY, maxX, maxY);
const cacheText = (cells, minX, minY, maxX, maxY) => cacheCells(cells.text, textTiles, cells, minX, minY, maxX, maxY);

export function photoCellText(cells, minX, minY, maxX, maxY) {
  cacheText(cells, minX, minY, maxX, maxY);
  return cells.text;
}

export function photoGrainShare(data, width, height) {
  const cells = photoCells(data, width, height), count = cells.cols * cells.rows;
  if (cells.cols < 2 || cells.rows < 2) return 0;
  cacheKind(cells, 0, 0, cells.cols - 1, cells.rows - 1);
  let grain = 0;
  for (let i = 0; i < count; i++) grain += (cells.kind[i] & 4) !== 0;
  return grain / count;
}

const textIn = (cells, minX, minY, maxX, maxY) => {
  if (minX > maxX || minY > maxY) return 0;
  cacheText(cells, minX, minY, maxX, maxY);
  let n = 0;
  for (let ty = minY; ty <= maxY; ty++) for (let tx = minX, at = ty * cells.cols + minX; tx <= maxX; tx++, at++) n += cells.text[at];
  return n;
};

const meet = (p, q) => p.x < q.x + q.width && q.x < p.x + p.width && p.y < q.y + q.height && q.y < p.y + p.height;
export function screenPhotoTiles(data, width, height, {x, y, width: w, height: h}, exactRects = [], cells = photoCells(data, width, height), textComplete = false) {
  const rx = Math.max(0, x), ry = Math.max(0, y), rw = Math.min(x + w, width) - rx, rh = Math.min(y + h, height) - ry;
  const x0 = Math.ceil(rx / TILE), y0 = Math.ceil(ry / TILE), x1 = Math.floor((rx + rw) / TILE), y1 = Math.floor((ry + rh) / TILE);
  if (x1 <= x0 || y1 <= y0) {
    if (rw < TILE || rh < TILE) return 0;
    const cx = rx + ((rw - TILE) >> 1), cy = ry + ((rh - TILE) >> 1), base = (cy * width + cx) * 4;
    if (!supportTiles(data.subarray(base), width, 0, 0, 0, 0)) return 0;
    if (!textComplete && !exactRects.some(e => meet(e, {x: cx, y: cy, width: TILE, height: TILE})) &&
        textTiles(data.subarray(base), width, 0, 0, 0, 0)) return 0;
    return 1;
  }
  const count = (x1 - x0) * (y1 - y0);
  cacheKind(cells, x0, y0, x1 - 1, y1 - 1);
  if (!textComplete) cacheText(cells, x0, y0, x1 - 1, y1 - 1);
  let text = 0, found = 0;
  for (let ty = y0; ty < y1; ty++) for (let tx = x0; tx < x1; tx++) {
    const X = tx * TILE, Y = ty * TILE, i = ty * cells.cols + tx;
    found += (cells.kind[i] & 3) > 0;
    text += !textComplete && !exactRects.some(e => meet(e, {x: X, y: Y, width: TILE, height: TILE})) && cells.text[i];
  }
  return text * 16 <= count ? found / count : 0;
}

export function drawnRegion(data, width, {x, y, width: w, height: h}, cells) {
  const x0 = Math.ceil(x / TILE), y0 = Math.ceil(y / TILE), x1 = Math.floor((x + w) / TILE) - 1, y1 = Math.floor((y + h) / TILE) - 1;
  if (x1 < x0 || y1 < y0) return false;
  cacheKind(cells, x0, y0, x1, y1);
  return drawnTiles(data, width, cells.cols, cells.kind, x0, y0, x1, y1, 3);
}

function mergeTouching(boxes) {
  let list = boxes, merged = list.length > 1;
  while (merged && list.length > 1) {
    const sorted = list.slice().sort((a, b) => a.x - b.x || a.y - b.y), next = [];
    merged = false;
    for (let i = 0; i < sorted.length; i++) {
      let cur = sorted[i], q;
      if (!cur) continue;
      for (let j = i + 1; j < sorted.length && (!(q = sorted[j]) || q.x < cur.x + cur.width); j++)
        if (q && cur.y < q.y + q.height && q.y < cur.y + cur.height) {
          const x = Math.min(cur.x, q.x), y = Math.min(cur.y, q.y);
          cur = {x, y, width: Math.max(cur.x + cur.width, q.x + q.width) - x, height: Math.max(cur.y + cur.height, q.y + q.height) - y};
          sorted[j] = null; merged = true;
        }
      next.push(cur);
    }
    list = next;
  }
  return list;
}

function partitionComponent(cells, queue, rect) {
  const {cols, rows, kind, text, width = cols * 32, height = rows * 32} = cells;
  const x0 = rect.x / 32, y0 = rect.y / 32, w = rect.width / 32, h = rect.height / 32;
  const moat = 2, member = new Uint8Array(cols * rows), free = new Uint8Array(w * h).fill(1);
  for (const at of queue) member[at] = 1;
  for (let y = Math.max(0, y0 - moat); y < Math.min(rows, y0 + h + moat); y++)
    for (let x = Math.max(0, x0 - moat); x < Math.min(cols, x0 + w + moat); x++) if (text[y * cols + x])
      for (let yy = Math.max(y0, y - moat); yy < Math.min(y0 + h, y + moat + 1); yy++)
        free.fill(0, (yy - y0) * w + Math.max(x0, x - moat) - x0, (yy - y0) * w + Math.min(x0 + w, x + moat + 1) - x0);
  if (width % 32 && x0 + w === cols) for (let y = 0; y < h; y++) free[y * w + w - 1] = 0;
  if (height % 32 && y0 + h === rows) free.fill(0, (h - 1) * w);
  const stride = w + 1, supports = new Int32Array(stride * (h + 1)), strongs = new Int32Array(supports.length);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const at = (y + 1) * stride + x + 1, cell = (y0 + y) * cols + x0 + x, m = member[cell];
    supports[at] = m + supports[at - 1] + supports[at - stride] - supports[at - stride - 1];
    strongs[at] = (m && (kind[cell] & 3) > 1) + strongs[at - 1] + strongs[at - stride] - strongs[at - stride - 1];
  }
  const count = (p, x, y, rw, rh) => p[(y + rh) * stride + x + rw] - p[y * stride + x + rw]
    - p[(y + rh) * stride + x] + p[y * stride + x];
  const rectangles = [], heights = new Int32Array(w), stack = new Int32Array(w + 1);
  while (rectangles.length < MAX_RECTS) {
    let best = null, area = 0;
    heights.fill(0);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) heights[x] = free[y * w + x] ? heights[x] + 1 : 0;
      let top = 0;
      for (let x = 0; x <= w; x++) {
        const current = x === w ? 0 : heights[x];
        while (top && heights[stack[top - 1]] > current) {
          const rh = heights[stack[--top]], left = top ? stack[top - 1] + 1 : 0, rw = x - left, y1 = y + 1 - rh;
          if (rw >= 2 && rh >= 2 && rw * rh > area && count(strongs, left, y1, rw, rh) >= Math.max(2, Math.min(20, rw * rh >> 3)) && count(supports, left, y1, rw, rh) * 4 >= rw * rh) {
            best = {x: left, y: y1, width: rw, height: rh};
            area = rw * rh;
          }
        }
        stack[top++] = x;
      }
    }
    if (!best) break;
    for (let y = best.y; y < best.y + best.height; y++)
      free.fill(0, y * w + best.x, y * w + best.x + best.width);
    rectangles.push({x: (x0 + best.x) * 32, y: (y0 + best.y) * 32,
      width: best.width * 32, height: best.height * 32});
  }
  return rectangles;
}

export function screenPhotoRegions(data, width, height, masked = false, extra = [], cells = null, hints = [], gradient = false, hinted = false) {
  const pixels = width * height;
  const recover = (typeof __RAPIER_JXL_TEACH__ === 'undefined' || __RAPIER_JXL_TEACH__ === true) &&
    globalThis.__RAPIER_JXL_SCREEN_PHOTOS === true && masked;
  const smooth = !hinted && !hints.length &&
    !((typeof __RAPIER_JXL_TEACH__ === 'undefined' || __RAPIER_JXL_TEACH__ === true) && globalThis.__RAPIER_JXL_SMOOTH_PHOTO === false);
  const mask = smooth ? 7 : 3;
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || data.length !== pixels * 4) return [...extra];
  const cols = Math.floor(width / TILE), rows = Math.floor(height / TILE), tiles = cols >= 2 && rows >= 2 ? cols * rows : 0;
  cells ??= photoCells(data, width, height);
  if (tiles) cacheKind(cells, 0, 0, cols - 1, rows - 1);
  const support = cells.kind, textOf = (x0, y0, x1, y1) => textIn(cells, x0, y0, x1, y1);

  const seen = new Uint8Array(tiles), queue = new Int32Array(tiles), regions = [];
  const recovered = (typeof __RAPIER_JXL_TEACH__ === 'undefined' || __RAPIER_JXL_TEACH__ === true) && recover ? [] : null;
  for (let start = 0; start < tiles; start++) {
    if (((support[start] & 3) < 2 && !(smooth && (support[start] & 4))) || seen[start]) continue;
    let front = 0, end = 1, strong = 0, grain = 0, minX = start % cols, maxX = minX;
    let minY = Math.floor(start / cols), maxY = minY;
    queue[0] = start; seen[start] = 1;
    while (front < end) {
      const tile = queue[front++], tx = tile % cols, ty = Math.floor(tile / cols);
      strong += (support[tile] & 3) > 1;
      grain += smooth && (support[tile] & 4) !== 0;
      minX = Math.min(minX, tx); maxX = Math.max(maxX, tx);
      minY = Math.min(minY, ty); maxY = Math.max(maxY, ty);
      for (let y = Math.max(0, ty - 1); y <= Math.min(rows - 1, ty + 1); y++)
        for (let x = Math.max(0, tx - 1); x <= Math.min(cols - 1, tx + 1); x++) {
          const next = y * cols + x;
          if ((support[next] & mask) > 0 && !seen[next]) { seen[next] = 1; queue[end++] = next; }
        }
    }
    const componentEnd = end;
    let tw = maxX - minX + 1, th = maxY - minY + 1, area = tw * th;
    if (strong >= 20 && tw >= 4 && th >= 4 && textOf(minX + 1, minY + 1, maxX - 1, maxY - 1) * 16 > (tw - 2) * (th - 2)) {
      let y0 = minY, y1 = maxY;
      while (y1 - y0 + 1 > 3 && textOf(minX + 1, y0 + 1, maxX - 1, y1 - 1) * 16 > (tw - 2) * (y1 - y0 - 1)) {
        const bot = textOf(minX + 1, y1 - 1, maxX - 1, y1 - 1), top = textOf(minX + 1, y0 + 1, maxX - 1, y0 + 1);
        if (bot >= top && bot > 0) y1--;
        else if (top > 0) y0++;
        else break;
      }
      if (textOf(minX + 1, y0 + 1, maxX - 1, y1 - 1) === 0) {
        let keptStrong = 0, keptGrain = 0, keptSupport = 0;
        for (let i = 0; i < end; i++) {
          const tile = queue[i], ty = Math.floor(tile / cols);
          if (ty >= y0 && ty <= y1) {
            keptSupport++;
            keptStrong += (support[tile] & 3) > 1;
            keptGrain += smooth && (support[tile] & 4) !== 0;
          }
        }
        minY = y0; maxY = y1; th = maxY - minY + 1; area = tw * th; strong = keptStrong; grain = keptGrain; end = keptSupport;
      }
    }
    const componentText = () => {
      cacheText(cells, minX, minY, maxX, maxY);
      let n = 0;
      for (let i = 0; i < end; i++) {
        const tile = queue[i], ty = Math.floor(tile / cols);
        if (ty >= minY && ty <= maxY) n += cells.text[tile];
      }
      return n;
    };
    const grainPhoto = smooth && area >= 12 && strong + grain >= Math.max(12, (area * 3) >> 2) &&
      componentText() === 0 && (masked ? textOf(minX + 1, minY + 1, maxX - 1, maxY - 1) : textOf(minX, minY, maxX, maxY)) === 0;
    const wideBanner = masked && tw >= 8 && th <= 2 && strong >= 8 && strong * 4 >= area * 3 && end * 8 >= area * 7 && !componentText();
    if (!wideBanner && !(tw >= 4 && th >= 3) && !(tw >= 3 && th >= 5) && !(tw >= 2 && th >= 2 && tw <= 3 && th <= 3) || (strong < Math.min(20, area >> 3) && !grainPhoto) ||
        end * 4 < area && !(recover && textOf(minX + 1, minY + 1, maxX - 1, maxY - 1) * 16 > Math.max(0, (tw - 2) * (th - 2))) ||
        area < 32 && !grainPhoto && (strong * 2 < area && !(end === area && strong >= 2) || (masked ? componentText() || textOf(minX + 1, minY + 1, maxX - 1, maxY - 1) : textOf(minX, minY, maxX, maxY))) ||
        !recover && textOf(minX + 1, minY + 1, maxX - 1, maxY - 1) * 16 > Math.max(0, (tw - 2) * (th - 2)) ||
        !masked && !opaque(data, width, minX, minY, tw, th) ||
        hints.length && !hints.some(h => meet(h, {x: minX * TILE, y: minY * TILE, width: tw * TILE, height: th * TILE})) ||
        drawnTiles(data, width, cols, support, minX, minY, maxX, maxY, strong >= Math.min(20, area >> 3) ? 3 : mask)) continue;
    if ((typeof __RAPIER_JXL_TEACH__ === 'undefined' || __RAPIER_JXL_TEACH__ === true) && recover && textOf(minX + 1, minY + 1, maxX - 1, maxY - 1) * 16 > Math.max(0, (tw - 2) * (th - 2))) {
      cacheText(cells, Math.max(0, minX - 2), Math.max(0, minY - 2), Math.min(cols - 1, maxX + 2), Math.min(rows - 1, maxY + 2));
      recovered.push(...partitionComponent(cells, queue.subarray(0, componentEnd), {x: minX * TILE, y: minY * TILE, width: tw * TILE, height: th * TILE}));
      continue;
    }
    regions.push({x: minX * TILE, y: minY * TILE, width: tw * TILE, height: th * TILE});
  }
  if (masked && gradient) regions.push(...gradientRegions(data, width, height));
  regions.push(...extra);
  const kept = [];
  const candidates = masked ? mergeTouching(regions) : regions;
  for (const region of candidates.sort((a, b) => b.width * b.height - a.width * a.height))
    if (kept.length < MAX_RECTS && !kept.some(r => meet(r, region))) kept.push(region);
  if ((typeof __RAPIER_JXL_TEACH__ === 'undefined' || __RAPIER_JXL_TEACH__ === true) && recover)
    for (const region of recovered.sort((a, b) => b.width * b.height - a.width * a.height))
    if (kept.length < MAX_RECTS && !candidates.some(r => meet(r, region)) && !kept.some(r => meet(r, region))) kept.push(region);
  return kept.sort((a, b) => a.y - b.y || a.x - b.x);
}
