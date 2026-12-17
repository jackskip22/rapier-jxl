// SPDX-License-Identifier: MIT
import {readEntropy} from './decode-entropy.mjs';
import {requireDecode, unpackSigned} from './decode-bits.mjs';
import {decodeKernels} from './decode-kernels.mjs';

const f32 = Math.fround;
const boundedPoint = (x, y, r) => requireDecode(Math.abs(x) < 8388608 && Math.abs(y) < 8388608,
  'JPEG XL spline coordinate exceeds its range.', r);

export function patchExtent(f) {
  const width = f.encodedWidth ?? f.width, height = f.encodedHeight ?? f.height;
  if (f.modular) return {width, height};
  const s = f.jpegUpsampling ?? [0, 0, 0], h = s.some(v => v === 1 || v === 2) ? 1 : 0, v = s.some(v => v === 1 || v === 3) ? 1 : 0;
  return {width: Math.ceil(width / (8 << h)) * (8 << h), height: Math.ceil(height / (8 << v)) * (8 << v)};
}
function grown(array, needed, Type) {
  if (needed <= array.length) return array;
  const next = new Type(Math.max(needed, array.length * 2));
  next.set(array); return next;
}
export const PATCH_FIELDS = 7;
export function readPatches(r, imageHeader, frameHeader) {
  const {width, height} = patchExtent(frameHeader);
  const extraCount = imageHeader.extraChannels.length, stride = 3 * (extraCount + 1), limit = 1024 + Math.floor(width * height / 4);
  const code = readEntropy(r, 10), count = code.read(0);
  requireDecode(count <= limit, 'Too many JPEG XL reference patches.', r);
  let groups = new Uint32Array(Math.min(count, 64) * PATCH_FIELDS), xy = new Uint32Array(128), blend = new Uint8Array(64 * stride);
  let placements = 0, blendInfos = 0, area = 0;
  for (let g = 0; g < count; g++) {
    const reference = code.read(1), sx = code.read(3), sy = code.read(3), w = code.read(2) + 1, h = code.read(2) + 1;
    const n = code.read(7) + 1;
    blendInfos += n * (extraCount + 1); area += n * w * h;
    requireDecode(reference < 4 && w <= width && h <= height && placements + n <= 4 * limit && blendInfos <= 16 * limit,
      'Invalid JPEG XL patch dimensions or count.', r);
    requireDecode(area <= Math.max(1048576, 1024 * width * height), 'JPEG XL patch coverage exceeds its area limit.', r);
    groups = grown(groups, (g + 1) * PATCH_FIELDS, Uint32Array); xy = grown(xy, (placements + n) * 2, Uint32Array); blend = grown(blend, (placements + n) * stride, Uint8Array);
    groups.set([reference, sx, sy, w, h, placements, n], g * PATCH_FIELDS);
    let x = 0, y = 0;
    for (let p = 0; p < n; p++, placements++) {
      x = p ? x + unpackSigned(code.read(6)) : code.read(4);
      y = p ? y + unpackSigned(code.read(6)) : code.read(4);
      requireDecode(x >= 0 && y >= 0 && x <= width - w && y <= height - h, 'JPEG XL patch is outside the destination.', r);
      xy[placements * 2] = x; xy[placements * 2 + 1] = y;
      for (let c = 0, at = placements * stride; c <= extraCount; c++, at += 3) {
        const mode = code.read(5);
        requireDecode(mode < 8, 'Invalid JPEG XL patch blend mode.', r);
        const alpha = mode >= 4 && extraCount > 1 ? code.read(8) : 0;
        requireDecode(mode < 4 || !extraCount || alpha < extraCount, 'Invalid JPEG XL patch alpha channel.', r);
        blend[at] = mode; blend[at + 1] = alpha; blend[at + 2] = mode >= 3 ? code.read(9) ? 1 : 0 : 0;
      }
    }
  }
  code.finish();
  return {count, groups: groups.subarray(0, count * PATCH_FIELDS), xy: xy.subarray(0, placements * 2), blend: blend.subarray(0, placements * stride), stride, width, height};
}


