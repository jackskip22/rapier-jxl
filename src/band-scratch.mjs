// SPDX-License-Identifier: MIT
import {onCallEnd, onTransientDrop} from './call-scope.mjs';
const held = new Map();
const MOST = 16 * 1024 * 1024;
export const dropBandScratch = () => { held.clear(); };
onCallEnd(dropBandScratch, dropBandScratch);
onTransientDrop(dropBandScratch);
export function bandScratch(Type, slot, length) {
  if (length * Type.BYTES_PER_ELEMENT > MOST) return new Type(length);
  const key = Type.name + ':' + slot;
  let kept = held.get(key);
  if (!kept || kept.length < length) { kept = new Type(length); held.set(key, kept); }
  return kept.subarray(0, length);
}
