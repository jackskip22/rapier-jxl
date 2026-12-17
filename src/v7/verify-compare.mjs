// SPDX-License-Identifier: MIT
import {check} from './primitives.mjs';
import {sampleDescription} from './result-identity.mjs';
import {ssimulacra2} from '../ssimulacra2.mjs';
import {captureComposeOver} from '../capture-kernels.mjs';
import {compileKernels} from '../kernel-runtime.mjs';
import {linearFromTransform} from '../color-bytes.mjs';
import {P3_TRANSFORM, REC2020_TRANSFORM, adaptedTransform} from '../color-transform.mjs';
import {profileTransform, encodingSpace} from '../icc-transform.mjs';
import {lossyProfileEncoding} from './header-intent.mjs';
import {admitSampleKind, admitExtraChannelsForVerify, admitExtraChannelPrecision, customFloat, wordFloat32, EXTRA_TYPES, EXTRA_NAMES} from './verify-samples.mjs';
import {admitSampleDomain} from '../sample-domain.mjs';
import {hdrDomain, hdrLook} from '../hdr-look.mjs';
import {unifiedMeterBands, prepareMeter} from '../unified-meter.mjs';
import {configuredUnifiedLookScale} from '../unified-look-scale.mjs';
import {lookMetadata, METER} from '../look-table.mjs';
import {isDecoded, decodedDescription, described} from './describe.mjs';

export const sameBytes = (a, b) => !!a && !!b && a.byteLength === b.byteLength && a.every((value, i) => value === b[i]);
const sameRecord = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const intent = value => typeof value === 'string' ? ['perceptual', 'relative', 'saturation', 'absolute'].indexOf(value) : value ?? 1;
const D50 = [0.345669, 0.358496];
const coordinates = value => value === 'd50' ? D50 : Array.isArray(value) ? value.map(each => Array.isArray(each) ? coordinates(each) : Math.round(each * 1000000) / 1000000) : value;
export const pictureICC = picture => Object.hasOwn(picture, 'rgbaICC') ? picture.rgbaICC : picture.icc;
function color(picture) {
  const icc = pictureICC(picture);
  if (icc) return {icc};
  const encoding = picture.rgbaColorEncoding ?? picture.colorEncoding;
  if (encoding) {
    return {space: encoding.space === 'gray' ? 'rgb' : encoding.space,
      whitePoint: coordinates(encoding.whitePoint ?? 'd65'),
      primaries: encoding.space === 'gray' ? 'srgb' : coordinates(encoding.primaries ?? picture.colorSpace ?? 'srgb'),
      transferFunction: encoding.gamma !== undefined ? 'gamma' : encoding.transferFunction ?? picture.transferFunction ?? 'srgb',
      gamma: encoding.gamma === undefined ? undefined : Math.round(encoding.gamma * 10000000) / 10000000,
      renderingIntent: intent(encoding.renderingIntent)};
  }
  const description = sampleDescription(picture);
  return {space: 'rgb', whitePoint: 'd65', primaries: description.colorSpace, transferFunction: description.transferFunction,
    gamma: undefined, renderingIntent: 1};
}
export function conversionProfile(reference, decoded) {
  const a = color(reference), b = color(decoded);
  if (!a.icc) return null;
  if (b.icc) return a.icc;
  const named = lossyProfileEncoding(a.icc);
  return named && sameRecord(color({colorEncoding: named}), b) ? a.icc : null;
}
const grayFile = picture => { const e = picture.rgbaColorEncoding ?? picture.colorEncoding; return !pictureICC(picture) && e?.space === 'gray'; };
const sameNeutral = (a, b) => !a.icc && !b.icc && a.space === 'rgb' && a.whitePoint === 'd65' && a.transferFunction === 'srgb' && sameRecord({...a, primaries: b.primaries}, b);
const neutralReference = picture => { const d = picture.data; for (let i = 0; i + 2 < d.length; i += 4) if (d[i] !== d[i + 1] || d[i] !== d[i + 2]) return false; return true; };
const readable = transform => transform && (transform.gray ? {...transform, gray: false, tables: [0, 0, 0].map(() => transform.tables[0])} : transform);
function converted(reference, decoded) {
  const icc = conversionProfile(reference, decoded);
  return icc && profileTransform(icc);
}
const isDecodedLike = decoded => !!decoded && typeof decoded === 'object' &&
  Object.hasOwn(decoded, 'rgbaColorEncoding') && Object.hasOwn(decoded, 'format');
