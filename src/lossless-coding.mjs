import {BitWriter, floorLog2} from './bits.mjs';
import {uintConfig, hybridToken, priceCode, writePrefixCode, writeUintConfig} from './prefix.mjs';
import {ALPHABET} from './modular.mjs';

const LOSSLESS_INTEGER_CONFIGS = [uintConfig(0), uintConfig(4), uintConfig(4, 1, 1), uintConfig(3, 0, 1), uintConfig(4, 2, 0), uintConfig(4, 2, 1), uintConfig(4, 1, 2)];
const HEADER_WRITER = new BitWriter(128);

export function losslessPayloadBits(raw, config, code) {
  const token = [0, 0, 0], end = raw.length - 33;
  let bits = 0;
  for (let value = 0; value < end; value++) if (raw[value]) {
    hybridToken(config, value, token);
    bits += raw[value] * (code.lengths[token[0]] + token[1]);
  }
  for (let s = 0; s < 33; s++) if (raw[end + s]) bits += raw[end + s] * (code.lengths[224 + s] + (s < 16 ? 0 : s - 12));
  return bits;
}

export function losslessCoding(raw) {
  const token = [0, 0, 0], literals = [], lengths = raw.lengths || raw.subarray(raw.length - 33);
  if (raw.literalPairs) {
    const pairs = raw.literalPairs, end = raw.literalPairsLen ?? pairs.length;
    for (let i = 0; i < end; i++) literals.push(pairs[i]);
  } else if (raw.literals) {
    for (const [value, count] of raw.literals) if (count) literals.push(value, count);
  } else {
    for (let value = 0, end = raw.length - 33; value < end; value++) if (raw[value]) literals.push(value, raw[value]);
  }
  let runExtra = 0;
  for (let s = 0; s < 33; s++) runExtra += lengths[s] * Math.max(0, s - 12);
  let original, best;
  candidate: for (const config of LOSSLESS_INTEGER_CONFIGS) {
    const freqs = new Uint32Array(ALPHABET);
    let extra = runExtra;
    for (let i = 0; i < literals.length; i += 2) {
      hybridToken(config, literals[i], token);
      if (token[0] >= 224) continue candidate;
      freqs[token[0]] += literals[i + 1]; extra += literals[i + 1] * token[1];
    }
    freqs.set(lengths, 224);
    const code = priceCode(freqs), w = HEADER_WRITER;
    w.at = 0; w.acc = 0; w.pending = 0;
    writeUintConfig(w, config); writePrefixCode(w, code);
    let bits = w.bitLength + extra + (code.alphabetSize === 1 ? 1 : 5 + floorLog2(code.alphabetSize - 1));
    for (let s = 0; s < code.alphabetSize; s++) if (freqs[s]) bits += freqs[s] * code.lengths[s];
    const model = {config, freqs, bits, extra};
    if (!original) original = model;
    if (!best || bits < best.bits) best = model;
  }
  return [original, best];
}

export function losslessLowerBoundBits(raw) {
  const token = [0, 0, 0], end = raw.length - 33, lengths = raw.subarray(end);
  let runExtra = 0;
  for (let k = 0; k < 33; k++) runExtra += lengths[k] * Math.max(0, k - 12);
  const literals = [];
  for (let value = 0; value < end; value++) if (raw[value]) literals.push(value, raw[value]);
  let least = Infinity;
  candidate: for (const config of LOSSLESS_INTEGER_CONFIGS) {
    const freqs = new Uint32Array(ALPHABET);
    let extra = runExtra;
    for (let i = 0; i < literals.length; i += 2) {
      hybridToken(config, literals[i], token);
      if (token[0] >= 224) continue candidate;
      freqs[token[0]] += literals[i + 1]; extra += literals[i + 1] * token[1];
    }
    freqs.set(lengths, 224);
    const leaves = [];
    for (let k = 0; k < ALPHABET; k++) if (freqs[k]) leaves.push(freqs[k]);
    leaves.sort((a, b) => a - b);
    const parents = [];
    let a = 0, b = 0, huff = 0;
    const take = () => a < leaves.length && (b >= parents.length || leaves[a] <= parents[b]) ? leaves[a++] : parents[b++];
    for (let i = 1; i < leaves.length; i++) { const weight = take() + take(); parents.push(weight); huff += weight; }
    if (extra + huff < least) least = extra + huff;
  }
  return least;
}
