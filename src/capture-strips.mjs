// SPDX-License-Identifier: MIT
import {BitWriter, packSigned} from './bits.mjs';
import {groupLayout, groupRect, writeModularFrameHeader, assembleCodestream} from './frame.mjs';
import {intervals, split, writeTree, writeModularHeader} from './modular.mjs';
import {captureColourChain, captureCustomWeighted, captureCustomWeightedLanes, captureCustomWeightedBins3, createCustomWeightedBins3, captureResiduals, captureResidualsLanes, captureScan, captureScanColours, captureTreeWalkHist, captureAnsWrite, capturePrices, captureAnsPrices, requireCaptureKernels} from './capture-kernels.mjs';
import {sharedTreeSteps, sampleTreePrice, streamTreeOf, codePlane, letGoTrees, markImmutablePlane, warmLearnedPlanes} from './capture-trees.mjs';
import {transformKeys} from './rct-fill.mjs';
import {captureAnsTokens, writeCaptureAns, writeSharedAns, CAPTURE_ANS} from './capture-ans.mjs';
import {ANS_FIT, ANS_FIT_ROWS, mergeCounts as joined, valueCounts} from './capture-modular-stream.mjs';
import {shapeHistogram, reverseAlias, writeModularAnsHeader, SYMBOL_BITS} from './ans-core.mjs';
import {hybridToken, writeUintConfig, moveToFront} from './prefix.mjs';
import {writeSmallestContextMap} from './context-map.mjs';
import {captureGroupBytes} from './capture-codec.mjs';
import {pixelKeys} from './screen-crop.mjs';

const streamId = (dcGroups, g) => 1 + 3 * dcGroups + 17 + g;
const ROUNDS = 3;
export const REGION_DIM = 512, FOREST_DIM = 1024, CHAINED_RCT = 42 * 22;

const FOREST_PREDICTORS = /* @__PURE__ */ Object.freeze([5, 3, 6, 1, 2, 4, 7, 8, 9, 10, 11, 12, 13, 0]);
const COARSE_RCT_PREDICTORS = /* @__PURE__ */ Object.freeze([5, 6, 1, 2, 3, 0]);
const DEFAULT_WP = [16, 10, 7, 7, 7, 0, 0, 13, 12, 12, 12];
const WP_PRESETS = [
  DEFAULT_WP,
  [8, 8, 4, 0, 3, 23, 2, 13, 12, 12, 11],
  [10, 9, 7, 0, 0, 16, 9, 13, 12, 13, 12],
  [6, 6, 3, 0, 2, 26, 4, 13, 12, 12, 11],
  [12, 10, 6, 3, 6, 12, 6, 13, 12, 12, 12],
  [14, 11, 7, 5, 7, 6, 3, 12, 12, 12, 11],
  [4, 4, 2, 0, 2, 0, 0, 14, 11, 11, 10],
  [9, 9, 5, 0, 4, 20, 6, 13, 12, 12, 12],
  [5, 5, 2, 0, 2, 18, 6, 10, 13, 13, 12],
  [7, 7, 3, 1, 3, 22, 8, 11, 13, 13, 12],
];
const WP_MAX = [31, 31, 31, 31, 31, 31, 31, 15, 15, 15, 15];
const SP = [0, 0, 0];

export function* stripFramesSteps({pixels, width, height, shape, header, dim, shift, sections, choices, helped}, options) {
  const whole = groupLayout(width, height, dim), first = 2 + whole.dcGroupsX * whole.dcGroupsY, words = pixelKeys(pixels);
  const tiles = Math.ceil(whole.groupsX / (options.span ?? 3)), span = Math.ceil(whole.groupsX / tiles);
  const strips = Array.from({length: whole.groupsY * tiles}, (_, at) => {
    const row = Math.floor(at / tiles), col = at % tiles * span, y = row * dim, h = Math.min(dim, height - y);
    const x0 = col * dim, w0 = Math.min(span * dim, width - x0), layout = groupLayout(w0, h, dim);
    const groups = Array.from({length: layout.groupsX}, (_, g) => {
      const [x, , w] = groupRect(layout, w0, h, g, dim), index = row * whole.groupsX + col + g, choice = choices[index];
      return {x: x0 + x, y, w, h, own: sections[first + index], id: streamId(layout.dcGroupsX * layout.dcGroupsY, g), transforms: choice?.transforms, wp: choice?.wp ?? null};
    });
    const able = groups.filter(group => group.transforms);
    return {x: x0, y, w: w0, h, layout, groups, kept: able, best: null, least: sections[0].length + ownBytes(groups)};
  });
  let open = strips.filter(strip => strip.kept.length);
  for (let round = 0; round < ROUNDS && open.length; round++) {
    const asks = open.flatMap(strip => [0, 1, 2].map(channel => ({groups: strip.kept.map(plain), channel})));
    const given = helped ? yield {stripTrees: {asks}} : null;
    const next = [];
    for (let s = 0; s < open.length; s++) {
      const strip = open[s], coded = new Map(strip.kept.map(group => [group, codedOf(words, width, group)]));
      const trees = [];
      for (let channel = 0; channel < 3; channel++) trees.push(given?.[s * 3 + channel] ?? (yield* treeSteps(strip.kept, coded, channel, options)));
      const written = sharedSection(strip.kept, coded, trees, options);
      if (!written) continue;
      const total = written.global.length + [...written.sections.values()].reduce((n, b) => n + b.length, 0) + ownBytes(strip.groups.filter(group => !written.sections.has(group)));
      if (total < strip.least) { strip.least = total; strip.best = written; strip.trees = trees; }
      const kept = strip.kept.filter(group => written.sections.get(group).length < group.own.length);
      if (kept.length && kept.length < strip.kept.length) { strip.kept = kept; next.push(strip); }
      yield (round + (s + 1) / open.length) / ROUNDS;
    }
    open = next;
  }
  if (!strips.some(strip => strip.best)) return null;
  const top = new BitWriter(header.bitLength + 64);
  top.append(header);
  const one = oneFrame(strips, {pixels, width, header: top, shape, shift, sections, whole, first, tiles, span, words}, options);
  const frames = strips.map(({x, y, w, h, layout, groups, best}, at) => {
    const out = at ? new BitWriter(64) : header, last = at + 1 === strips.length;
    writeModularFrameHeader(out, {alpha: shape.alpha, shift, crop: {x, y, width: w, height: h}, canvas: {width, height}, last, reference: last ? 0 : 1});
    return assembleCodestream(out, [best?.global ?? sections[0], ...Array.from({length: layout.dcGroupsX * layout.dcGroupsY + 1}, () => new Uint8Array(0)),
      ...groups.map(group => best?.sections.get(group) ?? group.own)]);
  });
  const file = new Uint8Array(frames.reduce((n, f) => n + f.length, 0));
  frames.reduce((at, f) => { file.set(f, at); return at + f.length; }, 0);
  return one && one.length <= file.length ? one : file;
}

function oneFrame(strips, {width, header, shape, shift, sections, whole, first, tiles, span, words}, options) {
  const dc = whole.dcGroupsX * whole.dcGroupsY, forests = [[], [], []], offsets = [0, 0, 0], cuts = [], kept = [], coded = new Map(), at = new Map();
  const moved = (n, delta, offset) => n.left ? split(n.property, n.property === 1 ? n.splitval + delta : n.splitval, moved(n.left, delta, offset), moved(n.right, delta, offset)) : {...n, local: n.local + offset};
  const leaves = n => n.left ? Math.max(leaves(n.left), leaves(n.right)) : n.local + 1;
  strips.forEach((strip, k) => {
    if (!strip.best) return;
    const base = Math.floor(k / tiles) * whole.groupsX + k % tiles * span;
    const delta = streamId(dc, base) - streamId(strip.layout.dcGroupsX * strip.layout.dcGroupsY, 0);
    for (let c = 0; c < 3; c++) { forests[c].push(moved(strip.trees[c], delta, offsets[c])); offsets[c] += leaves(strip.trees[c]); }
    cuts.push(streamId(dc, base + strip.groups.length - 1));
    strip.groups.forEach((group, g) => {
      if (!strip.best.sections.has(group)) return;
      const shared = {...group, id: group.id + delta};
      kept.push(shared); coded.set(shared, codedOf(words, width, group)); at.set(base + g, shared);
    });
  });
  cuts.pop();
  const written = sharedSection(kept, coded, forests.map(trees => intervals(1, cuts, i => trees[i])), options);
  if (!written) return null;
  writeModularFrameHeader(header, {alpha: shape.alpha, shift});
  return assembleCodestream(header, [written.global, ...sections.slice(1, first),
    ...Array.from({length: whole.groupsX * whole.groupsY}, (_, i) => at.has(i) ? written.sections.get(at.get(i)) : sections[first + i])]);
}
const ownBytes = groups => groups.reduce((n, group) => n + group.own.length, 0);
const plain = ({x, y, w, h, id, transforms, wp}) => ({x, y, w, h, id, transforms, wp});

