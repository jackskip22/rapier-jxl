// SPDX-License-Identifier: MIT
import {BitWriter} from './bits.mjs';
import {admitOptions, admitOutputSize} from './admit.mjs';
import {admitSampleFormat} from './admit-samples.mjs';
import {exactSignal, signalSpace} from './color-signal.mjs';
import {writeImageHeader, withProfileHeader} from './icc-write.mjs';
import {groupLayout, groupRect, writeModularFrameHeader, assembleCodestream} from './frame.mjs';
import {intervals, writeModularHeader} from './modular.mjs';
import {inspectPixelsSteps, iccShape, shapeFloors} from './lossless.mjs';
import {losslessLevel, losslessSets, rankingOf, losslessCapture, NOISE, retained} from './effort-job.mjs';
import {writeCrossChannelAns, CAPTURE_TOOLS_COMPLETE} from './capture-ans.mjs';
import {captureGroupSteps, captureStillShape} from './capture-codec.mjs';
import {
  stripFramesSteps, stripTreeSteps, REGION_DIM, FOREST_DIM, regionSectionsSteps,
  candidateChainsFromRanking, optimizeGroupWp, probeForestGroup, scoreForestChain, learnForestSpanSteps,
  bucketedLeafClusters, refitPrunedConfigs, scoreUnitUnderTable, pruneTreeByAns, writeTreeAns, shapeGlobalForestAns, encodeForestGroupSection, fallbackGlobalSection,
} from './capture-strips.mjs';
import {captureColourChain, captureCustomWeighted, captureScanColours} from './capture-kernels.mjs';
import {streamTreeOf} from './capture-trees.mjs';
import {hybridToken} from './prefix.mjs';
import {pixelKeys} from './screen-crop.mjs';
import {offloading, offloadWorkers, callerIsSlow} from './offload.mjs';
import {deviceNodes} from './tree-device.mjs';
import {encodeEffortTen16Steps, effortTenGroup16, DEFAULT_WP, PRESETS_8 as PRESETS, WP_MAX, wpStripCost as wpBits} from './effort-ten-16.mjs';
import {steerTenSmallPhoto, isForcedFullSearch} from './search-models.mjs';

const TOOLS = /* @__PURE__ */ Object.freeze({ansExtra: writeCrossChannelAns,
  ...((typeof __RAPIER_JXL_TEN_DEVICE__ === 'undefined' || __RAPIER_JXL_TEN_DEVICE__ === true) && {deviceTrees: deviceNodes})});



function cheapest(planes, width, strips) {
  let best = null, least = Infinity;
  for (const wp of PRESETS) { const bits = wpBits(planes, width, wp, strips); if (bits < least) { least = bits; best = wp; } }
  return [best, least];
}

function chosenWeighted(data, width, height) {
  const step = Math.max(32, Math.ceil(height / 16)), spans = [];
  let rows = 0;
  for (let y = 0; y < height; y += step) { const top = Math.max(0, y - 4), end = Math.min(height, y + 32); spans.push([top, y, end, rows]); rows += end - top; }
  const n = rows * width, planes = [new Int16Array(n), new Int16Array(n), new Int16Array(n)], strips = [];
  let flat = true;
  for (const [top, y, end, at] of spans) {
    for (let r = top, o = at * width; r < end; r++) for (let x = 0, i = r * width * 4; x < width; x++, o++, i += 4) {
      const g = data[i + 1]; planes[0][o] = g; planes[1][o] = data[i + 2] - g; planes[2][o] = data[i] - g;
      flat &&= data[i] === data[0] && g === data[1] && data[i + 2] === data[2];
    }
    strips.push([at + y - top, at + end - top]);
  }
  if (flat) return [];
  const [best] = cheapest(planes, width, strips);
  return [...new Set([best, PRESETS[3], PRESETS[1]])].filter(wp => wp !== DEFAULT_WP);
}

function groupWeighted(planes, width, height) {
  const rows = Math.min(64, height), count = Math.min(4, Math.max(1, Math.floor(height / rows))), strips = [];
  for (let k = 0; k < count; k++) { const y = Math.floor((height - rows) * k / Math.max(1, count - 1)); strips.push([y, y + rows]); }
  let [best, least] = cheapest(planes, width, strips);
  best = best.slice();
  for (const step of [3, 1]) for (let pass = 0, moved = true; moved && pass < 3; pass++) {
    moved = false;
    for (let i = 0; i < 11; i++) for (const d of [-step, step]) {
      const value = best[i] + d;
      if (value < 0 || value > WP_MAX[i]) continue;
      const wp = best.slice(); wp[i] = value;
      const bits = wpBits(planes, width, wp, strips);
      if (bits < least) { least = bits; best = wp; moved = true; }
    }
  }
  return best.every((value, i) => value === DEFAULT_WP[i]) ? null : ownWeighted(best);
}
const ownWeighted = values => Object.freeze({values, weighted: (plane, w, h) => captureCustomWeighted(plane, w, h, values)});

const GROUP = 1048576, REGIONAL_MIN_PIXELS = 262144;
const CHAINED = 42 * 22;
function rcts(first, second) {
  const out = [first], add = r => { if (r >= 0 && r < 42 && !out.includes(r) && out.length < 3) out.push(r); };
  if (first % 7 === 6) add(first - 1);
  else if (first % 7 === 5) add(first + 1);
  const partner = out[1];
  if (second !== undefined) add(second);
  if (first % 7 === 3 || first % 7 === 6) add((first + 21) % 42);
  return [...out, CHAINED + first, ...partner === undefined ? [] : [CHAINED + partner]];
}
const tuned = set => Object.freeze({...set, learn: Object.freeze({...set.learn, bins: 255, leafBits: 12, histSym: 1.5, histBase: 24})});

function slicePixels(data, stride, x, y, w, h) {
  if (x === 0 && w === stride) return data.slice(y * stride * 4, (y + h) * stride * 4);
  const out = new Uint8Array(w * h * 4);
  for (let r = 0; r < h; r++) out.set(data.subarray(((y + r) * stride + x) * 4, ((y + r) * stride + x + w) * 4), r * w * 4);
  return out;
}

function regionOptionsFor(shape, fallbackLevel = null) {
  return {
    ...tuned(losslessSets(9, [6, 6])[0]).learn,
    device: TOOLS.deviceTrees,
    shape: shape ?? {colour: 3, alpha: false, channels: 3},
    fallbackLevel,
    kit: CAPTURE_TOOLS_COMPLETE,
    treeContexts: true,
  };
}

