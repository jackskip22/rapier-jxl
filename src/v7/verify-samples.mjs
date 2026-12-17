// SPDX-License-Identifier: MIT
import {typedName} from './bytes.mjs';
import {dimensions, fail} from './primitives.mjs';

export const EXTRA_TYPES = /* @__PURE__ */ Object.freeze({
  alpha: 0, depth: 1, spot: 2, selection: 3, black: 4, cfa: 5, thermal: 6, unknown: 15, optional: 16,
});
export const EXTRA_NAMES = /* @__PURE__ */ Object.freeze({
  0: 'alpha', 1: 'depth', 2: 'spot', 3: 'selection', 4: 'black', 5: 'cfa', 6: 'thermal', 15: 'unknown', 16: 'optional',
});

export function admitSampleKind(data, description = {}) {
  const kind = typedName.call(data), bytes = kind === 'Uint8Array' || kind === 'Uint8ClampedArray';
  const wide = kind === 'Uint16Array', half = kind === 'Float16Array', float = kind === 'Float32Array';
  const format = description.sampleFormat ?? (float ? 'float32' : half ? 'float16' : 'uint');
  const compatible = format === 'uint' ? bytes || wide : format === 'float16' ? wide || half : format === 'float32' && float;
  if (!compatible) throw fail('JXL_INPUT', 'samples: uint integer arrays; float16 half-float/Uint16 bits; float32 Float32Array');
  const depth = description.bitDepth ?? (float ? 32 : wide || half ? 16 : 8);
  const validDepth = format === 'float32' ? depth === 32 : format === 'float16' ? depth === 16 : wide ? [10, 12, 16].includes(depth) : depth === 8;
  if (!validDepth) throw fail('JXL_INPUT', 'bitDepth: bytes 8; Uint16 10/12/16; floats 16/32');
  return kind;
}

export function customFloat(word, bits, exponentBits) {
  const mb = bits - exponentBits - 1, bias = (1 << (exponentBits - 1)) - 1, top = (1 << exponentBits) - 1;
  const exp = (word >>> mb) & top, frac = word & ((1 << mb) - 1);
  let value = exp === top ? (frac ? NaN : Infinity) : ((exp ? 1 : 0) + frac / 2 ** mb) * 2 ** ((exp || 1) - bias);
  if (word >>> (bits - 1) && value === value) value = -value;
  return value;
}

const f32Scratch = new ArrayBuffer(4), f32U32 = new Uint32Array(f32Scratch), f32View = new Float32Array(f32Scratch);
export function wordFloat32(word) { f32U32[0] = word >>> 0; return f32View[0]; }

export function admitExtraChannelPrecision(data, entry) {
  const kind = typedName.call(data);
  const intArray = kind === 'Uint8Array' || kind === 'Uint8ClampedArray' || kind === 'Uint16Array' || kind === 'Uint32Array';
  const half = kind === 'Float16Array', float = kind === 'Float32Array';
  if (!intArray && !half && !float) throw fail('JXL_INPUT', 'extraChannel samples: unsigned typed, Float16Array or Float32Array');
  const sampleFormat = entry.sampleFormat ?? (float ? 'float32' : half ? 'float16' : 'uint');
  if (!['uint', 'float', 'float16', 'float32'].includes(sampleFormat))
    throw fail('JXL_INPUT', 'extraChannel sampleFormat: uint, float16, float32 or float');
  const bitDepth = entry.bitDepth ?? (sampleFormat === 'float16' ? 16 : data.BYTES_PER_ELEMENT * 8);
  const exponentBits = sampleFormat === 'uint' ? 0 : entry.exponentBits ?? (sampleFormat === 'float16' ? 5 : 8);
  if (sampleFormat === 'uint' && entry.exponentBits !== undefined && entry.exponentBits !== 0)
    throw fail('JXL_INPUT', 'extraChannel integer samples: exponentBits 0');
  if (sampleFormat === 'float16' && (bitDepth !== 16 || exponentBits !== 5) || sampleFormat === 'float32' && (bitDepth !== 32 || exponentBits !== 8))
    throw fail('JXL_INPUT', 'extraChannel sampleFormat: use float for custom precision');
  if (!Number.isInteger(bitDepth) || bitDepth < 1 || bitDepth > (exponentBits ? 32 : 31))
    throw fail('JXL_INPUT', 'extraChannel bitDepth: out of range');
  if (exponentBits) {
    const mantissa = bitDepth - exponentBits - 1;
    if (!Number.isInteger(exponentBits) || exponentBits < 2 || exponentBits > 8 || mantissa < 2 || mantissa > 23)
      throw fail('JXL_INPUT', 'extraChannel float precision: invalid exponent or mantissa');
  } else if (float || half) throw fail('JXL_INPUT', 'extraChannel float array: floating sampleFormat required');
  if (float && (bitDepth !== 32 || exponentBits !== 8)) throw fail('JXL_INPUT', 'Float32Array: bitDepth 32, exponentBits 8');
  if (half && (bitDepth !== 16 || exponentBits !== 5)) throw fail('JXL_INPUT', 'Float16Array: bitDepth 16, exponentBits 5');
  if (bitDepth > data.BYTES_PER_ELEMENT * 8) throw fail('JXL_INPUT', 'extraChannel array: precision exceeds element width');
  if (!float && !half && sampleFormat === 'uint') {
    const max = 2 ** bitDepth - 1;
    for (let i = 0; i < data.length; i++) if (data[i] > max) throw fail('JXL_INPUT', 'extraChannel sample: exceeds bitDepth');
  }
  return {kind, sampleFormat, bitDepth, exponentBits};
}

