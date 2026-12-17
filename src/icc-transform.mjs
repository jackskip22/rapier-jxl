// SPDX-License-Identifier: MIT

import {ln, power, OPSIN, inverse, times} from './color-transform.mjs';
import {inspectICC, prepareColorEncoding} from './color-info.mjs';
import {stage, unit, readEach, unread} from './step-journal.mjs';
export {P3_TRANSFORM, linearFromTransformPlanes} from './color-transform.mjs';

const s15 = (view, at) => view.getInt32(at) / 65536;

function curveOf(view, offset, length, samples) {
  const type = String.fromCharCode(view.getUint8(offset), view.getUint8(offset + 1), view.getUint8(offset + 2), view.getUint8(offset + 3));
  if (type === 'curv') {
    const n = view.getUint32(offset + 8);
    if (12 + n * 2 > length) return null;
    if (n === 0) return x => x;
    if (n === 1) { const g = view.getUint16(offset + 12) / 256; return x => power(x, g); }
    const table = samples ? samples(offset + 12, n) : Float64Array.from({length: n}, (_, i) => view.getUint16(offset + 12 + i * 2) / 65535);
    const get = samples ? table : i => table[i];
    return x => { const p = x * (n - 1), i = Math.min(n - 2, Math.floor(p)), a = get(i); return a + (get(i + 1) - a) * (p - i); };
  }
  if (type === 'para') {
    const form = view.getUint16(offset + 8), count = [1, 3, 4, 5, 7][form];
    if (count === undefined || 12 + count * 4 > length) return null;
    const [g, a = 1, b = 0, c = 0, d = 0, e = 0, f = 0] = Array.from({length: count}, (_, i) => s15(view, offset + 12 + i * 4));
    if (form === 0) return x => power(x, g);
    if (form === 1) return x => a * x + b >= 0 ? power(a * x + b, g) : 0;
    if (form === 2) return x => a * x + b >= 0 ? power(a * x + b, g) + c : c;
    if (form === 3) return x => x >= d ? power(a * x + b, g) : c * x;
    return x => x >= d ? power(a * x + b, g) + e : c * x + f;
  }
  return null;
}

const SRGB_D50 = [0.4360747, 0.3850649, 0.1430804, 0.2225045, 0.7168786, 0.0606169, 0.0139322, 0.0971045, 0.7141733];
const SRGB_FROM_D50 = /* @__PURE__ */ inverse(SRGB_D50);

const LCMS_SRGB_D50 = [0.436041251616, 0.385112910798, 0.143045837586, 0.222484540229, 0.716905078608, 0.060610381162, 0.013920187471, 0.097067238697, 0.713912573832];
const LCMS_SRGB_FROM_D50 = /* @__PURE__ */ inverse(LCMS_SRGB_D50);

const textOf = view => at => String.fromCharCode(view.getUint8(at), view.getUint8(at + 1), view.getUint8(at + 2), view.getUint8(at + 3));
function matrixHead(view) {
  const text = textOf(view), space = text(16);
  return (space === 'RGB ' || space === 'GRAY') && text(20) === 'XYZ ' ? {space, count: view.getUint32(128)} : null;
}
function matrixTags(view, count, tags, at = 132) {
  const text = textOf(view);
  for (let i = 0; i < count; i++, at += 12) {
    const name = text(at), offset = view.getUint32(at + 4), length = view.getUint32(at + 8);
    if (['rXYZ','gXYZ','bXYZ','rTRC','gTRC','bTRC','kTRC','A2B0','A2B1','A2B2'].includes(name)) tags.set(name, {offset, length});
  }
  return tags;
}
function colorant(view, offset, length) {
  return length < 20 || textOf(view)(offset) !== 'XYZ ' ? null : [s15(view, offset + 8), s15(view, offset + 12), s15(view, offset + 16)];
}
const columnsXYZ = columns => [columns[0][0], columns[1][0], columns[2][0], columns[0][1], columns[1][1], columns[2][1], columns[0][2], columns[1][2], columns[2][2]];
const readOrNull = run => { try { return run(); } catch (error) { if (unread(error)) throw error; return null; } };