const levels = /* @__PURE__ */ new WeakMap(), WIDE_PALETTE = 4096;
function* tenLevel(data, width, height, colorSpace) {
  const key = `${width}x${height}:${typeof colorSpace === 'string' ? colorSpace : 'profile'}${isForcedFullSearch() ? ':full' : ''}`, kept = levels.get(data);
  if (kept?.key === key) return kept;
  const shape = yield* inspectPixelsSteps(data, width, height);
  const colours = shape.palette ? 0 : captureScanColours(data, width, height, 16384)?.length ?? 0;
  if (colours > WIDE_PALETTE && colours * 32 <= width * height) { const made = {key, widePalette: true}; levels.set(data, made); return made; }
  const [ranked, estimate, pixels] = yield* rankingOf(data, width, height, shape, colorSpace), nine = losslessLevel(9, ranked, estimate, pixels);
  const noise = estimate !== undefined && estimate * 8 >= 16 * pixels && pixels > 65536;
  if (!noise && pixels > REGIONAL_MIN_PIXELS && (width > REGION_DIM || height > REGION_DIM) && shape.colour === 3 && !shape.alpha && !shape.palette) {
    const cands = candidateChainsFromRanking(ranked);
    const made = {
      key,
      forest: true,
      cands,
      ranked,
      estimate,
      shape: {colour: 3, alpha: false, channels: 3},
      fallbackLevel: losslessLevel(3, ranked, estimate, pixels),
      level: Object.freeze({...nine, ...TOOLS}),
      parts: [],
      searched: false,
    };
    levels.set(data, made);
    return made;
  }
  const sets = noise ? [...losslessSets(9, ranked), NOISE] : pixels > 4096 ? [tuned(losslessSets(9, ranked)[0]), losslessSets(9, ranked)[0]] : nine.learnSets;
  const allRcts = noise || pixels <= 4096 ? null : rcts(ranked[0], ranked[1]);
  const smallSteer = !noise && pixels > 65536 && shape.colour === 3 && !shape.alpha && !shape.palette
    ? steerTenSmallPhoto(data, width, height, allRcts, candidateChainsFromRanking(ranked), ranked)
    : null;
  const chosenRcts = smallSteer ? smallSteer.rcts : allRcts;
  const partnered = retained(noise || pixels <= 4096 ? sets.map(set => Object.freeze({...set, rcts: [...new Set(set.rcts.flatMap(r => r % 7 === 6 && r > 0 ? [r, r - 1] : [r]))]}))
    : sets.map(set => Object.freeze({...set, rcts: chosenRcts, learn: Object.freeze({...set.learn, samples: GROUP})})));
  const allWps = shape.colour === 3 && width >= 16 && height >= 16 ? weightedFor(data, width, height) : [];
  const wps = smallSteer ? allWps.slice(0, 1) : allWps;
  const searched = allWps.length > 0;
  const tried = searched && !noise && pixels > 4096 ? partnered.slice(0, 1) : partnered;
  const parts = [tried, ...wps.map(values => { const own = ownWeighted(values); return tried.map(set => Object.freeze({...set, learn: Object.freeze({...set.learn, wp: own})})); })];
  const strips = !noise && pixels > 4096 && shape.colour === 3 ? Object.freeze({steps: stripFramesSteps, learn: Object.freeze({...partnered[0].learn, leaves: 16384, clusters: 255})}) : null;
  const level = Object.freeze({
    ...nine,
    learnSets: parts.flat(),
    ...TOOLS,
    largerGroups: true,
    ...(smallSteer && estimate !== undefined && estimate >= 0.78 * pixels && {forceLargeDim: true}),
    strips,
    ...(searched && {groupWp: groupWeighted, groupWpSets: smallSteer ? tried : partnered}),
  });
  const made = {key, level, parts, searched};
  levels.set(data, made);
  return made;
}
const partsOf = ({parts, searched}) => parts.length + (searched ? 1 : 0);

const streamId = (dcGroups, g) => 1 + 3 * dcGroups + 17 + g;
const PROBE_BATCH = 6, SPAN_BATCH = 4, SECTION_BATCH = 6, MAX_SPAN_GROUPS = 6, MAX_SPAN_PIXELS = 3200000;
const SP = [0, 0, 0];
function* runSharedTasks(tasks, runLocal, prefetched = false) {
  const n = tasks.length, out = new Array(n).fill(null);
  const indices = [];
  for (let i = 0; i < n; i++) if (tasks[i]) indices.push(i);
  if (!indices.length) return out;
  const workers = offloadWorkers(), slowCaller = callerIsSlow();
  const inFlight = [], inFlightIdxs = [], fallback = [];
  let nextPos = 0;
  if (prefetched) {
    for (; nextPos < indices.length; nextPos++) {
      const origIdx = indices[nextPos];
      inFlight.push(tasks[origIdx]);
      inFlightIdxs.push(origIdx);
    }
  }
  for (;;) {
    while (inFlight.length) {
      const hit = yield {offload: 'race', tasks: inFlight, poll: true};
      if (!hit) break;
      inFlight.splice(hit.idx, 1);
      const [origIdx] = inFlightIdxs.splice(hit.idx, 1);
      if (hit.result) out[origIdx] = hit.result;
      else fallback.push(origIdx);
    }
    while (inFlight.length < workers && (slowCaller || !runLocal ? nextPos < indices.length : nextPos + 1 < indices.length)) {
      const origIdx = indices[nextPos++];
      inFlight.push(tasks[origIdx]);
      inFlightIdxs.push(origIdx);
      yield {offload: 'prefetch', tasks: [tasks[origIdx]]};
    }
    if (runLocal && !slowCaller && (fallback.length || nextPos < indices.length)) {
      const fromFallback = fallback.length > 0;
      const origIdx = fromFallback ? fallback.pop() : indices[nextPos++];
      const t = tasks[origIdx];
      if (fromFallback && t.pixels && t.pixels.byteLength === 0) continue;
      const stepGen = runLocal(t);
      let lastPoll = performance.now(), stepRes, stepReply;
      try {
        while (!(stepRes = stepGen.next(stepReply)).done) {
          stepReply = undefined;
          if (typeof stepRes.value !== 'number') {
            stepReply = yield stepRes.value;
          } else if (performance.now() - lastPoll >= 8) {
            lastPoll = performance.now();
            yield 0;
            while (inFlight.length) {
              const hit = yield {offload: 'race', tasks: inFlight, poll: true};
              if (!hit) break;
              inFlight.splice(hit.idx, 1);
              const [doneOrig] = inFlightIdxs.splice(hit.idx, 1);
              if (hit.result) out[doneOrig] = hit.result;
              else fallback.push(doneOrig);
            }
            while (inFlight.length < workers && nextPos < indices.length) {
              const nextOrig = indices[nextPos++];
              inFlight.push(tasks[nextOrig]);
              inFlightIdxs.push(nextOrig);
              yield {offload: 'prefetch', tasks: [tasks[nextOrig]]};
            }
          }
        }
        out[origIdx] = stepRes.value;
      } finally {
        if (!stepRes?.done) stepGen.return?.();
      }
      continue;
    }
    if (runLocal && fallback.length) {
      const origIdx = fallback.pop(), t = tasks[origIdx];
      if (!(t.pixels && t.pixels.byteLength === 0)) out[origIdx] = yield* runLocal(t);
      continue;
    }
    if (!inFlight.length) break;
    const won = yield {offload: 'race', tasks: inFlight};
    if (!won) {
      for (const remIdx of inFlightIdxs.splice(0)) if (runLocal) fallback.push(remIdx);
      inFlight.length = 0;
      if (!fallback.length) break;
      continue;
    }
    inFlight.splice(won.idx, 1);
    const [doneOrig] = inFlightIdxs.splice(won.idx, 1);
    if (won.result) out[doneOrig] = won.result;
    else if (runLocal) fallback.push(doneOrig);
  }
  for (let i = 0; i < n; i++) tasks[i] = null;
  return out;
}
function* runOffload(tasks) {
  return yield* runSharedTasks(tasks, t => {
    if (t.payload?.stage === 'forest-span' && t.payload.groupSlices?.some(s => s.pixels?.byteLength === 0)) return (function* () { return null; })();
    return effortTenGroup(t.pixels ?? t.data, t.width, t.height, t.colorSpace, t.rect, t.part, t.shape, t.payload);
  });
}