export function* stripTreeSteps(pixels, stride, groups, channel, options) {
  requireCaptureKernels();
  const words = pixelKeys(pixels);
  return yield* treeSteps(groups, new Map(groups.map(group => [group, codedOf(words, stride, group, channel)])), channel, options);
}

function groupSpans(groups, maxSpan) {
  if (groups <= maxSpan) return [[0, groups]];
  const count = Math.min(Math.floor(groups / 2), Math.ceil(groups / maxSpan));
  return Array.from({length: count}, (_, i) => [Math.floor(i * groups / count), Math.floor((i + 1) * groups / count)]);
}

export function regionBands(width, height, dim = REGION_DIM) {
  const whole = groupLayout(width, height, dim);
  const ySpans = whole.groupsY === 1 ? [[0, 1]] : groupSpans(whole.groupsY, 2);
  const xSpans = whole.groupsX === 1 ? [[0, 1]] : groupSpans(whole.groupsX, 5);
  return ySpans.map(([gy0, gy1]) => {
    const y0 = gy0 * dim, y1 = Math.min(height, gy1 * dim), h = y1 - y0;
    const regions = xSpans.map(([gx0, gx1]) => {
      const x0 = gx0 * dim, x1 = Math.min(width, gx1 * dim);
      return {x: x0, y: y0, width: x1 - x0, height: h};
    });
    return {y: y0, height: h, regions};
  });
}

const rctTransforms = rct => rct >= CHAINED_RCT
  ? [{type: 'rct', beginC: 0, rctType: rct - CHAINED_RCT}, {type: 'rct', beginC: 0, rctType: 21}]
  : [{type: 'rct', beginC: 0, rctType: rct}];

function unpackRctPlanes(words, stride, x, y, w, h, rct) {
  const chain = rct >= CHAINED_RCT ? [rct - CHAINED_RCT, 21] : [rct];
  return captureColourChain(words, stride, x, y, w, h, chain);
}

const PROBE_PREDICTORS = /* @__PURE__ */ Object.freeze([5, 3, 6, 1, 2, 4, 13, 0]);
function scoreGroupCandidate(words, stride, x, y, w, h, rct, wp) {
  const planes = unpackRctPlanes(words, stride, x, y, w, h, rct);
  const own = wp ? {values: wp, weighted: (plane, pw, ph) => captureCustomWeighted(plane, pw, ph, wp)} : null;
  let bits = wp ? 16 : 0;
  for (let c = 0; c < 3; c++) {
    bits += sampleTreePrice(planes[c], w, h, {
      samples: 16384, nodes: 191, bins: 64, charge: 8, predictors: PROBE_PREDICTORS, wp: own,
    }, null, planes.slice(0, c).reverse());
  }
  return bits;
}

export function fallbackGlobalSection() {
  return Uint8Array.of(75, 32, 1, 6);
}

export function* regionSectionsSteps(pixels, width, height, choices, options) {
  requireCaptureKernels();
  const dim = REGION_DIM, layout = groupLayout(width, height, dim), count = layout.groupsX * layout.groupsY;
  const dcGroups = layout.dcGroupsX * layout.dcGroupsY, words = pixelKeys(pixels);
  let chosen = choices[0];
  if (choices.length > 1) {
    const mid = count >> 1, [mx, my, mw, mh] = groupRect(layout, width, height, mid, dim);
    let least = Infinity;
    for (const cand of choices) {
      const bits = scoreGroupCandidate(words, width, mx, my, mw, mh, cand.rct, cand.wp, options.predictors);
      if (bits < least) { least = bits; chosen = cand; }
    }
  }
  const transforms = rctTransforms(chosen.rct), groups = [], coded = new Map();
  for (let g = 0; g < count; g++) {
    const [gx, gy, gw, gh] = groupRect(layout, width, height, g, dim);
    let own = null;
    if (options.fallbackLevel && options.kit) {
      const limit = Math.min(256, (gw * gh / 32) | 0);
      if (limit > 0 && captureScan(words, width, gx, gy, gw, gh, limit, false)) {
        own = captureGroupBytes(pixels, width, {x: gx, y: gy, width: gw, height: gh}, options.fallbackLevel, options.shape, options.kit);
      }
    }
    const grp = {x: gx, y: gy, w: gw, h: gh, own, id: streamId(dcGroups, g), transforms, wp: chosen.wp};
    groups.push(grp);
    coded.set(grp, codedOf(words, width, grp));
  }
  try {
    const trees = [];
    for (let channel = 0; channel < 3; channel++) trees.push(yield* treeSteps(groups, coded, channel, options));
    const best = sharedSection(groups, coded, trees, options);
    if (!best) {
      if (groups.every(grp => grp.own)) return {global: fallbackGlobalSection(), sections: groups.map(grp => grp.own)};
      return null;
    }
    return {
      global: best.global,
      sections: groups.map(grp => {
        const shared = best.sections.get(grp);
        return grp.own && (!shared || grp.own.length <= shared.length) ? grp.own : shared;
      }),
    };
  } finally {
    coded.clear();
    letGoTrees(1 << 16);
  }
}

export function candidateChainsFromRanking(ranked) {
  const seen = new Set(), out = [];
  const add = chain => { const k = chain.join(','); if (!seen.has(k)) { seen.add(k); out.push(chain); } };
  for (const r of ranked.slice(0, 3)) {
    add([r]);
    if (r % 7 === 6) add([r - 1]);
    else if (r % 7 === 5) add([r + 1]);
    add([r, 21]);
    if (r % 7 === 3 || r % 7 === 6) {
      const opp = (r + 21) % 42;
      add([opp]); add([opp, 21]);
    }
    if (r % 7 === 6) { add([r, 9, 14]); add([r, 15, 7]); }
  }
  add([11, 23]); add([18, 16]); add([4, 23]);
  return out;
}

function bitsFromWpBins(bins, raws) {
  let bits = 0;
  for (let c = 0; c < 3; c++) {
    bits += raws[c];
    const base = c * 672;
    for (let b = 0; b < 14; b++) {
      const off = base + b * 48;
      let total = 0;
      for (let t = 0; t < 48; t++) total += bins[off + t];
      if (!total) continue;
      for (let t = 0; t < 48; t++) {
        const v = bins[off + t];
        if (v) bits += v * Math.log2(total / v);
      }
    }
  }
  return bits;
}

export function wpStripBits(planes, width, wp, strips) {
  const {bins, raws} = captureCustomWeightedBins3(planes, width, wp, strips);
  return bitsFromWpBins(bins, raws);
}

