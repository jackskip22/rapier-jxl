// SPDX-License-Identifier: MIT
import {readEntropy, modelSizes, windowBytes, writeModel, writeBlock, syncStream, STREAM_BLOCK_BYTES, HISTORY_BYTES} from './decode-entropy.mjs';
import {streamKernels} from './decode-kernels.mjs';
import {requireDecode, unpackSigned} from './decode-bits.mjs';
import {DEFAULT_WEIGHTED, RECIPROCAL_WP} from './decode-modular-weights.mjs';
import {part} from './decode-parts.mjs';

const POWERS = [1]; for (let i = 1; i <= 32; i++) POWERS.push(POWERS[i - 1] * 2);
const DEFAULT_MAX_SAMPLES = 134217728;
const DEFAULT_MAX_WORK = 536870912;
const EMPTY_I32 = /* @__PURE__ */ new Int32Array(0);
function workLimit(modularWork, remaining) {
  modularWork.remaining = remaining;
  throw Object.assign(new RangeError('Modular work: over maxPixels budget'), {code: 'JXL_LIMIT'});
}

export const maTreeMaxDepth = level => level === 10 ? 2048 : 64;

export function readMATree(r, {maxNodes = 1048576, maxDepth = 2048} = {}) {
  requireDecode(Number.isSafeInteger(maxNodes) && maxNodes > 0 && maxNodes <= 1048576 &&
    Number.isSafeInteger(maxDepth) && maxDepth > 0 && maxDepth <= 2048, 'MA tree bound', r);
  const coding = readEntropy(r, 6, {values: maxNodes * 5, distanceMultiplier: 0});
  const nodes = [{depth: 0}];
  let leaves = 0, weighted = false;
  for (let i = 0; i < nodes.length; i++) {
    requireDecode(nodes.length <= maxNodes && nodes[i].depth <= maxDepth, 'MA tree: over limit', r);
    const node = nodes[i], property = coding.read(1);
    if (property) {
      node.property = property - 1; node.value = unpackSigned(coding.read(0));
      requireDecode(node.property <= 255, 'MA property', r);
      node.left = nodes.length; node.right = nodes.length + 1;
      nodes.push({depth: node.depth + 1}, {depth: node.depth + 1});
      weighted ||= node.property === 15;
    } else {
      node.property = -1; node.context = leaves++; node.predictor = coding.read(2);
      node.offset = unpackSigned(coding.read(3));
      const exponent = coding.read(4), mantissa = coding.read(5);
      requireDecode(node.predictor <= 13 && exponent <= 30 && mantissa <= POWERS[31 - exponent] - 2, 'MA leaf', r);
      node.multiplier = (mantissa + 1) * POWERS[exponent];
      weighted ||= node.predictor === 6;
    }
  }
  coding.finish();
  const entropy = readEntropy(r, leaves);
  return {nodes, entropy, weighted, leaves};
}

function channelSamples(channels, maximum) {
  let total = 0;
  for (const c of channels) {
    requireDecode(Number.isSafeInteger(c.width) && Number.isSafeInteger(c.height) && c.width >= 0 && c.height >= 0 &&
      Number.isInteger(c.hshift) && Number.isInteger(c.vshift) && c.hshift >= -1 && c.vshift >= -1 && c.hshift <= 31 && c.vshift <= 31,
      'Modular channel dimensions');
    const samples = c.width * c.height;
    if (!Number.isSafeInteger(samples) || samples > maximum - total) throw Object.assign(new RangeError('Modular samples: over limit'), {code: 'JXL_MEMORY'});
    total += samples;
  }
  return total;
}

const STATIC_PROPS = 3530944;
export function localTree(nodes) {
  const n = nodes.length, property = new Int32Array(n), value = new Int32Array(n), left = new Int32Array(n), right = new Int32Array(n);
  const context = new Int32Array(n), predictor = new Int32Array(n), offset = new Int32Array(n), multiplier = new Int32Array(n);
  let references = 0;
  for (let i = 0; i < n; i++) {
    const node = nodes[i], prop = node.property;
    property[i] = prop > 0x3fffffff ? 0x3fffffff : prop;
    if (prop >= 0) {
      if (prop >= 28) references = 2; else if (prop >= 16 && !references) references = 1;
      value[i] = node.value; left[i] = node.left; right[i] = node.right;
    } else {
      context[i] = node.context; predictor[i] = node.predictor; offset[i] = node.offset; multiplier[i] = node.multiplier;
    }
  }
  return {property, value, left, right, context, predictor, offset, multiplier, tables: new Map(), references};
}

function nodePropFlags(prop) {
  let f = 0;
  if (prop === 0) f |= 4;
  else if (prop === 1) f |= 8;
  else if (prop >= 3 && prop <= 14) {
    f |= 32;
    if (prop === 13) f |= 64;
    if (prop < 9 || prop > 11) f |= 8192;
  }
  else if (prop === 15) f |= 1 | 16;
  else if (prop >= 16) {
    f |= 2;
    if (prop < 28) {
      const rIdx = (prop - 16) >> 2;
      f |= 1 << (7 + rIdx);
      if (prop & 2) f |= 1 << (10 + rIdx);
    }
  }
  return f;
}

function subtreeInfo(tree, root) {
  let info = tree.tables.get(-1 - root);
  if (info === undefined) {
    const {property, predictor, left, right} = tree, stack = [root], seen = new Uint8Array(property.length);
    let count = 0, flags = 0;
    while (stack.length) {
      const node = stack.pop();
      if (seen[node]) continue;
      seen[node] = 1;
      count++;
      const prop = property[node];
      if (prop < 0) {
        const pred = predictor[node];
        if (pred === 6) flags |= 1;
        else if (pred === 13) flags |= 64;
      } else {
        flags |= nodePropFlags(prop);
        stack.push(left[node], right[node]);
      }
    }
    info = {flags, count};
    tree.tables.set(-1 - root, info);
  }
  return info;
}