function bfsLeaves(root) {
  const queue = [root], leaves = [];
  for (const node of queue) {
    if (node.left) queue.push(node.left, node.right);
    else leaves.push(node);
  }
  return leaves;
}

function remapStreamTree(node, ids) {
  if (!node.left) return node;
  const left = remapStreamTree(node.left, ids);
  const right = remapStreamTree(node.right, ids);
  const sv = node.property === 1 ? ids[Math.max(0, Math.min(ids.length - 1, node.splitval))] : node.splitval;
  return sv === node.splitval && left === node.left && right === node.right ? node : {...node, splitval: sv, left, right};
}

function tileClusterCost(cl, U) {
  if (!cl || !U) return 4000;
  let bits = 0;
  for (const m of cl.models) bits += m.bits;
  const cnt = new Uint32Array(cl.configs.length);
  for (let i = 0; i < U; i++) cnt[cl.of[i]]++;
  let mapEnt = U > 1 ? U * Math.log2(U) : 0;
  for (let c = 0; c < cnt.length; c++) if (cnt[c] > 1) mapEnt -= cnt[c] * Math.log2(cnt[c]);
  return bits + mapEnt + 4000;
}

function forestTiles(width, height, dim = FOREST_DIM) {
  const layout = groupLayout(width, height, dim);
  if (width * height <= 4500000 || layout.groupsX * layout.groupsY < 6) {
    return [{gx0: 0, gx1: layout.groupsX, gy0: 0, gy1: layout.groupsY, x: 0, y: 0, width, height}];
  }
  const yStepG = layout.groupsX === 1 ? 2 : 1;
  const yBands = [];
  for (let gy = 0; gy < layout.groupsY; gy += yStepG) {
    const gy1 = Math.min(layout.groupsY, gy + yStepG);
    const h = Math.min(height, gy1 * dim) - gy * dim;
    if (yBands.length && h <= (layout.groupsX === 1 ? dim : 384) && gy1 === layout.groupsY) yBands[yBands.length - 1][1] = gy1;
    else yBands.push([gy, gy1]);
  }
  const gx = layout.groupsX, cols = gx <= 3 ? 1 : Math.ceil(gx / 3);
  const xSpans = [];
  for (let c = 0; c < cols; c++) {
    xSpans.push([Math.floor(c * gx / cols), Math.floor((c + 1) * gx / cols)]);
  }
  const tiles = [];
  for (const [gy0, gy1] of yBands) {
    const y = gy0 * dim, h = Math.min(height, gy1 * dim) - y;
    for (const [gx0, gx1] of xSpans) {
      const x = gx0 * dim, w = Math.min(width, gx1 * dim) - x;
      tiles.push({gx0, gx1, gy0, gy1, x, y, width: w, height: h});
    }
  }
  return tiles;
}

function snapConsensusChains(data, width, groups, layout) {
  const keyCounts = new Map();
  for (const g of groups) if (!g.flatOwn) keyCounts.set(g.chainKey, (keyCounts.get(g.chainKey) ?? 0) + 1);
  for (let i = 0; i < groups.length; i++) {
    const g = groups[i];
    if (g.flatOwn || !g.rctRanking?.length) continue;
    const bestBits = g.rctRanking[0].bits, gx = g.gx, gy = g.gy;
    const neigh = new Set();
    if (gx > 0 && !groups[i - 1].flatOwn) neigh.add(groups[i - 1].chainKey);
    if (gx + 1 < layout.groupsX && !groups[i + 1].flatOwn) neigh.add(groups[i + 1].chainKey);
    if (gy > 0 && !groups[i - layout.groupsX].flatOwn) neigh.add(groups[i - layout.groupsX].chainKey);
    if (gy + 1 < layout.groupsY && !groups[i + layout.groupsX].flatOwn) neigh.add(groups[i + layout.groupsX].chainKey);
    if (neigh.has(g.chainKey)) continue;
    let pick = null, pickScore = 0;
    for (const cand of g.rctRanking) {
      if (cand.bits > bestBits * 1.0012) break;
      const cnt = keyCounts.get(cand.key) ?? 0;
      const score = (neigh.has(cand.key) ? 1000 : 0) + cnt;
      if (score > pickScore && (neigh.has(cand.key) || cnt >= 3)) { pickScore = score; pick = cand; }
    }
    if (pick && pick.key !== g.chainKey) {
      g.chain = pick.chain;
      g.chainKey = pick.key;
      const words = pixelKeys(slicePixels(data, width, g.x, g.y, g.w, g.h));
      g.wp = optimizeGroupWp(captureColourChain(words, g.w, 0, 0, g.w, g.h, g.chain), g.w, g.h);
    }
  }
}

function buildForestSpans(data, width, tileGroups, partialWidth = false, dryRun = false) {
  const active = tileGroups.filter(g => !g.flatOwn), spans = [];
  for (let i = 0; i < active.length;) {
    const span = [active[i]];
    let area = active[i].w * active[i].h;
    const targetKey = active[i].chainKey;
    while (i + span.length < active.length && span.length < MAX_SPAN_GROUPS) {
      const nxt = active[i + span.length];
      if (partialWidth && nxt.gy !== span[0].gy) break;
      if (area + nxt.w * nxt.h > MAX_SPAN_PIXELS) break;
      if (nxt.chainKey === targetKey) {
        span.push(nxt);
        area += nxt.w * nxt.h;
      } else {
        const partial = nxt.w * nxt.h < 655360;
        let alt = nxt.rctRanking.find(r => r.key === targetKey);
        if (!alt && partial) {
          alt = {chain: span[0].chain, key: targetKey, bits: scoreForestChain(slicePixels(data, width, nxt.x, nxt.y, nxt.w, nxt.h), nxt.w, nxt.h, span[0].chain, nxt.seedWp)};
          nxt.rctRanking.push(alt);
        }
        const bestBits = nxt.rctRanking[0].bits;
        const slack = partial ? Math.max(bestBits * 0.0012, 8000) : bestBits * 0.0012;
        if (alt && alt.bits <= bestBits + slack) {
          if (!dryRun) {
            nxt.chain = span[0].chain;
            nxt.chainKey = targetKey;
            const words = pixelKeys(slicePixels(data, width, nxt.x, nxt.y, nxt.w, nxt.h));
            nxt.wp = optimizeGroupWp(captureColourChain(words, nxt.w, 0, 0, nxt.w, nxt.h, nxt.chain), nxt.w, nxt.h);
          }
          span.push(nxt);
          area += nxt.w * nxt.h;
        } else break;
      }
    }
    spans.push(span);
    i += span.length;
  }
  return spans;
}

