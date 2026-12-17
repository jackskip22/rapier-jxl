// SPDX-License-Identifier: MIT
import {hydratePackedPicture as _hydratePacked, dropHydrateSlots} from './photo-packed-picture.mjs';
import {lfSection} from './packed-payload.mjs';
import {optimalOrderPart as _optimalOrderPart} from './varblock-write.mjs';
import {fault} from './fault.mjs';
import {dropTransientPools} from './call-scope.mjs';
import {shrinkSharedKernels} from './kernel-runtime.mjs';
import {complete} from './bits.mjs';
import {varDCTSteps, seedLfSections} from './vardct.mjs';
import {coefficientOrders} from './coefficient-effort.mjs';
import {ansCodingsKept, buildAnsCoding, writeModularAnsHistograms} from './ans.mjs';
import {lfCodeOf, lfCoder, lfCoderFor, monotonicLfCoderFor, fixedLfCoder, quickOrFixedLfCoder, jpegBroadOrFastLfCoder, richLfCoder} from './lf-coding.mjs';
import {photoXYBBand, placeBand} from './photo-bands.mjs';
import {photoXYBSteps} from './photo-xyb.mjs';
import {TokenCounts, tokenCountsData, tokenCountsFrom, warmClustersOn} from './entropy.mjs';
import {V6, GABORISH, uploadProfileTune, uploadBandPicture, SMALL_V6, SMALL_V6_FINE, smallPictures} from './photo-v6-settings.mjs';
import {ensureKernels, disableEntropyKernels, lendEntropy} from './kernels.mjs';
import {holdEntropy, releaseEntropy} from './kernel-hooks.mjs';
import {scoreBandOutputs, scoreBandWorkspace, shapeBandChoices, maskBandEnergy, prepBandSource, packBandRow, rebuildStripOutputs, dropBandWorkspace} from './photo-band-score.mjs';
import {zoneCellsOf} from './photo-zone-cells.mjs';
import {s2Stream} from './photo-s2-stream.mjs';
import {prepareMeter, unifiedMeterBands} from './unified-meter.mjs';
import {runUnifiedMeterStrip} from './unified-meter-strips.mjs';
import {stripReplyTransfers, TOP_LEVEL, PUSH_ROWS} from './unified-meter-strip-transport.mjs';
import {releaseReferenceArena, releaseMetricPool} from './ssimulacra2-arithmetic.mjs';
import {captureGroupBytes, captureSingleCandidateBytes} from './capture-codec.mjs';
import './search-models.mjs';
import {CAPTURE_TOOLS_COMPLETE} from './capture-ans.mjs';
import {effortTenGroup, effortTenTree} from './effort-ten.mjs';
import {acceleration} from './v7/acceleration.mjs';
import {hostGPU} from './gpu-gate.mjs';
import {EXACT_GPU_EFFORT} from './v7/webgpu.mjs';
const METER_SPLIT = !((typeof __RAPIER_JXL_CAPTURE_PHOTO__ !== 'undefined' && __RAPIER_JXL_CAPTURE_PHOTO__ === true) ||
  (typeof __RAPIER_JXL_UPLOAD__ !== 'undefined' && __RAPIER_JXL_UPLOAD__ === true));
const scoreBand = !METER_SPLIT ? null : scoreBandOutputs;
const zoneCells = !METER_SPLIT ? null : zoneCellsOf;
const shapeBand = !METER_SPLIT ? null : shapeBandChoices;
const maskBand = !METER_SPLIT ? null : maskBandEnergy;
const prepBand = !METER_SPLIT ? null : prepBandSource;
const packBand = !METER_SPLIT ? null : packBandRow;
const dropRebuild = !METER_SPLIT ? null : dropBandWorkspace;