function flatChannelEntry(local, m, root, channelIndex, streamIndex, foldStatic, rawFlags) {
  const hasStreamSplit = (rawFlags & 8) !== 0;
  const cacheable = !foldStatic || (!hasStreamSplit && channelIndex >= 0 && channelIndex < 62);
  const cacheKey = foldStatic ? root * 64 + channelIndex + 1 : root * 64;
  local.flatCache ??= new Map();
  let entry = cacheable ? local.flatCache.get(cacheKey) : undefined;
  if (!entry) {
    const {property, value, left, right, context, predictor, offset, multiplier, references} = local;
    const map = m.map, contexts = m.contexts, fast = references < 2;
    const words = [], remap = new Map();
    let flags = 0;
    const resolve = idx => {
      while (foldStatic && (property[idx] === 0 || property[idx] === 1)) {
        idx = (property[idx] === 0 ? channelIndex : streamIndex) > value[idx] ? left[idx] : right[idx];
      }
      return idx;
    };
    const emit = rawIdx => {
      const idx = resolve(rawIdx);
      const hit = remap.get(idx);
      if (hit !== undefined) return hit;
      const outIdx = words.length >> 2;
      remap.set(idx, outIdx);
      words.push(0, 0, 0, 0);
      const prop = property[idx], o = outIdx << 2;
      if (prop >= 0) {
        flags |= nodePropFlags(prop);
        const l = emit(left[idx]), r = emit(right[idx]);
        words[o] = fast ? STATIC_PROPS + (prop << 2) : prop;
        words[o + 1] = value[idx];
        words[o + 2] = l << 4;
        words[o + 3] = r << 4;
      } else {
        const pred = predictor[idx], ctx = context[idx];
        if (pred === 6) flags |= 1;
        else if (pred === 13) flags |= 64;
        words[o] = -1 - pred;
        words[o + 1] = ctx >= 0 && ctx < contexts ? map[ctx] : -1;
        words[o + 2] = offset[idx];
        words[o + 3] = multiplier[idx];
      }
      return outIdx;
    };
    emit(root);
    entry = {words: Int32Array.from(words), count: words.length >> 2, flags};
    if (cacheable) local.flatCache.set(cacheKey, entry);
  }
  return entry;
}

function propertyPlan(tree, root) {
  const {property, value} = tree, thresholds = [], stack = [root];
  let tested = -1;
  while (stack.length) {
    const node = stack.pop();
    if (property[node] < 0) continue;
    if (tested >= 0 && property[node] !== tested || !Number.isInteger(value[node]) || Math.abs(value[node]) > 1073741824 || thresholds.length === 256) return null;
    tested = property[node]; thresholds.push(value[node]); stack.push(tree.left[node], tree.right[node]);
  }
  if (tested < 0) return null;
  const low = Math.min(...thresholds), size = Math.max(...thresholds) - low + 2;
  return size > 4096 ? null : {tested, low, high: low + size - 1, size, leaf: null, depth: null};
}
function propertyTable(tree, root, samples) {
  if (!tree.tables.has(root)) tree.tables.set(root, propertyPlan(tree, root));
  const plan = tree.tables.get(root);
  if (!plan || plan.size > samples) return null;
  if (!plan.leaf) {
    const {property, value, left, right} = tree, leaf = new Int32Array(plan.size), depth = new Int32Array(plan.size);
    for (let k = 0; k < plan.size; k++) {
      let node = root, steps = 0;
      while (property[node] >= 0) { steps++; node = plan.low + k > value[node] ? left[node] : right[node]; }
      leaf[k] = node; depth[k] = steps;
    }
    plan.leaf = leaf; plan.depth = depth;
  }
  return plan;
}