export function optimizeGroupWp(planes, w, h) {
  const rows = Math.min(64, h), count = Math.min(4, Math.max(1, Math.floor(h / rows))), strips = [];
  for (let k = 0; k < count; k++) {
    const y = Math.floor((h - rows) * k / Math.max(1, count - 1));
    strips.push([y, y + rows]);
  }
  const runBins = createCustomWeightedBins3(planes, w, strips);
  const tried = new Set();
  const evalWp = wp => {
    const key = wp.join(',');
    if (tried.has(key)) return Infinity;
    tried.add(key);
    const {bins, raws} = runBins(wp);
    return bitsFromWpBins(bins, raws);
  };
  let best = DEFAULT_WP, least = Infinity;
  for (const wp of WP_PRESETS) {
    const b = evalWp(wp);
    if (b < least) { least = b; best = wp; }
  }
  best = best.slice();
  for (const step of [3, 1]) {
    for (let pass = 0, moved = true; moved && pass < 2; pass++) {
      moved = false;
      for (let i = 0; i < 11; i++) {
        for (const d of [-step, step]) {
          const val = best[i] + d;
          if (val < 0 || val > WP_MAX[i]) continue;
          const cand = best.slice(); cand[i] = val;
          const b = evalWp(cand);
          if (b < least) { least = b; best = cand; moved = true; }
        }
      }
    }
  }
  return best.every((v, i) => v === DEFAULT_WP[i]) ? null : best;
}

export function probeForestGroup(pixels, w, h, cands, shape, fallbackLevel, largeBand = false) {
  requireCaptureKernels();
  const n = w * h;
  let own = null, flatOwn = false;
  if (fallbackLevel) {
    const limit = Math.min(1024, Math.floor(n / 16));
    if (limit > 0) {
      const cols = captureScanColours(pixels, w, h, limit);
      if (cols) {
        own = captureGroupBytes(pixels, w, {x: 0, y: 0, width: w, height: h}, fallbackLevel, shape, {ans: CAPTURE_ANS});
        if (cols.length <= 4 && own) flatOwn = true;
      }
    }
  }
  if (flatOwn) return {flatOwn: true, own, rctRanking: [], chain: cands[0], chainKey: cands[0].join(','), wp: null};

  const words = pixelKeys(pixels);
  const planeByKey = new Array(18), multiCache = new Map();
  const singlePlanes = r => {
    const keys = transformKeys(r);
    if (!planeByKey[keys[0]] || !planeByKey[keys[1]] || !planeByKey[keys[2]]) {
      const ps = captureColourChain(words, w, 0, 0, w, h, [r]);
      for (let c = 0; c < 3; c++) planeByKey[keys[c]] ??= markImmutablePlane(ps[c]);
    }
    return [planeByKey[keys[0]], planeByKey[keys[1]], planeByKey[keys[2]]];
  };
  const chainPlanes = ch => {
    if (ch.length === 1) return singlePlanes(ch[0]);
    if (ch.length === 2 && ch[1] === 21) {
      const ps = singlePlanes(ch[0]);
      return [ps[0], ps[2], ps[1]];
    }
    const k = ch.join(',');
    let ps = multiCache.get(k);
    if (!ps) multiCache.set(k, ps = captureColourChain(words, w, 0, 0, w, h, ch).map(markImmutablePlane));
    return ps;
  };
  const rows = Math.min(64, h), midY = Math.floor((h - rows) / 2), strips = [[midY, midY + rows]];
  const p0 = chainPlanes(cands[0]);
  const seedBins = createCustomWeightedBins3(p0, w, strips);
  let seedWp = DEFAULT_WP, bestW = Infinity;
  for (let i = 0; i < 6; i++) {
    const wp = WP_PRESETS[i], {bins, raws} = seedBins(wp), b = bitsFromWpBins(bins, raws);
    if (b < bestW) { bestW = b; seedWp = wp; }
  }
  const wpObj = seedWp === DEFAULT_WP ? null : {values: seedWp, weighted: (pl, pw, ph) => captureCustomWeighted(pl, pw, ph, seedWp), weightedLanes: (pls, pw, ph) => captureCustomWeightedLanes(pls, pw, ph, seedWp)};

  for (let r = 0; r < 42; r++) if (r !== 27 && r !== 34 && r !== 41) singlePlanes(r);
  const coarseSamples = Math.min(n, 2048), fineSamples = Math.min(n, largeBand ? 4096 : 12288);
  warmLearnedPlanes(planeByKey.filter(Boolean), w, h, wpObj, [
    {samples: coarseSamples, bins: 32, predictors: COARSE_RCT_PREDICTORS},
    {samples: fineSamples, bins: 64, predictors: FOREST_PREDICTORS},
  ]);
  const YCOCG_TWIN = [41, 27, 34, 13, 20, 6];
  const coarseOpts = {samples: Math.min(n, 2048), nodes: 63, bins: 32, charge: 8, predictors: COARSE_RCT_PREDICTORS, wp: wpObj};
  const c0Cache = new Map(), c1Cache = new Map(), coarseScored = [];
  for (let r = 0; r < 42; r++) {
    if (r === 27 || r === 34 || r === 41) continue;
    const perm = (r / 7) | 0, cust = r % 7;
    const k0 = cust === 6 ? `Y${perm % 3}` : `P${perm % 3}`;
    const k1 = cust === 6 ? `YC${perm}` : `P${perm}:${cust >> 1}`;
    const planes = singlePlanes(r);
    let b0 = c0Cache.get(k0);
    if (b0 === undefined) { b0 = sampleTreePrice(planes[0], w, h, coarseOpts, null, []); c0Cache.set(k0, b0); }
    let b1 = c1Cache.get(k1);
    if (b1 === undefined) { b1 = sampleTreePrice(planes[1], w, h, coarseOpts, null, [planes[0]]); c1Cache.set(k1, b1); }
    const b2 = sampleTreePrice(planes[2], w, h, coarseOpts, null, [planes[1], planes[0]]);
    coarseScored.push({r, bits: b0 + b1 + b2});
  }
  coarseScored.sort((a, b) => a.bits - b.bits);

  const seen = new Set(), finalists = [];
  const add = ch => { const k = ch.join(','); if (!seen.has(k)) { seen.add(k); finalists.push(ch); } };
  for (let i = 0; i < Math.min(4, coarseScored.length); i++) {
    const r = coarseScored[i].r;
    add([r]);
    add([r, 21]);
    if (r % 7 === 6) { add([YCOCG_TWIN[(r / 7) | 0]]); add([r, 9, 14]); add([r, 15, 7]); }
  }
  for (const ch of cands.slice(0, 3)) add(ch);

  const fineOpts = {samples: fineSamples, nodes: 159, bins: 64, charge: 8, predictors: FOREST_PREDICTORS, wp: wpObj};
  const finePlanes = [];
  for (const chain of finalists) for (const pl of chainPlanes(chain)) finePlanes.push(pl);
  warmLearnedPlanes(finePlanes, w, h, wpObj, [{samples: fineSamples, bins: 64, predictors: FOREST_PREDICTORS}]);
  const f0Cache = new Map(), f1Cache = new Map();
  const rctRanking = finalists.map(chain => {
    const planes = chainPlanes(chain);
    let b0 = f0Cache.get(planes[0]);
    if (b0 === undefined) { b0 = sampleTreePrice(planes[0], w, h, fineOpts, null, []); f0Cache.set(planes[0], b0); }
    let m1 = f1Cache.get(planes[0]);
    if (!m1) f1Cache.set(planes[0], m1 = new Map());
    let b1 = m1.get(planes[1]);
    if (b1 === undefined) { b1 = sampleTreePrice(planes[1], w, h, fineOpts, null, [planes[0]]); m1.set(planes[1], b1); }
    const b2 = sampleTreePrice(planes[2], w, h, fineOpts, null, [planes[1], planes[0]]);
    const bits = ((chain.length - 1) * 8 + b0) + b1 + b2;
    return {chain, key: chain.join(','), bits};
  }).sort((a, b) => a.bits - b.bits);

  const chain = rctRanking[0].chain;
  const wp = optimizeGroupWp(chainPlanes(chain), w, h);
  letGoTrees(1 << 16);
  return {flatOwn: false, own, rctRanking, chain, chainKey: rctRanking[0].key, wp, seedWp: seedWp === DEFAULT_WP ? null : seedWp};
}

