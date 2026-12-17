// SPDX-License-Identifier: MIT
import {BROTLI_TRANSFORMS} from './brotli-transforms.mjs';

const WORD_BITS = [0,0,0,0,10,10,11,11,10,10,10,10,10,9,9,8,7,7,8,7,7,6,6,5,5];
const WORD_BASE = /* @__PURE__ */ WORD_BITS.reduce((a, b, i) => [...a, a[i] + (i < 4 ? 0 : i << b)], [0]);

export function dictionaryWord(length, wordId, d, r, dictionary, remaining, requireValue) {
  requireValue(d <= 0x7ffffffc && length >= 4 && length <= 24, 'Invalid Brotli dictionary word length.', r);
  const words = 1 << WORD_BITS[length], transform = BROTLI_TRANSFORMS[Math.floor(wordId / words)];
  requireValue(transform, 'Invalid Brotli dictionary transformation.', r);
  const [prefix, action, suffix] = transform, start = action >= 3 && action <= 11 ? Math.min(length, action - 2) : 0;
  const stop = action >= 12 ? Math.max(0, length - (action - 11)) : length, wordLength = Math.max(0, stop - start);
  const total = prefix.length + wordLength + suffix.length;
  requireValue(total <= remaining && !(total === 0 && d <= 120), 'Brotli dictionary word exceeds its meta-block.', r);
  const dict = dictionary(), output = new Uint8Array(total); let at = 0;
  for (let i = 0; i < prefix.length; i++) output[at++] = prefix.charCodeAt(i);
  const wordStart = at, base = WORD_BASE[length] + (wordId % words) * length + start;
  if (wordLength) output.set(dict.subarray(base, base + wordLength), at);
  at += wordLength;
  if (action === 1 || action === 2) {
    for (let i = wordStart; i < at;) {
      const byte = output[i], width = byte < 192 ? 1 : byte < 224 ? 2 : 3;
      if (width === 1) { if (byte >= 97 && byte <= 122) output[i] ^= 32; }
      else if (i + width <= at) output[i + width - 1] ^= width === 2 ? 32 : 5;
      if (action === 1) break;
      i += width;
    }
  }
  for (let i = 0; i < suffix.length; i++) output[at++] = suffix.charCodeAt(i);
  return output;
}