function streamChannels(entropy, tree, channels) {
  const kernels = streamKernels(), m = entropy.model, nodes = tree.local.property.length, model = modelSizes(m);
  let stride = 2;
  for (let i = 0; i < channels.length; i++) if (channels[i].width + 2 > stride) stride = channels[i].width + 2;
  const histBytes = m.lz ? (entropy.position === 0 && entropy.remaining < 1048576 ? Math.max(16, entropy.remaining * 4) : HISTORY_BYTES) : 0;
  const sizes = [...model, nodes * 16, nodes * 16, RECIPROCAL_WP.byteLength, STREAM_BLOCK_BYTES, windowBytes(entropy), histBytes,
    4096 * 8, 44, 5 * stride * 8, 192, channels.length * 4];
  for (let i = 0; i < channels.length; i++) sizes.push(channels[i].width * channels[i].height * 4);
  let end = kernels.top;
  for (let i = 0; i < sizes.length; i++) {
    const size = sizes[i];
    requireDecode(Number.isSafeInteger(size) && size >= 0, 'Modular channel dimensions');
    end += Math.ceil(size / 16) * 16;
    if (end > 0x80000000) throw Object.assign(new RangeError('kernel memory: over 2 GiB'), {code: 'JXL_MEMORY'});
  }
  const prevEpoch = kernels.epoch, prevTop = kernels.top, prevBuffer = kernels.buffer;
  const at = kernels.reserve(sizes), i32 = kernels.i32;
  const baseIdx = model.length;
  const nodeAt = at[baseIdx], flatNodeAt = at[baseIdx + 1], reciprocalsAt = at[baseIdx + 2];
  const blockAt = at[baseIdx + 3], bytesAt = at[baseIdx + 4], historyAt = at[baseIdx + 5];
  const leafAt = at[baseIdx + 6], parametersAt = at[baseIdx + 7], weightedAt = at[baseIdx + 8];
  const io = at[baseIdx + 9], refsAt = at[baseIdx + 10];
  let mod = kernels._mod, cModel;
  if (mod && mod.tree === tree && mod.top === prevTop && prevBuffer === kernels.buffer && mod.epoch === prevEpoch) {
    mod.epoch = kernels.epoch;
    cModel = mod.model;
  } else {
    cModel = writeModel(kernels, m, at.slice(0, baseIdx));
    const {property, value, left, right, context, predictor, offset, multiplier, references} = tree.local, map = m.map, contexts = m.contexts, fast = references < 2;
    for (let k = 0, p = nodeAt >> 2; k < nodes; k++, p += 4) {
      const prop = property[k];
      if (prop >= 0) {
        i32[p] = fast ? STATIC_PROPS + (prop << 2) : prop; i32[p + 1] = value[k]; i32[p + 2] = nodeAt + (left[k] << 4); i32[p + 3] = nodeAt + (right[k] << 4);
      } else {
        const ctx = context[k];
        i32[p] = -1 - predictor[k]; i32[p + 1] = ctx >= 0 && ctx < contexts ? map[ctx] : -1; i32[p + 2] = offset[k]; i32[p + 3] = multiplier[k];
      }
    }
    (kernels.u32 ?? new Uint32Array(kernels.buffer)).set(RECIPROCAL_WP, reciprocalsAt >>> 2);
    mod = kernels._mod = {tree, top: prevTop, epoch: kernels.epoch, model: cModel, flatEntry: null, flatAt: -1};
  }
  kernels.m = blockAt < kernels.top + 4194304 ? blockAt : undefined;
  const block = writeBlock(kernels, entropy, blockAt, bytesAt, cModel, historyAt);
  return {kernels, i32, block, samples: at.slice(baseIdx + 11), nodeAt, flatNodeAt, leafAt, parametersAt, weightedAt, reciprocalsAt, io, refsAt, stride, mod};
}

function kernelLocal(K, channel, samples, referencesAt, referenceCount, tree, root, parameters, channelIndex, streamIndex, remaining, info = subtreeInfo(tree.local, root), entropyModel = null) {
  const {kernels, i32, mod} = K, width = channel.width, height = channel.height, nPx = width * height;
  const table = propertyTable(tree.local, root, nPx);
  let runNodeAt = K.nodeAt, runRoot = root, runCount = info.count || tree.local.property.length, runFlags = info.flags;
  const hasStatic01 = (runFlags & 12) !== 0;
  if (!table && entropyModel && (hasStatic01 || tree.local.property.length > 256)) {
    const canFold = hasStatic01 && remaining > nPx * 64;
    if (canFold || !hasStatic01) {
      const entry = flatChannelEntry(tree.local, entropyModel, root, channelIndex, streamIndex, canFold, runFlags);
      if (mod.flatEntry !== entry || mod.flatAt !== K.flatNodeAt) {
        const src = entry.words, n = src.length, dstBase = K.flatNodeAt >> 2, relocBase = K.flatNodeAt;
        for (let i = 0; i < n; i += 4) {
          const p0 = src[i];
          i32[dstBase + i] = p0;
          i32[dstBase + i + 1] = src[i + 1];
          i32[dstBase + i + 2] = p0 >= 0 ? relocBase + src[i + 2] : src[i + 2];
          i32[dstBase + i + 3] = p0 >= 0 ? relocBase + src[i + 3] : src[i + 3];
        }
        mod.flatEntry = entry; mod.flatAt = K.flatNodeAt;
      }
      runNodeAt = K.flatNodeAt;
      runRoot = 0;
      runCount = entry.count;
      runFlags = entry.flags;
      if (!(runFlags & 1)) parameters = null;
    }
  }
  if (table) { i32.set(table.leaf, K.leafAt >> 2); i32.set(table.depth, (K.leafAt >> 2) + 4096); }
  if (parameters) {
    i32.set(parameters, K.parametersAt >> 2);
    i32.fill(0, K.weightedAt >> 2, (K.weightedAt >> 2) + 10 * K.stride);
  }
  const fastProps = tree.local.references < 2 ? 1 : 0;
  const availRefs = (1 << Math.min(3, referenceCount)) - 1;
  const wpNeedsNN = !!(parameters && parameters[5] !== 0);
  let kFlags;
  if (table) {
    const t = table.tested;
    const rBit = fastProps && t >= 16 && t < 28 ? (1 << ((t - 16) >> 2)) & availRefs : 0;
    const hasRefs = !fastProps && t >= 16 && referenceCount > 0 ? 2 : rBit ? 2 : 0;
    const needMaxErr = t === 15 ? 8 : 0;
    const needStatic = t >= 3 && t <= 14 ? 16 : 0;
    const onlyGrad = needStatic && t >= 9 && t <= 11 ? 16384 : 0;
    const needNN = wpNeedsNN || t === 13 || (runFlags & 64) ? 32 : 0;
    const rGrad = rBit && (t & 2) ? rBit : 0;
    kFlags = fastProps | hasRefs | 4 | needMaxErr | needStatic | needNN | (rBit << 6) | (rGrad << 9) | onlyGrad;
  } else {
    const rVal = fastProps ? ((runFlags >>> 7) & 7) & availRefs : 0;
    const rGrad = fastProps ? ((runFlags >>> 10) & 7) & availRefs : 0;
    const hasRefs = !fastProps && (runFlags & 2) && referenceCount > 0 ? 2 : rVal ? 2 : 0;
    const needMaxErr = parameters && (runFlags & 16) ? 8 : 0;
    const needStatic = (runFlags & 32) ? 16 : 0;
    const onlyGrad = needStatic && !(runFlags & 8192) ? 16384 : 0;
    const needNN = wpNeedsNN || (runFlags & 64) ? 32 : 0;
    kFlags = fastProps | hasRefs | 4 | needMaxErr | needStatic | needNN | (rVal << 6) | (rGrad << 9) | onlyGrad;
  }
  const io = K.io >> 2;
  i32[io] = samples; i32[io + 1] = width; i32[io + 2] = height;
  i32[io + 3] = runNodeAt; i32[io + 4] = runRoot;
  i32[io + 5] = table ? K.leafAt : 0; i32[io + 6] = K.leafAt + 4096 * 4;
  i32[io + 7] = table ? table.tested : 0; i32[io + 8] = table ? table.low : 0; i32[io + 9] = table ? table.high : 0;
  i32[io + 10] = parameters ? K.parametersAt : 0; i32[io + 11] = K.weightedAt;
  i32[io + 12] = channelIndex; i32[io + 13] = streamIndex; i32[io + 14] = 0;
  i32[io + 15] = K.block; i32[io + 16] = referencesAt; i32[io + 17] = referenceCount;
  i32[io + 18] = kFlags; i32[io + 19] = runCount;
  i32[io + 20] = 0; i32[io + 21] = 0; i32[io + 22] = 0; i32[io + 23] = K.reciprocalsAt;
  i32[io + 26] = 0; i32[io + 27] = 0; i32[io + 28] = 0;
  kernels.f64[(K.io >> 3) + 12] = remaining;
  const fault = kernels.modular(K.io);
  return {remaining: kernels.f64[(K.io >> 3) + 12], fault};
}