const LF_CODERS = [...Array.from({length: 10}, (_, e) => e ? lfCoderFor(e) : null), fixedLfCoder, quickOrFixedLfCoder, lfCoder('jpegBroad'), monotonicLfCoderFor(8), jpegBroadOrFastLfCoder, richLfCoder, monotonicLfCoderFor(9), (typeof __RAPIER_JXL_EFFORT_TEN__ === 'undefined' || __RAPIER_JXL_EFFORT_TEN__ === true) ? monotonicLfCoderFor(10) : null];
const PLAN_KEYS = new Set(['fast', 'clusters', 'orders', 'coding', 'modularAns', 'lfCoder', 'cflGroups', 'richContexts', 'warmClusters']);
export function describePlan(plan) {
  for (const key of Object.keys(plan)) if (plan[key] !== undefined && !PLAN_KEYS.has(key)) return null;
  const ans = plan.coding === buildAnsCoding;
  if (!ans && plan.coding !== undefined || (plan.modularAns !== undefined && plan.modularAns !== writeModularAnsHistograms)) return null;
  const lf = plan.lfCoder === undefined ? 0 : LF_CODERS.indexOf(plan.lfCoder);
  if (lf < 0) return null;
  return {fast: !!plan.fast, clusters: plan.clusters ?? null, orders: plan.orders ?? null, ans, modularAns: !!plan.modularAns, lf, ...(plan.richContexts && {richContexts: true}), ...(plan.cflGroups > 64 && {cflGroups: plan.cflGroups}), ...(!warmClustersOn() && {warmClusters: false})};
}
function rebuildPlan(d) {
  if (d && (typeof __RAPIER_JXL_TEACH__ === 'undefined' || __RAPIER_JXL_TEACH__ === true)) globalThis.__RAPIER_JXL_WARM_CLUSTERS = d.warmClusters === false ? false : undefined;
  const plan = {};
  if (d.fast) plan.fast = true;
  if (d.clusters) plan.clusters = d.clusters;
  if (d.orders) plan.orders = d.orders;
  if (d.ans) plan.coding = buildAnsCoding;
  if (d.modularAns) plan.modularAns = writeModularAnsHistograms;
  if (d.lf) plan.lfCoder = LF_CODERS[d.lf];
  if (d.richContexts) plan.richContexts = true;
  if (d.cflGroups > 64) plan.cflGroups = d.cflGroups;
  return plan;
}

function cacheOf(image, plan, counts) {
  return counts ? {jpeg: image, blockCounts: counts.blockCounts, countedByOrder: new Map([[plan.orders ?? null, [Object.setPrototypeOf(counts.counts, TokenCounts.prototype)]]]),
    dcSections: null, ansDcSections: null, lfSections: null, modularAns: null, lfCoder: null, modular16bit: true} : {};
}