export function scoreForestChain(pixels, w, h, chain, seedWp) {
  requireCaptureKernels();
  const words = pixelKeys(pixels);
  const wpObj = seedWp ? {values: seedWp, weighted: (pl, pw, ph) => captureCustomWeighted(pl, pw, ph, seedWp), weightedLanes: (pls, pw, ph) => captureCustomWeightedLanes(pls, pw, ph, seedWp)} : null;
  const fineOpts = {samples: Math.min(w * h, 12288), nodes: 159, bins: 64, charge: 8, predictors: FOREST_PREDICTORS, wp: wpObj};
  const planes = captureColourChain(words, w, 0, 0, w, h, chain).map(markImmutablePlane);
  warmLearnedPlanes(planes, w, h, wpObj, [{samples: fineOpts.samples, bins: 64, predictors: FOREST_PREDICTORS}]);
  let bits = (chain.length - 1) * 8;
  for (let c = 0; c < 3; c++) bits += sampleTreePrice(planes[c], w, h, fineOpts, null, planes.slice(0, c).reverse());
  letGoTrees(1 << 16);
  return bits;
}

function flattenSpanTree(tree) {
  const nodes = [];
  const emit = n => {
    const idx = nodes.length >> 2;
    nodes.push(0, 0, 0, 0);
    if (n.left) {
      nodes[idx * 4] = n.property; nodes[idx * 4 + 1] = n.splitval;
      nodes[idx * 4 + 2] = emit(n.left); nodes[idx * 4 + 3] = emit(n.right);
    } else {
      nodes[idx * 4] = -1; nodes[idx * 4 + 1] = n.spanLid; nodes[idx * 4 + 2] = n.predictor;
    }
    return idx;
  };
  emit(tree);
  return Int32Array.from(nodes);
}

export function* learnForestSpanSteps(groupSlices, chain, options) {
  requireCaptureKernels();
  const coded = groupSlices.map(slice => {
    const {w, h, id, wp} = slice;
    const words = pixelKeys(slice.pixels);
    slice.pixels = null;
    const planes = captureColourChain(words, w, 0, 0, w, h, chain).map(markImmutablePlane);
    return {w, h, id, wp, planes};
  });
  const regionArea = coded.reduce((sum, g) => sum + g.w * g.h, 0);
  try {
    const singleAnswers = coded.length === 1
      ? (coded[0].wp ? captureCustomWeightedLanes(coded[0].planes, coded[0].w, coded[0].h, coded[0].wp) : captureResidualsLanes(coded[0].planes, coded[0].w, coded[0].h))
      : null;
    const trees = [], channelUnits = [];
    for (let c = 0; c < 3; c++) {
      let answers;
      if (singleAnswers) {
        answers = [singleAnswers[c]];
        singleAnswers[c] = null;
      } else {
        answers = new Array(coded.length);
        const groups = new Map();
        for (let i = 0; i < coded.length; i++) {
          const g = coded[i], key = `${g.w}x${g.h}:${g.wp ? g.wp.join(',') : ''}`;
          let list = groups.get(key);
          if (!list) groups.set(key, list = []);
          list.push(i);
        }
        for (const list of groups.values()) {
          const g0 = coded[list[0]];
          for (let off = 0; off < list.length; off += 4) {
            const sub = list.slice(off, off + 4), pls = sub.map(idx => coded[idx].planes[c]);
            const res = g0.wp ? captureCustomWeightedLanes(pls, g0.w, g0.h, g0.wp) : captureResidualsLanes(pls, g0.w, g0.h);
            for (let j = 0; j < sub.length; j++) answers[sub[j]] = res[j];
          }
        }
      }
      const regionSamples = options.regionSamples ? Math.min(regionArea, options.regionSamples) : regionArea;
      const tree = yield* sharedTreeSteps(coded.map((g, i) => ({
        plane: g.planes[c], w: g.w, h: g.h, answer: answers[i], references: g.planes.slice(0, c).reverse(), id: g.id,
      })), {
        predictors: FOREST_PREDICTORS,
        bins: options.bins ?? 255,
        regionSamples,
        leaves: options.leaves ?? 6144,
        clusters: 255,
        charge: options.charge ?? 8,
        leafBits: options.leafBits ?? 12,
        histSym: 1.5,
        histBase: 24,
        sampleBias: regionSamples < regionArea ? 14 : 0,
        device: options.device,
      });
      let numLeaves = 0;
      const numberLeaves = n => {
        if (n.left) { numberLeaves(n.left); numberLeaves(n.right); }
        else n.spanLid = numLeaves++;
      };
      numberLeaves(tree);
      const hSmall = new Uint32Array(numLeaves * 256);
      const hLarge = Array.from({length: numLeaves}, () => new Map());
      for (let i = 0; i < coded.length; i++) {
        const g = coded[i], answer = answers[i];
        answers[i] = null;
        const flat = flattenSpanTree(streamTreeOf(tree, g.id));
        captureTreeWalkHist(flat, numLeaves, g.planes[c], g.w, g.h, answer.residuals, answer.properties, g.planes.slice(0, c).reverse(), hSmall, hLarge);
        if (c === 2) g.planes = null;
      }
      const units = new Array(numLeaves);
      for (let lid = 0; lid < numLeaves; lid++) {
        const mp = hLarge[lid], lKeys = mp.size ? Int32Array.from(mp.keys()).sort() : new Int32Array(0);
        const lCounts = mp.size ? Uint32Array.from(lKeys, k => mp.get(k)) : new Uint32Array(0);
        const vc = valueCounts(hSmall.subarray(lid * 256, (lid + 1) * 256), {values: lKeys, counts: lCounts});
        units[lid] = vc.values.length > 0
          ? {...vc, constant: vc.values.length === 1 && vc.values[0] === 0}
          : null;
      }
      trees.push(tree);
      channelUnits.push(units);
    }
    return {trees, channelUnits};
  } finally {
    coded.length = 0;
    letGoTrees(1 << 16);
  }
}

const PRE_CFG_8 = /* @__PURE__ */ (() => ANS_FIT.find(c => c.split === 3 && c.msb === 1 && c.lsb === 1))();
let log2Val = null, stripNlog2 = null;
const getLog2Val = () => {
  if (!log2Val) {
    log2Val = new Float64Array(4096);
    for (let v = 0; v < 4096; v++) log2Val[v] = Math.log2(v + 2);
  }
  return log2Val;
};
const getStripNlog2 = () => {
  if (!stripNlog2) {
    stripNlog2 = new Float64Array(131072);
    for (let k = 2; k < 131072; k++) stripNlog2[k] = k * Math.log2(k);
  }
  return stripNlog2;
};
const nlog2 = k => k < 131072 ? (stripNlog2 ?? getStripNlog2())[k] : k * Math.log2(k);

function clusterModelStrong(literals, trials = 8) {
  const ranked = [];
  const prices = captureAnsPrices(ANS_FIT_ROWS, literals, false, 2);
  for (let c = 0; c < ANS_FIT.length; c++) if (prices[c * 2 + 1] < 256) ranked.push({config: ANS_FIT[c], estimate: prices[c * 2]});
  ranked.sort((a, b) => a.estimate - b.estimate);
  let best = null;
  for (const {config} of ranked.slice(0, trials)) {
    const freqs = new Uint32Array(256);
    let extra = 0;
    for (let i = 0; i < literals.values.length; i++) {
      hybridToken(config, literals.values[i], SP);
      freqs[SP[0]] += literals.counts[i];
      extra += SP[1] * literals.counts[i];
    }
    const shape = shapeHistogram(freqs, true);
    if (!shape) continue;
    const w = new BitWriter(8); writeUintConfig(w, config, 8);
    const bits = w.bitLength + shape.bits + extra;
    if (!best || bits < best.bits) best = {config, shape, bits};
  }
  return best;
}

function preTokens8(literals) {
  const freqs = new Uint32Array(64);
  let raw = 0, last = -1;
  for (let i = 0; i < literals.values.length; i++) {
    hybridToken(PRE_CFG_8, literals.values[i], SP);
    const tok = Math.min(63, SP[0]);
    freqs[tok] += literals.counts[i];
    if (tok > last) last = tok;
    raw += SP[1] * literals.counts[i];
  }
  return {freqs, raw, last};
}