export function decodeLocal(channel, tree, root, parameters, channelIndex, streamIndex, entropy, remaining, modularWork, references = []) {
  const wrapped = {local: tree}, shapes = [...references.map(data => ({width: channel.width, height: channel.height, data})), channel];
  const K = streamChannels(entropy, wrapped, shapes);
  references.forEach((data, k) => K.i32.set(data, K.samples[k] / 4));
  K.i32.set(K.samples.slice(0, references.length), K.refsAt / 4);
  const result = kernelLocal(K, channel, K.samples[references.length], K.refsAt, references.length, wrapped, root, parameters, channelIndex, streamIndex, remaining);
  syncStream(K.kernels, entropy, K.block, result.fault === 5 ? 0 : result.fault);
  if (result.fault === 5) workLimit(modularWork, -1);
  channel.data = new Int32Array(K.kernels.buffer, K.samples[references.length], channel.width * channel.height).slice();
  return result.remaining;
}

function tryConstantChannels(channels, nodes, entropy, streamIndex, remaining, modularWork, deferData = false) {
  const m = entropy.model;
  if (entropy.left !== 0 || (!m.prefix && (entropy.state === null || entropy.state < 65536))) return false;
  let steps = 0;
  const constants = new Int32Array(channels.length);
  for (let channelIndex = 0; channelIndex < channels.length; channelIndex++) {
    const count = channels[channelIndex].width * channels[channelIndex].height;
    if (!count) continue;
    let rootIndex = 0;
    while (nodes[rootIndex].property === 0 || nodes[rootIndex].property === 1) {
      steps++;
      const root = nodes[rootIndex];
      rootIndex = (root.property === 0 ? channelIndex : streamIndex) > root.value ? root.left : root.right;
    }
    const leaf = nodes[rootIndex];
    if (leaf.property >= 0 || leaf.context < 0 || leaf.context >= m.contexts) return false;
    const cluster = m.map[leaf.context], code = m.codes[cluster], cfg = m.configs[cluster];
    if (code.single < 0 || code.single >= cfg.fastLimit) return false;
    const val = (leaf.offset + Math.imul(unpackSigned(code.single), leaf.multiplier)) | 0;
    if (leaf.predictor !== 0 && (leaf.predictor === 6 || val !== 0)) return false;
    constants[channelIndex] = val;
  }
  if (remaining - steps < 0) return false;
  modularWork.remaining = remaining - steps;
  for (let c = 0; c < channels.length; c++) {
    const channel = channels[c], count = channel.width * channel.height, val = constants[c];
    channel.decoded = count;
    if (deferData) {
      channel.data = EMPTY_I32;
    } else {
      const data = new Int32Array(count);
      if (count && val !== 0) data.fill(val);
      channel.data = data;
    }
    channel.constant = val;
    entropy.remaining -= count;
    entropy.position += count;
  }
  entropy.finish();
  return true;
}