const inputs = new Map();
let scoreWorkspace = null, mStream = null, mCache = null;
const dropMeter = () => { mStream?.release(); mStream = null; };
const setCache = next => { if (!(typeof __RAPIER_JXL_RAPIER__ !== 'undefined' && __RAPIER_JXL_RAPIER__ === true) && mCache?.arena) releaseReferenceArena(mCache.arena); mCache = next; };
export function serveParallel(message, relay) {
  disableEntropyKernels();
  if (message.kernels !== undefined) { ensureKernels(); return null; }
  if (message.input !== undefined) { inputs.set(message.input, message.value); return null; }
  if (message.drop !== undefined) {
    inputs.delete(message.drop);
    if (message.drop === null) dropHydrateSlots();
    if (METER_SPLIT && message.drop === null) {
      scoreWorkspace = null; dropRebuild?.();
      dropMeter(); setCache(null);
      if (!(typeof __RAPIER_JXL_RAPIER__ !== 'undefined' && __RAPIER_JXL_RAPIER__ === true)) releaseMetricPool();
      dropTransientPools();
      shrinkSharedKernels();
    }
    return message.drop === null ? [{dropped: true}, []] : null;
  }
  const {id, task, ticket} = message;
  try {
    if ((typeof __RAPIER_JXL_UNIFIED_METER__ === 'undefined' || __RAPIER_JXL_UNIFIED_METER__ === true) && METER_SPLIT && task.kind === 'unified-meter-strip') {
      return prepareMeter().then(() => {
        const result = runUnifiedMeterStrip(task);
        return [{id, result}, stripReplyTransfers(result)];
      }).catch(error => [{id, error: {name: error?.name, code: error?.code, message: error?.message}}, []]);
    }
    if ((typeof __RAPIER_JXL_UNIFIED_METER__ === 'undefined' || __RAPIER_JXL_UNIFIED_METER__ === true) && METER_SPLIT && task.kind === 'unified-rebuild-strip' && rebuildStripOutputs) {
      return prepareMeter().then(() => {
        dropHydrateSlots();
        const refFull = task.reference !== undefined ? inputs.get(task.reference) : null;
        const refTop = refFull ? 0 : task.srcTop;
        const refBytes = refFull ?? task.refRows;
        const masks = task.masks !== undefined && task.masks !== null ? inputs.get(task.masks) : null;
        const rowBytes = task.width * 4;
        const {from, to, inputY0, inputY1, width, height, options, wantMasks, needRows, srcTop, srcEnd, recipe} = task;
        const stream = unifiedMeterBands(width, height, {
          ...options, rows: [from, to], top: TOP_LEVEL, bandRows: PUSH_ROWS, views: 2,
          ...(masks?.length && {masks}), ...(wantMasks && {wantMasks: true}),
        });
        let part;
        try {
          const srcView = needRows ? refBytes.subarray((srcTop - refTop) * rowBytes, (srcEnd - refTop) * rowBytes) : new Uint8Array(0);
          rebuildStripOutputs(recipe, srcView, srcTop, width, height, inputY0, inputY1, (_localY, rowsN, pack, own) => {
            for (let offRows = 0; offRows < rowsN;) {
              const n = Math.min(PUSH_ROWS, rowsN - offRows), y = inputY0 + offRows;
              const off = offRows * rowBytes, rOff = (y - refTop) * rowBytes;
              stream.push(y, n, refBytes.subarray(rOff, rOff + n * rowBytes), own.subarray(off, off + n * rowBytes), own.subarray(off, off + n * rowBytes));
              offRows += n;
            }
          });
          part = stream.finish();
        } finally { stream.release(); }
        const out = {from: part.from, to: part.to, y: part.y, ref: part.ref, dist: part.dist, rowSums: [...part.rowSums],
          dist2: part.dist2, rowSums2: [...part.rowSums2], ...(part.masks && {masks: [...part.masks]}),
          ...(part.tileRows && {tileRows: part.tileRows.map(cols => [...cols])}),
          ...(part.tileRows2 && {tileRows2: part.tileRows2.map(cols => [...cols])})};
        return [{id, result: out}, stripReplyTransfers(out)];
      }).catch(error => [{id, error: {name: error?.name, code: error?.code, message: error?.message}}, []]);
    }
    if (!(typeof __RAPIER_JXL_RAPIER__ !== 'undefined' && __RAPIER_JXL_RAPIER__ === true) && METER_SPLIT && task.kind === 'm') {
      const [y, r, a, b, w, f, o, k] = task.d;
      if (o) {
        dropMeter();
        if (!k) scoreWorkspace = null;
        if (k && mCache?.id !== k) mCache = {id: k, keepP1: o[0] * o[1] <= 2097152 || o[4]?.[1] > 0, p1Rest: o[0] * o[1] > 2097152, arena: mCache?.arena ?? null};
        const rc = k ? mCache : null;
        if (!a && !rc?.ready) return [{ticket, r: null}, []];
        if (typeof __RAPIER_JXL_TEACH__ === 'undefined' || __RAPIER_JXL_TEACH__ === true) globalThis.__RAPIER_JXL_METER_THREE = !!o[6];
        mStream = s2Stream({}, o[0], o[1], o[2], false, o[3], rc, !!o[5], undefined, o[4]);
      }
      if (!mStream) return [{ticket, r: r ? null : 1}, []];
      try {
        if (r) mStream.push(y, r, b, a);
        return [{ticket, r: w ? mStream.readSums(!f) : 1}, []];
      } finally { if (f) dropMeter(); }
    }
    if (task.kind === 'score-band' && scoreBand) {
      dropHydrateSlots();
      if (!scoreWorkspace?.fits(task.width, task.height)) scoreWorkspace = scoreBandWorkspace(task.width, task.height);
      const t0 = performance.now();
      const {pack, own, rates, s2cPart, ratesList, s2cParts} = scoreBand(task.recipe, task.rows, task.top, task.width, task.height, task.y0, task.y1, scoreWorkspace, task.into, !!task.rated, task.s2c ?? null, task.rated === 2);
      return [{id, result: {input: task.input, pack, own, ...(rates && {rates}), ...(s2cPart && {s2cPart}), ...(ratesList && {ratesList}), ...(s2cParts && {s2cParts}), workMs: performance.now() - t0}},
        [task.input, pack.buffer, own.buffer, ...(rates ? [rates.buffer] : []), ...(s2cPart ? [s2cPart.buffer] : []), ...(ratesList ? ratesList.map(r => r.buffer) : []), ...(s2cParts ? s2cParts.map(p => p.buffer) : [])]];
    }
    if (task.kind === 'effort-ten' && (typeof __RAPIER_JXL_EFFORT_TEN__ === 'undefined' || __RAPIER_JXL_EFFORT_TEN__ === true)) {
      const steps = effortTenGroup(task.pixels ?? inputs.get(task.data), task.width, task.height, task.colorSpace, task.rect, task.part, task.shape, task.payload);
      const answered = written => [{id, result: written}, written?.bytes ? [written.bytes.buffer] : written?.global ? [written.global.buffer, ...written.sections.map(s => s.buffer)] : []];
      const missed = error => { if (error.code !== 'JXL_SIZE') throw error; return answered(null); };
      if (task.device && relay) return ownDevice(task).then(gpu => gpu ? onDevice(steps, gpu, relay) : relayed(steps, relay)).then(answered, missed).catch(error => [{id, error: {name: error?.name, code: error?.code, message: error?.message}}, []]);
      try { return answered(complete(steps)); } catch (error) { return missed(error); }
    }
    if (task.kind === 'effort-ten-tree' && (typeof __RAPIER_JXL_EFFORT_TEN__ === 'undefined' || __RAPIER_JXL_EFFORT_TEN__ === true)) {
      try { return [{id, result: complete(effortTenTree(inputs.get(task.data), task.width, task.height, task.colorSpace, task.groups, task.channel))}, []]; }
      catch (error) { if (error.code !== 'JXL_SIZE') throw error; return [{id, result: null}, []]; }
    }
    if (task.kind === 'lf-code' && (typeof __RAPIER_JXL_UPLOAD__ === 'undefined' || __RAPIER_JXL_UPLOAD__ !== true)) {
      const written = lfCodeOf(task);
      return [{id, result: written}, [written.bytes.buffer]];
    }
    if (task.kind === 'zone-cells' && zoneCells) {
      dropHydrateSlots();
      const {sums, rates} = zoneCells(task.recipe, task.rows, task.width, task.height, task.yOnly, task.lin ?? null);
      return [{id, result: {sums, rates}}, [rates.buffer]];
    }
    if (task.kind === 'shape-band' && shapeBand) {
      if (!scoreWorkspace?.fits(task.width, task.height)) scoreWorkspace = scoreBandWorkspace(task.width, task.height);
      const t0 = performance.now();
      const {chosen, useMask, pruneRare, region} = shapeBand(task, scoreWorkspace);
      return [{id, result: {input: task.input, chosen, useMask, pruneRare, region, workMs: performance.now() - t0}}, [task.input, chosen.buffer]];
    }
    if (task.kind === 'mask-band' && maskBand) {
      if (!scoreWorkspace?.fits(task.width, task.height)) scoreWorkspace = scoreBandWorkspace(task.width, task.height);
      const hf = maskBand(task, scoreWorkspace);
      return [{id, result: {input: task.input, hf}}, [task.input, hf.buffer]];
    }
    if (task.kind === 'prep-band' && prepBand) {
      if (!scoreWorkspace?.fits(task.width, Math.max(task.h, 64))) scoreWorkspace = scoreBandWorkspace(task.width, Math.max(task.h, 64));
      const t0 = performance.now();
      const {cflX, cflB, hf, opaque} = prepBand(task, scoreWorkspace);
      return [{id, result: {input: task.input, cflX, cflB, hf, opaque, workMs: performance.now() - t0}}, [task.input, cflX.buffer, cflB.buffer, hf.buffer]];
    }
    if (task.kind === 'pack-band' && packBand) {
      if (!scoreWorkspace?.fits(task.width, task.height)) scoreWorkspace = scoreBandWorkspace(task.width, task.height);
      const t0 = performance.now();
      const row = packBand(task, scoreWorkspace);
      const packed = {groups: row.groups, dc: row.dc, tables: row.tables, wide: row.wide, perceptual: !!row.fields?.perceptual};
      return [{id, result: {input: task.input, packed, workMs: performance.now() - t0}}, [task.input, ...row.groups.map(g => g.buffer), ...row.dc.map(d => d.buffer)]];
    }
    if (task.kind === 'band' || task.kind === 'fast-band') {
      const data = inputs.get(task.data), {width, h, quality, color, from, to, y} = task, v6 = task.small ? (smallPictures() ? SMALL_V6_FINE : SMALL_V6) : V6;
      const picture = task.fast ? uploadBandPicture(task.uploadFlat, task.uploadGrain, quality)
        : {...v6, ...GABORISH, ...(task.uploadProfile ? {tune: uploadProfileTune(task.uploadProfile, task.uploadGrain), calibrationRow: 'upload'} : {})};
      const sdc = task.smoothDc || task.smallDc ? {...(task.smoothDc && {smoothDc: true}), ...(task.smallDc && {smallDc: true, adaptiveLF: true})} : null;
      const result = task.kind === 'band' ? photoXYBBand(data.subarray(from * width * 4, to * width * 4), width, h, quality, {...picture, ...color, ...sdc}, y - from)
        : complete(photoXYBSteps(data.subarray(y * width * 4, (y + h) * width * 4), width, h, quality, {...v6, fast: true, fastBand: true, ...sdc}));
      result.alpha = !!result.alpha; delete result.colorSpace;
      const target = task.target !== undefined && inputs.get(task.target);
      if (target) {
        if (!target.nonZero) result.nonZero = null;
        placeBand({components: target.coeffs.map(coeffs => ({coeffs})), cfl: target.cfl, nonZero: target.nonZero}, result, width, y);
        return [{id, result: {...result, placed: true, components: result.components.map(({coeffs, ...c}) => c), cfl: result.cfl && {width: result.cfl.width}, nonZero: undefined}}, []];
      }
      const transfer = [...result.components.map(c => c.coeffs.buffer), ...(result.nonZero ?? []).map(n => n.buffer)];
      if (result.cfl) transfer.push(result.cfl.x.buffer, result.cfl.b.buffer);
      return [{id, result}, transfer];
    }
    if (task.kind === 'capture-group') {
      const res = captureGroupBytes(task.pixels, task.stride, task.rect, task.level, task.shape, CAPTURE_TOOLS_COMPLETE);
      const bytes = res;
      return [{id, result: res}, [bytes.buffer]];
    }
    if (task.kind === 'capture-single') {
      const res = captureSingleCandidateBytes(task.pixels, task.stride, task.rect, task.level, task.shape, task.choice, CAPTURE_TOOLS_COMPLETE);
      const bytes = res;
      return [{id, result: res}, [bytes.buffer]];
    }
    if (task.kind === 'orders') return [{id, result: coefficientOrders(inputs.get(task.image).components)}, []];
    if (VARDCT_TASKS.has(task.kind)) {
      scoreWorkspace = null; dropRebuild?.();
      if (METER_SPLIT) {
        dropMeter(); setCache(null); if (!(typeof __RAPIER_JXL_RAPIER__ !== 'undefined' && __RAPIER_JXL_RAPIER__ === true)) releaseMetricPool(); dropTransientPools(); shrinkSharedKernels();
      }
      holdEntropy(lendEntropy);
      try { return vardctTask(id, task); } finally { releaseEntropy(); }
    }
    throw fault('JXL_INTERNAL', 'parallel-serve:task');
  } catch (error) { return [{id, ...(ticket && {ticket}), error: {name: error?.name, code: error?.code, message: error?.message}}, []]; }
}