function preBits8(freqs, raw, last = 63) {
  const nlog = stripNlog2 ?? getStripNlog2();
  let total = 0, used = 0, sumNlog = 0;
  for (let s = 0; s <= last; s++) {
    const c = freqs[s];
    if (c) { total += c; sumNlog += c < 131072 ? nlog[c] : c * Math.log2(c); used++; }
  }
  if (!total) return 0;
  return raw + (total < 131072 ? nlog[total] : total * Math.log2(total)) - sumNlog + 46 + 4.2 * used;
}

function preMergedBits8(af, bf, raw, last) {
  const nlog = stripNlog2 ?? getStripNlog2();
  let total = 0, used = 0, sumNlog = 0;
  for (let s = 0; s <= last; s++) {
    const c = af[s] + bf[s];
    if (c) { total += c; sumNlog += c < 131072 ? nlog[c] : c * Math.log2(c); used++; }
  }
  if (!total) return 0;
  return raw + (total < 131072 ? nlog[total] : total * Math.log2(total)) - sumNlog + 46 + 4.2 * used;
}

function valueBitsTable(model, cap = 2048) {
  const table = new Float64Array(cap), counts = model.shape.counts;
  for (let v = 0; v < cap; v++) {
    hybridToken(model.config, v, SP);
    const c = SP[0] < counts.length ? counts[SP[0]] : 0;
    table[v] = SP[0] > 255 ? Infinity : (c ? SYMBOL_BITS[c] : 13.5) + SP[1];
  }
  return {table, cap, config: model.config, counts, constant: Boolean(model.constant)};
}

export function scoreUnitUnderTable(values, counts, vt, least) {
  let bits = 0;
  const len = values.length;
  if (!len) return 0;
  const {table, cap} = vt;
  if (values[len - 1] < cap) {
    for (let k = 0; k < len; k++) {
      bits += counts[k] * table[values[k]];
      if (bits >= least) return bits;
    }
    return bits;
  }
  const {config, counts: shCounts} = vt;
  for (let k = 0; k < len; k++) {
    const v = values[k];
    let b;
    if (v < cap) b = table[v];
    else {
      hybridToken(config, v, SP);
      const c = SP[0] < shCounts.length ? shCounts[SP[0]] : 0;
      b = SP[0] > 255 ? Infinity : (c ? SYMBOL_BITS[c] : 13.5) + SP[1];
    }
    bits += counts[k] * b;
    if (bits >= least) return bits;
  }
  return bits;
}

const JOIN_SMALL = new Uint32Array(256);
function joinAll(list) {
  if (list.length === 1) return list[0];
  let maxSmall = -1, large = null;
  for (let u = 0; u < list.length; u++) {
    const {values, counts} = list[u];
    for (let k = 0; k < values.length; k++) {
      const v = values[k], c = counts[k];
      if (v >= 0 && v < 256) { JOIN_SMALL[v] += c; if (v > maxSmall) maxSmall = v; }
      else (large ??= new Map()).set(v, (large.get(v) ?? 0) + c);
    }
  }
  const lKeys = large ? Int32Array.from(large.keys()).sort() : null;
  let smallN = 0;
  for (let v = 0; v <= maxSmall; v++) if (JOIN_SMALL[v]) smallN++;
  const totalN = smallN + (lKeys ? lKeys.length : 0);
  const values = new Int32Array(totalN), counts = new Uint32Array(totalN);
  let at = 0, li = 0;
  if (lKeys) while (li < lKeys.length && lKeys[li] < 0) { const v = lKeys[li++]; values[at] = v; counts[at++] = large.get(v); }
  for (let v = 0; v <= maxSmall; v++) {
    const c = JOIN_SMALL[v];
    if (c) { values[at] = v; counts[at++] = c; JOIN_SMALL[v] = 0; }
  }
  if (lKeys) while (li < lKeys.length) { const v = lKeys[li++]; values[at] = v; counts[at++] = large.get(v); }
  return {values, counts};
}

function bisectMicroClusters(units, maxMicro = 1536) {
  const U = units.length;
  if (U <= maxMicro) {
    return units.map((literals, i) => ({members: [i], literals, constant: Boolean(literals.constant), ...preTokens8(literals)}));
  }
  const f0 = new Float64Array(U), f1 = new Float64Array(U), f2 = new Float64Array(U);
  const f3 = new Float64Array(U), f4 = new Float64Array(U), f5 = new Float64Array(U);
  const constIds = [], varIds = [];
  for (let i = 0; i < U; i++) {
    const u = units[i];
    if (u.constant) { constIds.push(i); continue; }
    varIds.push(i);
    let tot = 0, c0 = 0, c1 = 0, c2 = 0, c3 = 0, s1 = 0, s2 = 0;
    const {values, counts} = u;
    for (let k = 0; k < values.length; k++) {
      const v = values[k], c = counts[k];
      tot += c;
      if (v === 0) c0 += c;
      else if (v === 1) c1 += c;
      else if (v <= 5) c2 += c;
      else if (v <= 15) c3 += c;
      const lv = v < 4096 ? (log2Val ?? getLog2Val())[v] : Math.log2(v + 2);
      s1 += c * lv; s2 += c * lv * lv;
    }
    const inv = 1 / (tot || 1), mean = s1 * inv;
    f0[i] = (c0 * inv) * 2.5; f1[i] = (c1 * inv) * 2.0;
    f2[i] = (c2 * inv) * 1.5; f3[i] = (c3 * inv) * 1.5;
    f4[i] = mean; f5[i] = Math.sqrt(Math.max(0, s2 * inv - mean * mean));
  }
  const target = maxMicro - (constIds.length ? 1 : 0);
  const clusterVar = ids => {
    const n = ids.length;
    if (n <= 1) return {ids, sse: 0, dim: 0};
    let m0 = 0, m1 = 0, m2 = 0, m3 = 0, m4 = 0, m5 = 0;
    for (let j = 0; j < n; j++) {
      const id = ids[j];
      m0 += f0[id]; m1 += f1[id]; m2 += f2[id]; m3 += f3[id]; m4 += f4[id]; m5 += f5[id];
    }
    m0 /= n; m1 /= n; m2 /= n; m3 /= n; m4 /= n; m5 /= n;
    const v = [0, 0, 0, 0, 0, 0];
    for (let j = 0; j < n; j++) {
      const id = ids[j];
      v[0] += (f0[id] - m0) ** 2; v[1] += (f1[id] - m1) ** 2; v[2] += (f2[id] - m2) ** 2;
      v[3] += (f3[id] - m3) ** 2; v[4] += (f4[id] - m4) ** 2; v[5] += (f5[id] - m5) ** 2;
    }
    let bestD = 0;
    for (let d = 1; d < 6; d++) if (v[d] > v[bestD]) bestD = d;
    return {ids, sse: v[0] + v[1] + v[2] + v[3] + v[4] + v[5], dim: bestD};
  };
  const feats = [f0, f1, f2, f3, f4, f5];
  const buckets = varIds.length ? [clusterVar(varIds)] : [];
  while (buckets.length < target) {
    let pick = -1, bestSse = 0;
    for (let b = 0; b < buckets.length; b++) if (buckets[b].ids.length > 1 && buckets[b].sse > bestSse) { bestSse = buckets[b].sse; pick = b; }
    if (pick < 0) break;
    const {ids, dim} = buckets[pick], n = ids.length, fd = feats[dim];
    let minI = ids[0], maxI = ids[0];
    for (let j = 1; j < n; j++) { const id = ids[j]; if (fd[id] < fd[minI]) minI = id; if (fd[id] > fd[maxI]) maxI = id; }
    let a0 = f0[minI], a1 = f1[minI], a2 = f2[minI], a3 = f3[minI], a4 = f4[minI], a5 = f5[minI];
    let b0 = f0[maxI], b1 = f1[maxI], b2 = f2[maxI], b3 = f3[maxI], b4 = f4[maxI], b5 = f5[maxI];
    let left = [], right = [];
    for (let it = 0; it < 4; it++) {
      left = []; right = [];
      let la0 = 0, la1 = 0, la2 = 0, la3 = 0, la4 = 0, la5 = 0;
      let rb0 = 0, rb1 = 0, rb2 = 0, rb3 = 0, rb4 = 0, rb5 = 0;
      for (let j = 0; j < n; j++) {
        const id = ids[j];
        const da = (f0[id] - a0) ** 2 + (f1[id] - a1) ** 2 + (f2[id] - a2) ** 2 + (f3[id] - a3) ** 2 + (f4[id] - a4) ** 2 + (f5[id] - a5) ** 2;
        const db = (f0[id] - b0) ** 2 + (f1[id] - b1) ** 2 + (f2[id] - b2) ** 2 + (f3[id] - b3) ** 2 + (f4[id] - b4) ** 2 + (f5[id] - b5) ** 2;
        if (da <= db) { left.push(id); la0 += f0[id]; la1 += f1[id]; la2 += f2[id]; la3 += f3[id]; la4 += f4[id]; la5 += f5[id]; }
        else { right.push(id); rb0 += f0[id]; rb1 += f1[id]; rb2 += f2[id]; rb3 += f3[id]; rb4 += f4[id]; rb5 += f5[id]; }
      }
      if (!left.length || !right.length) {
        const sorted = ids.slice().sort((x, y) => fd[x] - fd[y] || x - y);
        const mid = sorted.length >> 1;
        left = sorted.slice(0, mid); right = sorted.slice(mid);
        break;
      }
      const il = 1 / left.length, ir = 1 / right.length;
      a0 = la0 * il; a1 = la1 * il; a2 = la2 * il; a3 = la3 * il; a4 = la4 * il; a5 = la5 * il;
      b0 = rb0 * ir; b1 = rb1 * ir; b2 = rb2 * ir; b3 = rb3 * ir; b4 = rb4 * ir; b5 = rb5 * ir;
    }
    buckets[pick] = clusterVar(left);
    buckets.push(clusterVar(right));
  }
  const out = [];
  if (constIds.length) {
    const lits = joinAll(constIds.map(i => units[i]));
    out.push({members: constIds, literals: lits, constant: true, ...preTokens8(lits)});
  }
  for (const {ids} of buckets) {
    const lits = joinAll(ids.map(i => units[i]));
    out.push({members: ids, literals: lits, constant: false, ...preTokens8(lits)});
  }
  return out;
}