const isOpaquePremul = (reference, decoded) => sampleDescription(reference).alphaPremultiplied &&
  !(decoded.alphaPremultiplied ?? false) && isDecodedLike(decoded) && !decoded.extraChannels?.some(c => c.type === 0);
function sameMeaning(reference, decoded, profile, equalICC, opaqueReference = false) {
  const a = color(reference), b = color(decoded);
  if (b.icc || a.icc && !profile) { if (!(equalICC ?? sameBytes(a.icc, b.icc))) return false; }
  else if (!profile && !sameRecord(a, b) && !(grayFile(decoded) && sameNeutral(a, b))) return false;
  const description = sampleDescription(reference);
  const target = decoded.header?.toneMapping?.intensityTarget ?? sampleDescription(decoded).intensityTarget;
  return description.intensityTarget === target &&
    (description.alphaPremultiplied === (decoded.alphaPremultiplied ?? false) || opaqueReference) &&
    description.orientation === (decoded.orientationApplied ? 1 : decoded.orientation ?? 1);
}
const half = value => customFloat(value, 16, 5);
const incomparable = message => ({exact: false, alphaExact: false, maxError: Infinity, supported: false, message});
const DEGREES = 180 / Math.PI;

function opaqueAtMax(rgba, max) {
  for (let i = 3; i < rgba.length; i += 4) if (rgba[i] !== max) return false;
  return true;
}

function readRefExtra(data, meta, index) {
  const raw = data[index];
  if (meta.sampleFormat === 'uint' || meta.kind === 'Float32Array' || meta.kind === 'Float16Array') return raw;
  if (meta.sampleFormat === 'float32') return wordFloat32(raw);
  return customFloat(raw, meta.bitDepth, meta.exponentBits);
}