function decodeChannels(r, channels, tree, parameters, streamIndex, modularWork, deferData = false, borrowView = false) {
  const nCh = channels.length;
  if (!nCh) return;
  let values = 0, distanceMultiplier = 0, uniformShape = true;
  const w0 = channels[0].width, h0 = channels[0].height, hs0 = channels[0].hshift, vs0 = channels[0].vshift;
  for (let i = 0; i < nCh; i++) {
    const c = channels[i];
    values += c.width * c.height;
    if (c.width > distanceMultiplier) distanceMultiplier = c.width;
    if (i > 0 && (c.width !== w0 || c.height !== h0 || c.hshift !== hs0 || c.vshift !== vs0)) uniformShape = false;
  }
  let remaining = modularWork.remaining - 2 * values;
  modularWork.remaining = remaining;
  if (remaining < 0) workLimit(modularWork, remaining);
  const entropy = tree.entropy.start(r, {values, distanceMultiplier});
  entropy.begin();
  const nodes = tree.nodes;
  if (tryConstantChannels(channels, nodes, entropy, streamIndex, remaining, modularWork, deferData)) return;
  tree.local ??= localTree(nodes);
  const K = streamChannels(entropy, tree, channels);
  let shapeOf = null;
  if (uniformShape) {
    const rBase = K.refsAt >> 2;
    for (let i = 0; i < nCh; i++) K.i32[rBase + i] = K.samples[i];
  } else {
    const shapes = new Map(), lists = new Int32Array(nCh);
    shapeOf = new Array(nCh);
    for (let i = 0; i < nCh; i++) {
      const c = channels[i], key = c.width + ',' + c.height + ',' + c.hshift + ',' + c.vshift;
      let shape = shapes.get(key);
      if (!shape) shapes.set(key, shape = {indices: [], seen: 0, at: 0});
      shape.indices.push(i); shapeOf[i] = shape;
    }
    let slot = 0;
    for (const shape of shapes.values()) { shape.at = K.refsAt + slot * 4; for (const i of shape.indices) lists[slot++] = K.samples[i]; }
    K.i32.set(lists, K.refsAt >> 2);
  }
  let fault = 0, uniformSeen = 0;
  for (let channelIndex = 0; channelIndex < nCh && !fault; channelIndex++) {
    const channel = channels[channelIndex], count = channel.width * channel.height;
    channel.decoded = count;
    if (!count) continue;
    let rootIndex = 0;
    while (nodes[rootIndex].property === 0 || nodes[rootIndex].property === 1) {
      if (--remaining < 0) workLimit(modularWork, remaining);
      const root = nodes[rootIndex];
      rootIndex = (root.property === 0 ? channelIndex : streamIndex) > root.value ? root.left : root.right;
    }
    const info = subtreeInfo(tree.local, rootIndex);
    const useWeighted = tree.weighted && (info.flags & 1);
    const refAt = uniformShape ? K.refsAt : shapeOf[channelIndex].at;
    const refSeen = tree.local.references ? (uniformShape ? uniformSeen : shapeOf[channelIndex].seen) : 0;
    ({remaining, fault} = kernelLocal(K, channel, K.samples[channelIndex], refAt, refSeen, tree, rootIndex, useWeighted ? parameters : null, channelIndex, streamIndex, remaining, info, entropy.model));
    if (uniformShape) uniformSeen++; else shapeOf[channelIndex].seen++;
    modularWork.remaining = remaining;
  }
  syncStream(K.kernels, entropy, K.block, fault === 5 ? 0 : fault);
  if (fault === 5) workLimit(modularWork, -1);
  for (let c = 0; c < nCh; c++) {
    const ch = channels[c], view = new Int32Array(K.kernels.buffer, K.samples[c], ch.width * ch.height);
    ch.data = borrowView ? view : view.slice();
  }
  entropy.finish();
}

function materializeBorrowedConstants(channels) {
  const kernels = streamKernels();
  const need = channels.map(c => c.constant !== undefined && c.data.length < c.width * c.height ? c.width * c.height * 4 : 0);
  if (!need.some(Boolean)) return;
  const prev = channels.map(c => c.data.buffer === kernels.buffer ? [c.data.byteOffset, c.data.length] : null);
  const at = kernels.reserve(need, kernels.end);
  for (let i = 0; i < channels.length; i++) {
    if (prev[i]) channels[i].data = new Int32Array(kernels.buffer, prev[i][0], prev[i][1]);
    if (need[i]) {
      const v = new Int32Array(kernels.buffer, at[i], channels[i].width * channels[i].height);
      v.fill(channels[i].constant);
      channels[i].data = v;
      delete channels[i].constant;
    }
  }
}

function applyPureRct(channels, transform) {
  const {begin, rct} = transform;
  const permutation = Math.floor(rct / 7), mode = rct % 7;
  const o0 = permutation % 3, o1 = (permutation + 1 + Math.floor(permutation / 3)) % 3, o2 = (permutation + 2 - Math.floor(permutation / 3)) % 3;
  const c0 = channels[begin], c1 = channels[begin + 1], c2 = channels[begin + 2];
  if (c0.constant !== undefined && c1.constant !== undefined && c2.constant !== undefined) {
    let a = c0.constant | 0, b = c1.constant | 0, c = c2.constant | 0;
    if (mode === 6) {
      let m = (a - (c >> 1)) | 0;
      c = (c + m) | 0;
      m = (m - (b >> 1)) | 0;
      a = (m + b) | 0; b = c; c = m;
    } else if (mode) {
      if (mode & 1) c = (c + a) | 0;
      if ((mode >>> 1) === 1) b = (b + a) | 0;
      else if ((mode >>> 1) === 2) b = (b + (((a + c) | 0) >> 1)) | 0;
    }
    const vals = [0, 0, 0];
    vals[o0] = a; vals[o1] = b; vals[o2] = c;
    c0.constant = vals[0]; c1.constant = vals[1]; c2.constant = vals[2];
    return;
  }
  materializeBorrowedConstants(channels);
  const p0 = c0.data, p1 = c1.data, p2 = c2.data;
  if (!mode) {
    const out = [null, null, null];
    out[o0] = p0; out[o1] = p1; out[o2] = p2;
    c0.data = out[0]; c1.data = out[1]; c2.data = out[2];
    return;
  }
  const kernels = streamKernels(), count = p0.length;
  if (!count) return;
  if (p0.buffer === kernels.buffer && p1.buffer === kernels.buffer && p2.buffer === kernels.buffer) {
    const offs0 = p0.byteOffset, offs1 = p1.byteOffset, offs2 = p2.byteOffset;
    const d0 = o0 === 0 ? offs0 : o0 === 1 ? offs1 : offs2;
    const d1 = o1 === 0 ? offs0 : o1 === 1 ? offs1 : offs2;
    const d2 = o2 === 0 ? offs0 : o2 === 1 ? offs1 : offs2;
    kernels.rct(count, offs0, offs1, offs2, mode, d0, d1, d2);
    return;
  }
  part('transforms').inverseModularTransforms(channels, [transform], 8, true);
}