function readMatrixShaper(icc) {
  if (!icc) return null;
  inspectICC(icc);
  return readOrNull(() => {
    const view = new DataView(icc.buffer, icc.byteOffset, icc.byteLength), head = matrixHead(view);
    if (!head) return null;
    const {space, count} = head, tags = matrixTags(view, count, new Map());
    if (tags.has('A2B0') || tags.has('A2B1') || tags.has('A2B2')) return null;
    const curve = name => {
      const tag = tags.get(name);
      return tag && curveOf(view, tag.offset, tag.length);
    };
    const table = fn => Float64Array.from({length: 256}, (_, v) => Math.max(0, Math.min(1, fn(v / 255))));
    if (space === 'GRAY') {
      const k = curve('kTRC');
      return k && {gray: true, tables: [table(k)], curves: [k]};
    }
    const columns = ['rXYZ', 'gXYZ', 'bXYZ'].map(name => {
      const tag = tags.get(name);
      return tag ? colorant(view, tag.offset, tag.length) : null;
    });
    const curves = ['rTRC', 'gTRC', 'bTRC'].map(curve);
    if (columns.includes(null) || curves.includes(null)) return null;
    return {gray: false, tables: curves.map(table), curves, xyz: columnsXYZ(columns)};
  });
}

export const profileTransform = (typeof __RAPIER_JXL_CAPTURE_PHOTO__ !== 'undefined' && __RAPIER_JXL_CAPTURE_PHOTO__ === true) ? null : function profileTransform(icc) {
  return matrixTransform(readMatrixShaper(icc));
}
function matrixTransform(profile) {
  if (!profile) return null;
  if (profile.gray) return {gray: true, tables: profile.tables, lms: Float64Array.from(OPSIN)};
  const lms = times(OPSIN, times(SRGB_FROM_D50, profile.xyz)), [t0, t1, t2] = profile.tables;
  const tables = [t0, t1.every((v, i) => v === t0[i]) ? t0 : t1, t2.every((v, i) => v === t0[i]) ? t0 : t2];
  return lms.every(Number.isFinite) ? {gray: false, tables, lms: Float64Array.from(lms)} : null;
}

export function* profileTransformSteps(icc) {
  const viewOf = bytes => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return yield* stage('verify-profile-transform', function* () {
    const head = yield* unit('verify-profile-header', () => readOrNull(() => icc?.length >= 132 ? matrixHead(viewOf(icc.subarray(0, 132))) : null));
    if (!head) return null;
    const tags = new Map();
    for (let first = 0; first < head.count; first += 4096) {
      const rows = yield* unit('verify-profile-tags', () => readOrNull(() => matrixTags(viewOf(icc.subarray(132 + first * 12,
        132 + Math.min(head.count, first + 4096) * 12)), Math.min(4096, head.count - first), new Map(), 0)));
      if (!rows) return null;
      for (const [name, tag] of rows) tags.set(name, tag);
    }
    if (tags.has('A2B0') || tags.has('A2B1') || tags.has('A2B2')) return null;
    const gray = head.space === 'GRAY';
    const xyz = gray ? null : yield* unit('verify-profile-colorants', () => readOrNull(() => {
      const columns = readEach(['rXYZ', 'gXYZ', 'bXYZ'].map(name => () => {
        const tag = tags.get(name);
        return tag ? colorant(viewOf(icc.subarray(tag.offset, tag.offset + Math.min(tag.length, 20))), 0, tag.length) : null;
      }));
      return columns.includes(null) ? null : columnsXYZ(columns);
    }));
    if (!gray && !xyz) return null;
    const tables = [];
    for (const name of gray ? ['kTRC'] : ['rTRC', 'gTRC', 'bTRC']) {
      const tag = tags.get(name); if (!tag) return null;
      const prefix = yield* unit('verify-profile-curve', () => readOrNull(() => icc.subarray(tag.offset, tag.offset + Math.min(tag.length, 40))));
      if (!prefix) return null;
      const pieces = [];
      for (let first = 0; first < 256; first += 32) {
        const values = yield* unit('verify-profile-samples', () => readOrNull(() => {
          const fn = curveOf(viewOf(prefix), 0, tag.length, offset => {
            const base = tag.offset + offset;
            let start = -1, window;
            return i => {
              const at = base + i * 2, from = base + Math.floor(i * 2 / 65536) * 65536;
              if (from !== start) { window = viewOf(icc.subarray(from, Math.min(icc.length, from + 65536))); start = from; }
              return window.getUint16(at - start) / 65535;
            };
          });
          return fn ? Float64Array.from(readEach(Array.from({length: 32}, (_, i) => () => Math.max(0, Math.min(1, fn((first + i) / 255)))))) : null;
        }));
        if (!values) return null;
        pieces.push(values);
      }
      tables.push(pieces);
    }
    return yield* unit('verify-profile-result', () => matrixTransform({gray, xyz, tables: tables.map(pieces => {
      const table = new Float64Array(256); pieces.forEach((piece, i) => table.set(piece, i * 32)); return table;
    })}));
  });
}