function compareExtras(reference, decoded, originalMax) {
  const refExtras = reference.extraChannels ?? [], decExtras = decoded.extraChannels ?? [];
  const hasExtras = refExtras.length > 0 || decExtras.some(c => c.type !== 0 || c.name) || decExtras.filter(c => c.type === 0).length > 1;
  if (!hasExtras) return null;
  const {width, height} = reference, count = width * height;
  if (count === 0) return {exact: true, extraChannels: []};
  if (refExtras.length) admitExtraChannelsForVerify(refExtras, width, height);
  const implicitAlpha = refExtras.length > 0 && decExtras.length === refExtras.length + 1 &&
    decExtras[0]?.type === 0 && !decExtras[0].name && !decExtras[0].associated && !opaqueAtMax(reference.data, originalMax);
  const decList = implicitAlpha ? decExtras.slice(1) : decExtras;
  if (!refExtras.length || decList.length !== refExtras.length)
    return {unsupported: 'Output extra channels differ from the reference.'};
  const metas = [], totals = [], refWidths = [], decBitsList = [], decFloatList = [], decMaxList = [];
  const extraChannels = [];
  let allExact = true;
  for (let k = 0; k < refExtras.length; k++) {
    const refCh = refExtras[k], decCh = decList[k];
    if (!decCh || !(decCh.data instanceof Float32Array) || decCh.width !== width || decCh.height !== height || decCh.data.length !== count)
      return {unsupported: 'Decoded extra channel samples are unavailable.'};
    const refName = refCh.name ?? '', decName = decCh.name ?? '';
    if (EXTRA_TYPES[refCh.type] !== decCh.type || refName !== decName || Boolean(refCh.alphaPremultiplied) !== Boolean(decCh.associated))
      return {unsupported: 'Output extra channels differ from the reference.'};
    const meta = admitExtraChannelPrecision(refCh.data, refCh);
    const total = (refCh.upsampling ?? 1) * 2 ** (refCh.dimShift ?? 0), refWidth = total === 1 ? width : Math.ceil(width / total);
    const decFloat = Boolean(decCh.bitDepth?.float), decBits = decCh.bitDepth?.bits ?? 32, decMax = decFloat ? 1 : 2 ** decBits - 1;
    const refMax = meta.sampleFormat === 'uint' ? 2 ** meta.bitDepth - 1 : 1;
    metas.push(meta); totals.push(total); refWidths.push(refWidth);
    decBitsList.push(decBits); decFloatList.push(decFloat); decMaxList.push(decMax);
    const refData = refCh.data, decData = decCh.data;
    let maxError = 0, sumError = 0, channelExact = true;
    for (let y = 0, p = 0; y < height; y++) {
      const ry = total === 1 ? y * width : Math.floor(y / total) * refWidth;
      for (let x = 0; x < width; x++, p++) {
        const ri = total === 1 ? p : ry + Math.floor(x / total);
        const before = readRefExtra(refData, meta, ri), raw = decData[p];
        if (!Number.isFinite(before) || !Number.isFinite(raw))
          return {unsupported: 'Nonfinite samples have no fidelity proof.'};
        let actual;
        if (!decFloat && decBits <= 23) {
          const q = Math.round(raw * decMax), exactWord = Object.is(Math.fround(q / decMax), raw);
          const norm = exactWord ? q / decMax : raw;
          actual = meta.sampleFormat === 'uint' ? (exactWord && decBits === meta.bitDepth ? q : norm * refMax) : norm;
        } else actual = meta.sampleFormat === 'uint' ? raw * refMax : raw;
        const expected = meta.sampleFormat === 'float' && meta.bitDepth - meta.exponentBits - 1 <= 23 ? Math.fround(before) : before;
        if (!Object.is(expected, actual)) channelExact = false;
        const error = Math.abs(before - actual);
        if (!Number.isFinite(error)) return {unsupported: 'Nonfinite samples have no fidelity proof.'};
        if (error > maxError) maxError = error;
        sumError += error;
      }
    }
    allExact &&= channelExact;
    extraChannels.push({type: EXTRA_NAMES[decCh.type] ?? refCh.type, name: decName, maxError, meanError: sumError / count});
  }
  const nameCounts = new Map();
  for (let k = 0; k < refExtras.length; k++) {
    const label = refExtras[k].name ?? '';
    if (label) nameCounts.set(label, (nameCounts.get(label) ?? 0) + 1);
  }
  const normals = [];
  for (let uIdx = 0; uIdx < refExtras.length; uIdx++) {
    const label = refExtras[uIdx].name ?? '';
    if (!label.endsWith('.u') || label.length <= 2 || nameCounts.get(label) !== 1) continue;
    const stem = label.slice(0, -2), mate = stem + '.v';
    if (nameCounts.get(mate) !== 1) continue;
    const vIdx = refExtras.findIndex(c => (c.name ?? '') === mate);
    if (vIdx < 0) continue;
    const metaU = metas[uIdx], metaV = metas[vIdx], totU = totals[uIdx], totV = totals[vIdx], rwU = refWidths[uIdx], rwV = refWidths[vIdx];
    const refMaxU = metaU.sampleFormat === 'uint' ? 2 ** metaU.bitDepth - 1 : 1;
    const refMaxV = metaV.sampleFormat === 'uint' ? 2 ** metaV.bitDepth - 1 : 1;
    const decFloatU = decFloatList[uIdx], decBitsU = decBitsList[uIdx], decMaxU = decMaxList[uIdx];
    const decFloatV = decFloatList[vIdx], decBitsV = decBitsList[vIdx], decMaxV = decMaxList[vIdx];
    const refU = refExtras[uIdx].data, refV = refExtras[vIdx].data, decU = decList[uIdx].data, decV = decList[vIdx].data;
    let maxAngle = 0, sumAngle = 0;
    for (let y = 0, p = 0; y < height; y++) {
      const ryU = totU === 1 ? y * width : Math.floor(y / totU) * rwU;
      const ryV = totV === 1 ? y * width : Math.floor(y / totV) * rwV;
      for (let x = 0; x < width; x++, p++) {
        const su0 = readRefExtra(refU, metaU, totU === 1 ? p : ryU + Math.floor(x / totU)) / refMaxU;
        const sv0 = readRefExtra(refV, metaV, totV === 1 ? p : ryV + Math.floor(x / totV)) / refMaxV;
        const rawU = decU[p], rawV = decV[p];
        const qU = !decFloatU && decBitsU <= 23 ? Math.round(rawU * decMaxU) : 0;
        const qV = !decFloatV && decBitsV <= 23 ? Math.round(rawV * decMaxV) : 0;
        const su1 = !decFloatU && decBitsU <= 23 && Object.is(Math.fround(qU / decMaxU), rawU) ? qU / decMaxU : rawU;
        const sv1 = !decFloatV && decBitsV <= 23 && Object.is(Math.fround(qV / decMaxV), rawV) ? qV / decMaxV : rawV;
        const u0 = Math.min(1, Math.max(-1, su0 * 2 - 1)), v0 = Math.min(1, Math.max(-1, sv0 * 2 - 1));
        const z0 = 1 - Math.abs(u0) - Math.abs(v0);
        const x0 = z0 < 0 ? (1 - Math.abs(v0)) * (u0 >= 0 ? 1 : -1) : u0;
        const y0 = z0 < 0 ? (1 - Math.abs(u0)) * (v0 >= 0 ? 1 : -1) : v0;
        const inv0 = 1 / Math.hypot(x0, y0, z0), ax = x0 * inv0, ay = y0 * inv0, az = z0 * inv0;
        const u1 = Math.min(1, Math.max(-1, su1 * 2 - 1)), v1 = Math.min(1, Math.max(-1, sv1 * 2 - 1));
        const z1 = 1 - Math.abs(u1) - Math.abs(v1);
        const x1 = z1 < 0 ? (1 - Math.abs(v1)) * (u1 >= 0 ? 1 : -1) : u1;
        const y1 = z1 < 0 ? (1 - Math.abs(u1)) * (v1 >= 0 ? 1 : -1) : v1;
        const inv1 = 1 / Math.hypot(x1, y1, z1), bx = x1 * inv1, by = y1 * inv1, bz = z1 * inv1;
        const angle = 2 * Math.atan2(Math.hypot(ax - bx, ay - by, az - bz), Math.hypot(ax + bx, ay + by, az + bz)) * DEGREES;
        if (angle > maxAngle) maxAngle = angle;
        sumAngle += angle;
      }
    }
    normals.push({name: stem, maxAngle, meanAngle: sumAngle / count});
  }
  return {exact: allExact, extraChannels, ...(normals.length && {normals})};
}