export function applyPatches(frame, patches, references, imageHeader) {
  if (!patches) return frame;
  const metadata = imageHeader.extraChannels, colorCount = frame.planes.length;
  const channels = [...frame.planes, ...frame.extraChannels.map(c => c.data)], channelCount = channels.length;
  const hasAlpha = metadata.some(c => c.type === 0);
  const {groups, xy, blend, stride} = patches, fw = frame.width, fh = frame.height;
  const modes = new Int32Array(channelCount), flags = new Int32Array(channelCount), alphas = new Int32Array(channelCount), need = new Uint8Array(channelCount);
  let sK = null, sCap = 0, sSpec = 0, sOutAt, sBgAt, sFgAt, sOut, sBg, sFg;
  const runBlend = (source, rw, sx, sy, px, py, width, height, active) => {
    const want = Math.max(width, Math.min(65536, Math.max(width * height, 4096)));
    if (sCap < want) {
      sK = decodeKernels(); sCap = want;
      const at = sK.reserve([channelCount * 32, ...Array(3 * channelCount).fill(want * 4)]), buf = sK.buffer;
      sSpec = at[0]; sOutAt = at.slice(1, 1 + channelCount); sBgAt = at.slice(1 + channelCount, 1 + 2 * channelCount); sFgAt = at.slice(1 + 2 * channelCount);
      sOut = sOutAt.map(o => new Float32Array(buf, o, want)); sBg = sBgAt.map(o => new Float32Array(buf, o, want)); sFg = sFgAt.map(o => new Float32Array(buf, o, want));
    }
    const i32 = sK.i32;
    for (let c = 0, s = sSpec >> 2; c < channelCount; c++) if (need[c] & 1) {
      const a = alphas[c];
      i32[s] = sOutAt[c]; i32[s + 1] = sBgAt[c]; i32[s + 2] = sFgAt[c];
      i32[s + 3] = a >= 0 ? sBgAt[a] : sBgAt[c]; i32[s + 4] = a >= 0 ? sFgAt[a] : sFgAt[c];
      i32[s + 5] = modes[c]; i32[s + 6] = flags[c]; s += 8;
    }
    const chunk = Math.max(1, Math.min(height, Math.floor(sCap / width)));
    for (let y0 = 0; y0 < height; y0 += chunk) {
      const m = Math.min(chunk, height - y0);
      for (let c = 0; c < channelCount; c++) if (need[c] & 2) {
        const dst = channels[c], src = source[c], bc = sBg[c], fc = sFg[c];
        for (let y = 0; y < m; y++) {
          const dOff = (py + y0 + y) * fw + px, sOff = (sy + y0 + y) * rw + sx;
          bc.set(dst.subarray(dOff, dOff + width), y * width);
          fc.set(src.subarray(sOff, sOff + width), y * width);
        }
      }
      sK.blend(m * width, sSpec, active);
      for (let c = 0; c < channelCount; c++) if (need[c] & 1) {
        const dst = channels[c], oc = sOut[c];
        for (let y = 0; y < m; y++) dst.set(oc.subarray(y * width, (y + 1) * width), (py + y0 + y) * fw + px);
      }
    }
  };
  for (let g = 0; g < patches.count; g++) {
    const at = g * PATCH_FIELDS, ref = groups[at], sx = groups[at + 1], sy = groups[at + 2], w = groups[at + 3], h = groups[at + 4];
    const first = groups[at + 5], n = groups[at + 6];
    const reference = references instanceof Map ? references.get(ref) : references[ref];
    requireDecode(reference && reference.saveBeforeColorTransform !== false, 'JPEG XL patch requires a saved pre-color reference.');
    requireDecode(sx <= reference.width - w && sy <= reference.height - h, 'JPEG XL patch is outside its reference.');
    const refPlanes = reference.planes.length === 1 && colorCount === 3 ? [reference.planes[0], reference.planes[0], reference.planes[0]]
      : reference.planes.length === 3 && colorCount === 1 ? [reference.planes[0]] : reference.planes;
    requireDecode(refPlanes.length === colorCount && reference.extraChannels.length === metadata.length &&
      frame.extraChannels.every(c => c.width === fw && c.height === fh) &&
      reference.extraChannels.every(c => c.width === reference.width && c.height === reference.height),
    'JPEG XL patch channel dimensions do not agree.');
    const source = [...refPlanes, ...reference.extraChannels.map(c => c.data)], rw = reference.width;
    for (let p = first; p < first + n; p++) {
      const px = xy[p * 2], py = xy[p * 2 + 1];
      requireDecode(px >= 0 && py >= 0 && px + w <= patches.width && py + h <= patches.height, 'JPEG XL patch is outside the destination.');
      const height = Math.min(h, fh - py), width = Math.min(w, fw - px);
      if (height <= 0 || width <= 0) continue;
      const bBase = p * stride, colorMode = blend[bBase];
      need.fill(0);
      let active = 0, copyOnly = true;
      for (let c = 0; c < channelCount; c++) {
        const b = c < colorCount ? 0 : c - colorCount + 1, m = blend[bBase + 3 * b], cl = blend[bBase + 3 * b + 2];
        if (m < 4 || c < colorCount && !hasAlpha) { modes[c] = m < 4 ? m : m < 6 ? 1 : 2; flags[c] = cl; alphas[c] = -1; }
        else { const ai = blend[bBase + 3 * b + 1], a = colorCount + ai; modes[c] = m; flags[c] = cl | (metadata[ai].associated ? 2 : 0) | (c === a ? 4 : 0); alphas[c] = a; }
      }
      if (hasAlpha && (colorMode === 4 || colorMode === 5)) {
        const a = colorCount + blend[bBase + 1];
        modes[a] = colorMode; flags[a] = blend[bBase + 2] | 4; alphas[a] = a;
      }
      for (let c = 0; c < channelCount; c++) if (modes[c]) {
        if (modes[c] !== 1) copyOnly = false;
        need[c] |= 3; active++;
        if (alphas[c] >= 0) need[alphas[c]] |= 2;
      }
      if (!active) continue;
      if (copyOnly) {
        for (let c = 0; c < channelCount; c++) if (modes[c]) {
          const dst = channels[c], src = source[c];
          if (sx === 0 && px === 0 && width === rw && width === fw) dst.set(src.subarray(sy * rw, (sy + height) * rw), py * fw);
          else for (let y = 0; y < height; y++) { const sOff = (sy + y) * rw + sx; dst.set(src.subarray(sOff, sOff + width), (py + y) * fw + px); }
        }
        continue;
      }
      runBlend(source, rw, sx, sy, px, py, width, height, active);
    }
  }
  return frame;
}