function* learnForestSpansSteps(data, width, spans, helped, progressBase, progressSpan, largeBand = false) {
  const spanData = new Array(spans.length);
  const learnOpts = largeBand
    ? {leaves: 4096, bins: 128, regionSamples: 524288, charge: 8, leafBits: 12, device: TOOLS.deviceTrees}
    : {leaves: 6144, charge: 8, leafBits: 12, device: TOOLS.deviceTrees};
  for (let s0 = 0; s0 < spans.length; s0 += SPAN_BATCH) {
    const s1 = Math.min(spans.length, s0 + SPAN_BATCH);
    let helperReplies = null;
    if (helped && spans.length > 1) {
      const tasks = [];
      for (let s = s0; s < s1; s++) {
        const sp = spans[s];
        tasks.push({
          kind: 'effort-ten',
          width: sp[0].w,
          height: sp[0].h,
          colorSpace: 'srgb',
          rect: {stage: 'forest-span', s, groups: sp.map(g => g.g)},
          part: 0,
          shape: {colour: 3, alpha: false, channels: 3},
          payload: {
            stage: 'forest-span',
            chain: sp[0].chain,
            ...(largeBand && {largeBand: true}),
            groupSlices: sp.map((g, i) => ({pixels: slicePixels(data, width, g.x, g.y, g.w, g.h), w: g.w, h: g.h, id: i, wp: g.wp})),
          },
        });
      }
      helperReplies = yield* runOffload(tasks);
    }
    for (let s = s0; s < s1; s++) {
      const sp = spans[s];
      let learned = helperReplies?.[s - s0];
      if (!learned?.trees) {
        const slices = sp.map((g, i) => ({pixels: slicePixels(data, width, g.x, g.y, g.w, g.h), w: g.w, h: g.h, id: i, wp: g.wp}));
        learned = yield* learnForestSpanSteps(slices, sp[0].chain, learnOpts);
      }
      if (!learned?.trees) return null;
      const nodes = [], lids = [], units = [], trees = [];
      for (let c = 0; c < 3; c++) {
        const tree = learned.trees[c], chUnits = learned.channelUnits[c];
        let localIdx = 0;
        const collect = n => {
          if (n.left) { collect(n.left); collect(n.right); }
          else {
            const lid = nodes.length, u = chUnits[localIdx++];
            n.unit = u;
            nodes.push(n);
            if (u) { lids.push(lid); units.push(u); }
          }
        };
        collect(tree);
        trees.push(tree);
      }
      spanData[s] = {sp, nodes, lids, units, trees};
      if (helperReplies) helperReplies[s - s0] = null;
      if (yield progressBase + progressSpan * ((s + 1) / spans.length)) return null;
    }
  }
  return spanData;
}

