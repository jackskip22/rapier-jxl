// SPDX-License-Identifier: MIT
import {fault} from './admit.mjs';
import {BitWriter, packSigned} from './bits.mjs';
import {channelPowers} from './planar-input.mjs';
import {leaf, split, channelTree, writeTree, writeChannelHistograms, ALPHABET} from './modular.mjs';
import {codeChannel} from './modular-channel.mjs';
import {buildCode} from './prefix.mjs';
import {codeCustomWeighted} from './weighted-custom.mjs';
import {planeModel} from './capture-trees.mjs';
import {writeChannels} from './capture-modular-stream.mjs';
import {CAPTURE_ANS} from './capture-ans.mjs';

export function channelPiece(channel, x, y, size) {
  const horizontal = channelPowers[channel.hshift ?? channel.shift], vertical = channelPowers[channel.vshift ?? channel.shift];
  const left = Math.floor(x / horizontal), top = Math.floor(y / vertical);
  const width = Math.max(0, Math.min(channel.width - left, size / horizontal));
  const height = Math.max(0, Math.min(channel.height - top, size / vertical));
  return {channel, left, top, width, height};
}

function copyPlanarRow(piece, data, y, x = 0, count = piece.width) {
  const {channel, left, top, width} = piece, from = (top + y) * channel.width + left + x;
  data.set(channel.data.subarray(from, from + count), y * width + x);
}
function plane(piece) {
  const {width, height} = piece, data = new Int32Array(width * height);
  for (let y = 0; y < height; y++) copyPlanarRow(piece, data, y);
  return data;
}
const PLANAR_PREDICTORS = Object.freeze([0, 1, 2, 3, 5]);
const STEP_PREDICTORS = Object.freeze([0, 1, 2, 4, 5]);
const FAST_LEARN_PREDICTORS = Object.freeze([5, 4, 1, 2, 0]);
const WIDE_LEARN_PREDICTORS = Object.freeze([5, 4, 1, 2, 0, 7, 8, 9]);
const SHIFT_FAST_PREDICTORS = Object.freeze([5, 4, 1, 2]);
const SHIFT_WIDE_PREDICTORS = Object.freeze([5, 4, 1, 2, 7, 8, 9]);
const LEARN_PROPERTIES = Object.freeze([9, 10, 11, 12, 13, 14, 4, 5, 6, 7, 8, 2, 3]);
const SHIFT_PROPERTIES = Object.freeze([10, 11, 12, 13, 14, 2, 3]);
const planarSampleHeight = (width, height) => Math.min(height, Math.max(1, Math.floor(4096 / width)));
function planarPredictorCost(counts) {
  const code = buildCode(counts);
  let bits = 0; for (let s = 0; s < counts.length; s++) if (counts[s]) bits += counts[s] * (code.lengths[s] + Math.max(0, s < 224 ? s - 1 : s - 236));
  return bits;
}

function selectedPredictor(data, width, height, forced, predictors = PLANAR_PREDICTORS) {
  if (forced >= 0) return forced;
  let selected = 0, cost = Infinity;
  for (const predictor of predictors) {
    const counts = new Uint32Array(ALPHABET), h = planarSampleHeight(width, height);
    codeChannel(null, counts, data, width, h, leaf(predictor));
    const bits = planarPredictorCost(counts);
    if (bits < cost) { cost = bits; selected = predictor; }
  }
  return selected;
}

function scaleModel(model, step, refSteps) {
  const leaves = [], seen = new Map();
  let nodes = 0, valid = true;
  const clone = node => {
    const hit = seen.get(node);
    if (hit) return hit;
    nodes++;
    if (!node.left) {
      const next = Object.assign(leaf(node.predictor, node.offset * step, step), {local: node.local});
      leaves.push(next); seen.set(node, next);
      return next;
    }
    const prop = node.property, factor = prop >= 4 && prop <= 14 ? step : prop >= 16 ? refSteps[(prop - 16) >> 2] ?? 1 : 1;
    let cut = node.splitval * factor;
    if (factor > 1 && prop === 9 && cut === 8191) cut = 8192;
    if (!Number.isSafeInteger(cut) || Math.abs(cut) > 1073741823) valid = false;
    const next = split(prop, cut, clone(node.left), clone(node.right));
    seen.set(node, next);
    return next;
  };
  const tree = clone(model.tree);
  return valid ? {model: {...model, tree, leaves}, nodes} : null;
}

