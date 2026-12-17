// SPDX-License-Identifier: MIT
import {fault} from './fault.mjs';
import {BitWriter} from './bits.mjs';
import {buildTokenCoding} from './entropy.mjs';
import {buildCode, uintConfig, hybridToken, writeHybrid, writeHistograms} from './prefix.mjs';

const COEFFICIENT_CONFIGS = [/* @__PURE__ */ uintConfig(0), /* @__PURE__ */ uintConfig(1), /* @__PURE__ */ uintConfig(2), /* @__PURE__ */ uintConfig(3), /* @__PURE__ */ uintConfig(4), /* @__PURE__ */ uintConfig(4, 1, 1), /* @__PURE__ */ uintConfig(5, 1, 1), /* @__PURE__ */ uintConfig(2, 0, 1), /* @__PURE__ */ uintConfig(3, 0, 1)];
const COEFFICIENT_ALPHABET = 128;

function eachCoefficientValue(counts, ctx, visit) {
  const hasRow = typeof counts.rowAt === 'function', base = hasRow ? counts.rowAt(ctx) : ctx * 64, slab = hasRow ? counts.rowSlab() : counts.small;
  if (base >= 0) for (let value = 0; value < 64; value++) if (slab[base + value]) visit(value, slab[base + value]);
  const large = hasRow ? counts.largeAt(ctx) : counts.large[ctx];
  if (large) for (const [value, frequency] of large) visit(value, frequency);
}

function validateCoefficientCounts(counts) {
  let total = 0;
  for (let ctx = 0; ctx < counts.contexts; ctx++) {
    let sum = 0;
    eachCoefficientValue(counts, ctx, (value, frequency) => {
      if (!Number.isInteger(value) || value < 0 || value > 0xffffffff || !Number.isSafeInteger(frequency) || frequency <= 0) throw fault('JXL_INTERNAL', 'coefficient-coding:counts');
      sum += frequency;
    });
    if (sum !== counts.totals[ctx]) throw fault('JXL_INTERNAL', 'coefficient-coding:sum');
    total += sum;
  }
  if (!Number.isSafeInteger(total) || total > 0xffffffff) throw fault('JXL_INTERNAL', 'coefficient-coding:capacity');
}

function priceCoefficientHistogram(counts, contexts, config, code) {
  const frequencies = new Uint32Array(COEFFICIENT_ALPHABET), slots = [0, 0, 0];
  let extraBits = 0;
  for (const ctx of contexts) eachCoefficientValue(counts, ctx, (value, frequency) => {
    hybridToken(config, value, slots);
    const [token, bits] = slots;
    if (!Number.isInteger(token) || token < 0 || token >= COEFFICIENT_ALPHABET) throw fault('JXL_INTERNAL', 'coefficient-coding:alphabet');
    frequencies[token] += frequency;
    extraBits += frequency * bits;
  });
  code ||= buildCode(frequencies);
  let payloadBits = extraBits;
  for (let token = 0; token < COEFFICIENT_ALPHABET; token++) if (frequencies[token]) {
    const length = code.lengths[token], single = code.simple?.length === 1 && code.simple[0] === token;
    if (token >= code.alphabetSize || !(length > 0 || single)) throw fault('JXL_INTERNAL', 'coefficient-coding:absent');
    payloadBits += frequencies[token] * length;
  }
  const histogram = {config, code}, header = new BitWriter(256);
  writeHistograms(header, {contextMap: new Uint8Array(1), histograms: [histogram]});
  return {histogram, payloadBits, bits: header.bitLength + payloadBits};
}

export function buildExactTokenCoding(counts, options) {
  validateCoefficientCounts(counts);
  const incumbent = buildTokenCoding(counts, options), contextMap = incumbent.contextMap;
  const contexts = incumbent.histograms.map(() => []);
  for (let ctx = 0; ctx < counts.contexts; ctx++) if (counts.totals[ctx]) contexts[contextMap[ctx]].push(ctx);
  let payloadBits = 0;
  const histograms = incumbent.histograms.map(({config, code}, index) => {
    let best = priceCoefficientHistogram(counts, contexts[index], config, code);
    for (const candidate of COEFFICIENT_CONFIGS) {
      const priced = priceCoefficientHistogram(counts, contexts[index], candidate);
      if (priced.bits < best.bits) best = priced;
    }
    payloadBits += best.payloadBits;
    return best.histogram;
  });
  const header = new BitWriter();
  writeHistograms(header, {contextMap, histograms});
  const write = (w, ctx, value) => {
    const histogram = histograms[contextMap[ctx]];
    writeHybrid(w, histogram.code, histogram.config, value);
  };
  const writeTokens = (w, ctxs, values, n) => { for (let i = 0; i < n; i++) write(w, ctxs[i], values[i]); };
  const writeFilled = options?.kernels?.prefixFilled({contextMap, histograms}) || undefined;
  return {contextMap, histograms, write, writeTokens, writeFilled, bits: header.bitLength + payloadBits};
}