function* emitForestFrameSteps(data, canvasW, canvasH, colorSpace, groups, layout, spanData, preCluster, helped, progressBase, progressSpan, placement = null) {
  const numGroups = groups.length, dc = layout.dcGroupsX * layout.dcGroupsY, single = layout.single;
  const crop = placement?.crop ?? null, canvas = placement?.canvas ?? {width: canvasW, height: canvasH};
  const last = placement?.last ?? true, reference = placement?.reference ?? 0;
  const writeHeader = placement?.writeHeader ?? true, wrapProfile = placement?.wrapProfile ?? true;
  const packForest = secs => {
    const out = new BitWriter(256);
    if (writeHeader) writeImageHeader(out, canvas.width, canvas.height, 3, false, {colorSpace: typeof colorSpace === 'object' ? 'srgb' : colorSpace});
    writeModularFrameHeader(out, {alpha: false, shift: 3, ...(crop ? {crop, canvas} : {}), last, reference});
    return assembleCodestream(out, secs);
  };
  const finishForest = file => (admitOutputSize(file.length), wrapProfile && typeof colorSpace === 'object' ? withProfileHeader(file, canvas.width, canvas.height, colorSpace) : file);
  if (!spanData.length) return finishForest(packForest(single ? [groups[0].own] : [fallbackGlobalSection(), ...Array.from({length: dc + 1}, () => new Uint8Array(0)), ...groups.map(g => g.own)]));

  const localIdxOf = new Map(), localIdOf = new Map();
  for (let g = 0; g < numGroups; g++) {
    localIdxOf.set(groups[g].g, g);
    localIdOf.set(groups[g].g, single ? 0 : streamId(dc, g));
  }
  const allUnits = [];
  for (const sd of spanData) for (const u of sd.units) allUnits.push(u);

  const globalClInit = preCluster ?? bucketedLeafClusters(allUnits, 255, 320, 6, 8);
  if (!globalClInit) return null;
  const localPayloads = new Map(), globalIdxs = [];
  let unitOffset = 0;
  for (let s = 0; s < spanData.length; s++) {
    const sd = spanData[s], uLen = sd.units.length;
    let isolated = false;
    if (!single && spanData.length > 1 && sd.sp.length === 1 && sd.sp[0].w * sd.sp[0].h >= 300000 && uLen > 0) {
      let globalBits = 0;
      for (let i = 0; i < uLen; i++) {
        const u = sd.units[i], cl = globalClInit.of[unitOffset + i];
        globalBits += scoreUnitUnderTable(u.values, u.counts, globalClInit.vts[cl], Infinity);
      }
      const localCl = bucketedLeafClusters(sd.units, 255, 320, 6, 8);
      const localOverhead = Math.max(400, 2400 - (uLen / allUnits.length) * globalClInit.configs.length * 40);
      const localBits = localCl ? localCl.models.reduce((acc, m) => acc + m.bits, 0) + localOverhead : Infinity;
      if (localCl && localBits < globalBits) {
        isolated = true;
        const grp = sd.sp[0], gLoc = localIdxOf.get(grp.g), fullOf = new Int32Array(sd.nodes.length);
        sd.lids.forEach((lid, uIdx) => { fullOf[lid] = localCl.of[uIdx]; });
        for (let lid = 0; lid < sd.nodes.length; lid++) sd.nodes[lid].local = fullOf[lid];
        const pruned = sd.trees.map(t => streamTreeOf(pruneTreeByAns(t, localCl.vts, 19.5), 0));
        const ordered = bfsLeaves(intervals(0, [0, 1], c => pruned[c]));
        const remap = new Int32Array(localCl.configs.length).fill(-1), order = [];
        const contextMap = Uint8Array.from(ordered, lf => {
          const cl = lf.local ?? 0;
          if (remap[cl] < 0) { remap[cl] = order.length; order.push(cl); }
          return remap[cl];
        });
        for (const lf of ordered) lf.local = Math.max(0, remap[lf.local ?? 0]);
        const configs = refitPrunedConfigs(ordered, order.map(cl => localCl.configs[cl]));
        for (const lf of ordered) lf.unit = null;
        localPayloads.set(gLoc, {trees: pruned, configs, contextMap});
      }
    }
    if (!isolated) globalIdxs.push(s);
    unitOffset += uLen;
  }

  let globalBytes, shaped = null, globalConfigs = null;
  const spanTrees = [[], [], []], spanOfGroup = new Int32Array(numGroups).fill(-1);
  if (!globalIdxs.length) {
    globalBytes = fallbackGlobalSection();
  } else {
    const gNodes = [], gLids = [], gUnits = [], spanCuts = [];
    for (let gi = 0; gi < globalIdxs.length; gi++) {
      const sd = spanData[globalIdxs[gi]], spIds = sd.sp.map(g => localIdOf.get(g.g));
      for (let c = 0; c < 3; c++) spanTrees[c].push(sd.sp.length > 1 ? remapStreamTree(sd.trees[c], spIds) : sd.trees[c]);
      for (const nd of sd.nodes) {
        const lid = gNodes.length;
        gNodes.push(nd);
        if (nd.unit) { gLids.push(lid); gUnits.push(nd.unit); }
      }
      for (const g of sd.sp) spanOfGroup[localIdxOf.get(g.g)] = gi;
      if (gi + 1 < globalIdxs.length) spanCuts.push(spIds[spIds.length - 1]);
    }
    const clusters = localPayloads.size ? bucketedLeafClusters(gUnits, 255, 320, 6, 8) : globalClInit;
    if (!clusters) return null;
    const fullOf = new Int32Array(gNodes.length);
    gLids.forEach((lid, uIdx) => { fullOf[lid] = clusters.of[uIdx]; });
    for (let lid = 0; lid < gNodes.length; lid++) gNodes[lid].local = fullOf[lid];
    for (let c = 0; c < 3; c++) {
      for (let gi = 0; gi < globalIdxs.length; gi++) spanTrees[c][gi] = pruneTreeByAns(spanTrees[c][gi], clusters.vts, 19.5);
    }

    const channelRoots = [0, 1, 2].map(c => globalIdxs.length === 1 ? spanTrees[c][0] : intervals(1, spanCuts, i => spanTrees[c][i]));
    const root = intervals(0, [0, 1], c => channelRoots[c]);
    const global = new BitWriter(65536);
    global.write(1, 1); global.write(1, 1);
    const orderedLeaves = writeTreeAns(global, root);

    const remap = new Int32Array(clusters.configs.length).fill(-1), order = [];
    const contextMap = Uint8Array.from(orderedLeaves, lf => {
      const g = lf.local ?? 0;
      if (remap[g] < 0) { remap[g] = order.length; order.push(g); }
      return remap[g];
    });
    for (const lf of orderedLeaves) lf.local = Math.max(0, remap[lf.local ?? 0]);
    const configs = refitPrunedConfigs(orderedLeaves, order.map(g => clusters.configs[g]));
    const H = configs.length;

    if (single) {
      const grp = groups[0];
      const pixels = slicePixels(data, canvasW, grp.x, grp.y, grp.w, grp.h);
      const enc = encodeForestGroupSection(pixels, grp.w, grp.h, {
        id: 0, chain: grp.chain, wp: grp.wp, trees: [spanTrees[0][0], spanTrees[1][0], spanTrees[2][0]],
        configs, single: true, contextMap,
      });
      if (!enc) return grp.own ? finishForest(packForest([grp.own])) : null;
      const transforms = grp.chain.map(rctType => ({type: 'rct', beginC: 0, rctType}));
      global.append(enc.ansHeader);
      writeModularHeader(global, {useGlobalTree: true, transforms, weighted: grp.wp});
      global.append(enc.dataW);
      let file = packForest([global.finish()]);
      if (grp.own) { const ownFile = packForest([grp.own]); if (ownFile.length <= file.length) file = ownFile; }
      admitOutputSize(file.length);
      if (yield progressBase + progressSpan) return file;
      return finishForest(file);
    }

    const freqs = Array.from({length: H}, () => new Uint32Array(256));
    for (const lf of orderedLeaves) {
      if (!lf.unit) continue;
      const h = lf.local, cfg = configs[h], {values, counts} = lf.unit, f = freqs[h];
      for (let k = 0; k < values.length; k++) {
        hybridToken(cfg, values[k], SP);
        f[SP[0]] += counts[k];
      }
      lf.unit = null;
    }
    const ansHeader = new BitWriter(1024);
    shaped = shapeGlobalForestAns(ansHeader, contextMap, configs, freqs);
    if (!shaped) return null;
    globalConfigs = configs;
    global.append(ansHeader);
    writeModularHeader(global);
    global.write(16, 0); global.write(16, 0x13);
    globalBytes = global.finish();
  }
  let totalBytes = globalBytes.length;
  admitOutputSize(totalBytes);

  const sectionBytes = new Array(numGroups);
  for (let g0 = 0; g0 < numGroups; g0 += SECTION_BATCH) {
    const g1 = Math.min(numGroups, g0 + SECTION_BATCH);
    let helperSecs = null;
    if (helped) {
      const tasks = [];
      for (let g = g0; g < g1; g++) {
        const grp = groups[g], lp = localPayloads.get(g), sIdx = spanOfGroup[g], gId = localIdOf.get(grp.g);
        if (!lp && sIdx < 0) { tasks.push(null); continue; }
        tasks.push({
          kind: 'effort-ten',
          pixels: slicePixels(data, canvasW, grp.x, grp.y, grp.w, grp.h),
          width: grp.w,
          height: grp.h,
          colorSpace: 'srgb',
          rect: {stage: 'forest-section', g},
          part: 0,
          shape: {colour: 3, alpha: false, channels: 3},
          payload: lp ? {
            stage: 'forest-section',
            id: gId,
            chain: grp.chain,
            wp: grp.wp,
            trees: lp.trees,
            configs: lp.configs,
            contextMap: lp.contextMap,
            local: true,
          } : {
            stage: 'forest-section',
            id: gId,
            chain: grp.chain,
            wp: grp.wp,
            trees: [0, 1, 2].map(c => streamTreeOf(spanTrees[c][sIdx], gId)),
            configs: globalConfigs,
            shapeCounts: shaped.shapeCounts,
            logAlphabet: shaped.logAlphabet,
            single: false,
          },
        });
      }
      helperSecs = yield* runOffload(tasks);
    }
    for (let g = g0; g < g1; g++) {
      const grp = groups[g], lp = localPayloads.get(g), sIdx = spanOfGroup[g], gId = localIdOf.get(grp.g);
      if (!lp && sIdx < 0) {
        sectionBytes[g] = grp.own;
      } else {
        let sec = helperSecs?.[g - g0]?.bytes;
        if (!(sec instanceof Uint8Array)) {
          const pixels = slicePixels(data, canvasW, grp.x, grp.y, grp.w, grp.h);
          sec = encodeForestGroupSection(pixels, grp.w, grp.h, lp ? {
            id: gId, chain: grp.chain, wp: grp.wp, trees: lp.trees, configs: lp.configs, contextMap: lp.contextMap, local: true,
          } : {
            id: gId, chain: grp.chain, wp: grp.wp, trees: [0, 1, 2].map(c => streamTreeOf(spanTrees[c][sIdx], gId)),
            configs: globalConfigs, shapes: shaped.shapes, single: false,
          })?.bytes;
        }
        if (!(sec instanceof Uint8Array)) {
          if (grp.own) sec = grp.own;
          else return null;
        } else if (grp.own && grp.own.length <= sec.length) {
          sec = grp.own;
        }
        sectionBytes[g] = sec;
      }
      totalBytes += sectionBytes[g].length;
      admitOutputSize(totalBytes);
      if (helperSecs) helperSecs[g - g0] = null;
    }
    if (yield progressBase + progressSpan * (g1 / numGroups)) return null;
  }

  return finishForest(packForest([globalBytes, ...Array.from({length: dc + 1}, () => new Uint8Array(0)), ...sectionBytes]));
}

