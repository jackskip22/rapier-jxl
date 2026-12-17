// SPDX-License-Identifier: MIT
import {check, dimensions, fail, PIXELS, callers, snapshotOptions, snapshotArray, blobBytes, isBlob} from './primitives.mjs';
import {arrayBufferBytes, copyBytes, viewBytes, typedName} from './bytes.mjs';
import {isPlainRecord} from './records.mjs';
import {DESCRIPTION, described, fromDecoded, isDecoded} from './describe.mjs';
import {pixels} from './input.mjs';
import {admitRows, readBand} from './rows.mjs';
import {isTexture, readTexture} from './texture.mjs';
import {own} from './ownership.mjs';
import {admitSampleKind, admitExtraChannelsForVerify, planarToPixels, decodedToReference} from './verify-samples.mjs';
import {stable, sampleDescription} from './identity-record.mjs';
import {sha256Start, sha256Update, sha256Finish} from '../sha256.mjs';
export {sampleDescription};

export class SampleHash {
  constructor() { this.state = sha256Start(); }
  update(bytes) {
    if (this.done) throw fail('JXL_INTERNAL', "result-identity:complete");
    this.state = sha256Update(this.state, bytes);
    return this;
  }
  digest() { return this.done ??= 'sha256:' + sha256Finish(this.state); }
}

export async function digestBytes(bytes) {
  if (globalThis.crypto?.subtle) {
    const digest = new Uint8Array(await globalThis.crypto.subtle.digest('SHA-256', bytes));
    return 'sha256:' + [...digest].map(value => value.toString(16).padStart(2, '0')).join('');
  }
  return new SampleHash().update(bytes).digest();
}
const littleEndian = new Uint8Array(Uint16Array.of(1).buffer)[0] === 1;
export function sampleBytes(data) {
  if (!ArrayBuffer.isView(data) || arrayBufferBytes(data.buffer) === null) throw fail('JXL_INPUT', "samples: attached ArrayBuffer");
  let bytes; try { bytes = new Uint8Array(data.buffer, data.byteOffset, data.byteLength); }
  catch { throw fail('JXL_INPUT', "samples: attached ArrayBuffer"); }
  const size = data.BYTES_PER_ELEMENT;
  if (littleEndian || size === 1) return bytes;
  const out = new Uint8Array(bytes.length);
  for (let i = 0; i < bytes.length; i += size) for (let j = 0; j < size; j++) out[i + j] = bytes[i + size - j - 1];
  return out;
}
const recordDigest = value => digestBytes(new TextEncoder().encode(JSON.stringify(stable(value))));
export function isIdentity(value) {
  let kind, digest;
  try { kind = value?.kind; if (kind === 'bytes' || kind === 'pixels') digest = value.digest; }
  catch (error) { throw callers(error); }
  return typeof digest === 'string' && /^sha256:[a-f0-9]{64}$/.test(digest);
}
export {isBlob};
const isEncoded = value => ArrayBuffer.isView(value) || arrayBufferBytes(value) !== null;
export async function encodedSourceBytes(source) {
  if (isBlob(source)) return blobBytes(source);
  return isEncoded(source) ? viewBytes(source) : null;
}
export const isRows = value => value && typeof value.rows === 'function' && value.data === undefined;

