// SPDX-License-Identifier: MIT
import {parseJPEG} from './jfif.mjs';
import {decodeJpegPixels} from './jpeg-scaled-decode.mjs';
import {prepareLook, lookWhole} from './photo-look.mjs';
import {measuredLook} from './photo-quality-table.mjs';
import {writeJPEG} from './jpeg-write.mjs';

export const SAME_LOOK = 96;

function* segmentsOf(bytes, end = bytes.length) {
  for (let at = 2; at + 2 <= end;) {
    if (bytes[at] !== 0xFF) return;
    while (at + 2 <= end && bytes[at + 1] === 0xFF) at++;
    if (at + 2 > end) return;
    const marker = bytes[at + 1];
    if (marker === 0xD9 || marker === 0) return;
    if (marker === 0x01 || marker >= 0xD0 && marker <= 0xD8) { at += 2; continue; }
    if (at + 4 > end) return;
    const length = bytes[at + 2] << 8 | bytes[at + 3];
    if (length < 2 || at + 2 + length > end) return;
    let next = at + 2 + length;
    yield [marker, at, next];
    if (marker === 0xDA) for (;;) {
      next = bytes.indexOf(0xFF, next);
      if (next < 0 || next >= end) return;
      let m = next + 1;
      while (m < end && bytes[m] === 0xFF) m++;
      if (m >= end) return;
      if (bytes[m] === 0 || bytes[m] >= 0xD0 && bytes[m] <= 0xD7) { next = m + 1; continue; }
      next = m - 1;
      break;
    }
    at = next;
  }
}
const kept = (bytes, end) => [...segmentsOf(bytes, end)].filter(([m]) => m >= 0xE0 && m <= 0xEF || m === 0xFE).map(([, at, next]) => bytes.subarray(at, next));
const named = (segment, marker, name) => segment[1] === marker && String.fromCharCode(...segment.subarray(4, 4 + name.length)) === name;
function mpfAt(bytes, end) {
  for (const [, at, next] of segmentsOf(bytes, end)) if (next - at >= 16 && named(bytes.subarray(at, next), 0xE2, 'MPF\0')) return [at + 8, next];
  return null;
}
function withTail(primary, source, end) {
  const tail = source.subarray(end), out = new Uint8Array(primary.length + tail.length);
  out.set(primary); out.set(tail, primary.length);
  const from = mpfAt(source, end)?.[0], [to, stop] = mpfAt(out, primary.length) ?? [];
  if (from === undefined || to === undefined) return out;
  const view = new DataView(out.buffer, to, stop - to), tag = view.getUint16(0), little = tag === 0x4949;
  const u16 = at => at >= 0 && at + 2 <= view.byteLength ? view.getUint16(at, little) : 0, u32 = at => at >= 0 && at + 4 <= view.byteLength ? view.getUint32(at, little) : 0;
  if (!little && tag !== 0x4D4D || u16(2) !== 42) return out;
  for (let i = 0, ifd = u32(4); i < u16(ifd); i++) {
    const entry = ifd + 2 + 12 * i;
    if (u16(entry) !== 0xB002) continue;
    for (let k = 0, list = u32(entry + 8); k < u32(entry + 4) / 16 && list + 16 * k + 16 <= view.byteLength; k++) {
      const at = list + 16 * k, offset = u32(at + 8);
      if (!k && u32(at + 4) === end) view.setUint32(at + 4, primary.length, little);
      if (offset && from + offset >= end && from + offset < source.length) view.setUint32(at + 8, from + offset - end + primary.length - to, little);
    }
  }
  return out;
}

async function pixelsOf(bytes, maxPixels) {
  let rgba;
  await decodeJpegPixels(bytes, {maxPixels, bands: ({width, height}) => {
    rgba = new Uint8Array(width * height * 4);
    return (y, rows, view) => rgba.set(view, y * width * 4);
  }});
  return rgba;
}

const LUMA = [16, 11, 10, 16, 24, 40, 51, 61, 12, 12, 14, 19, 26, 58, 60, 55, 14, 13, 16, 24, 40, 57, 69, 56, 14, 17, 22, 29, 51, 87, 80, 62,
  18, 22, 37, 56, 68, 109, 103, 77, 24, 35, 55, 64, 81, 104, 113, 92, 49, 64, 78, 87, 103, 121, 120, 101, 72, 92, 95, 98, 112, 100, 103, 99];
const CHROMA = [17, 18, 24, 47, 99, 99, 99, 99, 18, 21, 26, 66, 99, 99, 99, 99, 24, 26, 56, 99, 99, 99, 99, 99, 47, 66, 99, 99, 99, 99, 99, 99,
  ...Array(32).fill(99)];
const scaled = (table, quality) => {
  const scale = quality < 50 ? 5000 / quality : 200 - 2 * quality;
  return Int32Array.from(table, q => Math.min(255, Math.max(1, Math.floor((q * scale + 50) / 100))));
};
const BASIS = /* @__PURE__ */ Float64Array.from({length: 64}, (_, i) => (i >> 3 ? Math.sqrt(2 / 8) : Math.sqrt(1 / 8)) * Math.cos((2 * (i & 7) + 1) * (i >> 3) * Math.PI / 16));