function readSplines(r, imageHeader, frameHeader) {
  const pixels = (frameHeader.encodedWidth ?? frameHeader.width) * (frameHeader.encodedHeight ?? frameHeader.height);
  const limit = Math.min(1048576, Math.floor(pixels / 2)), code = readEntropy(r, 6), count = code.read(2) + 1;
  requireDecode(count <= limit, 'Too many JPEG XL splines.', r);
  const starts = new Int32Array(count * 2);
  let x = 0, y = 0;
  for (let i = 0; i < count; i++) {
    x = i ? x + unpackSigned(code.read(1)) : code.read(1);
    y = i ? y + unpackSigned(code.read(1)) : code.read(1);
    boundedPoint(x, y, r); starts[2*i] = x; starts[2*i+1] = y;
  }
  const quantizationAdjustment = unpackSigned(code.read(0)), offsets = new Int32Array(count + 1);
  const coefficients = new Int32Array(count * 128), distances = new Float64Array(count);
  let total = count, points = new Int32Array(Math.min(limit, count * 4) * 2);
  for (let i = 0; i < count; i++) {
    const extra = code.read(3); total += extra;
    requireDecode(total <= limit, 'Too many JPEG XL spline control points.', r);
    points = grown(points, total * 2, Int32Array);
    let at = offsets[i] * 2; x = starts[2*i]; y = starts[2*i+1]; points[at++] = x; points[at++] = y;
    let dx = 0, dy = 0, distance = 0;
    for (let p = 1; p <= extra; p++) {
      dx += unpackSigned(code.read(4)); dy += unpackSigned(code.read(4));
      boundedPoint(dx, dy, r); requireDecode(dx || dy, 'Coincident JPEG XL spline control points.', r);
      x += dx; y += dy; boundedPoint(x, y, r); distance += Math.abs(dx) + Math.abs(dy);
      points[at++] = x; points[at++] = y;
    }
    offsets[i + 1] = offsets[i] + extra + 1;
    for (let k = 0; k < 128; k++) {
      const v = unpackSigned(code.read(5));
      requireDecode(v !== -2147483648, 'Invalid JPEG XL spline coefficient.', r); coefficients[i * 128 + k] = v;
    }
    distances[i] = distance;
  }
  code.finish();
  return {quantizationAdjustment, count, offsets, points: points.subarray(0, total * 2), coefficients, distances};
}
export function splineAt(splines, i) {
  const {offsets, points, coefficients, distances} = splines;
  return {points: points.subarray(offsets[i] * 2, offsets[i + 1] * 2), distance: distances[i],
    coefficients: [0, 1, 2, 3].map(c => coefficients.subarray(i * 128 + c * 32, i * 128 + c * 32 + 32))};
}