export function comparisonContext(reference, decoded, propProfile = converted(reference, decoded), equalICC) {
  const profile = readable(propProfile);
  const opaqueReference = isOpaquePremul(reference, decoded);
  const a = color(reference), b = color(decoded), neutralOnly = !profile && !a.icc && !b.icc && !sameRecord(a, b) && grayFile(decoded) && sameNeutral(a, b);
  return {profile, opaqueReference, neutralOnly, supported: sameMeaning(reference, decoded, profile, equalICC, opaqueReference)};
}
export function comparison(reference, decoded, protection, pixelOffset = 0, context) {
  admitSampleKind(reference.data, reference);
  admitSampleKind(decoded.data, decoded);
  if (reference.width !== decoded.width || reference.height !== decoded.height || reference.data.length !== decoded.data.length)
    return incomparable("Output dimensions differ; use the matching reference.");
  const {profile, opaqueReference, neutralOnly, supported} = context ?? comparisonContext(reference, decoded);
  if (!supported || neutralOnly && !neutralReference(reference))
    return incomparable("Output color, orientation, or alpha differs; use the matching reference.");
  const source = sampleDescription(reference), output = sampleDescription(decoded), data = reference.data, restored = decoded.data;
  const originalMax = source.sampleFormat === 'uint' ? 2 ** source.bitDepth - 1 : 1;
  const restoredMax = output.sampleFormat === 'uint' ? 2 ** output.bitDepth - 1 : 1;
  const extras = compareExtras(reference, decoded, originalMax);
  if (extras?.unsupported) return incomparable(extras.unsupported);
  const encodedDepth = decoded.header?.bitDepth?.bits ?? output.bitDepth;
  const encodedFloat = decoded.header?.bitDepth?.float ?? (output.sampleFormat !== 'uint');
  const sameIntegerDepth = source.sampleFormat === 'uint' && output.sampleFormat === 'uint' && encodedDepth === source.bitDepth && !encodedFloat;
  let exact = extras ? extras.exact : true, alphaExact = true, maxError = 0, protectedSamples = 0, protectedExact = true;
  const opaque = decoded.colorScope === 'opaque';
  let colourCompared = 0, visible = false;
  for (let i = 0; i < data.length; i++) {
    if (opaque && (i & 3) === 3 && data[i] !== 0) visible = true;
    if (opaque && (i & 3) !== 3 && data[i | 3] !== originalMax) continue;
    if ((i & 3) !== 3) colourCompared++;
    const before = source.sampleFormat === 'float16' ? half(data[i]) : data[i];
    const after = output.sampleFormat === 'float16' ? half(restored[i]) : restored[i];
    const expected = sameIntegerDepth ? Math.round(before * restoredMax / originalMax) : before;
    const actual = sameIntegerDepth ? after : after * originalMax / restoredMax;
    const equal = Object.is(expected, actual), error = Math.abs(expected - actual) * (sameIntegerDepth ? originalMax / restoredMax : 1);
    if (opaqueReference && (i & 3) === 3 && !equal)
      return incomparable("Output color, orientation, or alpha differs; use the matching reference.");
    if (!equal) { exact = false; if ((i & 3) === 3) alphaExact = false; }
    if (!Number.isFinite(error)) return incomparable('Nonfinite samples have no fidelity proof.');
    if (protection?.has(pixelOffset + (i >>> 2))) { protectedSamples++; protectedExact &&= equal; }
    maxError = Math.max(maxError, error);
  }
  if (profile && !pictureICC(decoded)) exact = protectedExact = false, maxError = Infinity;
  return {exact, alphaExact, maxError, supported: true, ...(profile && {profile}),
    ...(extras?.extraChannels?.length && {extraChannels: extras.extraChannels}),
    ...(extras?.normals && {normals: extras.normals}),
    ...(opaque && {colorScope: 'opaque', colourSamples: colourCompared, visible}),
    ...(protection && {protectedSamples, protectedExact})};
}