function decodePureRctGroup(r, selection, globalTree, groupDim, bitDepth, maxSamples, maxModularWork, modularWork, streamIndex, globalTransforms, level = 5) {
  const savedBit = r.bit;
  const useGlobal = !!r.read(1);
  const defaultWp = !!r.read(1);
  const parameters = defaultWp ? DEFAULT_WEIGHTED : Array.from({length: 11}, (_, i) => r.read(i < 7 ? 5 : 4));
  const count = r.u32([[0, 0], [0, 1], [4, 2], [8, 18]]);
  const localRcts = [];
  let pureLocal = true;
  for (let i = 0; i < count; i++) {
    const type = r.read(2);
    if (type !== 0) { pureLocal = false; break; }
    const begin = r.u32([[3, 0], [6, 8], [10, 72], [13, 1096]]);
    const rct = r.u32([[0, 6], [2, 0], [4, 2], [6, 10]]);
    if (rct > 41 || begin + 3 > selection.length) { pureLocal = false; break; }
    const s0 = selection[begin], s1 = selection[begin + 1], s2 = selection[begin + 2];
    if (s1.width !== s0.width || s1.height !== s0.height || s2.width !== s0.width || s2.height !== s0.height) { pureLocal = false; break; }
    localRcts.push({type: 0, begin, rct});
  }
  if (!pureLocal) {
    r.bit = savedBit;
    const decoded = decodeModularStream(r, selection, {globalTree, groupDim, bitDepth, level, maxSamples, maxModularWork, modularWork, streamIndex, deferConstantData: true, borrowOutput: true});
    if (globalTransforms.length) {
      materializeBorrowedConstants(decoded);
      return part('transforms').inverseModularTransforms(decoded, globalTransforms, bitDepth, true);
    }
    return decoded;
  }
  for (let i = 0; i < localRcts.length; i++) {
    const ch = selection[localRcts[i].begin];
    const rem = modularWork.remaining - 3 * ch.width * ch.height;
    if (rem < 0) workLimit(modularWork, rem);
    modularWork.remaining = rem;
  }
  let tree = globalTree;
  if (useGlobal) requireDecode(!!tree, 'missing global MA tree', r);
  else tree = readMATree(r, {maxNodes: Math.min(1048576, 1024 + channelSamples(selection, maxSamples)), maxDepth: maTreeMaxDepth(level)});
  decodeChannels(r, selection, tree, parameters, streamIndex, modularWork, true, true);
  for (let i = localRcts.length - 1; i >= 0; i--) applyPureRct(selection, localRcts[i]);
  for (let i = globalTransforms.length - 1; i >= 0; i--) applyPureRct(selection, globalTransforms[i]);
  return selection;
}