export function readFeatures(r, imageHeader, frameHeader) {
  const flags = frameHeader.flags;
  const patches = flags & 2n ? readPatches(r, imageHeader, frameHeader) : null;
  const splines = flags & 16n ? readSplines(r, imageHeader, frameHeader) : null;
  const noise = flags & 1n ? Float32Array.from({length: 8}, () => r.read(10) / 1024) : null;
  return {patches, splines, noise};
}

export function applyNoise(frame, noise, {visibleFrame = 0, nonvisibleFrame = 0, correlation = [0,1], groupSize = 256} = {}) {
  if (!noise || !noise.some(v => v > .001)) return frame;
  const planeCount = frame.planes.length;
  requireDecode((planeCount === 1 || planeCount === 3) && [128,256,512,1024].includes(groupSize), 'Invalid JPEG XL noise geometry.');
  const {width, height} = frame, n = width * height;
  const kernels = decodeKernels(), chunk = Math.min(n, 1048576);
  const [random0, random1, random2, ring, slots, state, lut, args, ...frameAt] = kernels.reserve([n * 4, n * 4, n * 4, (width + 4) * 20, 20, 128, 32, 16, chunk * 4, chunk * 4, chunk * 4]);
  const random = [random0, random1, random2];
  kernels.i32.set(random, args / 4);
  new Float32Array(kernels.buffer, lut, 8).set(noise);
  for (let y0 = 0; y0 < height; y0 += groupSize) for (let x0 = 0; x0 < width; x0 += groupSize)
    kernels.noiseRandom(args, width, x0, y0, Math.min(groupSize, width - x0), Math.min(groupSize, height - y0), visibleFrame, nonvisibleFrame, state);
  for (const plane of random) kernels.noiseConvolve(plane, width, height, ring, slots);
  const [corrX, corrB] = correlation;
  for (let i = 0; i < n; i += chunk) {
    const m = Math.min(chunk, n - i), views = frameAt.map(at => new Float32Array(kernels.buffer, at, m));
    for (let c = 0; c < 3; c++) views[c].set(frame.planes[planeCount === 1 ? 0 : c].subarray(i, i + m));
    kernels.noiseApply(m, ...frameAt, ...random.map(at => at + i * 4), lut, corrX, corrB);
    frame.planes.forEach((p, c) => p.set(views[c], i));
  }
  return frame;
}

function interpolate(a, b, t) {
  return [f32(a[0] + f32(t * f32(b[0]-a[0]))), f32(a[1] + f32(t * f32(b[1]-a[1])))];
}

function* curvePoints(points) {
  const count = points.length / 2, at = i => [points[2*i],points[2*i+1]];
  if (count === 1) { yield at(0); return; }
  for (let segment = 0; segment < count - 1; segment++) {
    const p1 = at(segment), p2 = at(segment+1);
    const p0 = segment ? at(segment-1) : [f32(2*p1[0]-p2[0]),f32(2*p1[1]-p2[1])];
    const p3 = segment + 2 < count ? at(segment+2) : [f32(2*p2[0]-p1[0]),f32(2*p2[1]-p1[1])];
    const p = [p0,p1,p2,p3], distance = [], time = [0];
    for (let k = 0; k < 3; k++) {
      const dx = f32(p[k+1][0]-p[k][0]), dy = f32(p[k+1][1]-p[k][1]);
      distance[k] = f32(Math.sqrt(f32(Math.sqrt(dx*dx+dy*dy))));
      time[k+1] = f32(time[k]+distance[k]);
    }
    yield p1;
    for (let step = 1; step < 16; step++) {
      const t = f32(distance[0] + f32(step/16 * distance[1]));
      const a = p.slice(0,3).map((v,k) => interpolate(v,p[k+1],f32(f32(t-time[k])/distance[k])));
      const b0 = interpolate(a[0],a[1],f32(t/f32(distance[0]+distance[1])));
      const b1 = interpolate(a[1],a[2],f32(f32(t-time[1])/f32(distance[1]+distance[2])));
      yield interpolate(b0,b1,f32(f32(t-time[1])/distance[1]));
    }
  }
  yield at(count-1);
}