function greedyMergeGroups(groups, limit, trials, mapWeight = 0.7, mapFixed = 12) {
  const merged = (a, b) => {
    if (a.constant !== b.constant) return Infinity;
    const last = a.last >= b.last ? a.last : b.last;
    return preMergedBits8(a.freqs, b.freqs, a.raw + b.raw, last) - a.pre - b.pre;
  };
  const rises = new Map(), priced = new Map();
  let uid = 0;
  for (const g of groups) g.uid = uid++;
  const risen = (a, b) => {
    const key = a.uid * 1048576 + b.uid;
    let r = rises.get(key);
    if (r === undefined) { r = merged(a, b); rises.set(key, r); }
    return r;
  };
  while (groups.length > 1) {
    const pairs = [];
    for (let a = 0; a < groups.length; a++) for (let b = a + 1; b < groups.length; b++) if (groups[a].constant === groups[b].constant) {
      const rise = risen(groups[a], groups[b]);
      if (pairs.length === 9 && !(rise < pairs[8][0])) continue;
      let at = pairs.length === 9 ? 8 : pairs.length;
      while (at > 0 && rise < pairs[at - 1][0]) { pairs[at] = pairs[at - 1]; at--; }
      pairs[at] = [rise, a, b];
    }
    let best = groups.length > limit ? Infinity : 0, take = null;
    for (const [, a, b] of pairs) {
      const key = groups[a].uid * 1048576 + groups[b].uid;
      let found = priced.get(key);
      if (!found) {
        const literals = joined(groups[a].literals, groups[b].literals), model = clusterModelStrong(literals, trials);
        const ma = groups[a].members.length, mb = groups[b].members.length;
        const mapSave = mapFixed + mapWeight * (nlog2(ma + mb) - nlog2(ma) - nlog2(mb));
        found = {literals, model, delta: model ? model.bits - groups[a].model.bits - groups[b].model.bits - mapSave : Infinity};
        priced.set(key, found);
      }
      if (found.delta < best) { best = found.delta; take = [a, b, found]; }
    }
    if (!take) break;
    const [a, b, {literals, model}] = take, ga = groups[a], gb = groups[b];
    const last = ga.last >= gb.last ? ga.last : gb.last;
    for (let s = 0; s <= last; s++) ga.freqs[s] += gb.freqs[s];
    ga.last = last; ga.raw += gb.raw; ga.pre = preBits8(ga.freqs, ga.raw, last); ga.members.push(...gb.members);
    ga.literals = literals; ga.model = model; ga.uid = uid++;
    groups.splice(b, 1);
  }
  return groups;
}

export function bucketedLeafClusters(units, limit = 255, seedBuckets = 320, passes = 6, trials = 8) {
  const U = units.length;
  if (!U) return null;
  let groups = bisectMicroClusters(units, 1536);
  for (const g of groups) g.pre = preBits8(g.freqs, g.raw, g.last);
  const merged = (a, b) => {
    if (a.constant !== b.constant) return Infinity;
    const last = a.last >= b.last ? a.last : b.last;
    return preMergedBits8(a.freqs, b.freqs, a.raw + b.raw, last) - a.pre - b.pre;
  };
  if (groups.length > seedBuckets) {
    const G = groups.length, alive = new Uint8Array(G).fill(1), near = new Int32Array(G).fill(-1), gain = new Float64Array(G);
    const nearest = a => {
      near[a] = -1; gain[a] = Infinity;
      const ga = groups[a];
      for (let b = a + 1; b < G; b++) if (alive[b]) { const d = merged(ga, groups[b]); if (d < gain[a]) { gain[a] = d; near[a] = b; } }
    };
    for (let a = 0; a < G; a++) nearest(a);
    for (let left = G; left > seedBuckets; left--) {
      let a = -1;
      for (let i = 0; i < G; i++) if (alive[i] && near[i] >= 0 && (a < 0 || gain[i] < gain[a])) a = i;
      if (a < 0) break;
      const b = near[a], ga = groups[a], gb = groups[b];
      const last = ga.last >= gb.last ? ga.last : gb.last;
      for (let s = 0; s <= last; s++) ga.freqs[s] += gb.freqs[s];
      ga.last = last; ga.raw += gb.raw; ga.pre = preBits8(ga.freqs, ga.raw, last); ga.members.push(...gb.members);
      ga.literals = joined(ga.literals, gb.literals); alive[b] = 0;
      nearest(a);
      for (let i = 0; i < G; i++) if (alive[i] && i !== a && (near[i] === a || near[i] === b)) nearest(i);
        else if (alive[i] && i < a) { const d = merged(groups[i], ga); if (d < gain[i]) { gain[i] = d; near[i] = a; } }
    }
    groups = groups.filter((_, i) => alive[i]);
  }
  for (const g of groups) { g.model = clusterModelStrong(g.literals, trials); if (!g.model) return null; }
  groups = greedyMergeGroups(groups, limit, trials);
  let of = new Int32Array(U);
  groups.forEach((g, c) => { for (const m of g.members) of[m] = c; });
  let models = groups.map(g => ({...g.model, constant: g.constant}));
  let vts = models.map(m => valueBitsTable(m, 2048));
  for (let pass = 0; pass < passes && models.length > 1; pass++) {
    let moved = 0;
    for (let i = 0; i < U; i++) {
      const {values, counts, constant} = units[i], isConst = Boolean(constant);
      let to = of[i];
      let least = models[to]?.constant === isConst ? scoreUnitUnderTable(values, counts, vts[to], Infinity) - 0.25 : Infinity;
      for (let c = 0; c < vts.length; c++) {
        if (c === to || models[c].constant !== isConst) continue;
        const bits = scoreUnitUnderTable(values, counts, vts[c], least);
        if (bits < least) { least = bits; to = c; }
      }
      if (to !== of[i]) { moved++; of[i] = to; }
    }
    if (!moved) break;
    const buckets = models.map(() => []);
    for (let i = 0; i < U; i++) buckets[of[i]].push(units[i]);
    const sums = buckets.map(b => b.length ? joinAll(b) : null);
    const remap = new Int32Array(models.length).fill(-1), next = [];
    for (let c = 0; c < sums.length; c++) if (sums[c]) {
      const model = clusterModelStrong(sums[c], trials);
      if (!model) return null;
      remap[c] = next.length; next.push({...model, constant: models[c].constant});
    }
    of = of.map(c => remap[c]);
    models = next;
    vts = models.map(m => valueBitsTable(m, 2048));
  }
  if (models.length > 1) {
    const membersOf = models.map(() => []), buckets = models.map(() => []);
    for (let i = 0; i < U; i++) {
      membersOf[of[i]].push(i);
      buckets[of[i]].push(units[i]);
    }
    const sums = buckets.map(b => b.length ? joinAll(b) : null);
    let postGroups = models.map((m, c) => {
      const pt = preTokens8(sums[c]);
      return {members: membersOf[c], literals: sums[c], constant: m.constant, model: m, ...pt, pre: preBits8(pt.freqs, pt.raw, pt.last)};
    });
    postGroups = greedyMergeGroups(postGroups, limit, trials);
    of = new Int32Array(U);
    postGroups.forEach((g, c) => { for (const m of g.members) of[m] = c; });
    models = postGroups.map(g => ({...g.model, constant: g.constant}));
    vts = models.map(m => valueBitsTable(m, 2048));
  }
  return {of, configs: models.map(m => m.config), models, vts};
}