export function createModular(r, inputChannels, options = {}) {
  const {globalTree, groupDim = 256, bitDepth = 8, level = 5, maxSamples = DEFAULT_MAX_SAMPLES, maxModularWork = DEFAULT_MAX_WORK, deferConstantData = false, deferConstantFill = false, borrowOutput = false} = options;
  let directGroup = options.directGroup ?? null;
  requireDecode(Number.isSafeInteger(maxSamples) && maxSamples >= 0 && maxSamples <= 2147483647, 'maxSamples: integer 0-2147483647');
  requireDecode(Number.isSafeInteger(maxModularWork) && maxModularWork >= 0, 'maxModularWork: nonnegative integer');
  const modularWork = options.modularWork ?? {remaining: maxModularWork};
  requireDecode(typeof modularWork === 'object' && Number.isSafeInteger(modularWork.remaining) && modularWork.remaining >= 0, 'modularWork: {remaining}');
  requireDecode(Number.isInteger(bitDepth) && bitDepth >= 1 && bitDepth <= 32, 'bitDepth: integer 1-32');
  const channels = inputChannels.map(c => ({width: c.width, height: c.height, hshift: c.hshift ?? 0, vshift: c.vshift ?? 0, data: EMPTY_I32, decoded: 0, regions: null}));
  const size = list => channelSamples(list, maxSamples);
  size(channels);
  let transforms = [], meta = 0, parameters = DEFAULT_WEIGHTED, tree = globalTree;
  if (channels.length) {
    const useGlobal = !!r.read(1);
    if (!r.read(1)) parameters = Array.from({length: 11}, (_, i) => r.read(i < 7 ? 5 : 4));
    const count = r.u32([[0, 0], [0, 1], [4, 2], [8, 18]]);
    const chargeTransform = samples => {
      const remaining = modularWork.remaining - samples;
      if (remaining < 0) workLimit(modularWork, remaining);
      modularWork.remaining = remaining;
    };
    if (count) ({transforms, meta} = part('transforms').readModularTransforms(r, channels, count, parameters, size, chargeTransform));
    if (useGlobal) requireDecode(!!tree, 'missing global MA tree', r);
    else tree = readMATree(r, {maxNodes: Math.min(1048576, 1024 + size(channels)), maxDepth: maTreeMaxDepth(level)});
  }
  const region = options.region && transforms.length <= 1 && transforms.every(t => t.type === 0 || t.type === 1 && t.predictor === 0) &&
    channels.slice(meta).every(c => c.hshift === 0 && c.vshift === 0) ? options.region : null;
  const pureRctGlobal = meta === 0 && transforms.every(t => t.type === 0);
  const initDirectGrid = () => {
    if (!pureRctGlobal || groupDim <= 0) return;
    for (const c of channels) {
      const cols = Math.ceil(c.width / groupDim), rows = Math.ceil(c.height / groupDim);
      if (cols * rows > 0 && cols * rows <= 262144) { c.gridCols = cols; c.grid = new Uint8Array(cols * rows); }
    }
  };
  if (directGroup) initDirectGrid();
  let globalCount = 0, closed = false;
  const admitOpen = () => requireDecode(!closed, 'Modular: already finished');
  const deferStreamConstants = deferConstantData || deferConstantFill;
  const state = {
    channels, transforms, metaChannels: meta, tree, groupDim, bitDepth, modularWork, region,
    setDirectGroup(fn) { directGroup = fn; if (fn) initDirectGrid(); },
    decodeAll(reader, streamIndex = 0) {
      admitOpen();
      decodeChannels(reader, channels, tree, parameters, streamIndex, modularWork, deferStreamConstants, borrowOutput);
      globalCount = channels.length;
      return state;
    },
    decodeGlobal(reader, streamIndex = 0) {
      admitOpen();
      requireDecode(globalCount === 0, 'duplicate Modular global stream');
      while (globalCount < channels.length && (globalCount < meta || channels[globalCount].width <= groupDim && channels[globalCount].height <= groupDim)) globalCount++;
      if (globalCount) decodeChannels(reader, channels.slice(0, globalCount), tree, parameters, streamIndex, modularWork, !!directGroup || deferStreamConstants);
      else if (channels.length) { const entropy = tree.entropy.start(reader, {values: 0}); entropy.begin(); entropy.finish(); }
      return state;
    },
    decodeGroup(reader, {x, y, width, height, minShift = 0, maxShift = 3, lf = false, streamIndex = 0}) {
      admitOpen();
      requireDecode([x, y, width, height].every(n => Number.isSafeInteger(n) && n >= 0), 'Modular group region');
      const selection = [], destinations = [];
      for (let i = globalCount; i < channels.length; i++) {
        const c = channels[i], shift = Math.min(c.hshift, c.vshift);
        if (lf ? shift < 3 : shift < minShift || shift >= maxShift || shift >= 3) continue;
        requireDecode(c.hshift >= 0 && c.vshift >= 0, 'meta channel outside global stream');
        const scaleX = POWERS[c.hshift], scaleY = POWERS[c.vshift];
        const left = Math.floor(x / scaleX), top = Math.floor(y / scaleY);
        const right = Math.min(c.width, Math.ceil((x + width) / scaleX)), bottom = Math.min(c.height, Math.ceil((y + height) / scaleY));
        const w = Math.max(0, right - left), h = Math.max(0, bottom - top);
        if (!w || !h) continue;
        selection.push({width: w, height: h, hshift: c.hshift, vshift: c.vshift, data: EMPTY_I32, decoded: 0, regions: null});
        destinations.push({channel: c, left, top, width: w, height: h});
      }
      if (!selection.length) return state;
      if (directGroup && pureRctGlobal) {
        for (let i = 0; i < destinations.length; i++) {
          const {channel: c, left, top, width: w, height: h} = destinations[i];
          if (c.grid && left % groupDim === 0 && top % groupDim === 0 && w === Math.min(groupDim, c.width - left) && h === Math.min(groupDim, c.height - top)) {
            const gi = (top / groupDim) * c.gridCols + (left / groupDim);
            requireDecode(!c.grid[gi], 'overlapping Modular groups');
            c.grid[gi] = 1;
          } else {
            c.regions ??= [];
            requireDecode(!c.regions.some(q => left < q[0] + q[2] && left + w > q[0] && top < q[1] + q[3] && top + h > q[1]), 'overlapping Modular groups');
            c.regions.push([left, top, w, h]);
          }
          c.decoded = (c.decoded ?? 0) + w * h;
        }
        const tileChannels = decodePureRctGroup(reader, selection, tree, groupDim, bitDepth, maxSamples, maxModularWork, modularWork, streamIndex, transforms, level);
        directGroup(destinations[0].left, destinations[0].top, destinations[0].width, destinations[0].height, tileChannels);
        return state;
      }
      const decoded = decodeModularStream(reader, selection, {globalTree: tree, groupDim, bitDepth, level, maxSamples, maxModularWork, modularWork, streamIndex, deferConstantData: true, borrowOutput: true});
      if (directGroup) {
        for (let i = 0; i < destinations.length; i++) {
          const {channel: c, left, top, width: w, height: h} = destinations[i];
          c.regions ??= [];
          requireDecode(!c.regions.some(q => left < q[0] + q[2] && left + w > q[0] && top < q[1] + q[3] && top + h > q[1]), 'overlapping Modular groups');
          c.regions.push([left, top, w, h]);
          c.decoded = (c.decoded ?? 0) + w * h;
        }
        let tileChannels = decoded;
        if (transforms.length) {
          materializeBorrowedConstants(tileChannels);
          tileChannels = part('transforms').inverseModularTransforms(tileChannels, transforms, bitDepth, true);
        }
        directGroup(destinations[0].left, destinations[0].top, destinations[0].width, destinations[0].height, tileChannels);
        return state;
      }
      const wasmBuf = streamKernels().buffer;
      for (let i = 0; i < destinations.length; i++) {
        const {channel: c, left, top, width: w, height: h} = destinations[i];
        c.regions ??= [];
        const prevRegions = c.regions.length;
        requireDecode(!c.regions.some(q => left < q[0] + q[2] && left + w > q[0] && top < q[1] + q[3] && top + h > q[1]), 'overlapping Modular groups');
        c.regions.push([left, top, w, h]);
        const area = region ?? {x: 0, y: 0, width: c.width, height: c.height};
        const x0 = Math.max(left, area.x), y0 = Math.max(top, area.y), x1 = Math.min(left + w, area.x + area.width), y1 = Math.min(top + h, area.y + area.height);
        const added = Math.max(0, x1 - x0) * Math.max(0, y1 - y0);
        const dec = decoded[i];
        if (!region && prevRegions === 0 && left === 0 && top === 0 && w === c.width && h === c.height) {
          c.data = dec.data.buffer === wasmBuf ? dec.data.slice() : dec.data;
          if (dec.constant !== undefined) c.constant = dec.constant;
          c.decoded = added;
          continue;
        }
        if (!region && dec.constant !== undefined && (prevRegions === 0 || c.constant === dec.constant)) {
          c.constant = dec.constant;
          c.decoded = (c.decoded ?? 0) + added;
          continue;
        }
        if (c.constant !== undefined) {
          c.data = new Int32Array(area.width * area.height);
          if (c.constant !== 0) {
            for (let rIdx = 0; rIdx < prevRegions; rIdx++) {
              const [pl, pt, pw, ph] = c.regions[rIdx];
              if (pl === 0 && pw === area.width) c.data.fill(c.constant, pt * area.width, (pt + ph) * area.width);
              else for (let row = pt; row < pt + ph; row++) c.data.fill(c.constant, row * area.width + pl, row * area.width + pl + pw);
            }
          }
          delete c.constant;
        }
        if (!c.data.length) c.data = new Int32Array(area.width * area.height);
        if (dec.constant !== undefined) {
          if (dec.constant !== 0 && x1 > x0 && y1 > y0) {
            if (x0 === area.x && x1 === area.x + area.width) c.data.fill(dec.constant, (y0 - area.y) * area.width, (y1 - area.y) * area.width);
            else for (let row = y0; row < y1; row++) c.data.fill(dec.constant, (row - area.y) * area.width + x0 - area.x, (row - area.y) * area.width + x1 - area.x);
          }
        } else if (x1 > x0 && y1 > y0) {
          if (x0 === area.x && x1 === area.x + area.width && left === x0 && w === area.width)
            c.data.set(dec.data.subarray((y0 - top) * w, (y1 - top) * w), (y0 - area.y) * area.width);
          else for (let row = y0; row < y1; row++)
            c.data.set(dec.data.subarray((row - top) * w + x0 - left, (row - top) * w + x1 - left), (row - area.y) * area.width + x0 - area.x);
        }
        c.decoded = (c.decoded ?? 0) + added;
      }
      return state;
    },
    finish() {
      admitOpen();
      if (directGroup) {
        for (let i = 0; i < channels.length; i++) {
          const c = channels[i];
          requireDecode((c.decoded ?? 0) === c.width * c.height, 'missing Modular groups');
        }
        if (globalCount > 0 && channels[0]?.width * channels[0]?.height > 0) {
          let tileChannels = channels;
          if (transforms.length) {
            materializeBorrowedConstants(tileChannels);
            tileChannels = part('transforms').inverseModularTransforms(tileChannels, transforms, bitDepth, true);
          }
          directGroup(0, 0, tileChannels[0].width, tileChannels[0].height, tileChannels);
        }
        for (const c of channels) c.data = EMPTY_I32;
        closed = true;
        return [];
      }
      const hasTransforms = transforms.length > 0;
      if (borrowOutput && hasTransforms) materializeBorrowedConstants(channels);
      for (let i = 0; i < channels.length; i++) {
        const c = channels[i], cropped = region && i >= meta, global = i < globalCount;
        const count = cropped && !global ? region.width * region.height : c.width * c.height;
        requireDecode((c.decoded ?? 0) === count, 'missing Modular groups');
        if (!c.data) c.data = EMPTY_I32;
        if (cropped) {
          const outCount = region.width * region.height;
          if (c.constant !== undefined) {
            const data = new Int32Array(outCount);
            if (c.constant !== 0) data.fill(c.constant);
            c.data = data;
          } else if (global) {
            const data = new Int32Array(outCount);
            for (let row = 0; row < region.height; row++) data.set(c.data.subarray((region.y + row) * c.width + region.x, (region.y + row) * c.width + region.x + region.width), row * region.width);
            c.data = data;
          }
          c.width = region.width; c.height = region.height;
          delete c.constant;
        } else if (c.constant !== undefined) {
          if (deferConstantData && !hasTransforms) {
            c.data = EMPTY_I32;
          } else {
            if (c.data.length < count) c.data = new Int32Array(count);
            if (c.constant !== 0 && (hasTransforms || !deferConstantFill)) c.data.fill(c.constant);
          }
        }
      }
      closed = true;
      const inverses = region ? transforms.map(t => t.type === 1 ? {...t, original: t.original.map(c => ({...c, width: region.width, height: region.height}))} : t) : transforms;
      if (inverses.length) for (const c of channels) delete c.constant;
      return inverses.length ? part('transforms').inverseModularTransforms(channels, inverses, bitDepth, borrowOutput) : channels;
    },
  };
  return state;
}

export function decodeModularStream(r, channels, options = {}) {
  const image = createModular(r, channels, options);
  image.decodeAll(r, options.streamIndex ?? 0);
  return image.finish();
}