function* arcPoints(points) {
  const curve = curvePoints(points), first = curve.next();
  let current = first.value, next = curve.next();
  yield {point: current, weight: 1};
  for (;;) {
    let previous = current, used = 0;
    for (;;) {
      if (next.done) { yield {point: previous, weight: used}; return; }
      const point = next.value, dx = f32(point[0]-previous[0]), dy = f32(point[1]-previous[1]);
      const distance = f32(Math.sqrt(f32(f32(dx*dx)+f32(dy*dy))));
      if (f32(used+distance) >= 1) {
        const nextPoint = interpolate(previous, point, f32(f32(1-used)/distance));
        requireDecode(nextPoint[0] !== current[0] || nextPoint[1] !== current[1], 'JPEG XL spline does not advance at its coordinate precision.');
        current = nextPoint; yield {point: current, weight: 1}; break;
      }
      used = f32(used+distance); previous = point; next = curve.next();
    }
  }
}

let erfTable;
function splineErfTable() {
  if (!erfTable) {
    const values = new Float64Array(1537), derivatives = new Float64Array(1537), factor = 2 / Math.sqrt(Math.PI), step = 1/256;
    derivatives[0] = factor;
    for (let i = 1; i <= 1536; i++) {
      const at = i*step, mid = at-step/2;
      derivatives[i] = factor * Math.exp(-at*at);
      values[i] = values[i-1] + step/6 * (derivatives[i-1] + 4*factor*Math.exp(-mid*mid) + derivatives[i]);
    }
    erfTable = new Float64Array(3074); erfTable.set(values); erfTable.set(derivatives, 1537);
  }
  return erfTable;
}

function splineDct(coefficients, position) {
  let result = 0;
  for (const [frequency, value] of coefficients) result += value * Math.cos(frequency * Math.PI / 32 * (position+.5));
  return f32(result * Math.SQRT2);
}

function splineReach(coefficients) {
  const bound = c => Math.SQRT2 * c.reduce((sum, [, value]) => sum + Math.abs(value), 0) * 1.001 + 1e-6;
  const sigma = bound(coefficients[3]), color = Math.max(.01, ...coefficients.slice(0, 3).map(bound));
  const spread = 3 * Math.log(10) + Math.log(color);
  return spread > 0 ? Math.sqrt(2 * sigma * sigma * spread) * 1.001 + 4 : 4;
}

function splineCoefficients(spline, inverse, correlation) {
  const weights = [.0042,.075,.07,.3333], values = spline.coefficients.map((coefficients,c) => Float32Array.from(coefficients,
    (value,k) => f32(f32(f32(value * (k ? 1 : f32(Math.SQRT1_2))) * f32(weights[c])) * inverse)));
  for (let i = 0; i < 32; i++) {
    values[0][i] = f32(values[0][i] + f32(correlation[0]*values[1][i]));
    values[2][i] = f32(values[2][i] + f32(correlation[1]*values[1][i]));
  }
  return values.map(v => Array.from(v, (value, k) => [k,value]).filter(v => v[1]));
}