function* encodeForestCandidateSteps(data, width, height, colorSpace, groups, layout, helped, progressBase, progressSpan, largeBand = false) {
  const spans = buildForestSpans(data, width, groups, false);
  const spanData = spans.length ? yield* learnForestSpansSteps(data, width, spans, helped, progressBase, progressSpan * 0.65, largeBand) : [];
  if (!spanData) return null;
  return yield* emitForestFrameSteps(data, width, height, colorSpace, groups, layout, spanData, null, helped, progressBase + progressSpan * 0.65, progressSpan * 0.35);
}

function mergeForestTilesRd(nodes, canvasW, canvasH, dim) {
  const makeNode = (gx0, gx1, gy0, gy1, spans) => {
    const sorted = spans.slice().sort((a, b) => a.sp[0].g - b.sp[0].g);
    const units = [];
    for (const sd of sorted) for (const u of sd.units) units.push(u);
    const cl = units.length ? bucketedLeafClusters(units, 255, 320, 6, 8) : null;
    const x = gx0 * dim, y = gy0 * dim;
    return {
      gx0, gx1, gy0, gy1, x, y,
      width: Math.min(canvasW, gx1 * dim) - x,
      height: Math.min(canvasH, gy1 * dim) - y,
      spans: sorted, units, cl, cost: tileClusterCost(cl, units.length),
    };
  };
  let cur = nodes.slice();
  const cache = new Map();
  const tryMerge = (a, b) => {
    const gx0 = a.gx0, gx1 = b.gx1, gy0 = a.gy0, gy1 = b.gy1;
    const key = `${gx0},${gx1},${gy0},${gy1}`;
    let m = cache.get(key);
    if (!m) { m = makeNode(gx0, gx1, gy0, gy1, [...a.spans, ...b.spans]); cache.set(key, m); }
    return m;
  };
  for (;;) {
    let bestGain = -1, bestI = -1, bestJ = -1, bestMerged = null;
    for (let i = 0; i < cur.length; i++) {
      for (let j = i + 1; j < cur.length; j++) {
        let a = cur[i], b = cur[j];
        const horiz = a.gy0 === b.gy0 && a.gy1 === b.gy1 && (a.gx1 === b.gx0 || b.gx1 === a.gx0);
        const vert = a.gx0 === b.gx0 && a.gx1 === b.gx1 && (a.gy1 === b.gy0 || b.gy1 === a.gy0);
        if (!horiz && !vert) continue;
        if ((horiz && b.gx1 === a.gx0) || (vert && b.gy1 === a.gy0)) [a, b] = [b, a];
        const m = tryMerge(a, b);
        const gain = a.cost + b.cost - m.cost;
        if (gain >= 0 && gain > bestGain) { bestGain = gain; bestI = i; bestJ = j; bestMerged = m; }
      }
    }
    if (!bestMerged) break;
    cur.splice(bestJ, 1);
    cur[bestI] = bestMerged;
  }
  if (cur.length > 1) {
    const allSpans = cur.flatMap(n => n.spans);
    let gx0 = Infinity, gx1 = 0, gy0 = Infinity, gy1 = 0, sumCost = 0;
    for (const n of cur) {
      if (n.gx0 < gx0) gx0 = n.gx0; if (n.gx1 > gx1) gx1 = n.gx1;
      if (n.gy0 < gy0) gy0 = n.gy0; if (n.gy1 > gy1) gy1 = n.gy1;
      sumCost += n.cost;
    }
    const full = makeNode(gx0, gx1, gy0, gy1, allSpans);
    if (full.cost <= sumCost) return [full];
  }
  return cur.sort((a, b) => a.gy0 - b.gy0 || a.gx0 - b.gx0);
}

function* probeForestTileGroups(data, width, height, layout, made, helped, progressBase, progressSpan, largeBand = false) {
  const dim = FOREST_DIM, numGroups = layout.groupsX * layout.groupsY, dc = layout.dcGroupsX * layout.dcGroupsY, single = layout.single;
  const groups = new Array(numGroups);
  for (let g0 = 0; g0 < numGroups; g0 += PROBE_BATCH) {
    const g1 = Math.min(numGroups, g0 + PROBE_BATCH);
    let probedBatch = null;
    if (helped && numGroups > 1) {
      const tasks = [];
      for (let g = g0; g < g1; g++) {
        const [gx, gy, gw, gh] = groupRect(layout, width, height, g, dim);
        tasks.push({
          kind: 'effort-ten',
          pixels: slicePixels(data, width, gx, gy, gw, gh),
          width: gw,
          height: gh,
          colorSpace: 'srgb',
          rect: {stage: 'forest-probe', g},
          part: 0,
          shape: made.shape,
          payload: {stage: 'forest-probe', cands: made.cands, ranked: Array.from(made.ranked), estimate: made.estimate, framePixels: width * height, ...(largeBand && {largeBand: true})},
        });
      }
      probedBatch = yield* runOffload(tasks);
    }
    for (let g = g0; g < g1; g++) {
      const [gx, gy, gw, gh] = groupRect(layout, width, height, g, dim);
      let probed = probedBatch?.[g - g0];
      if (!probed?.chain) {
        probed = probeForestGroup(slicePixels(data, width, gx, gy, gw, gh), gw, gh, made.cands, made.shape, made.fallbackLevel, largeBand);
      }
      groups[g] = {
        g, gx: g % layout.groupsX, gy: (g / layout.groupsX) | 0, x: gx, y: gy, w: gw, h: gh,
        id: single ? 0 : streamId(dc, g),
        ...probed,
      };
      if (probedBatch) probedBatch[g - g0] = null;
      if (!helped && (yield progressBase + progressSpan * ((g + 1) / numGroups))) return null;
    }
    if (helped && (yield progressBase + progressSpan * (g1 / numGroups))) return null;
  }
  return groups;
}