export const scoreMetric = metric => metric === 'ssimulacra2' || metric === 'unified-look';
const lookTarget = metric => metric === 'unified-look' ? {metric, scale: lookMetadata().scale} : {metric};
export function measurementTarget(fidelity, options = {}) {
  if (fidelity && typeof fidelity === 'object') {
    if (typeof fidelity.maxError === 'number') return {kind: 'max-error', metric: 'max-error', limit: fidelity.maxError};
    if (typeof fidelity.ssimulacra2 === 'number')
      return {kind: 'score', ...lookTarget(scoreMetric(options.metric) ? options.metric : 'ssimulacra2'), floor: fidelity.ssimulacra2};
  }
  const metric = options.metric ?? lookMetadata().metric;
  return {kind: metric === 'max-error' ? 'max-error' : 'score', ...(metric === 'max-error' ? {metric} : lookTarget(metric)),
    ...(Number.isFinite(options.floor) && {floor: options.floor}), ...(Number.isFinite(options.limit) && {limit: options.limit})};
}
const whiteKnown = white => white === 'd65' || white === 'e' || white === 'dci' ||
  Array.isArray(white) && white.length === 2 && white.every(v => Number.isFinite(v) && v > 0) && white[0] + white[1] < 1;
const primariesKnown = primaries => ['srgb', 'display-p3', 'rec2020'].includes(primaries) ||
  Array.isArray(primaries) && primaries.length === 3 &&
  primaries.every(c => Array.isArray(c) && c.length === 2 && c.every(v => Number.isFinite(v) && v > 0) && c[0] + c[1] < 1);