export function writePlanarPlanes(writer, pieces, predictor, afterModel, weighted, maxTreeNodes = Infinity, effort = 7) {
  if (!pieces.length) return;
  if (2 * pieces.length - 1 > maxTreeNodes) throw fault('JXL_INPUT', 'channel tree: over limit');
  if (!pieces.some(item => item.channel.tolerance)) {
    const leaves = [], histograms = Array.from({length: Math.min(pieces.length, 254)}, () => new Uint32Array(ALPHABET));
    pieces.forEach((item, c) => {
      const data = plane(item), model = leaf(selectedPredictor(data, item.width, item.height, predictor)); leaves.push(model);
      if (weighted) codeCustomWeighted(null, histograms[Math.min(c, 253)], data, item.width, item.height, weighted);
      else codeChannel(null, histograms[Math.min(c, 253)], data, item.width, item.height, model);
    });
    const ordered = writeTree(writer, channelTree(leaves));
    const codes = writeChannelHistograms(writer, ordered, histograms, model => Math.min(leaves.indexOf(model), 253));
    if (afterModel) afterModel(writer);
    pieces.forEach((item, c) => {
      if (weighted) codeCustomWeighted(writer, codes[Math.min(c, 253) + 1].code, plane(item), item.width, item.height, weighted);
      else codeChannel(writer, codes[Math.min(c, 253) + 1].code, plane(item), item.width, item.height, leaves[c]);
    });
    return;
  }
  const prepared = pieces.map(item => {
    const step = item.channel.step || 1, raw = plane(item);
    const data = step > 1 ? Int32Array.from(raw, v => (v / step) | 0) : raw;
    let min = 0, max = 0;
    for (let i = 0; i < data.length; i++) { const v = data[i]; if (v < min) min = v; if (v > max) max = v; }
    const hs = item.channel.hshift ?? item.channel.shift ?? 0, vs = item.channel.vshift ?? item.channel.shift ?? 0;
    return {width: item.width, height: item.height, hs, vs, step, data, min, max};
  });
  const writePlain = target => {
    const leaves = [], coded = [], histograms = Array.from({length: Math.min(pieces.length, 254)}, () => new Uint32Array(ALPHABET));
    prepared.forEach((entry, c) => {
      const sel = selectedPredictor(entry.data, entry.width, entry.height, predictor, entry.step > 1 ? STEP_PREDICTORS : PLANAR_PREDICTORS);
      leaves.push(leaf(sel, 0, entry.step));
      const codeLeaf = leaf(sel, 0, 1); coded.push(codeLeaf);
      codeChannel(null, histograms[Math.min(c, 253)], entry.data.slice(), entry.width, entry.height, codeLeaf);
    });
    const ordered = writeTree(target, channelTree(leaves));
    const codes = writeChannelHistograms(target, ordered, histograms, model => Math.min(leaves.indexOf(model), 253));
    if (afterModel) afterModel(target);
    prepared.forEach((entry, c) => {
      codeChannel(target, codes[Math.min(c, 253) + 1].code, entry.data.slice(), entry.width, entry.height, coded[c]);
    });
  };
  const level = effort ?? 7;
  if (predictor >= 0 || weighted || level < 2 || afterModel && !afterModel.length ||
      prepared.some(p => !p.width || !p.height || p.width * p.height > 1048576 || p.min < -32768 || p.max > 65535 || p.max * p.step > 536870911)) {
    writePlain(writer);
    return;
  }
  for (const p of prepared) {
    p.shifted = p.max > 32767;
    p.p16 = p.shifted ? Int16Array.from(p.data, v => v - 32768) : Int16Array.from(p.data);
  }
  let best = new BitWriter(256);
  writePlain(best);
  const rungs = [
    {nodes: 31, samples: 4096, bins: 24, ans: level >= 4, wide: false, clustered: false},
    ...(level >= 6 ? [{nodes: 95, samples: 8192, bins: 40, ans: true, wide: true, clustered: false}] : []),
    ...(level >= 8 ? [{nodes: 191, samples: 16384, bins: 56, ans: true, wide: true, clustered: true}] : []),
  ];
  for (const rung of rungs) {
    const models = [];
    let totalNodes = Math.max(0, prepared.length - 1), ok = true;
    for (let c = 0; c < prepared.length; c++) {
      const entry = prepared[c], refs = [], refSteps = [];
      if (!entry.shifted) for (let j = c - 1; j >= 0 && refs.length < 3; j--) {
        const prev = prepared[j];
        if (prev.width !== entry.width || prev.height !== entry.height || prev.hs !== entry.hs || prev.vs !== entry.vs) continue;
        if (prev.shifted) break;
        refs.push(prev.p16); refSteps.push(prev.step);
      }
      const predictors = entry.shifted ? (rung.wide ? SHIFT_WIDE_PREDICTORS : SHIFT_FAST_PREDICTORS)
        : (rung.wide ? WIDE_LEARN_PREDICTORS : FAST_LEARN_PREDICTORS);
      const properties = entry.shifted ? SHIFT_PROPERTIES : LEARN_PROPERTIES;
      let model = planeModel(entry.p16, entry.width, entry.height, {nodes: rung.nodes, samples: rung.samples, bins: rung.bins,
        clustered: rung.clustered, least: 64, charge: 14, properties, predictors, referenceKinds: [0, 1, 2, 3]}, refs);
      if (entry.shifted) {
        const pv = Int32Array.from(model.pieceValue); pv[0] = packSigned(entry.data[0]);
        model = {...model, pieceValue: pv};
      }
      const scaled = scaleModel(model, entry.step, refSteps);
      if (!scaled || (totalNodes += scaled.nodes) > maxTreeNodes) { ok = false; break; }
      models.push(scaled.model);
    }
    if (!ok) continue;
    const cand = new BitWriter(Math.max(256, best.at));
    const data = writeChannels(cand, models, null, rung.ans ? CAPTURE_ANS : null, true);
    if (afterModel) afterModel(cand);
    data();
    if (cand.bitLength < best.bitLength) best = cand;
  }
  writer.append(best);
}
