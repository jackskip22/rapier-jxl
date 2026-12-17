// SPDX-License-Identifier: MIT
import {BitWriter} from './bits.mjs';
import {fault} from './admit.mjs';
import {prepareCoefficientOrders} from './coefficient-orders.mjs';
import {naturalOrder} from './coefficient-layout.mjs';
import {COEFFICIENT_ORDER_BUCKETS} from './coefficient-orders.mjs';

export function progressiveValue(passes, coefficient, position, width, height, passIndex) {
  if (!coefficient) return 0;
  const x = position % width, y = Math.floor(position / width);
  let reconstructed = 0;
  for (let i = 0; i <= passIndex; i++) {
    const pass = passes[i];
    const part = x < width / pass.downsample && y < height / pass.downsample ?
      Math.trunc((coefficient - reconstructed) / pass.scale) : 0;
    if (i === passIndex) return part;
    reconstructed += part * pass.scale;
  }
  return 0;
}

export function progressivePasses(option) {
  if (option === undefined || option === false) return null;
  let passes;
  if (option === true || option === 'spectral') passes = [{downsample: 4, shift: 0}, {downsample: 2, shift: 0}, {downsample: 1, shift: 0}];
  else if (option === 'successive') passes = [{downsample: 1, shift: 2}, {downsample: 1, shift: 1}, {downsample: 1, shift: 0}];
  else if (option === 'responsive') passes = [{downsample: 4, shift: 1}, {downsample: 2, shift: 1}, {downsample: 1, shift: 1}, {downsample: 1, shift: 0}];
  else if (option && typeof option === 'object' && Array.isArray(option.passes)) passes = option.passes;
  else throw fault('JXL_INPUT', 'progressive: false, spectral, successive, responsive or 2-11 passes');
  if (passes.length < 2 || passes.length > 11) throw fault('JXL_INPUT', 'passes: 2-11 items');
  passes = passes.map(pass => {
    if (!pass || typeof pass !== 'object') throw fault('JXL_INPUT', 'pass: {downsample, shift}');
    const downsample = pass.downsample ?? 1, shift = pass.shift ?? 0;
    if (![1, 2, 4, 8].includes(downsample) || !Number.isInteger(shift) || shift < 0 || shift > 3)
      throw fault('JXL_INPUT', 'downsample: 1, 2, 4 or 8; shift: 0-3');
    return {downsample, shift, scale: 1 << shift};
  });
  for (let i = 1; i < passes.length; i++) if (passes[i].downsample > passes[i - 1].downsample || passes[i].shift > passes[i - 1].shift)
    throw fault('JXL_INPUT', 'passes: out of order');
  if (passes.at(-1).downsample !== 1 || passes.at(-1).shift !== 0) throw fault('JXL_INPUT', 'last pass: downsample 1, shift 0');
  return passesHeader(passes);
}

export const spectralPasses = () => passesHeader([{downsample: 4, shift: 0, scale: 1}, {downsample: 2, shift: 0, scale: 1}, {downsample: 1, shift: 0, scale: 1}]);

function passesHeader(passes) {
  const header = new BitWriter(32), hints = [];
  header.writeU32([[0, 1], [0, 2], [0, 3], [3, 4]], passes.length);
  for (let i = 0; i < passes.length - 1 && i < 8; i++) {
    const {downsample, shift} = passes[i];
    if (shift === 0 && downsample < (hints.at(-1)?.downsample ?? 8)) hints.push({downsample, last: i});
  }
  header.writeU32([[0, 0], [0, 1], [0, 2], [1, 3]], hints.length);
  for (const pass of passes.slice(0, -1)) header.write(2, pass.shift);
  for (const hint of hints) header.writeU32([[0, 1], [0, 2], [0, 4], [0, 8]], hint.downsample);
  for (const hint of hints) header.writeU32([[0, 0], [0, 1], [0, 2], [3, 0]], hint.last);
  let minimum = 3, maximum = 2;
  const brackets = passes.map((pass, index) => {
    const hint = hints.find(hint => hint.last === index);
    if (hint) minimum = 31 - Math.clz32(hint.downsample);
    if (index === passes.length - 1) minimum = 0;
    const bracket = {minimum, maximum}; maximum = minimum - 1; return bracket;
  });
  return {passes, count: passes.length, header: {bytes: header.bytes, at: header.at, pending: header.pending, acc: header.acc}, brackets, alphaPass: hints.find(hint => hint.downsample === 1)?.last ?? passes.length - 1};
}

export function progressiveOrders(progression) {
  if (!progression) return null;
  const nat = naturalOrder(1, 1), {passes} = progression, inBand = (k, d) => k % 8 < 8 / d && k >> 3 < 8 / d;
  let any = false;
  const maps = passes.map((pass, p) => {
    const prev = passes.slice(0, p).filter(e => !e.shift);
    if (!prev.length) return {dct8: [null, null, null]};
    const live = r => inBand(nat[r], pass.downsample) && !prev.some(e => inBand(nat[r], e.downsample));
    const ord = [0];
    for (let r = 1; r < 64; r++) if (live(r)) ord.push(r);
    for (let r = 1; r < 64; r++) if (!live(r)) ord.push(r);
    return ord.every((r, i) => r === i) ? {dct8: [null, null, null]} : (any = true, {dct8: [ord, ord, ord]});
  });
  return any ? prepareCoefficientOrders({passes: maps}, passes.length) : null;
}

const BAND_MIN_BLOCKS = 32, BAND_MAX_SIZE = 256, BAND_ORDERS = new WeakMap();
export function bandOrders(progression, used) {
  let byUse = BAND_ORDERS.get(progression);
  if (!byUse) BAND_ORDERS.set(progression, byUse = new Map());
  const ids = COEFFICIENT_ORDER_BUCKETS.filter(b => b.width * b.height <= BAND_MAX_SIZE && used.has(b.id)).map(b => b.id), key = ids.join(',');
  if (byUse.has(key)) return byUse.get(key);
  const {passes} = progression;
  const maps = passes.map((pass, p) => {
    const prev = passes.slice(0, p).filter(e => !e.shift), map = {};
    for (const id of ids) {
      const bucket = COEFFICIENT_ORDER_BUCKETS[id], cx = bucket.width / 8, cy = bucket.height / 8, nat = naturalOrder(cx, cy);
      const width = cx * 8, height = cy * 8, inBand = (position, d) => position % width < width / d && Math.floor(position / width) < height / d;
      const live = r => inBand(nat[r], pass.downsample) && !prev.some(e => inBand(nat[r], e.downsample));
      const ord = [];
      for (let r = 0; r < bucket.lowFrequencyCount; r++) ord.push(r);
      for (let r = bucket.lowFrequencyCount; r < nat.length; r++) if (live(r)) ord.push(r);
      for (let r = bucket.lowFrequencyCount; r < nat.length; r++) if (!live(r)) ord.push(r);
      if (!ord.every((r, i) => r === i)) map[bucket.name] = [ord, ord, ord];
    }
    return map;
  });
  const orders = maps.some(map => Object.keys(map).length) ? prepareCoefficientOrders({passes: maps}, passes.length) : null;
  byUse.set(key, orders);
  return orders;
}
export function bandBuckets(strategyData, buckets) {
  if (!strategyData) return new Set([0]);
  const counts = new Map();
  for (const group of strategyData.groups) for (const block of group) { const id = buckets[block.id]; counts.set(id, (counts.get(id) || 0) + 1); }
  return new Set([...counts].filter(([, n]) => n >= BAND_MIN_BLOCKS).map(([id]) => id));
}