export function admitExtraChannelsForVerify(extraChannels, width, height) {
  if (!Array.isArray(extraChannels) || extraChannels.length > 256) throw fail('JXL_INPUT', 'extraChannels: array <=256');
  for (let index = 0; index < extraChannels.length; index++) {
    const entry = extraChannels[index];
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) throw fail('JXL_INPUT', `extraChannel ${index}: object`);
    const typeName = Object.hasOwn(entry, 'type') ? entry.type : undefined;
    if (typeof typeName !== 'string' || !Object.hasOwn(EXTRA_TYPES, typeName))
      throw fail('JXL_INPUT', 'extraChannel type: alpha, depth, spot, selection, black, cfa, thermal or optional');
    const code = EXTRA_TYPES[typeName];
    const dimShift = entry.dimShift ?? 0;
    if (!Number.isInteger(dimShift) || dimShift < 0 || dimShift > 3) throw fail('JXL_INPUT', 'dimShift: integer 0-3');
    const upsampling = entry.upsampling ?? 1;
    if (![1, 2, 4, 8].includes(upsampling)) throw fail('JXL_INPUT', 'extraChannel upsampling: 1, 2, 4 or 8');
    const total = upsampling * 2 ** dimShift;
    if (total < 1 || total > 8) throw fail('JXL_INPUT', 'extraChannel sampling: factor 1-8');
    if (entry.alphaPremultiplied !== undefined && (code !== 0 || typeof entry.alphaPremultiplied !== 'boolean'))
      throw fail('JXL_INPUT', 'alphaPremultiplied: boolean on alpha channel');
    if (entry.spotColor !== undefined && (code !== 2 || !Array.isArray(entry.spotColor) || entry.spotColor.length !== 4 ||
        entry.spotColor.some(v => typeof v !== 'number' || !Number.isFinite(v) || v < 0 || v > 1)))
      throw fail('JXL_INPUT', 'spotColor: four numbers in 0-1 on spot channel');
    if (entry.cfaChannel !== undefined && (code !== 5 || !Number.isInteger(entry.cfaChannel) || entry.cfaChannel < 0 || entry.cfaChannel > 274))
      throw fail('JXL_INPUT', 'cfaChannel: integer 0-274 on cfa channel');
    const name = entry.name ?? '';
    if (typeof name !== 'string' || new TextEncoder().encode(name).length > 1071)
      throw fail('JXL_INPUT', 'extraChannel name: <=1071 UTF-8 bytes');
    admitExtraChannelPrecision(entry.data, entry);
    const expectedWidth = Math.ceil(width / total), expectedHeight = Math.ceil(height / total);
    if (entry.data.length !== expectedWidth * expectedHeight)
      throw fail('JXL_INPUT', `extraChannel ${index}: samples must be width*height`);
  }
}