const sent = new WeakMap();
let sids = 0;
async function relayed(steps, relay) {
  let step, reply;
  while (!(step = steps.next(reply)).done) {
    reply = undefined;
    const request = step.value?.gpu;
    if (!request) continue;
    const samples = request.samples;
    let sid = samples && sent.get(samples);
    const first = samples && sid === undefined;
    if (first) sent.set(samples, sid = ++sids);
    reply = await relay(samples ? {...request, samples: first ? samples : undefined, sid} : request);
  }
  return step.value;
}

let device = null;
function ownDevice(task) {
  if (!(typeof __RAPIER_JXL_TEN_DEVICE__ === 'undefined' || __RAPIER_JXL_TEN_DEVICE__ === true) || !hostGPU()) return Promise.resolve(null);
  device ??= acceleration('required', task.width, task.height, EXACT_GPU_EFFORT, 'still', undefined, undefined, true).catch(() => null);
  return task.device === 'required' ? device : device.then(gpu => gpu && (request => Promise.resolve().then(() => gpu(request)).catch(() => null)));
}
async function onDevice(steps, gpu, relay) {
  let step, reply, told = false;
  try {
    while (!(step = steps.next(reply)).done) {
      reply = undefined;
      const request = step.value?.gpu;
      if (!request) continue;
      reply = await gpu(request);
      if (reply != null && !told && !request.end && !request.failed) { told = true; relay({used: true}); }
    }
    return step.value;
  } catch (error) {
    if (error?.code !== 'JXL_WEBGPU') throw error;
    await relay({failure: {code: error.code, message: error.message}});
    return null;
  } finally { if (!step?.done) steps.return?.(); }
}