export function linearSrgbProfile(icc) {
  const profile = readMatrixShaper(icc);
  if (!profile) return null;
  if (profile.gray) return {gray: true, tables: profile.tables, curves: profile.curves, matrix: Float64Array.of(1, 0, 0, 0, 1, 0, 0, 0, 1)};
  const matrix = times(LCMS_SRGB_FROM_D50, profile.xyz);
  return matrix.every(Number.isFinite) ? {gray: false, tables: profile.tables, curves: profile.curves, matrix: Float64Array.from(matrix)} : null;
}

const ENCODING_WHITES = {d65: [0.3127, 0.329], e: [1 / 3, 1 / 3], dci: [0.314, 0.351]};
const ENCODING_PRIMARIES = {srgb: [[0.64, 0.33], [0.3, 0.6], [0.15, 0.06]], rec2020: [[0.708, 0.292], [0.17, 0.797], [0.131, 0.046]],
  'display-p3': [[0.68, 0.32], [0.265, 0.69], [0.15, 0.06]]};
export function encodingSpace(encoding, colorData) {
  if (!encoding || encoding.space !== 'rgb') return null;
  const curve = encoding.gamma > 0 && (encoding.transferFunction === undefined || encoding.transferFunction === 'gamma') ? v => power(v, 1 / encoding.gamma)
    : {linear: v => v, bt709, srgb: TRANSFERS[2][1]}[encoding.transferFunction];
  const white = typeof encoding.whitePoint === 'string' ? ENCODING_WHITES[encoding.whitePoint] : encoding.whitePoint ?? ENCODING_WHITES.d65;
  const primaries = typeof encoding.primaries === 'string' ? ENCODING_PRIMARIES[encoding.primaries] : encoding.primaries ?? ENCODING_PRIMARIES.srgb;
  if (!curve || !white || !primaries) return null;
  const table = Float64Array.from({length: 256}, (_, v) => Math.max(0, Math.min(1, curve(v / 255))));
  const xyz = times(adaptation(XYZof(white), D50), primaryMatrix(primaries, white));
  const transform = matrixTransform({gray: false, tables: [table, table, table], xyz});
  return transform && {transform, header: {colorData, iccData: null}, colorChannels: 3};
}

export function spaceTransform(space) {
  if (space.transform === undefined) space.transform = profileTransform(space.icc);
  return space.transform;
}

const D50 = [0.9642, 1, 0.8249];
const BRADFORD = [0.8951, 0.2664, -0.1614, -0.7502, 1.7135, 0.0367, 0.0389, -0.0685, 1.0296];
const apply = (m, [x, y, z]) => [m[0] * x + m[1] * y + m[2] * z, m[3] * x + m[4] * y + m[5] * z, m[6] * x + m[7] * y + m[8] * z];
const xyOf = ([x, y, z]) => [x / (x + y + z), y / (x + y + z)];
const XYZof = ([x, y]) => [x / y, 1, (1 - x - y) / y];
function adaptation(from, to) {
  const a = apply(BRADFORD, from), b = apply(BRADFORD, to);
  return times(inverse(BRADFORD), times([b[0] / a[0], 0, 0, 0, b[1] / a[1], 0, 0, 0, b[2] / a[2]], BRADFORD));
}
function primaryMatrix(primaries, white) {
  const m = [0, 1, 2].map(c => XYZof(primaries[c])), p = [m[0][0], m[1][0], m[2][0], m[0][1], m[1][1], m[2][1], m[0][2], m[1][2], m[2][2]];
  const s = apply(inverse(p), XYZof(white));
  return p.map((v, i) => v * s[i % 3]);
}
const WHITES = [[1, [0.3127, 0.329]], [10, [1 / 3, 1 / 3]], [11, [0.314, 0.351]]];
const PRIMARY_SETS = [[1, [[0.64, 0.33], [0.3, 0.6], [0.15, 0.06]]], [9, [[0.708, 0.292], [0.17, 0.797], [0.131, 0.046]]], [11, [[0.68, 0.32], [0.265, 0.69], [0.15, 0.06]]]];
const near = (a, b) => Math.abs(a[0] - b[0]) < 1e-3 && Math.abs(a[1] - b[1]) < 1e-3;
const millionths = xy => xy.map(v => Math.round(v * 1e6) / 1e6);
const bt709 = v => v < 0.081 ? v / 4.5 : power((v + 0.099) / 1.099, 1 / 0.45);
const TRANSFERS = [[1, bt709], [8, v => v], [13, v => v <= 0.04045 ? v / 12.92 : power((v + 0.055) / 1.055, 2.4)], [17, v => power(v, 2.6)]];
const sameCurve = (a, b) => {
  for (let i = 0; i <= 255; i++) {
    const v = i / 255, light = a(v);
    if (Math.abs(light - b(v)) <= 1 / 65535) continue;
    let lo = 0, hi = 1;
    for (let k = 0; k < 24; k++) { const mid = (lo + hi) / 2; if (b(mid) < light) lo = mid; else hi = mid; }
    if (Math.abs(lo - v) * 255 > 0.5) return false;
  }
  return true;
};