const NAMED = {'display-p3': P3_TRANSFORM, rec2020: REC2020_TRANSFORM};
function sceneTransform(encoding) {
  if (!encoding || encoding.icc || encoding.space !== 'rgb' || !primariesKnown(encoding.primaries) || !whiteKnown(encoding.whitePoint))
    return undefined;
  if (encoding.transferFunction === 'srgb' && encoding.gamma === undefined && typeof encoding.primaries === 'string')
    return encoding.whitePoint === 'd65' ? NAMED[encoding.primaries] ?? null : adaptedTransform(encoding.primaries, encoding.whitePoint);
  return encodingSpace(encoding, null)?.transform ?? undefined;
}
function sdrEncoding(picture, profile) {
  const description = sampleDescription(picture), encoding = color(picture);
  if (description.sampleFormat !== 'uint' || description.bitDepth !== 8 || description.alphaPremultiplied ||
      description.intensityTarget !== 255) return null;
  if (profile) return encoding;
  if (grayFile(picture) && (encoding.whitePoint !== 'd65' || encoding.transferFunction !== 'srgb' || encoding.gamma !== undefined)) return null;
  return sceneTransform(encoding) !== undefined ? encoding : null;
}
const linearRGB = (picture, transform) => linearFromTransform(picture.data, picture.width * picture.height, transform);
const unavailable = message => ({code: 'JXL_UNSUPPORTED', message});
const missed = message => ({code: 'JXL_TARGET', message});
export function metricSamples(reference,decoded,profile,sourceEncoding) {
  let original = {rgba:reference.data}, restored = {rgba:decoded.data};
  if (profile) {
    original = linearFromTransform(reference.data,reference.width * reference.height,profile);
    restored = linearFromTransform(decoded.data,decoded.width * decoded.height,profile);
  }
  else { const transform = sceneTransform(sourceEncoding); if (transform) { original = linearRGB(reference, transform); restored = linearRGB(decoded, transform); } }
  return [original,restored];
}
export const opaque = rgba => { for (let i = 3; i < rgba.length; i += 4) if (rgba[i] !== 255) return false; return true; };
export function composedOver(picture, background) {
  const out = new Uint8Array(picture.data);
  if (!captureComposeOver(out, picture.data, picture.width, picture.height, background))
    throw Object.assign(new Error('wasm: SIMD required'), {code: 'JXL_WASM'});
  return {...picture, data: out};
}
const TILE = Object.freeze({side: 1024, under: 0.6, join: 8});
const tileEdges = n => { const at = []; for (let s = 0; s < n; s += TILE.side) at.push(s); if (at.length > 1 && n - at.at(-1) < TILE.join) at.pop(); return at; };
function meterLook(original,restored,width,height) {
  const linear = !original.rgba, xs = tileEdges(width), ys = tileEdges(height), tiled = !linear && xs.length * ys.length > 1;
  const meter = unifiedMeterBands(width,height,{...METER,bandRows:64,keepMasks:linear,...(linear && {linearInput:true}),
    ...(tiled && {poolTiles:{xs,ys}})});
  try {
    const rows = (input,y,count) => linear ? {colorSpace:'linear-srgb',planes:input.map(p => p.subarray(y * width,(y + count) * width))}
      : input.rgba.subarray(y * width * 4,(y + count) * width * 4);
    for (let y = 0; y < height; y += 64) {
      const count = Math.min(64,height - y);
      meter.push(y,count,rows(original,y,count),rows(restored,y,count));
    }
    const read = meter.finish(), lookOf = jod => configuredUnifiedLookScale().toLook(jod), whole = lookOf(read.jod);
    return tiled ? Math.min(whole,Math.min(...read.tileJods.flat().map(lookOf)) + TILE.under) : whole;
  } finally { meter.release(); }
}
export async function verifyLook(reference,decoded,profile,sourceEncoding) {
  await Promise.all([compileKernels(),prepareMeter()]);
  configuredUnifiedLookScale();
  const {width,height} = reference;
  const read = (a,b) => meterLook(...metricSamples(a,b,profile,sourceEncoding),width,height);
  if (opaque(reference.data) && opaque(decoded.data)) return read(reference,decoded);
  return Math.min(...[255,0].map(background => read(composedOver(reference,background),composedOver(decoded,background))));
}
async function scorePixels(reference,decoded,profile,sourceEncoding,options,arithmetic = 'binary64') {
  await compileKernels(); check(options.signal);
  const {width,height} = reference;
  const s2 = arith => (a,b) => ssimulacra2(...metricSamples(a,b,profile,sourceEncoding),width,height,{wantMap:false,arithmetic:arith}).score;
  const shown = read => opaque(reference.data) && opaque(decoded.data) ? read(reference,decoded)
    : Math.min(...[255,0].map(background => read(composedOver(reference,background),composedOver(decoded,background))));
  if (arithmetic === 'libjxl') return shown(s2('libjxl'));
  const score = measurementTarget(null, options).metric === 'ssimulacra2' ? shown(s2('binary64'))
    : await verifyLook(reference,decoded,profile,sourceEncoding);
  check(options.signal);
  return arithmetic === 'both' ? {score,libjxlScore:shown(s2('libjxl'))} : score;
}
export async function pixelEvidence(reference, decoded, fidelity, options = {}, compared = comparison(reference, decoded), measure = scorePixels) {
  check(options.signal);
  if (!compared.supported) return {kept: 'lossy', proof: {kind: fidelity === 'exact' ? 'pixels' : measurementTarget(fidelity, options).kind, verified: false},
    reason: unavailable(compared.message)};
  const planes = {...(compared.extraChannels && {extraChannels: compared.extraChannels}), ...(compared.normals && {normals: compared.normals})};
  if (compared.colorScope === 'opaque' && compared.visible && !compared.colourSamples)
    return {kept: 'lossy', proof: {kind: fidelity === 'exact' ? 'pixels' : measurementTarget(fidelity, options).kind, verified: false, ...planes},
      reason: unavailable("premultiplied color: configureDecoder(decode, restore)")};
  const kept = compared.exact ? 'pixels' : 'lossy', scope = compared.colorScope && {colorScope: compared.colorScope};
  if (fidelity === 'exact') return {kept, proof: {kind: 'pixels', verified: compared.exact, ...scope, ...planes},
    ...(!compared.exact && {reason: missed("pixels: not exact; encode exact")})};
  const target = measurementTarget(fidelity, options);
  if (target.kind === 'max-error') {
    const verified = Number.isFinite(target.limit) && compared.maxError <= target.limit && (compared.alphaExact || options.format === 'png');
    return {kept, proof: {...target, score: compared.maxError, verified, ...scope, ...planes},
      ...(!verified && {reason: missed("samples: error or alpha; reencode")})};
  }
  if (scope) return {kept, proof: {...target, verified: false, ...planes},
    reason: unavailable("premultiplied color: configureDecoder(decode, restore)")};
  if (!scoreMetric(target.metric))
    return {kept, proof: {...target, verified: false, ...planes}, reason: unavailable("fidelity metric: quality or exact")};
  const sourceEncoding = sdrEncoding(reference, compared.profile), outputEncoding = sdrEncoding(decoded, compared.profile);
  if (!sourceEncoding || !outputEncoding) {
    if (compared.exact && compared.alphaExact && Number.isFinite(target.floor) && target.floor <= 100) return {kept, proof: {...target, verified: true, ...planes}};
    const source = hdrSamples(reference);
    if (source) {
      const output = hdrSamples(decoded);
      if (!output) return {kept, proof: {...target, verified: false, ...planes}, reason: unavailable('HDR samples: float or 16-bit; configureDecoder(decode, restore)')};
      await Promise.all([compileKernels(), prepareMeter()]); check(options.signal);
      const score = hdrLook(source, output, reference.width, reference.height);
      const verified = Number.isFinite(target.floor) && score >= target.floor && compared.alphaExact;
      return {kept, proof: {...target, score, view: 'pu21', verified, ...planes}, ...(!verified && {reason: missed("fidelity: target or alpha mismatch")})};
    }
    return {kept, proof: {...target, verified: false, ...planes}, reason: unavailable('SDR scorer: straight 8-bit sRGB/Display P3/Rec. 2020 or exact')};
  }
  const read = {...options, metric: target.metric};
  const both = measure === scorePixels ? await scorePixels(reference,decoded,compared.profile,sourceEncoding,read,'both') : null;
  let score = both ? both.score : await measure(reference,decoded,compared.profile,sourceEncoding,read);
  if (decoded.native && Number.isFinite(score)) score = Math.min(score, await measure(reference,{...decoded,data: decoded.native},compared.profile,sourceEncoding,read));
  check(options.signal);
  if (!Number.isFinite(score)) return {kept, proof: {...target, verified: false, ...planes}, reason: unavailable("fidelity measurement: failed")};
  const libjxlScore = both ? both.libjxlScore : await measure(reference,decoded,compared.profile,sourceEncoding,read,'libjxl');
  check(options.signal);
  const hasBound = Number.isFinite(target.floor), verified = hasBound && score >= target.floor && compared.alphaExact;
  return {kept, proof: {...target, score, ...(Number.isFinite(libjxlScore) && {libjxlScore}), verified, ...planes}, ...(!verified && {reason: hasBound
    ? missed("fidelity: target or alpha mismatch")
    : unavailable("quality: 1-100")})};
}

function hdrSamples(picture) {
  let samples;
  try { samples = admitSampleDomain(picture.data, isDecoded(picture) ? decodedDescription(picture) : described(picture)); } catch { return null; }
  return !picture.rgbaICC?.length && !picture.icc?.length && hdrDomain(picture.data, samples) ? {data: picture.data, samples} : null;
}