export function refitPrunedConfigs(orderedLeaves, configs, trials = 8) {
  const buckets = configs.map(() => []);
  for (const lf of orderedLeaves) if (lf.unit) buckets[lf.local].push(lf.unit);
  return buckets.map((b, h) => b.length ? (clusterModelStrong(joinAll(b), trials)?.config ?? configs[h]) : configs[h]);
}

export function writeForestContextMap(w, map) {
  let best = new BitWriter(256);
  writeSmallestContextMap(best, map);
  if (map.length >= 16) {
    const moved = moveToFront(map);
    const pd = new Int32Array(map.length), pc = new Uint8Array(map.length);
    for (const [mtf, vals] of [[false, map], [true, moved]]) {
      const counts = new Uint32Array(256);
      for (let i = 0; i < vals.length; i++) counts[vals[i]]++;
      const vs = [], cs = [];
      for (let v = 0; v < 256; v++) if (counts[v]) { vs.push(v); cs.push(counts[v]); }
      const lits = {values: Int32Array.from(vs), counts: Uint32Array.from(cs)};
      const prices = captureAnsPrices(ANS_FIT_ROWS, lits);
      const ranked = [];
      for (let c = 0; c < ANS_FIT.length; c++) if (prices[c * 2 + 1] < 256) ranked.push({cfg: ANS_FIT[c], est: prices[c * 2]});
      ranked.sort((a, b) => a.est - b.est);
      let bestCfg = null, bestBits = Infinity;
      for (const {cfg} of ranked.slice(0, 6)) {
        const freqs = new Uint32Array(256);
        let extra = 0;
        for (let i = 0; i < lits.values.length; i++) {
          hybridToken(cfg, lits.values[i], SP);
          freqs[SP[0]] += lits.counts[i];
          extra += SP[1] * lits.counts[i];
        }
        const sh = shapeHistogram(freqs, true);
        if (!sh) continue;
        const cw = new BitWriter(8); writeUintConfig(cw, cfg, 8);
        const b = cw.bitLength + sh.bits + extra;
        if (b < bestBits) { bestBits = b; bestCfg = cfg; }
      }
      if (!bestCfg) continue;
      const pv = Int32Array.from(vals);
      const ansToks = captureAnsTokens([{count: vals.length, classes: 1, base: 0, pieceValue: pv, pieceDistance: pd, pieceContext: pc}], Int32Array.of(0), [bestCfg], null, 1, vals.length);
      if (!ansToks) continue;
      const cand = new BitWriter(256);
      cand.write(1, 0); cand.write(1, mtf ? 1 : 0);
      const hdr = new BitWriter(256), dat = new BitWriter(vals.length + 64);
      if (writeCaptureAns(hdr, dat, {lz77: null, contextMap: new Uint8Array(1), configs: [bestCfg], headerAware: true}, ansToks)) {
        cand.append(hdr); cand.append(dat);
        if (cand.bitLength < best.bitLength) best = cand;
      }
    }
  }
  w.append(best);
}

export function pruneTreeByAns(node, vts, splitHeaderBits = 19.5) {
  if (!node.left) return node;
  const left = pruneTreeByAns(node.left, vts, splitHeaderBits);
  const right = pruneTreeByAns(node.right, vts, splitHeaderBits);
  if (!left.left && !right.left &&
      left.predictor === right.predictor &&
      (left.offset ?? 0) === (right.offset ?? 0) &&
      (left.multiplier ?? 1) === (right.multiplier ?? 1)) {
    if (left.local === right.local) {
      const u = left.unit && right.unit ? joined(left.unit, right.unit) : (left.unit || right.unit);
      return {...left, unit: u ? {...u, constant: Boolean(left.unit?.constant && right.unit?.constant)} : null};
    }
    if (!left.unit) return right;
    if (!right.unit) return left;
    if (vts && splitHeaderBits > 0 && Boolean(left.unit.constant) === Boolean(right.unit.constant)) {
      const isConst = Boolean(left.unit.constant);
      const bL = scoreUnitUnderTable(left.unit.values, left.unit.counts, vts[left.local], Infinity);
      const bR = scoreUnitUnderTable(right.unit.values, right.unit.counts, vts[right.local], Infinity);
      const mLit = joined(left.unit, right.unit);
      let bestCl = left.local, bestB = Infinity;
      for (let c = 0; c < vts.length; c++) {
        if (vts[c].constant !== isConst) continue;
        const b = scoreUnitUnderTable(mLit.values, mLit.counts, vts[c], bestB);
        if (b < bestB) { bestB = b; bestCl = c; }
      }
      if (bestB - (bL + bR) < splitHeaderBits) {
        return {...left, local: bestCl, unit: {...mLit, constant: isConst}};
      }
    }
  }
  return left === node.left && right === node.right ? node : {...node, left, right};
}

export function writeTreeAns(w, root) {
  const wPrefix = new BitWriter(4096);
  const leaves = writeTree(wPrefix, root, true);
  const queue = [root], tokens = [], ctxs = [];
  for (const node of queue) {
    if (node.left) {
      tokens.push(node.property + 1, packSigned(node.splitval));
      ctxs.push(1, 0);
      queue.push(node.left, node.right);
    } else {
      const mulLog = node.multiplier === 1 ? 0 : 31 - Math.clz32(node.multiplier & -node.multiplier);
      tokens.push(0, node.predictor, packSigned(node.offset ?? 0), mulLog, (node.multiplier >> mulLog) - 1);
      ctxs.push(1, 2, 3, 3, 3);
    }
  }
  const map6 = Uint8Array.of(0, 1, 2, 3, 3, 3);
  const nTok = tokens.length, pv = Int32Array.from(tokens), pc = Uint8Array.from(ctxs), pd = new Int32Array(nTok);
  const model = {count: nTok, classes: 4, base: 0, pieceValue: pv, pieceDistance: pd, pieceContext: pc};
  const configs = [];
  for (let h = 0; h < 4; h++) {
    const mp = new Map();
    for (let i = 0; i < nTok; i++) if (pc[i] === h) mp.set(pv[i], (mp.get(pv[i]) ?? 0) + 1);
    const lits = {values: Int32Array.from(mp.keys()), counts: Uint32Array.from(mp.values())};
    const prices = capturePrices(ANS_FIT.slice(0, 64), lits);
    const ranked = [];
    for (let c = 0; c < Math.min(64, ANS_FIT.length); c++) if (prices[c * 2 + 1] < 256) ranked.push({cfg: ANS_FIT[c], est: prices[c * 2]});
    ranked.sort((a, b) => a.est - b.est);
    let bestCfg = null, bestBits = Infinity;
    for (const {cfg} of ranked.slice(0, 4)) {
      const freqs = new Uint32Array(256);
      let extra = 0;
      for (let i = 0; i < lits.values.length; i++) {
        hybridToken(cfg, lits.values[i], SP);
        freqs[SP[0]] += lits.counts[i];
        extra += SP[1] * lits.counts[i];
      }
      const sh = shapeHistogram(freqs, true);
      if (!sh) continue;
      const cw = new BitWriter(8); writeUintConfig(cw, cfg, 8);
      const b = cw.bitLength + sh.bits + extra;
      if (b < bestBits) { bestBits = b; bestCfg = cfg; }
    }
    if (!bestCfg) { w.append(wPrefix); return leaves; }
    configs.push(bestCfg);
  }
  const ansToks = captureAnsTokens([model], Int32Array.of(0, 1, 2, 3), configs, null, 4, nTok);
  if (ansToks) {
    const wAns = new BitWriter(4096), wData = new BitWriter(4096);
    if (writeCaptureAns(wAns, wData, {lz77: null, contextMap: map6, configs, headerAware: true, mapWriter: writeSmallestContextMap}, ansToks)) {
      wAns.append(wData);
      if (wAns.bitLength < wPrefix.bitLength) { w.append(wAns); return leaves; }
    }
  }
  w.append(wPrefix);
  return leaves;
}

