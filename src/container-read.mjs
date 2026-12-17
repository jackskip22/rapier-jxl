// SPDX-License-Identifier: MIT
import {fault} from './fault.mjs';
import {SIGNATURE, FTYP, CODESTREAM, PARTIAL, LEVEL, boxWords, boxCursor, nextBox, endBoxes as containerEnd} from './container.mjs';
import {journaling, journalTool, sliceBytes} from './step-journal.mjs';

export const invalid = message => fault('JXL_INPUT', message);
export const fourcc = value => String.fromCharCode(value >>> 24, value >>> 16 & 255, value >>> 8 & 255, value & 255);
export function record(value, name) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw invalid(name + ': object');
}
export function uint(value, maximum, name, minimum = 0) {
  if (!Number.isSafeInteger(value) || value < minimum || value > maximum) throw invalid(name + ': integer ' + minimum + '-' + maximum);
  return value;
}
export function limit(options) { record(options, 'Container options'); return uint(options.maxBytes ?? Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER, 'maxBytes', 1); }
export function boxLimit(options) { return uint(options.maxBoxes ?? Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER, 'maxBoxes', 1); }
export function bounded(length, maximum) {
  if (!Number.isSafeInteger(length) || length > maximum) throw fault('JXL_SIZE', 'container: exceeds maxBytes');
  return length;
}
export function byteArray(value, name) { if (!(value instanceof Uint8Array)) throw invalid(name + ': Uint8Array'); return value; }
export function joinBytes(parts, maximum) {
  const length = parts.reduce((sum, part) => bounded(sum + part.length, maximum), 0), result = new Uint8Array(length);
  let cursor = 0;
  for (const part of parts) { result.set(part, cursor); cursor += part.length; }
  return result;
}
export function containerStart(bytes, maximum) {
  byteArray(bytes, 'JPEG XL input'); bounded(bytes.length, maximum);
  const prefix = bytes.subarray(0, Math.min(bytes.length, SIGNATURE.length));
  if (prefix[0] === 255 && prefix[1] === 10) return {raw: true};
  if (!SIGNATURE.every((byte, i) => prefix[i] === byte)) throw invalid('signature');
  return {...boxCursor(), full: null};
}
export function containerNext(bytes, maxBoxes, state, words, span, byIndex) {
  const row = nextBox(bytes, maxBoxes, state, words);
  if (!row) return null;
  const {entry: box, sequence, last, unbounded} = row, {at, body, end, type} = box;
  const data = span(body, end), headerLength = body - at, entry = {...box, data, headerLength, unbounded};
  let fragment;
  if (type === CODESTREAM) state.full = data;
  else if (type === PARTIAL) {
    fragment = {sequence, last, byteOffset: body + 4, byteLength: end - body - 4, headerLength};
    byIndex.set(sequence, span(body + 4, end));
  }
  return {entry, fragment};
}
export function containerSignature(codestream) {
  const signature = codestream.subarray(0, 2);
  if (signature[0] !== 255 || signature[1] !== 10) throw invalid('codestream: invalid JPEG XL signature');
}
const rawContainer = bytes => ({codestream: bytes, level: 5, minorVersion: 0, entries: [], fragments: []});
export function scanContainer(bytes, maximum, maxBoxes = Number.MAX_SAFE_INTEGER) {
  const state = containerStart(bytes, maximum);
  if (state.raw) return rawContainer(bytes);
  const words = boxWords(bytes), entries = [], fragments = [], byIndex = new Map();
  const span = (from, to) => sliceBytes(bytes, from, to);
  while (state.at < bytes.length) {
    const row = containerNext(bytes, maxBoxes, state, words, span, byIndex);
    if (row) { entries.push(row.entry); if (row.fragment) fragments.push(row.fragment); }
  }
  containerEnd(state);
  let codestream = state.full;
  if (!codestream) {
    const parts = [];
    for (let i = 0; i < fragments.length; i++) { if (!byIndex.has(i)) throw invalid('codestream fragment: missing'); parts.push(byIndex.get(i)); }
    codestream = joinBytes(parts, maximum);
  }
  containerSignature(codestream);
  return {codestream, level: state.level, minorVersion: state.minorVersion, entries, fragments};
}
export function readContainer(bytes, options = {}) {
  const source = scanContainer(bytes, limit(options), boxLimit(options));
  return {codestream: source.codestream, level: source.level, minorVersion: source.minorVersion,
    auxiliary: source.entries.filter(row => ![FTYP, LEVEL, CODESTREAM, PARTIAL].includes(row.type)).map(row =>
      ({boxType: fourcc(row.type), data: row.data, extended: row.headerLength === 16}))};
}
export function* readContainerSteps(bytes, options = {}) {
  if (!journaling()) return readContainer(bytes, options);
  return yield* journalTool('containerRead')(bytes, options, {limit, boxLimit, containerStart, containerNext, containerEnd,
    containerSignature, boxWords, fourcc, invalid, ignored: [FTYP, LEVEL, CODESTREAM, PARTIAL]});
}