function normalizedExtraValue(entry, meta, index) {
  const raw = entry.data[index];
  if (meta.sampleFormat === 'uint') return raw / (2 ** meta.bitDepth - 1);
  if (meta.kind === 'Float32Array' || meta.kind === 'Float16Array') return raw;
  if (meta.sampleFormat === 'float32') return wordFloat32(raw);
  return customFloat(raw, meta.bitDepth, meta.exponentBits);
}

function float16BitsFromUnit(value) {
  const clamped = Math.min(1, Math.max(0, value));
  if (clamped === 0) return 0;
  if (clamped === 1) return 0x3c00;
  f32View[0] = clamped;
  const bits = f32U32[0], exp = ((bits >>> 23) & 255) - 127 + 15;
  if (exp <= 0) return Math.round(clamped * 2 ** 24);
  const mant = bits & 0x7fffff, round = (mant >>> 13) + ((mant >>> 12) & 1);
  return (exp << 10) + round;
}

export function planarToPixels(source, maxPixels) {
  dimensions(source.width, source.height, maxPixels);
  const {width, height, color, ...rest} = source;
  if (!Array.isArray(color) || color.length !== 1 && color.length !== 3)
    throw fail('JXL_INPUT', 'color: 1 gray or 3 RGB planes');
  const firstKind = admitSampleKind(color[0], rest), count = width * height;
  for (const plane of color) {
    if (typedName.call(plane) !== firstKind || plane.length !== count)
      throw fail('JXL_INPUT', 'color planes: shared sample array of width*height');
  }
  const format = rest.sampleFormat ?? (firstKind === 'Float32Array' ? 'float32' : firstKind === 'Float16Array' ? 'float16' : 'uint');
  const depth = rest.bitDepth ?? (format === 'float32' ? 32 : firstKind === 'Uint16Array' || firstKind === 'Float16Array' ? 16 : 8);
  const PlaneType = firstKind === 'Float16Array' ? Uint16Array : color[0].constructor;
  const rgba = new PlaneType(count * 4);
  const c0 = firstKind === 'Float16Array' ? new Uint16Array(color[0].buffer, color[0].byteOffset, count) : color[0];
  const c1 = color.length === 1 ? c0 : firstKind === 'Float16Array' ? new Uint16Array(color[1].buffer, color[1].byteOffset, count) : color[1];
  const c2 = color.length === 1 ? c0 : firstKind === 'Float16Array' ? new Uint16Array(color[2].buffer, color[2].byteOffset, count) : color[2];
  const alphaEntry = Array.isArray(rest.extraChannels) ? rest.extraChannels.find(c => c?.type === 'alpha') : null;
  const alphaMeta = alphaEntry && (alphaEntry.dimShift ?? 0) === 0 && (alphaEntry.upsampling ?? 1) === 1 && alphaEntry.data?.length === count
    ? admitExtraChannelPrecision(alphaEntry.data, alphaEntry) : null;
  const fullAlpha = format === 'uint' ? 2 ** depth - 1 : format === 'float16' ? 0x3c00 : 1;
  for (let i = 0, dst = 0; i < count; i++, dst += 4) {
    rgba[dst] = c0[i]; rgba[dst + 1] = c1[i]; rgba[dst + 2] = c2[i];
    if (!alphaMeta) rgba[dst + 3] = fullAlpha;
    else {
      const unit = normalizedExtraValue(alphaEntry, alphaMeta, i);
      rgba[dst + 3] = format === 'uint' ? Math.round(Math.min(1, Math.max(0, unit)) * fullAlpha)
        : format === 'float16' ? float16BitsFromUnit(unit) : unit;
    }
  }
  const out = {...rest, width, height, data: rgba, ...(firstKind === 'Float16Array' && {sampleFormat: 'float16'})};
  if (color.length === 1 && out.colorEncoding === undefined && out.icc === undefined) {
    const tf = out.transferFunction ?? (format === 'uint' ? 'srgb' : 'linear');
    delete out.colorSpace; delete out.transferFunction;
    out.colorEncoding = {space: 'gray', whitePoint: 'd65', transferFunction: tf, renderingIntent: 'relative'};
  }
  return out;
}