function* forestFileSteps(data, width, height, colorSpace, made, helped, largeBand = false) {
  const dim = FOREST_DIM, layout = groupLayout(width, height, dim), single = layout.single;
  const tiles = forestTiles(width, height, dim);
  const groups = yield* probeForestTileGroups(data, width, height, layout, made, helped, 0, 0.15, largeBand);
  if (!groups) return null;

  let useTiles = tiles.length > 1;
  if (useTiles) {
    const globalSpanCount = buildForestSpans(data, width, groups, false, true).length;
    let tiledSpanCount = 0;
    for (const tile of tiles) {
      const tGroups = [];
      for (let gy = tile.gy0; gy < tile.gy1; gy++) {
        for (let gx = tile.gx0; gx < tile.gx1; gx++) tGroups.push(groups[gy * layout.groupsX + gx]);
      }
      tiledSpanCount += buildForestSpans(data, width, tGroups, tile.gx1 - tile.gx0 < layout.groupsX, true).length;
    }
    if (tiledSpanCount > globalSpanCount) useTiles = false;
  }

  if (useTiles) {
    snapConsensusChains(data, width, groups, layout);
    const allSpans = [], tileSpanCounts = [];
    for (const tile of tiles) {
      const tGroups = [];
      for (let gy = tile.gy0; gy < tile.gy1; gy++) {
        for (let gx = tile.gx0; gx < tile.gx1; gx++) tGroups.push(groups[gy * layout.groupsX + gx]);
      }
      const sp = buildForestSpans(data, width, tGroups, tile.gx1 - tile.gx0 < layout.groupsX);
      tileSpanCounts.push(sp.length);
      for (const s of sp) allSpans.push(s);
    }
    const allSpanData = allSpans.length ? yield* learnForestSpansSteps(data, width, allSpans, helped, 0.15, 0.50, largeBand) : [];
    if (!allSpanData) return null;
    const atomicNodes = [];
    let sOff = 0;
    for (let t = 0; t < tiles.length; t++) {
      const tile = tiles[t], spans = allSpanData.slice(sOff, sOff + tileSpanCounts[t]);
      sOff += tileSpanCounts[t];
      const units = [];
      for (const sd of spans) for (const u of sd.units) units.push(u);
      const cl = units.length ? bucketedLeafClusters(units, 255, 320, 6, 8) : null;
      atomicNodes.push({...tile, spans, units, cl, cost: tileClusterCost(cl, units.length)});
    }
    const chosen = mergeForestTilesRd(atomicNodes, width, height, dim);
    if (yield 0.68) return null;
    if (chosen.length === 1) {
      return yield* emitForestFrameSteps(data, width, height, colorSpace, groups, layout, chosen[0].spans, chosen[0].cl, helped, 0.68, 0.32);
    }
    const frames = [], plainSpace = typeof colorSpace === 'object' ? 'srgb' : colorSpace;
    let totalBytes = 0;
    for (let t = 0; t < chosen.length; t++) {
      const tile = chosen[t], tileGroups = [];
      for (let gy = tile.gy0; gy < tile.gy1; gy++) {
        for (let gx = tile.gx0; gx < tile.gx1; gx++) tileGroups.push(groups[gy * layout.groupsX + gx]);
      }
      const tileLayout = groupLayout(tile.width, tile.height, dim);
      const last = t === chosen.length - 1;
      const p0 = 0.68 + 0.32 * (t / chosen.length), pSpan = 0.32 / chosen.length;
      const frame = yield* emitForestFrameSteps(data, width, height, plainSpace, tileGroups, tileLayout, tile.spans, tile.cl, helped, p0, pSpan, {
        crop: {x: tile.x, y: tile.y, width: tile.width, height: tile.height},
        canvas: {width, height}, last, reference: last ? 0 : 1, writeHeader: t === 0, wrapProfile: false,
      });
      if (!frame) return null;
      frames.push(frame);
      totalBytes += frame.length;
      admitOutputSize(totalBytes);
    }
    const file = new Uint8Array(totalBytes);
    frames.reduce((at, f) => { file.set(f, at); return at + f.length; }, 0);
    admitOutputSize(file.length);
    return typeof colorSpace === 'object' ? withProfileHeader(file, width, height, colorSpace) : file;
  }

  const tryRunnerUp = single && width * height <= 524288 && !groups[0].flatOwn;
  const altEntry = tryRunnerUp
    ? groups[0].rctRanking.slice(1).find(r => r.chain[0] % 7 !== groups[0].chain[0] % 7 && r.bits <= groups[0].rctRanking[0].bits * 1.0005)
    : null;

  const firstFile = yield* encodeForestCandidateSteps(data, width, height, colorSpace, groups, layout, helped, 0.15, altEntry ? 0.45 : 0.85, largeBand);
  if (!altEntry) return firstFile;

  const g0 = groups[0];
  const words = pixelKeys(slicePixels(data, width, g0.x, g0.y, g0.w, g0.h));
  const altWp = optimizeGroupWp(captureColourChain(words, g0.w, 0, 0, g0.w, g0.h, altEntry.chain), g0.w, g0.h);
  const altGroup = {...g0, chain: altEntry.chain, chainKey: altEntry.key, wp: altWp};
  const secondFile = yield* encodeForestCandidateSteps(data, width, height, colorSpace, [altGroup], layout, helped, 0.60, 0.40);
  if (!firstFile) return secondFile;
  if (!secondFile) return firstFile;
  return secondFile.length < firstFile.length ? secondFile : firstFile;
}

export function* effortTenFile(data, width, height, colorSpace, helped = false, largeBand = false) {
  const made = yield* tenLevel(data, width, height, colorSpace);
  if (made.widePalette) return null;
  if (made.forest) return yield* forestFileSteps(data, width, height, colorSpace, made, Boolean(helped), Boolean(largeBand));
  return yield* losslessCapture(data, width, height, colorSpace, helped ? Object.freeze({...made.level, groupTasks: true}) : made.level);
}