export function profileFields(icc) {
  const profile = readMatrixShaper(icc);
  if (!profile) return null;
  const view = new DataView(icc.buffer, icc.byteOffset, icc.byteLength), intent = view.getUint32(64);
  if (intent > 3) return null;
  const curves = profile.gray ? [profile.curves[0]] : profile.curves;
  if (!curves.every(c => { for (let i = 0; i <= 255; i++) { const v = c(i / 255); if (!(v >= 0 && v <= 1)) return false; } return true; })) return null;
  for (let i = 0, count = view.getUint32(128); i < count; i++) {
    const at = 132 + i * 12, name = String.fromCharCode(icc[at], icc[at + 1], icc[at + 2]);
    if (name === 'B2A' || name === 'B2D' || name === 'D2B') return null;
  }
  let transfer, gamma;
  const probe = curves[0](0.5);
  if (!(probe >= 0 && probe <= 1)) return null;
  const g = ln(Math.max(1e-9, probe)) / ln(0.5);
  if (g > 0.05 && curves.every(c => sameCurve(c, v => power(v, g)))) {
    if (Math.abs(g - 1) < 1e-3) transfer = 8;
    else if (Math.round(1e7 / g) * 8192 >= 1e7 && g > 1) gamma = Math.round(1e7 / g) / 1e7;
  }
  if (transfer === undefined && gamma === undefined) {
    const found = TRANSFERS.find(([, fn]) => curves.every(c => sameCurve(c, fn)));
    if (!found) return null;
    transfer = found[0];
  }
  const tags = new Map();
  for (let i = 0, count = view.getUint32(128); i < count; i++) {
    const at = 132 + i * 12, name = String.fromCharCode(icc[at], icc[at + 1], icc[at + 2], icc[at + 3]);
    tags.set(name, {offset: view.getUint32(at + 4), length: view.getUint32(at + 8)});
  }
  const chad = tags.get('chad'), wtpt = tags.get('wtpt');
  let whiteXYZ = D50;
  if (chad) {
    if (chad.length < 44 || textOf(view)(chad.offset) !== 'sf32') return null;
    whiteXYZ = apply(inverse(Array.from({length: 9}, (_, i) => s15(view, chad.offset + 8 + i * 4))), D50);
  } else if (wtpt) {
    whiteXYZ = colorant(view, wtpt.offset, wtpt.length);
    if (!whiteXYZ) return null;
  }
  const whiteXY = xyOf(whiteXYZ);
  if (![...whiteXY].every(Number.isFinite)) return null;
  const whiteEnum = WHITES.find(([, xy]) => near(xy, whiteXY));
  const white = whiteEnum ? {enum: whiteEnum[0], xy: whiteEnum[1]} : {enum: 2, xy: millionths(whiteXY)};
  const fields = {gray: profile.gray, white, transfer, gamma, intent};
  if (!profile.gray) {
    const unadapted = times(adaptation(D50, XYZof(white.xy)), profile.xyz), found = [0, 1, 2].map(c => xyOf([unadapted[c], unadapted[3 + c], unadapted[6 + c]]));
    if (!found.flat().every(Number.isFinite)) return null;
    const set = PRIMARY_SETS.find(([, xys]) => xys.every((xy, c) => near(xy, found[c])));
    fields.primaries = set ? {enum: set[0], xy: set[1]} : {enum: 2, xy: found.map(millionths)};
    const rebuilt = times(adaptation(XYZof(white.xy), D50), primaryMatrix(fields.primaries.xy, white.xy));
    if (!rebuilt.every((v, i) => Math.abs(v - profile.xyz[i]) < 2e-3)) return null;
  }
  return readOrNull(() => {
    prepareColorEncoding({space: profile.gray ? 'gray' : 'rgb', whitePoint: white.xy,
      ...(!profile.gray && {primaries: fields.primaries.xy}), ...(gamma !== undefined && {gamma})});
    return fields;
  });
}