export function shapeGlobalForestAns(header, contextMap, configs, freqs) {
  let largest = 0;
  for (const f of freqs) for (let s = 255; s > largest; s--) if (f[s]) { largest = s; break; }
  let logAlphabet = Math.max(5, 32 - Math.clz32(largest));
  for (const c of configs) if (c.split > logAlphabet) logAlphabet = c.split;
  if (logAlphabet > 8) return null;
  const shapes = [], shapeCounts = [];
  for (const f of freqs) {
    const shape = shapeHistogram(f, true);
    if (!shape) return null;
    shapes.push({...shape, ...reverseAlias(shape.counts, logAlphabet)});
    shapeCounts.push(shape.counts);
  }
  writeModularAnsHeader(header, null, contextMap, logAlphabet, configs, shapes, writeForestContextMap);
  return {shapes, shapeCounts, logAlphabet};
}

let zeros = new Int32Array(0);
const rebuildShapes = (shapeCounts, logAlphabet) => shapeCounts.map(counts => ({counts, ...reverseAlias(counts, logAlphabet)}));

export function encodeForestGroupSection(pixels, w, h, payload) {
  requireCaptureKernels();
  const {id, chain, wp, trees, configs, shapeCounts, logAlphabet, shapes: directShapes, single, local, contextMap} = payload;
  const words = pixelKeys(pixels);
  const planes = captureColourChain(words, w, 0, 0, w, h, chain).map(markImmutablePlane);
  const n = w * h, H = configs.length;
  if (zeros.length < n) zeros = new Int32Array(n);
  const identityIndex = Int32Array.from({length: H}, (_, i) => i);
  const ansList = wp ? captureCustomWeightedLanes(planes, w, h, wp) : captureResidualsLanes(planes, w, h);
  const models = planes.map((pl, c) => {
    const answer = ansList[c];
    ansList[c] = null;
    const walked = codePlane(streamTreeOf(trees[c], id), pl, w, h, answer.residuals, answer.properties, planes.slice(0, c).reverse());
    return {count: n, classes: H, base: 0, pieceValue: walked.values, pieceDistance: zeros, pieceContext: walked.contexts};
  });
  const tokens = captureAnsTokens(models, identityIndex, configs, null, H, 3 * n);
  if (!tokens) return null;
  if (single) {
    const ansHeader = new BitWriter(1024), dataW = new BitWriter(n + 256);
    if (!writeCaptureAns(ansHeader, dataW, {lz77: null, contextMap, configs, headerAware: true, mapWriter: writeForestContextMap}, tokens)) return null;
    return {ansHeader, dataW};
  }
  if (local) {
    const transforms = chain.map(rctType => ({type: 'rct', beginC: 0, rctType}));
    const secW = new BitWriter(n + 4096);
    writeModularHeader(secW, {useGlobalTree: false, transforms, weighted: wp});
    writeTreeAns(secW, intervals(0, [0, 1], c => trees[c]));
    const ansHeader = new BitWriter(2048), dataW = new BitWriter(n + 256);
    if (!writeCaptureAns(ansHeader, dataW, {lz77: null, contextMap, configs, headerAware: true, mapWriter: writeForestContextMap}, tokens)) return null;
    secW.append(ansHeader);
    secW.append(dataW);
    return {bytes: secW.finish()};
  }
  const shapes = directShapes ?? rebuildShapes(shapeCounts, logAlphabet);
  const transforms = chain.map(rctType => ({type: 'rct', beginC: 0, rctType}));
  const secW = new BitWriter(n + 256);
  writeModularHeader(secW, {useGlobalTree: true, transforms, weighted: wp});
  if (captureAnsWrite(secW, tokens, shapes) === false) return null;
  return {bytes: secW.finish()};
}

function codedOf(words, stride, {x, y, w, h, transforms, wp}, channel = 2) {
  const chain = transforms.map(t => t.rctType);
  const planes = captureColourChain(words, stride, x, y, w, h, chain);
  const active = planes.slice(0, channel + 1);
  const computed = wp ? captureCustomWeightedLanes(active, w, h, wp) : captureResidualsLanes(active, w, h);
  const answers = planes.map((_, c) => c > channel ? null : computed[c]);
  return {planes, answers};
}
function residualsOf(plane, w, h) {
  const residuals = new Uint32Array(w * h), properties = new Int32Array(w * h);
  captureResiduals(plane, w, h, residuals, properties);
  return {residuals, properties};
}
const treeSteps = (groups, coded, channel, options) => sharedTreeSteps(groups.map(group => {
  const {planes, answers} = coded.get(group);
  return {plane: planes[channel], w: group.w, h: group.h, answer: answers[channel], references: planes.slice(0, channel).reverse(), id: group.id};
}), options);

function sharedSection(groups, coded, trees, options) {
  const classes = [], bases = [], contextOf = new Map();
  for (const tree of trees) {
    const base = bases.length ? bases.at(-1) + classes.at(-1) : 0;
    let most = 0;
    const walk = n => { if (n.left) { walk(n.left); walk(n.right); } else { contextOf.set(n, base + n.local); most = Math.max(most, n.local + 1); } };
    walk(tree); bases.push(base); classes.push(most);
  }
  const contexts = bases[2] + classes[2];
  const global = new BitWriter(1 << 16);
  global.write(1, 1); global.write(1, 1);
  const root = intervals(0, [0, 1], c => trees[c]);
  const rawLeaves = options.treeContexts ? writeTreeAns(global, root) : writeTree(global, root, false);
  const leaves = rawLeaves.map(leaf => contextOf.get(leaf));
  const sections = groups.map(group => {
    const {planes, answers} = coded.get(group), n = group.w * group.h;
    if (zeros.length < n) zeros = new Int32Array(n);
    const models = planes.map((plane, c) => {
      const walked = codePlane(streamTreeOf(trees[c], group.id), plane, group.w, group.h, answers[c].residuals, answers[c].properties, planes.slice(0, c).reverse());
      return {count: n, classes: classes[c], base: bases[c], pieceValue: walked.values, pieceDistance: zeros, pieceContext: walked.contexts};
    });
    return {models, writer: () => { const out = new BitWriter(n + 256); writeModularHeader(out, {useGlobalTree: true, transforms: group.transforms, weighted: group.wp}); return out; }};
  });
  const ans = writeSharedAns(sections, contexts, leaves);
  if (!ans) return null;
  global.append(ans.header);
  writeModularHeader(global);
  global.write(16, 0); global.write(16, 0x13);
  return {global: global.finish(), sections: new Map(groups.map((group, i) => [group, ans.sections[i].finish()]))};
}