export function* effortTenGroup(data, width, height, colorSpace, rect, part, shape, payload) {
  if (payload?.stage === 'forest-probe') {
    const fallbackLevel = losslessLevel(3, payload.ranked, payload.estimate, payload.framePixels);
    return probeForestGroup(data, width, height, payload.cands, shape ?? {colour: 3, alpha: false, channels: 3}, fallbackLevel, Boolean(payload.largeBand));
  }
  if (payload?.stage === 'forest-span') {
    return yield* learnForestSpanSteps(payload.groupSlices, payload.chain, payload.largeBand
      ? {leaves: 4096, bins: 128, regionSamples: 524288, charge: 8, leafBits: 12, device: TOOLS.deviceTrees}
      : {leaves: 6144, charge: 8, leafBits: 12, device: TOOLS.deviceTrees});
  }
  if (payload?.stage === 'forest-section') {
    return encodeForestGroupSection(data, width, height, payload);
  }
  if (rect?.choices) {
    const fallbackLevel = losslessLevel(3, [rect.choices[0].rct % 42, 6], undefined, width * height);
    return yield* regionSectionsSteps(data, width, height, rect.choices, regionOptionsFor(shape, fallbackLevel));
  }
  if (shape?.deep16 || data instanceof Uint16Array) return yield* effortTenGroup16(data, width, rect, part, shape);
  if (shape && rect?.choices) shapeFloors.set(data, shape);
  const made = yield* tenLevel(data, width, height, colorSpace), {level, parts} = made;
  if (made.widePalette || made.forest || part >= partsOf(made)) return null;
  const own = part < parts.length ? Object.freeze({...level, learnSets: parts[part], groupWp: undefined})
    : Object.freeze({...level, learnSets: parts[0], groupWpOnly: true});
  return yield* captureGroupSteps(data, width, rect, own, shape, CAPTURE_TOOLS_COMPLETE);
}

function* groupTasks(data, width, height, colorSpace, ask, count) {
  const tasks = ask.rects.flatMap(rect => Array.from({length: count}, (_, part) => ({kind: 'effort-ten', data, width, height, colorSpace, rect, part, shape: ask.shape})));
  const results = yield* runSharedTasks(tasks, t => effortTenGroup(t.data, t.width, t.height, t.colorSpace, t.rect, t.part, t.shape), width * height <= 65536);
  const sections = [], choices = [];
  for (let r = 0; r < ask.rects.length; r++) {
    let best = null;
    for (let part = 0; part < count; part++) {
      const written = results[r * count + part];
      if (!(written?.bytes instanceof Uint8Array)) return null;
      if (!best || written.bytes.length < best.bytes.length) best = written;
    }
    sections.push(best.bytes); choices.push(best.choice);
  }
  return Object.assign(sections, {choices});
}

export function* effortTenTree(data, width, height, colorSpace, groups, channel) {
  const {level} = yield* tenLevel(data, width, height, colorSpace);
  if (!level?.strips) return null;
  return yield* stripTreeSteps(data, width, groups, channel, {...level.strips.learn, treeContexts: level.treeContexts});
}

function* treeTasks(data, width, height, colorSpace, {asks}) {
  const tasks = asks.map(({groups, channel}) => ({kind: 'effort-ten-tree', data, width, height, colorSpace, groups, channel}));
  const trees = yield* runSharedTasks(tasks, t => effortTenTree(t.data, t.width, t.height, t.colorSpace, t.groups, t.channel));
  return trees.every(Boolean) ? trees : null;
}

function tenRects(width, height) {
  if (width <= 1024 && height <= 1024) return [{x: 0, y: 0, width, height, single: true}];
  const rects = [];
  for (let y = 0; y < height; y += 1024) for (let x = 0; x < width; x += 1024) rects.push({x, y, width: Math.min(1024, width - x), height: Math.min(1024, height - y)});
  return rects;
}

const fitted = /* @__PURE__ */ new WeakMap();
const weightedFor = (data, width, height) => {
  const kept = fitted.get(data);
  if (kept && kept.width === width && kept.height === height) return kept.wps;
  const wps = chosenWeighted(data, width, height);
  fitted.set(data, {width, height, wps});
  return wps;
};

export function effortTenAhead(data, width, height, options) {
  if (!offloading() || !(data instanceof Uint8Array || data instanceof Uint8ClampedArray) || width < 16 || height < 16) return null;
  if (width * height > 65536) return null;
  const samples = admitSampleFormat(data, options), colorSpace = samples.native8 && !samples.iccSpace ? admitOptions(options).colorSpace : null;
  if (typeof colorSpace !== 'string') return null;
  const count = 2 + weightedFor(data, width, height).length, shape = captureStillShape(data, width, height, shapeFloors.get(data));
  return tenRects(width, height).flatMap(rect => Array.from({length: count}, (_, part) => ({kind: 'effort-ten', data, width, height, colorSpace, rect, part, shape})));
}

export function* effortTenSteps(data, width, height, options) {
  if (data instanceof Uint16Array) {
    const samples = admitSampleFormat(data, options);
    if (samples.exponentBits || samples.bitDepth <= 8 || samples.bitDepth > 16 || samples.icc) return null;
    return yield* encodeEffortTen16Steps(data, width, height, {...options, samples}, undefined, offloading());
  }
  if (!(data instanceof Uint8Array || data instanceof Uint8ClampedArray)) return null;
  const samples = admitSampleFormat(data, options);
  if (!samples.native8 && !samples.iccSpace && !exactSignal(samples)) return null;
  const colorSpace = samples.iccSpace ?? (samples.native8 ? admitOptions(options).colorSpace : signalSpace(samples));
  const forestEligible = width * height > REGIONAL_MIN_PIXELS && (width > REGION_DIM || height > REGION_DIM);
  const helped = offloading() && (forestEligible ? (typeof colorSpace === 'string' || Boolean(samples.iccSpace)) : !samples.iccSpace && typeof colorSpace === 'string');
  const run = function* () {
    const steps = effortTenFile(data, width, height, colorSpace, helped, Boolean(options?.largeBand));
    let step, reply;
    try {
      while (!(step = steps.next(reply)).done) {
        const ask = step.value?.groups;
        reply = ask ? yield* groupTasks(data, width, height, colorSpace, ask, partsOf(yield* tenLevel(data, width, height, colorSpace)))
          : step.value?.stripTrees ? yield* treeTasks(data, width, height, colorSpace, step.value.stripTrees) : yield step.value;
      }
    } finally { if (!step?.done) steps.return?.(); }
    return step.value;
  };
  try { return yield* (samples.iccSpace ? iccShape(data, samples.iccSpace, run()) : run()); }
  catch (error) { if (error.code !== 'JXL_SIZE') throw error; return null; }
}