const STEPS = 4096;
function lutPipeline(icc) {
  const view = new DataView(icc.buffer, icc.byteOffset, icc.byteLength), text = textOf(view), pcs = text(20);
  if (text(16) !== 'RGB ' || (pcs !== 'XYZ ' && pcs !== 'Lab ')) return null;
  const tags = matrixTags(view, view.getUint32(128), new Map()), tag = tags.get('A2B1') ?? tags.get('A2B0');
  if (!tag || text(tag.offset) !== 'mAB ' || view.getUint8(tag.offset + 8) !== 3 || view.getUint8(tag.offset + 9) !== 3) return null;
  const at = tag.offset, end = at + tag.length, part = k => view.getUint32(at + 12 + k * 4);
  const curves = (from, size) => {
    const table = new Float64Array(3 * (size + 1));
    for (let p = at + from, c = 0; c < 3; c++) {
      const fn = curveOf(view, p, end - p);
      if (!fn) throw new RangeError('ICC curve');
      for (let i = 0; i <= size; i++) table[c * (size + 1) + i] = fn(i / size);
      p += 4 * Math.ceil((text(p) === 'curv' ? 12 + 2 * view.getUint32(p + 8) : 12 + 4 * [1, 3, 4, 5, 7][view.getUint16(p + 8)]) / 4);
    }
    return table;
  };
  const read = (table, c, x) => {
    const p = Math.max(0, Math.min(1, x)) * STEPS, i = Math.min(STEPS - 1, Math.floor(p)), k = c * (STEPS + 1) + i;
    return table[k] + (table[k + 1] - table[k]) * (p - i);
  };
  const [bAt, matrixAt, mAt, clutAt, aAt] = [0, 1, 2, 3, 4].map(part);
  const b = curves(bAt, STEPS), m = mAt && curves(mAt, STEPS), a = aAt ? curves(aAt, 255) : null;
  const e = matrixAt && Float64Array.from({length: 12}, (_, i) => s15(view, at + matrixAt + i * 4));
  const clut = clutAt ? clutOf(view, at + clutAt, end) : null, lab = pcs === 'Lab ', v = new Float64Array(3), w = new Float64Array(3);
  return (r, g, bl, out) => {
    if (a) { v[0] = a[r]; v[1] = a[256 + g]; v[2] = a[512 + bl]; } else { v[0] = r / 255; v[1] = g / 255; v[2] = bl / 255; }
    if (clut) clut(v, v);
    if (m) for (let c = 0; c < 3; c++) v[c] = read(m, c, v[c]);
    if (e) {
      for (let c = 0; c < 3; c++) w[c] = e[c * 3] * v[0] + e[c * 3 + 1] * v[1] + e[c * 3 + 2] * v[2] + e[9 + c];
      v.set(w);
    }
    for (let c = 0; c < 3; c++) out[c] = read(b, c, v[c]);
    if (lab) labXYZ(out);
    else for (let c = 0; c < 3; c++) out[c] *= 65535 / 32768;
  };
}
function clutOf(view, at, end) {
  const g0 = view.getUint8(at), g1 = view.getUint8(at + 1), g2 = view.getUint8(at + 2), precision = view.getUint8(at + 16), count = g0 * g1 * g2 * 3;
  if (g0 < 2 || g1 < 2 || g2 < 2 || (precision !== 1 && precision !== 2) || at + 20 + count * precision > end) throw new RangeError('ICC CLUT');
  const t = Float64Array.from({length: count}, (_, i) => precision === 2 ? view.getUint16(at + 20 + i * 2) / 65535 : view.getUint8(at + 20 + i) / 255);
  const X = g1 * g2 * 3, Y = g2 * 3, Z = 3, cell = (v, n) => Math.min(n - 2, Math.floor(Math.max(0, Math.min(1, v)) * (n - 1)));
  return (v, out) => {
    const x0 = cell(v[0], g0), y0 = cell(v[1], g1), z0 = cell(v[2], g2);
    const rx = Math.max(0, Math.min(1, v[0])) * (g0 - 1) - x0, ry = Math.max(0, Math.min(1, v[1])) * (g1 - 1) - y0, rz = Math.max(0, Math.min(1, v[2])) * (g2 - 1) - z0;
    const o = x0 * X + y0 * Y + z0 * Z;
    let d1, d2, d3, k1, k2, k3;
    if (rx >= ry && ry >= rz) { d1 = X; d2 = X + Y; d3 = X + Y + Z; k1 = rx; k2 = ry; k3 = rz; }
    else if (rx >= rz && rz >= ry) { d1 = X; d2 = X + Z; d3 = X + Y + Z; k1 = rx; k2 = rz; k3 = ry; }
    else if (rz >= rx && rx >= ry) { d1 = Z; d2 = X + Z; d3 = X + Y + Z; k1 = rz; k2 = rx; k3 = ry; }
    else if (ry >= rx && rx >= rz) { d1 = Y; d2 = X + Y; d3 = X + Y + Z; k1 = ry; k2 = rx; k3 = rz; }
    else if (ry >= rz && rz >= rx) { d1 = Y; d2 = Y + Z; d3 = X + Y + Z; k1 = ry; k2 = rz; k3 = rx; }
    else { d1 = Z; d2 = Y + Z; d3 = X + Y + Z; k1 = rz; k2 = ry; k3 = rx; }
    for (let c = 0; c < 3; c++) {
      const p0 = t[o + c], p1 = t[o + d1 + c], p2 = t[o + d2 + c], p3 = t[o + d3 + c];
      out[c] = p0 + (p1 - p0) * k1 + (p2 - p1) * k2 + (p3 - p2) * k3;
    }
  };
}
function labXYZ(v) {
  const fy = (v[0] * 100 + 16) / 116, f = t => t > 6 / 29 ? t * t * t : 3 * (6 / 29) ** 2 * (t - 4 / 29);
  const fx = fy + (v[1] * 255 - 128) / 500, fz = fy - (v[2] * 255 - 128) / 200;
  v[0] = D50[0] * f(fx); v[1] = f(fy); v[2] = D50[2] * f(fz);
}