function splineArea(spline, inverse, correlation, areaLimit) {
  requireDecode(spline.distance <= areaLimit, 'JPEG XL spline distance exceeds its area budget.');
  const color = spline.coefficients.slice(0,3).map(c => c.reduce((sum,v) => sum + Math.ceil(f32(inverse*Math.abs(v))),0));
  color[0] += Math.ceil(Math.abs(correlation[0]))*color[1]; color[2] += Math.ceil(Math.abs(correlation[1]))*color[1];
  const largest = 1+Math.max(...color);
  let log = 1, power = 2;
  while (power < largest) { power *= 2; log++; }
  const limit = Math.ceil(Math.sqrt(f32(f32(areaLimit/log)/Math.max(1,spline.distance))));
  let area = 0;
  for (const value of spline.coefficients[3]) {
    const w = Math.min(limit,Math.max(1,Math.ceil(f32(inverse*Math.abs(value)))));
    area += w*w*log;
  }
  return area*spline.distance;
}

export function applySplines(frame, splines, {correlation = [0,1], level = 5} = {}) {
  if (!splines) return frame;
  const planeCount = frame.planes.length;
  requireDecode(planeCount === 1 || planeCount === 3, 'JPEG XL splines require three color planes.');
  const qa = splines.quantizationAdjustment, inverse = qa >= 0 ? f32(1/f32(1+f32(qa*.125))) : f32(1-f32(qa*.125));
  const pixels = frame.width * frame.height, areaLimit = level === 10 ? Math.min(4398046511104,1024*pixels+4294967296) : Math.min(1073741824,8*pixels+33554432);
  let estimatedArea = 0, kernel = null;
  const kernelPlanes = () => {
    if (kernel) return kernel;
    const kernels = decodeKernels(), n = frame.width * frame.height, at = kernels.reserve([n * 4, n * 4, n * 4, 16, 3074 * 8]);
    for (let c = 0; c < 3; c++) new Float32Array(kernels.buffer, at[c], n).set(frame.planes[planeCount === 1 ? 0 : c]);
    kernels.i32.set(at.slice(0, 3), at[3] / 4);
    new Float64Array(kernels.buffer, at[4], 3074).set(splineErfTable());
    return kernel = {kernels, planes: at[3], tables: at[4], at, n};
  };
  for (let i = 0; i < splines.count; i++) {
    const spline = splineAt(splines, i);
    estimatedArea += splineArea(spline,inverse,correlation,areaLimit);
    requireDecode(estimatedArea <= areaLimit, 'JPEG XL splines exceed their area budget.');
    let samples = 0, lastWeight = 0;
    for (const sample of arcPoints(spline.points)) { samples++; lastWeight = sample.weight; }
    const length = f32(samples-2+lastWeight);
    if (!(length > 0)) continue;
    const coefficients = splineCoefficients(spline,inverse,correlation), reciprocal = f32(1/length), reach = splineReach(coefficients);
    let index = 0;
    for (const {point,weight} of arcPoints(spline.points)) {
      const position = f32(31*Math.min(1,f32(index++*reciprocal)));
      if (!weight || !(point[0] > -reach && point[0] < frame.width + reach && point[1] > -reach && point[1] < frame.height + reach)) continue;
      const color = coefficients.slice(0,3).map(c => splineDct(c,position)), sigma = splineDct(coefficients[3],position);
      if (!Number.isFinite(sigma) || !sigma || !Number.isFinite(f32(1/sigma))) continue;
      const largest = Math.max(.01,...color.map(v => Math.abs(f32(v*weight))));
      const radius = f32(Math.sqrt(-2*sigma*sigma*(-3*Math.log(10)-Math.log(largest))));
      const x0 = Math.max(0,Math.floor(point[0]-radius+.5)), y0 = Math.max(0,Math.floor(point[1]-radius+.5));
      const x1 = Math.min(frame.width,Math.floor(point[0]+radius+.5)+1), y1 = Math.min(frame.height,Math.floor(point[1]+radius+.5)+1);
      if (x1 <= x0 || y1 <= y0) continue;
      const reciprocalSigma = f32(1/sigma), amplitude = f32(f32(.25*sigma)*weight), offset = f32(Math.SQRT1_2*.5), K = kernelPlanes();
      K.kernels.splineDot(K.planes, frame.width, x0, y0, x1, y1, point[0], point[1], reciprocalSigma, amplitude, color[0], color[1], color[2], offset, K.tables);
    }
  }
  if (kernel) frame.planes.forEach((p, c) => p.set(new Float32Array(kernel.kernels.buffer, kernel.at[c], kernel.n)));
  return frame;
}
