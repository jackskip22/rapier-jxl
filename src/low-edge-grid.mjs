// SPDX-License-Identifier: MIT
export function makeEdgeGrid(rgba, pitch) {
  const sums = new Int32Array(48);
  const peaks = new Uint8Array(48);
  let originX = -1, originY = -1, wholePeak = 0, wholeSum = 0;

  function load(left, top) {
    if (left === originX && top === originY) return;
    originX = left;
    originY = top;
    wholePeak = 0;
    wholeSum = 0;
    sums.fill(0);
    peaks.fill(0);
    for (let y = 0; y < 32; y++) {
      let at = (top + y) * pitch + left * 4;
      const rowCell = (y >> 3) * 4;
      for (let x = 0; x < 32; x++, at += 4) {
        const cell = rowCell + (x >> 3);
        const r = rgba[at], g = rgba[at + 1], b = rgba[at + 2];
        if (x) {
          let d0 = r - rgba[at - 4]; if (d0 < 0) d0 = -d0;
          let d1 = g - rgba[at - 3]; if (d1 < 0) d1 = -d1;
          let d2 = b - rgba[at - 2]; if (d2 < 0) d2 = -d2;
          const dx = d0 > d1 ? (d0 > d2 ? d0 : d2) : (d1 > d2 ? d1 : d2);
          const idx = cell + ((x & 7) ? 0 : 16);
          sums[idx] += dx * dx;
          if (dx > peaks[idx]) peaks[idx] = dx;
        }
        if (y) {
          const up = at - pitch;
          let d0 = r - rgba[up]; if (d0 < 0) d0 = -d0;
          let d1 = g - rgba[up + 1]; if (d1 < 0) d1 = -d1;
          let d2 = b - rgba[up + 2]; if (d2 < 0) d2 = -d2;
          const dy = d0 > d1 ? (d0 > d2 ? d0 : d2) : (d1 > d2 ? d1 : d2);
          const idx = cell + ((y & 7) ? 0 : 32);
          sums[idx] += dy * dy;
          if (dy > peaks[idx]) peaks[idx] = dy;
        }
      }
    }
    for (let i = 0; i < 48; i++) {
      wholeSum += sums[i];
      if (peaks[i] > wholePeak) wholePeak = peaks[i];
    }
  }

  function edge(left, top, width = 32, height = 32) {
    load(left & ~31, top & ~31);
    let peak = wholePeak, sum = wholeSum;
    if (width !== 32 || height !== 32) {
      const column = (left - originX) >> 3, row = (top - originY) >> 3;
      const w8 = width >> 3, h8 = height >> 3;
      peak = 0;
      sum = 0;
      for (let y = 0; y < h8; y++) for (let x = 0; x < w8; x++) {
        const cell = (row + y) * 4 + column + x;
        sum += sums[cell];
        if (peaks[cell] > peak) peak = peaks[cell];
        if (x) {
          sum += sums[16 + cell];
          if (peaks[16 + cell] > peak) peak = peaks[16 + cell];
        }
        if (y) {
          sum += sums[32 + cell];
          if (peaks[32 + cell] > peak) peak = peaks[32 + cell];
        }
      }
    }
    const neighbors = (width - 1) * height + (height - 1) * width;
    return peak > 64 || neighbors * peak * peak > 81 * sum;
  }

  function ramp(left, top) {
    load(left, top);
    if (wholePeak > 8 || wholeSum > 1984 * 5) return false;
    for (let c = 0; c < 3; c++) {
      let dx = 0, dy = 0;
      for (let i = 0; i < 32; i++) {
        const across = (top + i) * pitch + left * 4 + c, down = top * pitch + (left + i) * 4 + c;
        dx += rgba[across + 124] - rgba[across];
        dy += rgba[down + 31 * pitch] - rgba[down];
      }
      if ((dx >= 128 || dx <= -128) && (dy >= 128 || dy <= -128)) return true;
    }
    return false;
  }

  return {edge, ramp};
}