const WIDE_SHARE = 0.001, LOW = -0.5 / 255 / 12.92, HIGH = ((255.5 / 255 + 0.055) / 1.055) ** 2.4;
const fromD50 = primaries => inverse(times(adaptation(XYZof(ENCODING_WHITES.d65), D50), primaryMatrix(ENCODING_PRIMARIES[primaries], ENCODING_WHITES.d65)));
const BOUNDS = /* @__PURE__ */ Float64Array.from({length: 255}, (_, k) => { const x = (k + 0.5) / 255; return x <= 0.04045 ? x / 12.92 : power((x + 0.055) / 1.055, 2.4); });
const STARTS = /* @__PURE__ */ Uint8Array.from({length: 1025}, (_, i) => { let k = 0; while (k < 255 && BOUNDS[k] < i / 1024) k++; return k; });
const encode8 = v => {
  if (!(v > 0)) return 0;
  if (v >= 1) return 255;
  let k = STARTS[Math.floor(v * 1024)];
  while (k < 255 && BOUNDS[k] < v) k++;
  return k;
};
export function lutSamples(icc, data) {
  const color = readOrNull(() => lutPipeline(icc));
  if (!color) return null;
  const xyz = new Float64Array(3);
  let outside = 0;
  const write = (primaries, counted) => {
    const out = new data.constructor(data.length), [m0, m1, m2, m3, m4, m5, m6, m7, m8] = fromD50(primaries);
    for (let i = 0; i < data.length; i += 4) {
      color(data[i], data[i + 1], data[i + 2], xyz);
      const r = m0 * xyz[0] + m1 * xyz[1] + m2 * xyz[2], g = m3 * xyz[0] + m4 * xyz[1] + m5 * xyz[2], b = m6 * xyz[0] + m7 * xyz[1] + m8 * xyz[2];
      if (counted && (r < LOW || g < LOW || b < LOW || r > HIGH || g > HIGH || b > HIGH)) outside++;
      out[i] = encode8(r); out[i + 1] = encode8(g); out[i + 2] = encode8(b); out[i + 3] = data[i + 3];
    }
    return out;
  };
  const p3 = write('display-p3', true);
  return outside > WIDE_SHARE * (data.length / 4) ? {data: write('rec2020', false), primaries: 'rec2020'} : {data: p3, primaries: 'display-p3'};
}