function transform(rgba, width, height, layout) {
  const gray = layout === 'gray', half = layout === '4:2:0';
  const hmax = half ? 2 : 1, mcusX = Math.ceil(width / (8 * hmax)), mcusY = Math.ceil(height / (8 * hmax));
  const w = mcusX * 8 * hmax, h = mcusY * 8 * hmax, planes = (gray ? [0] : [0, 1, 2]).map(() => new Float32Array(w * h));
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const at = (Math.min(y, height - 1) * width + Math.min(x, width - 1)) * 4, r = rgba[at], g = rgba[at + 1], b = rgba[at + 2], i = y * w + x;
    planes[0][i] = 0.299 * r + 0.587 * g + 0.114 * b - 128;
    if (gray) continue;
    planes[1][i] = -0.168736 * r - 0.331264 * g + 0.5 * b;
    planes[2][i] = 0.5 * r - 0.418688 * g - 0.081312 * b;
  }
  const row = new Float64Array(64);
  return planes.map((plane, c) => {
    const f = c && half ? 2 : 1, s = hmax / f, stride = mcusX * s, rows = mcusY * s;
    const sample = (x, y) => f === 1 ? plane[y * w + x]
      : (plane[2 * y * w + 2 * x] + plane[2 * y * w + 2 * x + 1] + plane[(2 * y + 1) * w + 2 * x] + plane[(2 * y + 1) * w + 2 * x + 1]) / 4;
    const coeffs = new Float32Array(stride * rows * 64);
    for (let by = 0; by < rows; by++) for (let bx = 0; bx < stride; bx++) {
      for (let v = 0; v < 8; v++) for (let u = 0; u < 8; u++) {
        let sum = 0;
        for (let x = 0; x < 8; x++) sum += BASIS[u * 8 + x] * sample(bx * 8 + x, by * 8 + v);
        row[u * 8 + v] = sum;
      }
      const at = (by * stride + bx) * 64;
      for (let v = 0; v < 8; v++) for (let u = 0; u < 8; u++) {
        let sum = 0;
        for (let y = 0; y < 8; y++) sum += BASIS[v * 8 + y] * row[u * 8 + y];
        coeffs[at + v * 8 + u] = sum;
      }
    }
    return {id: c + 1, h: s, v: s, stride, rows, blocksW: Math.ceil(Math.ceil(width / f) / 8), blocksH: Math.ceil(Math.ceil(height / f) / 8), dct: coeffs};
  });
}
const quantized = (planes, quality) => planes.map(p => {
  const quant = scaled(p.id === 1 ? LUMA : CHROMA, quality), coeffs = new Int16Array(p.dct.length);
  for (let i = 0; i < coeffs.length; i++) coeffs[i] = Math.round(p.dct[i] / quant[i & 63]);
  return {...p, quant, coeffs};
});

function written(picture, progressive) {
  if (progressive !== undefined) return {bytes: writeJPEG({...picture, progressive}), progressive};
  const a = writeJPEG({...picture, progressive: true}), b = writeJPEG({...picture, progressive: false});
  return a.length <= b.length ? {bytes: a, progressive: true} : {bytes: b, progressive: false};
}

async function fresh(rgba, width, height, layout, target, check) {
  await prepareLook();
  const planes = transform(rgba, width, height, layout), whole = lookWhole(rgba, width, height);
  try {
    const at = async quality => {
      check();
      const components = quantized(planes, quality), shown = await pixelsOf(writeJPEG({width, height, components})), reading = whole.begin();
      reading.push(0, height, [shown]);
      return {quality, components, look: reading.finish()[0]};
    };
    let best = await at(100), lo = 0, hi = 100;
    if (best.look < target) return best;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1, tried = await at(mid);
      if (tried.look >= target) { best = tried; hi = mid; } else lo = mid;
    }
    return best;
  } finally { whole.release(); }
}

export async function smallerJPEG(input, {quality = SAME_LOOK, subsampling, progressive, method, maxPixels, check}) {
  const target = measuredLook(quality / 100);
  const jpeg = input instanceof Uint8Array ? input : null;
  const parsed = jpeg && parseJPEG(jpeg, false, {maxPixels}), finish = primary => jpeg ? withTail(primary, jpeg, parsed.end) : primary;
  let width, height, rgba, keep = [], gray = false, best = null;
  if (jpeg) {
    ({width, height} = parsed);
    keep = kept(jpeg, parsed.end);
    gray = parsed.components.length === 1;
    if (method !== 'pixels') {
      const {bytes, progressive: p} = written({width, height, components: parsed.components, markers: keep}, progressive);
      best = {bytes: finish(bytes), method: 'rewrite', progressive: p, look: 100};
    }
  } else ({data: rgba, width, height} = input);
  check();
  if (method !== 'rewrite') {
    rgba ??= await pixelsOf(jpeg, maxPixels);
    const givenSub = subsampling !== undefined;
    subsampling ??= jpeg && parsed.components.every(c => c.h === parsed.components[0].h && c.v === parsed.components[0].v) ? '4:4:4' : '4:2:0';
    let layout = gray ? 'gray' : subsampling, found = await fresh(rgba, width, height, layout, target, check);
    if (!givenSub && layout === '4:2:0' && found.look < target) {
      const full = await fresh(rgba, width, height, '4:4:4', target, check);
      if (full.look > found.look) { layout = '4:4:4'; found = full; }
    }
    if (!jpeg || found.look >= target) {
      const jfif = keep.find(s => named(s, 0xE0, 'JFIF\0')) ?? Uint8Array.of(0xFF, 0xE0, 0, 16, 0x4A, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0);
      const markers = [jfif, ...keep.filter(s => !named(s, 0xE0, 'JFIF\0') && !named(s, 0xEE, 'Adobe'))];
      const {bytes, progressive: p} = written({width, height, components: found.components, markers}, progressive);
      const pixels = {bytes: finish(bytes), method: 'pixels', progressive: p, jpegQuality: found.quality, subsampling: layout, look: found.look};
      if (!best || pixels.bytes.length < best.bytes.length) best = pixels;
    }
  }
  const facts = {width, height, ...(jpeg && {originalBytes: jpeg.length}), target};
  if (jpeg && !(best?.bytes.length < jpeg.length)) return {bytes: null, method: null, ...facts};
  return {...best, ...facts};
}