const VARDCT_TASKS = new Set(['count', 'lf', 'vardct', 'write', 'packed-opt-orders', 'packed-lf', 'packed-count', 'packed-write']);
function vardctTask(id, task) {
  if (task.kind === 'count') {
    const image = inputs.get(task.image), part = complete(varDCTSteps(image, {...rebuildPlan(task.plan), countGroups: [task.from, task.to]}));
    const c = part.counts, cBufs = c._slots ? [c._slots.buffer, c._slab.buffer, c.totals.buffer] : [c.small.buffer, c.totals.buffer];
    return [{id, result: part}, [...cBufs, ...part.blockCounts.filter(Boolean).map(b => b.buffer)]];
  }
  if (task.kind === 'lf') {
    const image = inputs.get(task.image), group = complete(varDCTSteps(image, {...rebuildPlan(task.plan), lfGroup: task.g}));
    return [{id, result: group}, [group.bytes.buffer]];
  }
  if (task.kind === 'vardct') {
    const image = inputs.get(task.image), plan = rebuildPlan(task.plan);
    if (task.lf) seedLfSections(image, plan, task.lf);
    const bytes = complete(varDCTSteps(image, plan, cacheOf(image, plan, task.counts)));
    return [{id, result: bytes}, [bytes.buffer]];
  }
  if (task.kind === 'write') {
    const image = inputs.get(task.image), plan = rebuildPlan(task.plan);
    const written = complete(varDCTSteps(image, {...plan, writeGroups: [task.from, task.to]}, cacheOf(image, plan, task.counts)));
    return [{id, result: written}, written.map(w => w.bytes.buffer)];
  }
  if (task.kind === 'packed-opt-orders') {
    const image = _hydratePacked(inputs.get(task.packedPayload));
    const part = _optimalOrderPart(image, task.spec, task.from, task.to);
    const transfers = [];
    for (const candsByC of Object.values(part)) for (const list of candsByC) for (const item of list) transfers.push(item.freq.buffer);
    return [{id, result: part}, transfers];
  }
  if (task.kind === 'packed-lf') {
    const image = _hydratePacked(inputs.get(task.packedPayload)), plan = rebuildPlan(task.plan);
    const out = lfSection(complete(varDCTSteps(image, {...plan, lfGroup: task.g})));
    return [{id, result: out}, [out.bytes.buffer]];
  }
  if (task.kind === 'packed-count') {
    const baseImg = _hydratePacked(inputs.get(task.packedPayload));
    const img = {...baseImg, authoredOrderPasses: task.orderPasses ?? null};
    const part = complete(varDCTSteps(img, {countGroups: [task.from, task.to]}));
    const counts = tokenCountsData(part.counts);
    return [{id, result: {counts, blockCounts: part.blockCounts}}, [counts.at.buffer, counts.values.buffer, counts.totals.buffer, counts.large.buffer, ...part.blockCounts.filter(Boolean).map(b => b.buffer)]];
  }
  if (task.kind === 'packed-write') {
    const baseImg = _hydratePacked(inputs.get(task.packedPayload));
    const img = {...baseImg, authoredOrderPasses: task.orderPasses ?? null};
    const plan = {...rebuildPlan(task.plan), writeGroups: [task.from, task.to], ...(task.chosenDesign && {chosenDesign: task.chosenDesign})};
    const shared = {acCoding: buildAnsCoding, jpeg: img, modular16bit: !task.lfWide};
    if (task.blockCounts !== null && task.blockCounts !== undefined) {
      const bcSrc = inputs.get(task.blockCounts);
      if (bcSrc) shared.blockCounts = bcSrc;
    }
    if (!task.chosenDesign && task.counted !== null && task.counted !== undefined) {
      const tcSrc = inputs.get(task.counted);
      if (tcSrc) shared.countedByOrder = new Map([[task.orderPasses ?? null, [tokenCountsFrom(tcSrc)]]]);
    }
    ansCodingsKept(true);
    let written;
    try { written = complete(varDCTSteps(img, plan, shared)); }
    finally { ansCodingsKept(false); }
    return [{id, result: written}, written.map(w => w.bytes.buffer)];
  }
}