function opaqueDecoded(decoded) {
  const data = decoded.data, max = decoded.format === 'uint8' ? 255 : decoded.format === 'uint16' ? 65535 : 1;
  for (let i = 3; i < data.length; i += 4) if (data[i] !== max) return false;
  return true;
}

function decodedChannelToInput(channel) {
  const type = EXTRA_NAMES[channel.type] ?? 'optional';
  const base = {
    type,
    ...(channel.name && {name: channel.name}),
    ...(channel.type === 0 && channel.associated && {alphaPremultiplied: true}),
    ...(channel.type === 2 && channel.spotColor && {spotColor: [...channel.spotColor]}),
    ...(channel.type === 5 && channel.cfaChannel !== undefined && {cfaChannel: channel.cfaChannel}),
  };
  const bits = channel.bitDepth?.bits ?? 32, isFloat = Boolean(channel.bitDepth?.float);
  if (!isFloat && bits >= 1 && bits <= 23 && !channel.dimShift && channel.data instanceof Float32Array) {
    const max = 2 ** bits - 1, src = channel.data;
    let exactWords = true;
    for (let i = 0; i < src.length; i++) {
      const q = Math.round(src[i] * max);
      if (q < 0 || q > max || !Object.is(Math.fround(q / max), src[i])) { exactWords = false; break; }
    }
    if (exactWords) {
      const Out = bits <= 8 ? Uint8Array : bits <= 16 ? Uint16Array : Uint32Array;
      const out = new Out(src.length);
      for (let i = 0; i < src.length; i++) out[i] = Math.round(src[i] * max);
      return {...base, bitDepth: bits, sampleFormat: 'uint', data: out};
    }
  }
  return {...base, bitDepth: 32, sampleFormat: 'float32', data: new Float32Array(channel.data)};
}

export function decodedToReference(decoded, fromDecoded) {
  const list = Array.isArray(decoded?.extraChannels) ? decoded.extraChannels : [];
  const hasExtras = list.some(c => c?.type !== 0 || c?.name || c?.dimShift) || list.filter(c => c?.type === 0).length > 1;
  if (!hasExtras) return fromDecoded(decoded);
  const firstAlpha = list.findIndex(c => c?.type === 0);
  const stripped = {...decoded, extraChannels: firstAlpha >= 0 ? [list[firstAlpha]] : []};
  const base = fromDecoded(stripped);
  const implicitAlpha = list[0]?.type === 0 && !list[0].name && !list[0].associated && !list[0].dimShift && !opaqueDecoded(decoded);
  const kept = implicitAlpha ? list.slice(1) : list;
  return {...base, ...(kept.length && {extraChannels: kept.map(decodedChannelToInput)})};
}

export function sampleView(bytes,Type) {
  if (Type === Uint8Array) return bytes;
  const size = Type.BYTES_PER_ELEMENT, length = bytes.length / size;
  const at = (n,fallback) => n === undefined ? fallback : (n = Math.trunc(n) || 0) < 0 ? Math.max(0,length + n) : Math.min(length,n);
  const subarray = (from,to) => {
    from = at(from,0); to = Math.max(from,at(to,length));
    let part = bytes.subarray(from * size,to * size);
    if (part.byteOffset % size) part = part.slice();
    return new Type(part.buffer,part.byteOffset,part.byteLength / size);
  };
  const known = {length,byteLength:bytes.length,byteOffset:0,BYTES_PER_ELEMENT:size,constructor:Type,subarray,then:undefined,
    ahead:typeof bytes.ahead === 'function' ? (from,to) => bytes.ahead(from * size,to * size) : undefined};
  return new Proxy(new Type(0),{get:(_,key) => Object.hasOwn(known,key) ? known[key]
    : key === Symbol.toStringTag ? Type.name : typeof key === 'symbol' && Symbol.keyFor(key)?.startsWith('rapier-jxl.journal') ? undefined
    : (all => { const value = Reflect.get(all,key); return typeof value === 'function' ? value.bind(all) : value; })(subarray()),
    getPrototypeOf:() => Type.prototype});
}