function descriptionCopy(value) {
  const description = described(value);
  if (value.colorEncoding !== undefined) description.colorEncoding = value.colorEncoding;
  return own(description, PIXELS, Number.MAX_SAFE_INTEGER);
}
const sampleKinds = {Uint8Array, Uint8ClampedArray, Uint16Array, Float32Array};
function copiedSamples(data, description) {
  const name = admitSampleKind(data, description);
  sampleBytes(data);
  if (name === 'Float16Array') {
    return new Uint16Array(new Uint8Array(data.buffer, data.byteOffset, data.byteLength).slice().buffer);
  }
  return new sampleKinds[name](data);
}
export function snapshotSource(source, options = {}) {
  check(options.signal);
  const maxPixels = options.maxPixels ?? PIXELS;
  if (isPlainRecord(source)) {
    const planar = Object.getOwnPropertyDescriptor(source, 'data')?.value === undefined &&
      Array.isArray(Object.getOwnPropertyDescriptor(source, 'color')?.value);
    const allowed = ['data', ...(planar ? ['color'] : []), 'width', 'height', 'parts', 'rows', 'frames', 'description', 'loops', ...DESCRIPTION];
    source = snapshotOptions(source, 'Original', allowed);
    if (source.parts !== undefined && (!Number.isSafeInteger(source.parts) || source.parts < 1 || source.frames || isRows(source)))
      throw fail('JXL_INPUT', 'Invalid picture parts count; use a positive integer.');
  }
  if (isIdentity(source)) return {...source};
  if (isBlob(source)) return source;
  if (isEncoded(source)) return copyBytes(source);
  if (isRows(source)) {
    const admitted = source.description ? source : admitRows(source, maxPixels);
    dimensions(admitted.width, admitted.height, maxPixels);
    return {width: admitted.width, height: admitted.height, rows: admitted.rows, description: descriptionCopy(admitted.description)};
  }
  if (isTexture(source)) return readTexture(source, maxPixels).then(value => snapshotSource(value, options));
  if (isDecoded(source)) source = decodedToReference(source, fromDecoded);
  if (source?.frames) {
    dimensions(source.width, source.height, maxPixels);
    const invalid = () => fail('JXL_INPUT', "animation: frames; nonnegative integer loops");
    if (!Array.isArray(source.frames) || !Number.isSafeInteger(source.loops ?? 0) || (source.loops ?? 0) < 0)
      throw invalid();
    const list = snapshotArray(source.frames, 'frames', undefined, 'JXL_INPUT');
    if (!list.length) throw invalid();
    const frames = list.map(frame => {
      if (!frame || typeof frame !== 'object' || Array.isArray(frame))
        throw fail('JXL_INPUT', 'frame: {data, duration}');
      return snapshotOptions(frame, 'Frame', ['data', 'duration']);
    });
    const description = descriptionCopy(source);
    if (typedName.call(frames[0]?.data) === 'Float16Array') description.sampleFormat ??= 'float16';
    return {width: source.width, height: source.height, loops: source.loops ?? 0, ...description,
      frames: frames.map(frame => {
        if (!frame || !ArrayBuffer.isView(frame.data) || frame.data.length !== source.width * source.height * 4)
          throw fail('JXL_INPUT', "frame samples: width*height*4");
        if (!Number.isFinite(frame.duration) || frame.duration < 0) throw fail('JXL_INPUT', "duration: finite nonnegative ms");
        return {data: copiedSamples(frame.data, description), duration: frame.duration};
      })};
  }
  if (source && source.data === undefined && Array.isArray(source.color)) source = planarToPixels(source, maxPixels);
  if (!source || !ArrayBuffer.isView(source.data)) source = pixels(source, {readAs: options.readAs}, maxPixels, true);
  dimensions(source.width, source.height, maxPixels);
  if (source.data.length !== source.width * source.height * 4) throw fail('JXL_INPUT', "picture samples: width*height*4");
  const description = descriptionCopy(source);
  if (description.extraChannels !== undefined) {
    admitExtraChannelsForVerify(description.extraChannels, source.width, source.height);
    if (!description.extraChannels.length) delete description.extraChannels;
  }
  if (typedName.call(source.data) === 'Float16Array') description.sampleFormat ??= 'float16';
  return {width: source.width, height: source.height, ...description, data: copiedSamples(source.data, description)};
}

export async function describedIdentity(picture, payload, data, hashICC = digestBytes) {
  const record = {width: picture.width, height: picture.height, ...sampleDescription(picture, data), ...payload};
  if (picture.icc) record.icc = hashICC(picture.icc);
  if (picture.colorEncoding) record.colorEncoding = stable(picture.colorEncoding);
  if (picture.extraChannels?.length) record.extraChannels = picture.extraChannels.map(({data, ...channel}) =>
    ({...stable(channel), data: digestBytes(sampleBytes(data))}));
  if (record.data !== undefined) record.data = await record.data;
  if (record.icc) record.icc = await record.icc;
  if (record.frames) record.frames = await Promise.all(record.frames.map(async frame => ({...frame, data: await frame.data})));
  if (record.extraChannels) record.extraChannels = await Promise.all(record.extraChannels.map(async channel => ({...channel, data: await channel.data})));
  return {kind: 'pixels', digest: await recordDigest(record)};
}
export async function rowsIdentity(source, {signal, consume} = {}) {
  const hash = new SampleHash(); let first;
  for (let y = 0; y < source.height; y += 256) {
    check(signal);
    const band = await readBand(source, y, Math.min(256, source.height - y), signal);
    first ??= {...band, data: new band.data.constructor(0)};
    if (JSON.stringify(sampleDescription(first)) !== JSON.stringify(sampleDescription(band))) throw fail('JXL_INPUT', "bands: same sample description");
    hash.update(sampleBytes(band.data));
    if (consume) await consume(band, y);
  }
  return describedIdentity({...first, width: source.width, height: source.height}, {data: hash.digest()});
}
export async function identityOfSnapshot(source, options = {}) {
  if (source && typeof source.then === 'function') source = await source;
  check(options.signal);
  if (isIdentity(source)) return {...source};
  if (isBlob(source)) source = await blobBytes(source, options.signal);
  if (typedName.call(source) === 'Uint8Array') return {kind: 'bytes', digest: await digestBytes(source)};
  if (isRows(source)) return rowsIdentity(source, options);
  if (source.frames) {
    const frames = source.frames.map(frame => { check(options.signal); return {duration: frame.duration, data: digestBytes(sampleBytes(frame.data))}; });
    return describedIdentity(source, {loops: source.loops ?? 0, frames});
  }
  return describedIdentity(source, {data: digestBytes(sampleBytes(source.data))});
}
export function sourceIdentity(original, options = {}) {
  try { return identityOfSnapshot(snapshotSource(original, options), options); } catch (error) { return Promise.reject(error); }
}
