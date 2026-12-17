// SPDX-License-Identifier: MIT
import {captureSmoothCells, captureMaskComponents} from './capture-kernels.mjs';
import {U8, made, rowsOut, room, kernelCall} from './kernel-call.mjs';
export function captureSmoothRegions(data, width, height, exactRects) {
  const exact = new U8(width * height);
  for (const r of exactRects) {
    if (r.edge && r.width * r.height * 2 >= width * height) continue;
    for (let y = Math.max(0, r.y), y1 = Math.min(height, r.y + r.height), x0 = Math.max(0, r.x), x1 = Math.min(width, r.x + r.width); y < y1; y++)
      exact.fill(1, y * width + x0, y * width + x1);
  }
  const cw = Math.ceil(width / 16), ch = Math.ceil(height / 16), s = cw + 3, h = ch + 4, m = s * h, raw = captureSmoothCells(data, exact, width, height),
    [, closed] = kernelCall(k => k.smoothClose, [made(U8, m, to => rowsOut(to.fill(0), raw, s, 2, 2, cw, ch), m), s, m, room(m * 4)]);
  const regions = [];
  for (const {x: x0, y: y0, width: columns, height: rows, cells} of captureMaskComponents(closed, s, h, true)) {
    if (columns * 4 >= cw * 3 && rows * 4 >= ch * 3 && cells >= columns + rows) { regions.push({x: 0, y: 0, width, height}); continue; }
    if (columns < 3 || rows < 3 || cells < 12 || cells * 2 < columns * rows) continue;
    const x = Math.max(0, (x0 - 3) * 16), y = Math.max(0, (y0 - 3) * 16),
      w = Math.min(width, (x0 + columns - 1) * 16) - x, rH = Math.min(height, (y0 + rows - 1) * 16) - y;
    if (w >= 80 && rH >= 80) regions.push({x, y, width: w, height: rH});
  }
  for (let i = 0; i < regions.length; i++) for (let j = i + 1; j < regions.length; j++) {
    const a = regions[i], b = regions[j], x = Math.min(a.x, b.x), y = Math.min(a.y, b.y);
    if (a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height) {
      regions[i] = {x, y, width: Math.max(a.x + a.width, b.x + b.width) - x, height: Math.max(a.y + a.height, b.y + b.height) - y};
      regions.splice(j, 1); i = -1; break;
    }
  }
  return regions;
}
