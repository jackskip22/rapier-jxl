// SPDX-License-Identifier: MIT
import {adaptiveScoreBandRows as _adaptiveScoreBandRows} from './e8-allcores.mjs';
import {scoreBandEdge as _scoreBandEdgeDyn} from './photo-band-storage.mjs';
import {cpuMeasure} from './photo-measure.mjs';
import {materialize} from './varblock-core.mjs';
import {reconstruct} from './reconstruct.mjs';
import {captureLinearRGBA as toRGBA} from './capture-kernels.mjs';
import {bandedRGBA, bandedOutputs, exactScores, subImage, RECON_MARGIN} from './photo-reconstruct-bands.mjs';
import {reconstructionRows} from './band-geometry.mjs';
import {rebuildable, rebuildPicture} from './photo-rebuild.mjs';
import {rebuildTransform} from './photo-rebuild-transform.mjs';
import {linearFromRGBA} from './srgb-levels.mjs';
import {meterThreeOn} from './ssimulacra2-weights.mjs';

import {codedBytesFromLinear, linearFromTransform, linearOfCodedBytes} from './color-bytes.mjs';
import {finitePlanes} from './ssimulacra2-input.mjs';
import {photoReference} from './photo-reference.mjs';
import {nativeRGBA, nativeTables, nativeByte} from './photo-output.mjs';
const NATIVE = {nativeTables, nativeByte};
import {rebuildKernels, releaseRebuildKernels} from './rebuild-kernels.mjs';
import {dropTransientPools} from './call-scope.mjs';
import {shrinkSharedKernels} from './kernel-runtime.mjs';
import {xybKernelConstants} from './vardct-render-base.mjs';
import {DEFAULT_OPSIN} from "./opsin-defaults.mjs";
import {gaussianCoefficients, s2DeviceTables, transformTable, releaseReferenceArena, dropMetricPool} from './ssimulacra2-arithmetic.mjs';
import {GAUSS} from './ssimulacra2-constants.mjs';
import {s2Interval} from './gpu-s2-score.mjs';
import {s2Stream, s2Dims, scoresFromSums} from './photo-s2-stream.mjs';
import {openParallelS2} from './photo-s2-parallel.mjs';
import {journaling, carried, unit, readAll, PASSED} from './step-journal.mjs';
const METER_SPLIT = !((typeof __RAPIER_JXL_CAPTURE_PHOTO__ !== 'undefined' && __RAPIER_JXL_CAPTURE_PHOTO__ === true) ||
  (typeof __RAPIER_JXL_UPLOAD__ !== 'undefined' && __RAPIER_JXL_UPLOAD__ === true) ||
  (typeof __RAPIER_JXL_NO_HELPERS__ !== 'undefined' && __RAPIER_JXL_NO_HELPERS__ === true) ||
  (typeof __RAPIER_JXL_SAMPLE__ !== 'undefined' && __RAPIER_JXL_SAMPLE__ === true));
import {s2CellStream, s2CellMap, s2CellBand, s2CellBandRef, s2CellBandWithRef} from './s2-cells.mjs';
import {memoryPlan} from './memory-plan.mjs';
import {retainsWhole, BAND_PIXELS, WHOLE_BYTES, BANDED_BYTES, RETAINED_BYTES, ONE_PLANE_BYTES, BAND_CACHE_BYTES, smallHost, bandRetainCap} from './memory-device.mjs';
import {bandScratch} from './band-scratch.mjs';
import {offloading, offloadWorkers, sharing, callerIsSlow, noteCallerPace} from './offload.mjs';
import {nativeBandOf} from './photo-output.mjs';
import {bandRecipe, layoutPicture} from './photo-layout-picture.mjs';
import {recipeKeyOf} from './photo-recipe-key.mjs';
import {gaborishPlanes} from './photo-xyb.mjs';
import {turn} from './turn.mjs';
import {scoreBandStorage, scoreBandCount, scoreBandEdge, s2cPartMatches, SCORE_BAND_ROWS} from './photo-band-storage.mjs';
import {fault} from './fault.mjs';
import {selectedYCbCrRGBA, selectedYCbCrLinear} from './photo-ycbcr-shown.mjs';
import {trialDue, trialRecord, leftDevice, trialGeneration, hasActiveDevice} from './device-trial.mjs';
import {timed, timedSteps, traced, tracing} from './stage-trace.mjs';
import {phoneGpuOn, ipRebuildCells} from './int-phone.mjs';

const check = signal => { if (signal?.aborted) throw signal.reason; };
const ROWS = SCORE_BAND_ROWS;
const SLICE = 128;
const f32x3 = n => [0, 1, 2].map(() => new Float32Array(n));
const bandSub = (image, y0, y1, opts) => {
  const {width, components: [{stride}]} = image, [by0, by1] = reconstructionRows(image, y0, y1);
  const skip = (y0 - by0 * 8) * width, count = (y1 - y0) * width;
  const made = rebuildPicture(subImage(image, 0, by0, stride, by1), {...opts, sliceFrom: skip, sliceCount: count});
  return {made, skip: made.sliced ? 0 : skip, count};
};

let outsWeak = null;
function recycleOuts(slots) {
  if (!slots || (!slots[0] && !slots[1])) return;
  for (const s of slots) if (s) { s.img = null; s.boundSums = null; }
  outsWeak = new WeakRef(slots);
}
function takeOuts() {
  const free = outsWeak?.deref() ?? null;
  outsWeak = null;
  return free ?? [null, null];
}

const s2Scores = (lo, hi) => ({ssimulacra2: (lo + hi) / 2, doubt: {ssimulacra2: (hi - lo) / 2 * (1 + 1e-12) + 1e-12}});

function rebuildMeasure(data, width, height, color, signal, plan) {
  const nativeBand = nativeBandOf(width), pixels = width * height;
  const bandedPlan = journaling() || (plan ?? memoryPlan(pixels, {width, height})).banded;
  const capped = bandRetainCap();
  const serialRetain = bandedPlan && !journaling() && !plan?.known && (!capped || pixels <= BAND_PIXELS) && retainsWhole(pixels, RETAINED_BYTES);
  const retain = serialRetain && !offloading('score-band');
  const smallWhole = !journaling() && !plan?.known && (pixels <= 1048576 || !smallHost() || retainsWhole(pixels, 36)) && pixels * 36 <= 64 * 1024 * 1024;
  const cacheBytes = retain ? pixels * 64 : smallWhole || !bandedPlan ? Math.min(64 * 1024 * 1024, Math.max(8 * 1024 * 1024, pixels * 64)) : 0;
  const baseExtra = retain ? RETAINED_BYTES : (bandedPlan ? BANDED_BYTES - WHOLE_BYTES + ONE_PLANE_BYTES : ONE_PLANE_BYTES) + BAND_CACHE_BYTES;
  const keepBand = !plan?.known && (smallWhole || retainsWhole(pixels, baseExtra));
  const parallelS2 = METER_SPLIT && offloading('score-band') && offloadWorkers() >= 4 && sharing('score-band') && !color.transform;
  const keepY = !parallelS2 && keepBand && (retain || retainsWhole(pixels, baseExtra + 8)), keepP1 = keepBand && !keepY;
  const bandEdge = k => scoreBandEdge(k, height);
  const trDirect = !!color.transform && transformTable(color.transform).ok, trRef = trDirect ? {rgba: data, transform: color.transform} : null;
  const leanHost = !keepBand && pixels > 2097152 && smallHost();
  const keepOuts = keepBand && !journaling();
  const slimRef = pixels > 2097152;
  let probe32 = null, refCache = keepBand ? Object.assign([], {keepP1: !slimRef && keepP1, keepY: !slimRef && keepY, p1Rest: slimRef, keepFull: false}) : null, outs = keepOuts ? takeOuts() : [null, null], outTurn = 0, pinned = null;
  const tagOf = image => recipeKeyOf(image), findOut = image => outs.find(e => e?.img === tagOf(image))?.buf ?? null;
  const s2Memo = new Map();
  const makeBuf = tr => tr ? [new Uint8Array(pixels * 4)] : [new Uint8ClampedArray(pixels * 4), new Uint8ClampedArray(pixels * 4)];
  const takeSlot = init => outs[pinned !== null && outs[0]?.img === pinned ? 1 : pinned !== null && outs[1]?.img === pinned ? 0 : pinned === null ? 0 : (outTurn ^= 1) ^ 1] ??= {img: null, buf: init()};
  const openSlot = tr => {
    const sl = takeSlot(() => makeBuf(tr)); sl.img = null; sl.boundSums = null;
    if (sl.buf?.length !== (tr ? 1 : 2) || sl.buf[0].buffer.byteLength < pixels * 4) sl.buf = makeBuf(tr);
    else if (sl.buf[0].length !== pixels * 4) sl.buf = sl.buf.map(b => new b.constructor(b.buffer, 0, pixels * 4));
    return sl;
  };
  const finishStream = (stream, slot, filled, image, tr, wantDoubt = false) => {
    if (wantDoubt) {
      const bounds = stream.finishBounds();
      if (slot && filled === height && !stream.done) {
        slot.img = tagOf(image);
        const raw = stream.sums ?? stream.readSums?.() ?? null;
        slot.boundSums = raw ? raw.map(ps => ps.map(a => a ? a.slice() : null)) : null;
      }
      return tr ? s2Scores(bounds[0][0], bounds[0][1])
        : s2Scores(Math.min(bounds[0][0], bounds[1][0]), Math.min(bounds[0][1], bounds[1][1]));
    }
    const [pack, own] = Array.isArray(stream) ? stream : stream.finish();
    if (slot && filled === height && !stream?.done) slot.img = tagOf(image);
    return tr ? {ssimulacra2: pack} : {ssimulacra2: Math.min(pack, own), nativeScores: {package: pack, native: own, minimum: Math.min(pack, own)}};
  };
  const linBand = (u8, n, tag = 'cl') => trDirect ? {rgba: u8, transform: color.transform}
    : linearFromTransform(u8, n, color.transform, [0, 1, 2].map(c => bandScratch(Float32Array, tag + c, n)));
  const refBand = (y, rows) => linearFromTransform(data.subarray(y * width * 4, (y + rows) * width * 4), rows * width, color.transform, [0, 1, 2].map(c => bandScratch(Float32Array, 'rl' + c, rows * width)));
  const trBand = (img, y0, y1, out8) => {
    if (!trDirect) {
      const {made, skip, count} = bandSub(img, y0, y1, {rgba: false, linear: true, views: true});
      return linearOfCodedBytes(made.linear.map(x => x.subarray(skip, skip + count)), count, color.transform, [0, 1, 2].map(c => bandScratch(Float32Array, 'cl' + c, count)), out8);
    }
    const dst = out8 ?? bandScratch(Uint8Array, 'tr8', (y1 - y0) * width * 4);
    const {made, skip, count} = bandSub(img, y0, y1, {rgba: false, linear: true, views: true, transform: rebuildTransform(color.transform, dst)});
    if (!made.transformed) codedBytesFromLinear(made.linear.map(x => x.subarray(skip, skip + count)), count, color.transform, dst);
    return {rgba: dst, transform: color.transform};
  };
  const reference = color.transform ? () => finitePlanes(linearFromTransform(data, pixels, color.transform, f32x3(pixels))) : null;
  let cpu = null, device = null, constants = null, s2Tables = null, audits = 0, refused = false, bandStorage = null, finalSingle = false;
  const rebuildHeld = {}, s2Held = {}, cellsHeld = {}, s2Ok = !color.transform && width >= 8 && height >= 8 && ArrayBuffer.isView(data) && data.BYTES_PER_ELEMENT === 1;
  let s2Checked = false, s2Refused = false, s2Pending = null;
  let s2Later = false;
  const keepDevice = (image, pictures) => { if (keepOuts && !image.ycbcr && !color.transform) Object.assign(takeSlot(() => null), {img: tagOf(image), buf: [pictures.rgba, pictures.native]}); };
  const settleCheck = () => {
    if (!s2Pending) return;
    const {image, want, pictures, scores} = s2Pending;
    s2Pending = null; device = pictures;
    let exact;
    try { exact = cpuScores(image, want); keepDevice(image, pictures); } finally { device = null; }
    if (!(Math.abs(exact.ssimulacra2 - scores.ssimulacra2) <= scores.doubt.ssimulacra2)) {
      s2Refused = true;
      throw Object.assign(fault('JXL_WEBGPU', 'device score out of bounds'), {again: true});
    }
  };
  const auditRows = () => {
    const g0 = (audits++ * 7919 % Math.ceil(height / 64)) * 64, g1 = Math.min(height, g0 + 64), y0 = g0 + 24 < g1 ? g0 + 24 : g0;
    return [y0, Math.min(g1, y0 + 16)];
  };
  const expect = (image, [y0, y1]) => {
    const {made, skip, count} = bandSub(image, y0, y1, {rgba: true, linear: true});
    return {y0, skip, count, rgba: made.rgba, own: nativeRGBA(made.linear.map(p => p.subarray(skip, skip + count)), width, y1 - y0, {y: y0})};
  };
  const audit = (pictures, {y0, skip, count, rgba: made, own}) => {
    const at = pictures.band ? 0 : y0 * width * 4, rgba = pictures.band?.rgba ?? pictures.rgba, native = pictures.band?.native ?? pictures.native;
    for (let i = 0; i < count; i++) for (let c = 0; c < 3; c++)
      if (made[(skip + i) * 4 + c] !== rgba[at + i * 4 + c] || own[i * 4 + c] !== native[at + i * 4 + c]) return Infinity;
    return 0;
  };
  const referenceBytes = 0;
  const reconstruction = () => cpu ??= cpuMeasure(data, width, height, {native: !color.transform, immutable: true, reference, cacheBytes: referenceBytes,
    reconstruct: image => {
      if (!color.transform) return image.ycbcr ? linearFromRGBA(selectedYCbCrRGBA(image, color, signal), width * height)
        : reconstruct(materialize(image));
      if (image.ycbcr) return finitePlanes(linearOfCodedBytes(selectedYCbCrLinear(image, color, signal), pixels, color.transform, f32x3(pixels)));
      const out = probe32 ??= f32x3(pixels), reuse = keepOuts, hit = reuse ? findOut(image) : null;
      if (hit) return finitePlanes(linearFromTransform(hit[0], pixels, color.transform, out));
      const slot = reuse ? openSlot(true) : null;
      if (rebuildable(image)) {
        if (pixels <= BAND_PIXELS) {
          check(signal);
          linearOfCodedBytes(rebuildPicture(image, {rgba: false, linear: true, views: true}).linear, pixels, color.transform, out, slot?.buf[0]);
        } else {
          for (let k = 0, y0 = 0; y0 < height; y0 = bandEdge(++k)) {
            check(signal);
            const y1 = bandEdge(k + 1), {made, skip, count} = bandSub(image, y0, y1, {rgba: false, linear: true, views: true});
            linearOfCodedBytes(made.linear.map(x => x.subarray(skip, skip + count)), count, color.transform, out.map(p => p.subarray(y0 * width, y1 * width)), slot?.buf[0].subarray(y0 * width * 4, y1 * width * 4));
          }
        }
      } else linearOfCodedBytes(reconstruct(materialize(image)), pixels, color.transform, out, slot?.buf[0]);
      finitePlanes(out);
      if (slot) slot.img = tagOf(image);
      return out;
    },
    bandedRGBA: image => image.ycbcr ? selectedYCbCrRGBA(image, color, signal) : bandedRGBA(image, ROWS),
    streamedScores(image, want = {}) {
      if (image.ycbcr || color.transform || !okBytes
        || !device && width * height * 36 <= cacheBytes) return null;
      const reuse = !device && keepOuts && !journaling(), hit = reuse ? findOut(image) : null;
      if (!device && !hit && want.minScore !== undefined && rebuildable(image)) {
        const slot = reuse ? openSlot(false) : null;
        let filled0 = 0, filled1 = 0, pack = 0, own = 0, done0 = false, done1 = false;
        const st0 = s2Stream({rgba: data}, width, height, 1, false, false, refCache, false, want.minScore);
        try {
          for (let k = 0, y0 = 0; y0 < height && !st0.done; y0 = bandEdge(++k)) {
            check(signal);
            const y1 = bandEdge(k + 1), rows = y1 - y0, p = bandedRGBA(image, rows, undefined, y0, y1);
            const fillSlot = !!(slot && filled0 === y0);
            if (fillSlot) { slot.buf[0].set(p, y0 * width * 4); filled0 = y1; }
            st0.push(y0, rows, [fillSlot ? {rgba: p, fullRgba: slot.buf[0]} : p]);
          }
          [pack] = st0.finish(); done0 = st0.done;
        } finally { if (leanHost) { releaseRebuildKernels(); dropTransientPools(); } st0.release(); }
        if (pack < want.minScore) return {package: pack, native: pack, minimum: pack};
        const st1 = s2Stream({rgba: data}, width, height, 1, false, false, refCache, false, want.minScore);
        try {
          for (let k = 0, y0 = 0; y0 < height && !st1.done; y0 = bandEdge(++k)) {
            check(signal);
            const y1 = bandEdge(k + 1), rows = y1 - y0;
            const {made, skip, count} = bandSub(image, y0, y1, {rgba: false, linear: true, views: true});
            const o = bandScratch(Uint8ClampedArray, 'band-native', count * 4);
            nativeBand(made.linear, skip, count, o, 0, y0);
            const fillSlot = !!(slot && filled1 === y0);
            if (fillSlot) { slot.buf[1].set(o, y0 * width * 4); filled1 = y1; }
            st1.push(y0, rows, [fillSlot ? {rgba: o, fullRgba: slot.buf[1]} : o]);
          }
          [own] = st1.finish(); done1 = st1.done;
        } finally { if (leanHost) { releaseRebuildKernels(); dropTransientPools(); } st1.release(); }
        if (slot && !done0 && !done1 && filled0 === height && filled1 === height) slot.img = tagOf(image);
        return {package: pack, native: own, minimum: Math.min(pack, own)};
      }
      const slot = reuse && !hit && want.minScore === undefined ? openSlot(false) : null;
      let filled = 0;
      const stream = s2Stream({rgba: data}, width, height, 2, false, false, refCache, false, want.minScore);
      try {
        if (device) for (let y0 = 0; y0 < height && !stream.done; y0 += ROWS) {
          check(signal);
          const y1 = Math.min(height, y0 + ROWS);
          stream.push(y0, y1 - y0, [device.rgba, device.native].map(b => ({rgba: b.subarray(y0 * width * 4, y1 * width * 4), fullRgba: b})));
        } else if (hit) for (let k = 0, y0 = 0; y0 < height && !stream.done; y0 = bandEdge(++k)) {
          check(signal);
          const y1 = bandEdge(k + 1);
          stream.push(y0, y1 - y0, hit.map(b => ({rgba: b.subarray(y0 * width * 4, y1 * width * 4), fullRgba: b})));
        } else if (leanHost) {
          for (let k = 0, y0 = 0; y0 < height && !stream.done; y0 = bandEdge(++k)) {
            const y1 = bandEdge(k + 1);
            bandedOutputs(image, 64, nativeBand, (qy, qr, qp, qo) => {
              check(signal);
              stream.push(qy, qr, [qp, qo], null, qy + qr < y1);
              if (stream.done) return false;
            }, y0, y1);
          }
        } else for (let k = 0, y0 = 0; y0 < height && !stream.done; y0 = bandEdge(++k)) {
          const y1 = bandEdge(k + 1);
          bandedOutputs(image, y1 - y0, nativeBand, (y, rows, pack, own) => {
            check(signal);
            const fillSlot = !!(slot && filled === y);
            if (fillSlot) {
              slot.buf[0].set(pack.subarray(0, rows * width * 4), y * width * 4);
              slot.buf[1].set(own.subarray(0, rows * width * 4), y * width * 4);
              filled = y + rows;
            }
            stream.push(y, rows, fillSlot ? [{rgba: pack, fullRgba: slot.buf[0]}, {rgba: own, fullRgba: slot.buf[1]}] : [pack, own]);
          }, y0, y1);
        }
        const [pack, own] = stream.finish();
        if (slot && filled === height && !stream.done) slot.img = tagOf(image);
        return {package: pack, native: own, minimum: Math.min(pack, own)};
      } finally { if (leanHost) { releaseRebuildKernels(); dropTransientPools(); } stream.release(); }
    },
    rgbaOutputs(image, output) {
      const {banded} = output, reuse = !device && !image.ycbcr && keepBand && !journaling();
      const hit = reuse ? findOut(image) : null;
      let a, b;
      if (hit) [a, b] = hit;
      else if (reuse && banded) {
        const sl = openSlot(false);
        bandedOutputs(image, retain && pixels <= BAND_PIXELS ? Math.ceil(height / 64) * 64 : ROWS, nativeBand, null, 0, height, null, sl.buf);
        [a, b] = sl.buf; sl.img = tagOf(image);
      } else {
        [a, b] = device ? [device.rgba, device.native]
          : image.ycbcr ? [selectedYCbCrRGBA(image, color, signal), selectedYCbCrRGBA(image, color, signal, true)]
          : banded ? (o => [o.package, o.native])(bandedOutputs(image, retain && pixels <= BAND_PIXELS ? Math.ceil(height / 64) * 64 : ROWS, nativeBand))
          : (lin => [toRGBA(lin, width, height), nativeRGBA(lin, width, height)])(output.linear);
        if (reuse) Object.assign(takeSlot(() => null), {img: tagOf(image), buf: [a, b]});
      }
      return [{kind: 'package', rgba: a}, {kind: 'native', rgba: b}];
    },
  });
  const cpuScores = (image, want) => timed(`cpu-score:${want?.arithmetic ?? 'binary64'}${device ? '+device-pictures' : ''}`,
    () => image.coefficientRows || image.ycbcr ? reconstruction().banded(image, {...want, butteraugli: false})
      : exactScores(reconstruction(), null, width, height, image, want, plan));
  const okBytes = width >= 8 && height >= 8 && (data instanceof Uint8Array || data instanceof Uint8ClampedArray);
  const canStream = image => !image.ycbcr && (!color.transform || !!findOut(image) || rebuildable(image)) && okBytes;
  const plainS2 = want => !!want?.ssimulacra2 && !want.butteraugli && want.p === undefined && want.margin === undefined;
  const streamsInJournal = (image, want) => canStream(image) && plainS2(want) && (want.arithmetic ?? 'binary64') === 'binary64' &&
    bandedPlan && (color.transform ? (trDirect || pixels * 36 > cacheBytes) : (pixels > BAND_PIXELS || pixels * 36 > cacheBytes));
  const cpuSlice = (image, want) => {
    if (image.ycbcr || color.transform || !want?.ssimulacra2 || want.butteraugli || (want.arithmetic ?? 'binary64') !== 'binary64' ||
      want.p !== undefined || want.margin !== undefined || width < 8 || !(data instanceof Uint8Array || data instanceof Uint8ClampedArray) ||
      height < 8 * SLICE) return null;
    const stream = s2Stream({rgba: data}, width, height, 2, true, false);
    const t0 = performance.now();
    try {
      let ms = 0;
      for (let k = 0; k < 2; k++) {
        const y0 = k ? k * SLICE + RECON_MARGIN : 0, y1 = (k + 1) * SLICE + RECON_MARGIN, t = performance.now();
        bandedOutputs(image, y1 - y0, nativeBand, (y, rows, pack, own) => { check(signal); stream.push(y, rows, [pack, own]); }, y0, y1);
        ms = (performance.now() - t) * height / (y1 - y0);
      }
      if (tracing()) traced('trial:photo-rebuild:slice', performance.now() - t0);
      return ms;
    } finally { if (leanHost) { releaseRebuildKernels(); dropTransientPools(); } stream.release(); if (leanHost) shrinkSharedKernels(); }
  };
  function* streamedSteps(image, libjxl = false, wantDoubt = false, minScore = undefined) {
    const resume = journaling(), bnd = wantDoubt && !libjxl && !resume && !(image?.layout || image?.recipe?.layout), useBnd = bnd, tr = !!color.transform, nOut = tr ? 1 : 2, ref = tr ? (trRef ?? refBand) : {rgba: data}, cache = resume || libjxl ? null : refCache, earlyMin = resume ? undefined : minScore;
    const reuse = keepOuts && !resume, hitSlot = reuse ? outs.find(e => e?.img === tagOf(image)) ?? null : null, hit = hitSlot?.buf ?? null;
    if (hit && hitSlot?.boundSums && !libjxl && !wantDoubt && !resume && !tr && earlyMin === undefined) {
      const dims = s2Dims(width, height);
      if (dims.length >= 6) {
        if (finalSingle) {
          if (refCache?.arena) { releaseReferenceArena(refCache.arena); refCache.arena = null; }
          dropMetricPool();
        }
        const chromaStream = s2Stream(ref, width, height, 2, false, false, null, false, undefined, [5, 0, 0]);
        try {
          for (let k = 0, y0 = 0; y0 < height; y0 = bandEdge(++k)) {
            check(signal);
            const y1 = bandEdge(k + 1);
            chromaStream.push(y0, y1 - y0, hit.map(b => ({rgba: b.subarray(y0 * width * 4, y1 * width * 4), fullRgba: b})));
            yield 0;
          }
          const cSums = chromaStream.readSums();
          const merged = hitSlot.boundSums.map((ps, o) => ps.map((arr, s) => {
            const out = arr ? arr.slice() : new Float64Array(18);
            if (s === 0 && cSums[o]?.[0]) {
              out.set(cSums[o][0].subarray(0, 6), 0);
              out.set(cSums[o][0].subarray(12, 18), 12);
            }
            return out;
          }));
          const [pack, own] = scoresFromSums(dims, merged, false);
          return {ssimulacra2: Math.min(pack, own), nativeScores: {package: pack, native: own, minimum: Math.min(pack, own)}};
        } finally { chromaStream.release(); }
      }
    }
    const slot = reuse && !hit ? openSlot(tr) : null;
    let stream = null, place = null, filled = 0;
    let pStream = METER_SPLIT && !resume ? yield* openParallelS2(ref, width, height, nOut, libjxl, finalSingle ? null : cache, earlyMin, undefined, useBnd) : null;
    if (pStream && finalSingle) {
      if (refCache?.arena) { releaseReferenceArena(refCache.arena); refCache.arena = null; }
      dropMetricPool();
    }
    if (!resume && !tr && !hit && !bnd && earlyMin !== undefined && !pStream && rebuildable(image)) {
      let filled0 = 0, filled1 = 0, pack = 0, own = 0, done0 = false, done1 = false;
      const st0 = s2Stream(ref, width, height, 1, false, libjxl, cache, false, earlyMin);
      try {
        for (let k = 0, y0 = 0; y0 < height && !st0.done; y0 = bandEdge(++k)) {
          check(signal);
          const y1 = bandEdge(k + 1), rows = y1 - y0, p = bandedRGBA(image, rows, undefined, y0, y1);
          const fillSlot = !!(slot && filled0 === y0);
          if (fillSlot) { slot.buf[0].set(p, y0 * width * 4); filled0 = y1; }
          st0.push(y0, rows, [fillSlot ? {rgba: p, fullRgba: slot.buf[0]} : p]);
          yield 0;
        }
        [pack] = st0.finish(); done0 = st0.done;
      } finally { if (leanHost) { releaseRebuildKernels(); dropTransientPools(); } st0.release(); }
      if (pack < earlyMin) return {ssimulacra2: pack, nativeScores: {package: pack, native: pack, minimum: pack}};
      const st1 = s2Stream(ref, width, height, 1, false, libjxl, cache, false, earlyMin);
      try {
        for (let k = 0, y0 = 0; y0 < height && !st1.done; y0 = bandEdge(++k)) {
          check(signal);
          const y1 = bandEdge(k + 1), rows = y1 - y0;
          const {made, skip, count} = bandSub(image, y0, y1, {rgba: false, linear: true, views: true});
          const o = bandScratch(Uint8ClampedArray, 'band-native', count * 4);
          nativeBand(made.linear, skip, count, o, 0, y0);
          const fillSlot = !!(slot && filled1 === y0);
          if (fillSlot) { slot.buf[1].set(o, y0 * width * 4); filled1 = y1; }
          st1.push(y0, rows, [fillSlot ? {rgba: o, fullRgba: slot.buf[1]} : o]);
          yield 0;
        }
        [own] = st1.finish(); done1 = st1.done;
      } finally { if (leanHost) { releaseRebuildKernels(); dropTransientPools(); } st1.release(); }
      if (slot && !done0 && !done1 && filled0 === height && filled1 === height) slot.img = tagOf(image);
      return {ssimulacra2: Math.min(pack, own), nativeScores: {package: pack, native: own, minimum: Math.min(pack, own)}};
    }
    const bandAt = (y0, y1) => {
      check(signal);
      if (hit) return [y0, y1 - y0, tr ? [trDirect ? {rgba: hit[0].subarray(y0 * width * 4, y1 * width * 4), transform: color.transform, fullRgba: hit[0]} : linBand(hit[0].subarray(y0 * width * 4, y1 * width * 4), (y1 - y0) * width)] : hit.map(b => ({rgba: b.subarray(y0 * width * 4, y1 * width * 4), fullRgba: b}))];
      if (tr) {
        const fillSlot = !!(slot && filled === y0), band = trBand(image, y0, y1, fillSlot ? (filled = y1, slot.buf[0].subarray(y0 * width * 4, y1 * width * 4)) : null);
        return [y0, y1 - y0, [fillSlot && band.rgba ? {...band, fullRgba: slot.buf[0]} : band]];
      }
      let out;
      bandedOutputs(image, y1 - y0, nativeBand, (y, r, pack, own) => {
        check(signal);
        const bytes = r * width * 4, fillSlot = !!(slot && filled === y);
        if (fillSlot) {
          const p = slot.buf[0].subarray(y * width * 4, y * width * 4 + bytes), o = slot.buf[1].subarray(y * width * 4, y * width * 4 + bytes);
          p.set(pack.subarray(0, bytes)); o.set(own.subarray(0, bytes)); filled = y + r;
          out = [y, r, [{rgba: p, fullRgba: slot.buf[0]}, {rgba: o, fullRgba: slot.buf[1]}]];
        } else {
          const p = bandScratch(Uint8ClampedArray, 'band-package', bytes), o = bandScratch(Uint8ClampedArray, 'band-native', bytes);
          p.set(pack.subarray(0, bytes)); o.set(own.subarray(0, bytes));
          out = [y, r, [p, o]];
        }
      }, y0, y1);
      return out;
    };
    try {
      for (let k = 0, y0 = 0; y0 < height && !(pStream ?? stream)?.done; y0 = bandEdge(++k)) {
        const y1 = bandEdge(k + 1);
        if (pStream) {
          if (yield* pStream.push(...bandAt(y0, y1))) continue;
          yield* pStream.release(); pStream = null; if (cache) cache._k = null; if (slot) slot.img = null; filled = 0; k = -1; continue;
        }
        const saved = yield* carried('score-band', () => {
          if (!stream) { if (leanHost && !resume) { releaseRebuildKernels(); dropTransientPools(); shrinkSharedKernels(); } stream = s2Stream(ref, width, height, nOut, resume, libjxl, cache, bnd, earlyMin); if (place) stream.restore(place); }
          if (stream.rows !== y0) throw fault('JXL_INTERNAL', 'photo-whole-rebuild:order');
          if (leanHost && !resume && !tr && !hit && !slot) {
            bandedOutputs(image, 64, nativeBand, (qy, qr, qp, qo) => {
              check(signal);
              stream.push(qy, qr, [qp, qo], null, qy + qr < y1);
              if (stream.done) return false;
            }, y0, y1);
          } else if (leanHost && !resume) {
            for (let s0 = y0; s0 < y1 && !stream.done; s0 += 64) {
              const s1 = Math.min(y1, s0 + 64), [by, br, bpics] = bandAt(s0, s1);
              stream.push(by, br, bpics, null, s1 < y1);
            }
          } else if (!hit && !tr) {
            bandedOutputs(image, y1 - y0, nativeBand, (y, r, pack, own) => {
              check(signal);
              const bytes = r * width * 4, fillSlot = !!(slot && filled === y);
              if (fillSlot) { slot.buf[0].set(pack.subarray(0, bytes), y * width * 4); slot.buf[1].set(own.subarray(0, bytes), y * width * 4); filled = y + r; }
              stream.push(y, r, fillSlot ? [{rgba: pack, fullRgba: slot.buf[0]}, {rgba: own, fullRgba: slot.buf[1]}] : [pack, own]);
            }, y0, y1);
          } else stream.push(...bandAt(y0, y1));
          return resume ? stream.save() : null;
        });
        if (saved !== PASSED && saved !== null && !stream) place = saved;
        if (!resume) yield 0;
      }
      if (pStream) {
        if (bnd) return finishStream(pStream, pStream.done ? null : slot, hit ? height : filled, image, tr, true, libjxl);
        return finishStream(yield* pStream.finish(), pStream.done ? null : slot, hit ? height : filled, image, tr, false, libjxl);
      }
      if (!stream) { stream = s2Stream(ref, width, height, nOut, resume, libjxl, cache, bnd, earlyMin); if (place) stream.restore(place); }
      return finishStream(stream, slot, hit ? height : filled, image, tr, bnd, libjxl);
    } finally { if (pStream) yield* pStream.release(); if (leanHost && !resume) { releaseRebuildKernels(); dropTransientPools(); } stream?.release(); }
  }
  const mapsInJournal = (image, want) => !image.ycbcr && !color.transform && (want?.p !== undefined || want?.margin !== undefined) &&
    !want.ssimulacra2 && !want.butteraugli && okBytes &&
    (plan ?? memoryPlan(width * height, {width, height})).banded;
  function* mapSteps(image) {
    let stream = null, place = null;
    const parts = [], open = () => { stream = s2CellStream({rgba: data}, width, height); if (place) stream.restore(place); };
    for (let y0 = 0; y0 < height; y0 += ROWS) {
      parts.push(yield* unit('map-band', () => {
        if (!stream) open();
        check(signal);
        return stream.push(y0, Math.min(ROWS, height - y0), bandedRGBA(image, ROWS, undefined, y0, y0 + ROWS));
      }, undefined, false, true));
      const saved = yield* carried('map-place', () => stream.save(), undefined, true);
      if (saved !== PASSED && !stream) place = saved;
    }
    readAll(parts.flatMap(part => part.flatMap(({sums}) => sums)));
    if (!stream) open();
    const {cells} = s2CellMap(stream.finish(parts), width, height);
    return {cells, blocks: cells.slice()};
  }
  const helped = image => image.recipe && image.lazyStrategy && offloading('score-band') && canStream(image) && (!color.transform && offloadWorkers() >= 1 || bandedPlan &&
    (color.transform ? (trDirect || pixels * 36 > cacheBytes) : (pixels > BAND_PIXELS || pixels * 36 > cacheBytes)));
  function* helpedSteps(image, libjxl = false, wantDoubt = false, minScore = undefined) {
    const tr = !!color.transform, reuse = keepOuts, bnd = wantDoubt && !libjxl && !(image?.layout || image?.recipe?.layout), useBnd = bnd;
    if (reuse && findOut(image)) return yield* streamedSteps(image, libjxl, wantDoubt, minScore);
    const slot = reuse ? openSlot(tr) : null;
    const W = offloadWorkers(), cache = libjxl ? null : refCache;
    let pStream = METER_SPLIT && W >= 4 && !tr && sharing('score-band')
      ? yield* openParallelS2({rgba: data}, width, height, 2, libjxl, finalSingle ? null : cache, minScore, W >= 6 ? 3 : 2, useBnd) : null;
    if (pStream && finalSingle) {
      if (refCache?.arena) { releaseReferenceArena(refCache.arena); refCache.arena = null; }
      dropMetricPool();
    }
    const scoreW = Math.max(1, W - (pStream?.leased ?? 0));
    const stepRows = _adaptiveScoreBandRows(height, scoreW);
    const look = {}, count = scoreBandCount(height, stepRows), ahead = Math.min(count, scoreW + 1), tasks = new Map();
    const hasAlpha = !!image.recipe.base?.alpha;
    if (bandStorage && (bandStorage.alpha !== hasAlpha || bandStorage.count !== ahead || bandStorage.stepRows !== stepRows)) { bandStorage.destroy(); bandStorage = null; }
    bandStorage ??= scoreBandStorage(width, height, ahead, bandRecipe, hasAlpha, stepRows);
    if (bandStorage.count !== ahead) throw fault('JXL_INTERNAL', 'photo-whole-rebuild:ahead');
    const storage = bandStorage;
    const taskAt = k => {
      const y0 = _scoreBandEdgeDyn(k, height, stepRows), y1 = _scoreBandEdgeDyn(k + 1, height, stepRows), task = storage.take({data, recipe: image.recipe, look, y0, y1});
      tasks.set(k, task);
      return task;
    };
    let stream = pStream ? null : s2Stream(tr ? (trRef ?? refBand) : {rgba: data}, width, height, tr ? 1 : 2, false, libjxl, cache, useBnd, minScore);
    let finished = false, filled = 0;
    try {
      yield {offload: 'prefetch', tasks: Array.from({length: ahead}, (_, k) => taskAt(k))};
      for (let k = 0; k < count && tasks.has(k); k++) {
        const task = tasks.get(k), made = yield {offload: 'run', task};
        check(signal);
        const box = made ? (storage.receive(task, made), made) : storage.lost(task), {y0, y1} = task, rows = y1 - y0;
        tasks.delete(k);
        const activeDone = () => (pStream ?? stream)?.done;
        if (made && !activeDone() && k + ahead < count) yield {offload: 'prefetch', tasks: [taskAt(k + ahead)]};
        if (!activeDone()) {
          if (!made && tr) {
            const fillSlot = !!(slot && filled === y0);
            const band = trBand(image, y0, y1, fillSlot ? (filled = y1, slot.buf[0].subarray(y0 * width * 4, y1 * width * 4)) : null);
            stream.push(y0, rows, [fillSlot && band.rgba ? {...band, fullRgba: slot.buf[0]} : band]);
          } else {
            if (!made) bandedOutputs(image, rows, nativeBand, null, y0, y1, {package: box.pack, native: box.own});
            const fillSlot = !!(slot && filled === y0);
            if (fillSlot) { slot.buf[0].set(box.pack, y0 * width * 4); if (!tr) slot.buf[1].set(box.own, y0 * width * 4); filled = y1; }
            const pics = tr ? [fillSlot && trDirect ? {rgba: box.pack, transform: color.transform, fullRgba: slot.buf[0]} : linBand(box.pack, rows * width, 'hl')]
              : fillSlot ? [{rgba: box.pack, fullRgba: slot.buf[0]}, {rgba: box.own, fullRgba: slot.buf[1]}] : [box.pack, box.own];
            if (pStream) {
              if (!(yield* pStream.push(y0, rows, pics))) {
                yield* pStream.release(); pStream = null; if (cache) cache._k = null;
                stream = s2Stream({rgba: data}, width, height, 2, false, libjxl, cache, useBnd, minScore);
                if (slot && filled === y1) {
                  for (let j = 0; j <= k; j++) {
                    const jy0 = _scoreBandEdgeDyn(j, height, stepRows), jy1 = _scoreBandEdgeDyn(j + 1, height, stepRows);
                    stream.push(jy0, jy1 - jy0, [{rgba: slot.buf[0].subarray(jy0 * width * 4, jy1 * width * 4), fullRgba: slot.buf[0]}, {rgba: slot.buf[1].subarray(jy0 * width * 4, jy1 * width * 4), fullRgba: slot.buf[1]}]);
                  }
                } else {
                  for (let j = 0; j < k; j++) {
                    const jy0 = _scoreBandEdgeDyn(j, height, stepRows), jy1 = _scoreBandEdgeDyn(j + 1, height, stepRows);
                    bandedOutputs(image, jy1 - jy0, nativeBand, (by, br, bp, bo) => stream.push(by, br, [bp, bo]), jy0, jy1);
                  }
                  stream.push(y0, rows, pics);
                }
              }
            } else {
              stream.push(y0, rows, pics);
            }
          }
        }
        storage.release(box);
        if (!made && !activeDone() && k + ahead < count) yield {offload: 'prefetch', tasks: [taskAt(k + ahead)]};
      }
      let out;
      if (pStream) {
        out = bnd ? finishStream(pStream, pStream.done ? null : slot, filled, image, tr, true, libjxl)
          : finishStream(yield* pStream.finish(), pStream.done ? null : slot, filled, image, tr, false, libjxl);
      } else {
        out = finishStream(stream, slot, filled, image, tr, bnd, libjxl);
      }
      finished = true;
      return out;
    } finally {
      if (pStream) yield* pStream.release();
      stream?.release(); tasks.clear();
      if (!finished) { storage.destroy(); bandStorage = null; }
    }
  }
  function* multiZoneSteps(images, yOnly = false) {
    if (!images?.length || color.transform || !offloading('score-band') || offloadWorkers() < 1 || journaling()) return null;
    if (!images.every(img => img?.recipe && img.lazyStrategy && img.rates && !img.recipe.base?.alpha && canStream(img))) return null;
    const gpuCells = hasActiveDevice() && !leftDevice('s2-cells', pixels) && !trialDue('s2-cells', pixels);
    if (gpuCells) return null;
    const W = offloadWorkers(), nScales = images.length;
    const sameBase = nScales > 1 && images.every(img =>
      img.layout === images[0].layout && img.recipe.gaborish === images[0].recipe.gaborish &&
      img.recipe.base.quantScale === images[0].recipe.base.quantScale &&
      img.recipe.base.quantFields === images[0].recipe.base.quantFields &&
      img.recipe.base.sharpness === images[0].recipe.base.sharpness &&
      img.recipe.base.cfl === images[0].recipe.base.cfl &&
      img.recipe.base.planes === images[0].recipe.base.planes);
    const stepRows = _adaptiveScoreBandRows(height, W, sameBase ? 1 : nScales);
    const bandCount = Math.ceil(height / stepRows), total = sameBase ? bandCount : nScales * bandCount;
    const ahead = Math.min(total, W + 1);
    if (bandStorage && (bandStorage.alpha || bandStorage.count !== ahead || bandStorage.stepRows !== stepRows || bandStorage.maxScales < (sameBase ? 1 : nScales))) {
      bandStorage.destroy(); bandStorage = null;
    }
    bandStorage ??= scoreBandStorage(width, height, ahead, bandRecipe, false, stepRows, sameBase ? 1 : nScales);
    if (bandStorage.count !== ahead) return null;
    const storage = bandStorage, stride = Math.ceil(width / 8), meter = meterThreeOn();
    const streams = images.map(() => s2CellStream({rgba: data}, width, height, yOnly, false, true, meter));
    const s2cOpt = {yOnly: !!yOnly, meter, terms: streams[0].termsId};
    const looks = images.map(() => ({}));
    const extraOptions = sameBase ? images.map(img => img.recipe.options) : null;
    const order = [];
    if (sameBase) for (let k = 0; k < bandCount; k++) order.push(k);
    else for (let k = 0; k < bandCount; k++) for (let s = 0; s < nScales; s++) order.push([s, k]);
    const ready = Array.from({length: nScales}, () => new Array(bandCount));
    const nextFeed = new Int32Array(nScales);
    const flushScale = s => {
      let k = nextFeed[s];
      while (k < bandCount && ready[s][k]) {
        streams[s].pushBand(ready[s][k]);
        ready[s][k] = null;
        k++;
      }
      nextFeed[s] = k;
    };
    let localMultiPlanes = null, localPackBuf = null, inLocal = false;
    const inFlight = [], fallback = [];
    let nextIdx = 0, callerAllowed = !callerIsSlow(), callerSum = 0, callerN = 0, helperSum = 0, helperN = 0;
    const refill = () => {
      const added = [];
      while (inFlight.length < ahead && nextIdx < total) {
        const idx = nextIdx++;
        if (sameBase) {
          const k = order[idx], y0 = k * stepRows, y1 = Math.min(height, y0 + stepRows);
          const task = storage.take({data, recipe: images[0].recipe, look: looks[0], y0, y1, rated: true, s2c: s2cOpt, extraOptions});
          inFlight.push({k, task});
          added.push(task);
        } else {
          const [s, k] = order[idx], y0 = k * stepRows, y1 = Math.min(height, y0 + stepRows);
          const task = storage.take({data, recipe: images[s].recipe, look: looks[s], y0, y1, rated: true, s2c: s2cOpt});
          inFlight.push({s, k, task});
          added.push(task);
        }
      }
      return added;
    };
    function* finishOne(idx, made) {
      const item = inFlight.splice(idx, 1)[0], {k, task} = item;
      const {y0, y1} = task, rows = y1 - y0, rateLen = stride * Math.ceil(rows / 8);
      if (sameBase) {
        const ok = made?.ratesList?.length === nScales && made?.s2cParts?.length === nScales &&
          made.ratesList.every(r => r instanceof Float64Array && r.length === rateLen) && made.s2cParts.every(part => s2cPartMatches(part, s2cOpt));
        const box = made && ok ? (storage.receive(task, made), made) : storage.lost(task);
        if (made && ok) {
          for (let s = 0; s < nScales; s++) {
            images[s].rates.set(made.ratesList[s], (y0 / 8) * stride);
            ready[s][k] = made.s2cParts[s];
            flushScale(s);
          }
          if (made.workMs > 0) { helperSum += made.workMs; helperN++; }
        } else if (inLocal) {
          fallback.push(k);
        } else {
          yield* runLocalBatched(k, false);
        }
        storage.release(box);
      } else {
        const s = item.s, image = images[s], rated = made?.rates instanceof Float64Array && made.rates.length === rateLen && s2cPartMatches(made.s2cPart, s2cOpt);
        const box = made && rated ? (storage.receive(task, made), made) : storage.lost(task);
        if (made && rated) {
          image.rates.set(made.rates, (y0 / 8) * stride);
          ready[s][k] = made.s2cPart;
          if (made.workMs > 0) { helperSum += made.workMs; helperN++; }
        } else if (inLocal) {
          fallback.push([s, k]);
        } else {
          yield* runLocalSingle(s, k, false);
        }
        storage.release(box);
        if (made && rated) flushScale(s);
      }
      const more = refill();
      if (more.length) yield {offload: 'prefetch', tasks: more};
    }
    function* drainReady() {
      while (inFlight.length > 0) {
        const hit = yield {offload: 'race', tasks: inFlight.map(x => x.task), poll: true};
        if (!hit) break;
        yield* finishOne(hit.idx, hit.result);
      }
    }
    function* waitOne() {
      const hit = yield {offload: 'race', tasks: inFlight.map(x => x.task)};
      let idx = 0, result;
      if (hit && typeof hit.idx === 'number') { idx = hit.idx; result = hit.result; }
      else result = yield {offload: 'run', task: inFlight[0].task};
      yield* finishOne(idx, result);
    }
    function* runLocalBatched(k, allowDrain = true) {
      const y0 = k * stepRows, y1 = Math.min(height, y0 + stepRows), rows = y1 - y0, bytes = rows * width * 4;
      let cpuMs = 0, t0 = performance.now();
      const s2Ref = s2CellBandRef(data.subarray(y0 * width * 4, y1 * width * 4), width, height, y0, y1, !!yOnly, meter);
      cpuMs += performance.now() - t0;
      yield {await: turn()};
      check(signal);
      if (allowDrain) yield* drainReady();
      let localPlaneRows = null;
      if (!images[0].recipe.base.planes && images[0].recipe.gaborish) {
        t0 = performance.now();
        const [by0, by1] = reconstructionRows(images[0], y0, y1), origin = by0 * 8, rH = Math.min(height, by1 * 8) - origin;
        const from = Math.max(0, origin - 8), to = Math.min(height, origin + rH + 8), Wp = stride * 8;
        const need = Wp * Math.ceil((to - from) / 8) * 8;
        if (!localMultiPlanes || localMultiPlanes[0].length < need) localMultiPlanes = [0, 1, 2].map(() => new Float64Array(need));
        const gp = gaborishPlanes(data.subarray(from * width * 4, to * width * 4), width, to - from, images[0].recipe.gaborish, localMultiPlanes);
        const bandPlanes = gp.map(p => p.subarray((origin - from) * Wp));
        localPlaneRows = () => ({planes: bandPlanes, top: origin, stride: Wp});
        cpuMs += performance.now() - t0;
        yield {await: turn()};
        check(signal);
        if (allowDrain) yield* drainReady();
      }
      if (!localPackBuf || localPackBuf.length < bytes) localPackBuf = new Uint8Array(bytes);
      for (let s = 0; s < nScales; s++) {
        t0 = performance.now();
        const img = localPlaneRows
          ? layoutPicture({...images[s].recipe.base, planeRows: localPlaneRows}, width, height, images[s].layout, {...images[s].recipe.options, rated: true, ratesOut: images[s].rates}, false)
          : images[s];
        bandedOutputs(img, stepRows, null, (_y, _r, pack) => { localPackBuf.set(pack.subarray(0, bytes)); }, y0, y1);
        cpuMs += performance.now() - t0;
        yield {await: turn()};
        check(signal);
        if (allowDrain) yield* drainReady();
        t0 = performance.now();
        ready[s][k] = s2CellBandWithRef(s2Ref, localPackBuf.subarray(0, bytes));
        flushScale(s);
        cpuMs += performance.now() - t0;
        if (s + 1 < nScales) { yield {await: turn()}; check(signal); if (allowDrain) yield* drainReady(); }
      }
      return cpuMs;
    }
    function* runLocalSingle(s, k, allowDrain = true) {
      const y0 = k * stepRows, y1 = Math.min(height, y0 + stepRows), rows = y1 - y0, bytes = rows * width * 4;
      if (!localPackBuf || localPackBuf.length < bytes) localPackBuf = new Uint8Array(bytes);
      let t0 = performance.now();
      bandedOutputs(images[s], stepRows, null, (_y, _r, pack) => { localPackBuf.set(pack.subarray(0, bytes)); }, y0, y1);
      let cpuMs = performance.now() - t0;
      yield {await: turn()};
      check(signal);
      if (allowDrain) yield* drainReady();
      t0 = performance.now();
      ready[s][k] = s2CellBand(data.subarray(y0 * width * 4, y1 * width * 4), localPackBuf.subarray(0, bytes), width, height, y0, y1, !!yOnly, meter);
      flushScale(s);
      cpuMs += performance.now() - t0;
      return cpuMs;
    }
    let finished = false;
    try {
      const init = refill();
      if (init.length) yield {offload: 'prefetch', tasks: init};
      while (inFlight.length > 0 || nextIdx < total) {
        check(signal);
        yield* drainReady();
        if (callerAllowed && nextIdx < total && inFlight.length >= W) {
          yield {await: turn()};
          check(signal);
          yield* drainReady();
          if (callerAllowed && nextIdx < total && inFlight.length >= W) {
            const idx = nextIdx++;
            inLocal = true;
            let dt;
            try { dt = sameBase ? yield* runLocalBatched(order[idx], true) : yield* runLocalSingle(order[idx][0], order[idx][1], true); }
            finally { inLocal = false; }
            callerSum += dt; callerN++;
            while (fallback.length) {
              const fb = fallback.shift();
              if (sameBase) yield* runLocalBatched(fb, false);
              else yield* runLocalSingle(fb[0], fb[1], false);
            }
            if (helperN >= W && noteCallerPace(callerSum / callerN, helperSum / helperN)) callerAllowed = false;
          }
          yield {await: turn()};
          check(signal);
          yield* drainReady();
        } else if (inFlight.length > 0) {
          yield* waitOne();
          if (callerAllowed && callerN >= 1 && helperN >= W && noteCallerPace(callerSum / callerN, helperSum / helperN)) callerAllowed = false;
        } else {
          const more = refill();
          if (more.length) yield {offload: 'prefetch', tasks: more};
          else break;
        }
      }
      const answers = streams.map(st => st.finish(null));
      finished = true;
      return answers;
    } finally {
      inFlight.length = 0; localMultiPlanes = null; localPackBuf = null;
      if (callerN > 0) { dropTransientPools(); releaseRebuildKernels(); }
      if (!finished) { storage.destroy(); bandStorage = null; }
    }
  }
  function* zoneSteps(image, yOnly = false) {
    if (!(image.recipe && image.lazyStrategy && image.rates && !color.transform && offloading('score-band') && offloadWorkers() >= 1 &&
        canStream(image) && !journaling())) return null;
    const W = offloadWorkers(), stepRows = _adaptiveScoreBandRows(height, W);
    const count = Math.ceil(height / stepRows);
    const gpuCells = hasActiveDevice() && !leftDevice('s2-cells', pixels) && !trialDue('s2-cells', pixels);
    const ahead = Math.min(count, W + 1), look = {};
    const hasAlpha = !!image.recipe.base?.alpha;
    if (bandStorage && (bandStorage.alpha !== hasAlpha || bandStorage.count !== ahead || bandStorage.stepRows !== stepRows)) { bandStorage.destroy(); bandStorage = null; }
    bandStorage ??= scoreBandStorage(width, height, ahead, bandRecipe, hasAlpha, stepRows);
    if (bandStorage.count !== ahead) return null;
    const storage = bandStorage, stride = Math.ceil(width / 8);
    const meter = meterThreeOn();
    const stream = gpuCells ? null : s2CellStream({rgba: data}, width, height, yOnly, false, true, meter);
    const s2cOpt = stream ? {yOnly: !!yOnly, meter, terms: stream.termsId} : null;
    if (stream) {
      const ready = new Array(count);
      let nextFeed = 0, localPackBuf = null;
      const flush = () => {
        while (nextFeed < count && ready[nextFeed]) {
          stream.pushBand(ready[nextFeed]);
          ready[nextFeed] = null;
          nextFeed++;
        }
      };
      const inFlight = [], fallback = [];
      let nextK = 0, inLocal = false, callerAllowed = !callerIsSlow(), callerSum = 0, callerN = 0, helperSum = 0, helperN = 0;
      const refill = () => {
        const added = [];
        while (inFlight.length < ahead && nextK < count) {
          const k = nextK++, y0 = k * stepRows, y1 = Math.min(height, y0 + stepRows);
          const task = storage.take({data, recipe: image.recipe, look, y0, y1, rated: true, s2c: s2cOpt});
          inFlight.push({k, task});
          added.push(task);
        }
        return added;
      };
      function* finishOne(idx, made) {
        const {k, task} = inFlight.splice(idx, 1)[0];
        const {y0, y1} = task, rows = y1 - y0, rated = made?.rates instanceof Float64Array && made.rates.length === stride * Math.ceil(rows / 8) && s2cPartMatches(made.s2cPart, s2cOpt);
        const box = made && rated ? (storage.receive(task, made), made) : storage.lost(task);
        if (made && rated) {
          image.rates.set(made.rates, (y0 / 8) * stride);
          ready[k] = made.s2cPart;
          if (made.workMs > 0) { helperSum += made.workMs; helperN++; }
        } else if (inLocal) {
          fallback.push(k);
        } else {
          yield* runLocal(k, false);
        }
        storage.release(box);
        if (made && rated) flush();
        const more = refill();
        if (more.length) yield {offload: 'prefetch', tasks: more};
      }
      function* drainReady() {
        while (inFlight.length > 0) {
          const hit = yield {offload: 'race', tasks: inFlight.map(x => x.task), poll: true};
          if (!hit) break;
          yield* finishOne(hit.idx, hit.result);
        }
      }
      function* waitOne() {
        const hit = yield {offload: 'race', tasks: inFlight.map(x => x.task)};
        let idx = 0, result;
        if (hit && typeof hit.idx === 'number') { idx = hit.idx; result = hit.result; }
        else result = yield {offload: 'run', task: inFlight[0].task};
        yield* finishOne(idx, result);
      }
      function* runLocal(k, allowDrain = true) {
        const y0 = k * stepRows, y1 = Math.min(height, y0 + stepRows), rows = y1 - y0, bytes = rows * width * 4;
        if (!localPackBuf || localPackBuf.length < bytes) localPackBuf = new Uint8Array(bytes);
        let t0 = performance.now();
        bandedOutputs(image, stepRows, null, (_y, _r, pack) => { localPackBuf.set(pack.subarray(0, bytes)); }, y0, y1);
        let cpuMs = performance.now() - t0;
        yield {await: turn()};
        check(signal);
        if (allowDrain) yield* drainReady();
        t0 = performance.now();
        ready[k] = s2CellBand(data.subarray(y0 * width * 4, y1 * width * 4), localPackBuf.subarray(0, bytes), width, height, y0, y1, !!yOnly, meter);
        flush();
        cpuMs += performance.now() - t0;
        return cpuMs;
      }
      let finished = false;
      try {
        const init = refill();
        if (init.length) yield {offload: 'prefetch', tasks: init};
        while (inFlight.length > 0 || nextK < count) {
          check(signal);
          yield* drainReady();
          if (callerAllowed && nextK < count && inFlight.length >= W) {
            yield {await: turn()};
            check(signal);
            yield* drainReady();
            if (callerAllowed && nextK < count && inFlight.length >= W) {
              inLocal = true;
              let dt;
              try { dt = yield* runLocal(nextK++, true); }
              finally { inLocal = false; }
              callerSum += dt; callerN++;
              while (fallback.length) yield* runLocal(fallback.shift(), false);
              if (helperN >= W && noteCallerPace(callerSum / callerN, helperSum / helperN)) callerAllowed = false;
            }
            yield {await: turn()};
            check(signal);
            yield* drainReady();
          } else if (inFlight.length > 0) {
            yield* waitOne();
            if (callerAllowed && callerN >= 1 && helperN >= W && noteCallerPace(callerSum / callerN, helperSum / helperN)) callerAllowed = false;
          } else {
            const more = refill();
            if (more.length) yield {offload: 'prefetch', tasks: more};
            else break;
          }
        }
        const answer = stream.finish(null);
        finished = true;
        return answer;
      } finally {
        inFlight.length = 0; localPackBuf = null;
        if (callerN > 0) { dropTransientPools(); releaseRebuildKernels(); }
        if (!finished) { storage.destroy(); bandStorage = null; }
      }
    }
    const tasks = new Map(), out = new Uint8ClampedArray(pixels * 4);
    const taskAt = k => {
      const y0 = k * stepRows, y1 = Math.min(height, y0 + stepRows), task = storage.take({data, recipe: image.recipe, look, y0, y1, rated: true});
      tasks.set(k, task);
      return task;
    };
    let finished = false;
    try {
      yield {offload: 'prefetch', tasks: Array.from({length: ahead}, (_, k) => taskAt(k))};
      for (let k = 0; k < count; k++) {
        const task = tasks.get(k), made = yield {offload: 'run', task};
        check(signal);
        const {y0, y1} = task, rows = y1 - y0, rated = made?.rates instanceof Float64Array && made.rates.length === stride * Math.ceil(rows / 8);
        tasks.delete(k);
        const box = made && rated ? (storage.receive(task, made), made) : storage.lost(task);
        if (made && rated) {
          image.rates.set(made.rates, (y0 / 8) * stride);
          out.set(box.pack.subarray(0, rows * width * 4), y0 * width * 4);
        } else {
          bandedOutputs(image, stepRows, null, null, y0, y1, {package: box.pack, native: box.own});
          out.set(box.pack.subarray(0, rows * width * 4), y0 * width * 4);
        }
        storage.release(box);
        if (k + ahead < count) yield {offload: 'prefetch', tasks: [taskAt(k + ahead)]};
      }
      finished = true;
      return out;
    } finally {
      tasks.clear();
      if (!finished) { storage.destroy(); bandStorage = null; }
    }
  }
  zoneSteps.multi = multiZoneSteps;
  const cpuOnly = (image, want) => canStream(image) && plainS2(want) && (want.arithmetic ?? 'binary64') === 'binary64';
  const cpuLook = function* (image, want) {
    const bnd = !!(want?.doubt && !want.exact);
    return helped(image) ? yield* timedSteps('helper-score', helpedSteps(image, false, bnd, want?.minScore))
      : streamsInJournal(image, want) ? yield* timedSteps('band-score', streamedSteps(image, false, bnd, want?.minScore))
      : cpuScores(image, want);
  };
  const libjxlStreams = !(typeof __RAPIER_JXL_LIBJXL_S2__ === 'undefined' || __RAPIER_JXL_LIBJXL_S2__ === true) ? () => false : (image, want) => !refused && canStream(image) && plainS2(want) && want.arithmetic === 'libjxl';
  const helperReading = (image, want) => plainS2(want) &&
    (((typeof __RAPIER_JXL_LIBJXL_S2__ === 'undefined' || __RAPIER_JXL_LIBJXL_S2__ === true) && (want.arithmetic ?? 'binary64') === 'libjxl') || !want.doubt) && helped(image);
  let noMaps = false;
  const gpuRebuildMap = () => !leftDevice('photo-rebuild', pixels) && !trialDue('photo-rebuild', pixels);
  const gpuCellsMap = () => !leftDevice('s2-cells', pixels) && !leftDevice('cell-map', pixels);
  const mapRoute = (image, want) => (want?.p !== undefined || want?.margin !== undefined) && !want.ssimulacra2 && !want.butteraugli &&
    !image.ycbcr && !color.transform && okBytes &&
    ((phoneGpuOn() && !!image?._ipPacked) || (!journaling() && !refused && !noMaps && (rebuildable(image) || !!image.lazyStrategy) && (gpuRebuildMap() || gpuCellsMap())));
  const deviceMap = function* (image) {
    const rows = auditRows();
    constants ??= xybKernelConstants(DEFAULT_OPSIN.inverseMatrix.map(Math.fround), DEFAULT_OPSIN.opsinBiases, 255);
    let submitted;
    const request = {kind: 'photo-rebuild', image, rebuild: rebuildPicture, kernels: rebuildKernels(), constants, native: NATIVE,
      held: rebuildHeld, band: rows, keep: true, cells: {reference: data, width, height, held: cellsHeld},
      submitted: new Promise(done => { submitted = done; })};
    request.onSubmit = submitted;
    const pending = yield {gpu: request, later: true};
    if (!pending) { noMaps = true; return null; }
    let pictures = null;
    const answer = Promise.resolve(pending).then(value => (pictures = value), () => (pictures = null));
    yield {await: Promise.race([request.submitted, answer])};
    const expected = timed('audit-rows', () => expect(image, rows));
    settleCheck();
    yield {await: answer};
    if (!pictures?.rgba && !pictures?.band) return null;
    if (!(audit(pictures, expected) <= 1)) { refused = true; traced('refuse:audit-rows', 0); yield {gpu: {kind: 'refuse'}}; return null; }
    if (!pictures.cells) return null;
    const {cells} = s2CellMap(pictures.cells, width, height);
    return {cells, blocks: cells.slice()};
  };
  const cpuRebuildGpuCells = function* (ready, want) {
    const rgba = bandedRGBA(ready, ROWS);
    const req = {gpu: {kind: 's2-cells', reference: data, decoded: rgba, width, height, held: cellsHeld}};
    if (trialDue('cell-map', pixels) || trialDue('s2-cells', pixels)) {
      const from = trialGeneration(), t0 = performance.now(), sums = yield req, t1 = performance.now();
      if (!sums) { noMaps = true; return cpuScores(ready, want); }
      const {cells} = s2CellMap(sums, width, height), own = cpuScores(ready, want);
      if (!(cells.length === own.cells?.length && cells.every((v, k) => v === own.cells[k]))) { refused = true; traced('refuse:cell-map', 0); }
      else trialRecord('cell-map', pixels, t1 - t0, performance.now() - t1, from);
      return own;
    }
    const sums = yield req;
    if (!sums) { noMaps = true; return cpuScores(ready, want); }
    const {cells} = s2CellMap(sums, width, height);
    return {cells, blocks: cells.slice()};
  };
  const mapLook = function* (image, want) {
    if (phoneGpuOn() && image?._ipPacked) {
      const gpuSums = !noMaps ? yield {gpu: {kind: 'phone-rebuild-cells', image, reference: data, yOnly: false, held: cellsHeld}} : null;
      if (!gpuSums) noMaps = true;
      const sums = gpuSums ?? ipRebuildCells(image, {rgba: data}, false);
      const {cells} = s2CellMap(sums, width, height);
      return {cells, blocks: cells.slice()};
    }
    const ready = rebuildable(image) ? image : materialize(image);
    if (!rebuildable(ready)) return cpuScores(ready, want);
    if (!gpuRebuildMap()) return yield* cpuRebuildGpuCells(ready, want);
    if (!trialDue('cell-map', pixels)) return (yield* deviceMap(ready)) ?? cpuScores(ready, want);
    const from = trialGeneration(), t0 = performance.now(), made = yield* deviceMap(ready), t1 = performance.now();
    const own = cpuScores(ready, want);
    if (made && !(made.cells.length === own.cells?.length && made.cells.every((v, k) => v === own.cells[k]))) { refused = true; traced('refuse:cell-map', 0); }
    else if (made) trialRecord('cell-map', pixels, t1 - t0, performance.now() - t1, from);
    return own;
  };
  const mapLookMany = function* (images, want) {
    const out = [], maxChunk = Math.max(1, Math.floor((32 * 1024 * 1024) / Math.max(4, pixels * 4)));
    for (let i = 0; i < images.length; i += maxChunk) {
      const chunk = images.slice(i, i + maxChunk), rgbas = [], readies = [];
      for (const img of chunk) {
        const ready = rebuildable(img) ? img : materialize(img);
        if (!rebuildable(ready)) {
          for (const item of images.slice(i)) {
            const single = rebuildable(item) ? item : materialize(item);
            out.push(cpuScores(single, want));
          }
          return out;
        }
        rgbas.push(bandedRGBA(ready, ROWS));
        readies.push(ready);
      }
      const req = {gpu: {kind: 's2-cells', reference: data, decodedList: rgbas, width, height, held: cellsHeld}};
      if (trialDue('cell-map', pixels) || trialDue('s2-cells', pixels)) {
        const from = trialGeneration(), t0 = performance.now(), sumsList = yield req, t1 = performance.now();
        if (!sumsList) {
          noMaps = true;
          for (const ready of readies) out.push(cpuScores(ready, want));
          continue;
        }
        const ownList = readies.map(ready => cpuScores(ready, want));
        trialRecord('cell-map', pixels, t1 - t0, performance.now() - t1, from);
        out.push(...ownList);
        continue;
      }
      const sumsList = yield req;
      if (!sumsList) {
        noMaps = true;
        for (const ready of readies) out.push(cpuScores(ready, want));
        continue;
      }
      for (const sums of sumsList) {
        const {cells} = s2CellMap(sums, width, height);
        out.push({cells, blocks: cells.slice()});
      }
    }
    return out;
  };
  const cpuRoute = (image, want) => refused || image.ycbcr || color.transform || !plainS2(want) || (want.arithmetic ?? 'binary64') !== 'binary64';
  const started = new WeakMap();
  const startLook = function* (image, want) {
    constants ??= xybKernelConstants(DEFAULT_OPSIN.inverseMatrix.map(Math.fround), DEFAULT_OPSIN.opsinBiases, 255);
    const s2 = (want.doubt || !s2Checked) && s2Ok && !s2Refused ? {held: s2Held, get tables() { return s2Tables ??= s2DeviceTables(gaussianCoefficients(GAUSS)); }, reference: data, width, height} : null;
    const rows = auditRows(), keep = !!(want.doubt && s2 && s2Checked);
    let submitted;
    const request = {kind: 'photo-rebuild', image, rebuild: rebuildPicture, get kernels() { return rebuildKernels(); }, constants, native: NATIVE,
      held: rebuildHeld, band: rows, keep, ...(s2 && {s2}), submitted: new Promise(done => { submitted = done; })};
    request.onSubmit = submitted;
    const t0 = performance.now();
  return {image, want, s2, rows, request, t0, from: trialGeneration(), pending: yield {gpu: request, later: true}};
  };
  const finishLook = function* ({image, want, s2, rows, request, t0, from, pending}) {
    if (!pending) return yield* cpuLook(image, want);
    const answer = Promise.resolve(pending);
    let tried = null, resolved;
    const safeAnswer = answer.then(value => (resolved = value), () => (resolved = null));
    if (trialDue('photo-rebuild', width * height)) {
      yield {await: safeAnswer};
      const t1 = performance.now(), ok = !!(resolved?.rgba || resolved?.px), sliced = ok ? cpuSlice(image, want) : null;
      if (!ok) return yield* cpuLook(image, want);
      if (sliced === null) {
        tried = yield* cpuLook(image, want);
        if (!trialRecord('photo-rebuild', width * height, t1 - t0, performance.now() - t1, from)) return tried;
      } else if (!trialRecord('photo-rebuild', width * height, t1 - t0, sliced, from)) return yield* cpuLook(image, want);
    }
    yield {await: Promise.race([request.submitted, safeAnswer])};
    const expected = timed('audit-rows', () => expect(image, rows));
    settleCheck();
    let pictures = yield {await: safeAnswer};
    if (!pictures?.rgba && !pictures?.px) return tried ?? (yield* cpuLook(image, want));
    if (!(audit(pictures, expected) <= 1)) { refused = true; traced('refuse:audit-rows', 0); yield {gpu: {kind: 'refuse'}}; return tried ?? (yield* cpuLook(image, want)); }
    const range = (answer, o) => answer && !answer.flagged && answer.sums[o] ? s2Interval(answer.sums[o], answer.sizes) : null;
    let scores = null;
    if (s2) {
      const ranges = [0, 1].map(o => range(pictures.s2, o));
      if (ranges.every(Boolean)) scores = s2Scores(Math.min(...ranges.map(r => r[0])), Math.min(...ranges.map(r => r[1])));
    }
    if (scores && want.doubt && s2Checked) return scores;
    if (!pictures.rgba) {
      const t0 = tracing() ? performance.now() : 0;
      pictures = yield {await: pictures.readAll()};
      if (t0) traced('device-readback', performance.now() - t0);
    }
    if (scores && !tried && !s2Checked && s2Later && want.doubt && !journaling()) {
      s2Checked = true; s2Pending = {image, want, pictures: {rgba: pictures.rgba, native: pictures.native}, scores};
      return scores;
    }
    device = pictures;
    try {
      const exact = tried ?? cpuScores(image, want);
      keepDevice(image, pictures);
      if (scores) {
        s2Checked = true;
        if (!(Math.abs(exact.ssimulacra2 - scores.ssimulacra2) <= scores.doubt.ssimulacra2)) s2Refused = true;
      }
      return exact;
    } finally { device = null; }
    };
  const rawMeasure = (image, want) => helperReading(image, want) ? timedSteps('helper-score', helpedSteps(image, (want.arithmetic ?? 'binary64') === 'libjxl', false, want?.minScore))
    : libjxlStreams(image, want) ? timedSteps('band-score', streamedSteps(image, true, false, want?.minScore))
    : mapRoute(image, want) ? timedSteps('device-maps', mapLook(image, want))
    : cpuRoute(image, want)
    ? (tracing() && traced('cpu-route:' + (refused ? 'refused' : image.ycbcr ? 'ycbcr' : color.transform ? 'transform' : !want?.ssimulacra2 ? 'no-s2'
      : want.butteraugli ? 'butteraugli' : want.p !== undefined ? 'p' : want.margin !== undefined ? 'margin' : 'arithmetic'), 0),
      (refused || color.transform) && cpuOnly(image, want) ? cpuLook(image, want) : cpuScores(image, want)) : (function* () {
      if (leftDevice('photo-rebuild', width * height)) return yield* cpuLook(image, want);
      const look = started.get(image);
      if (look?.want === want) { started.delete(image); return yield* finishLook(look); }
      return yield* finishLook(yield* startLook(image, want));
    })();
  const measure = (image, want) => {
    const canMemo = !journaling() && plainS2(want) && (want.arithmetic ?? 'binary64') === 'binary64';
    const tag = canMemo ? tagOf(image) : null;
    const mKey = typeof tag === 'string' ? tag + (want.doubt && !want.exact ? ':d' : ':e') : null;
    if (mKey && s2Memo.has(mKey)) {
      const hit = s2Memo.get(mKey);
      if (want.minScore === undefined || hit.ssimulacra2 >= want.minScore) return hit;
    }
    const raw = rawMeasure(image, want);
    if (!mKey || want.minScore !== undefined) return raw;
    if (typeof raw?.next === 'function') return (function* () {
      const val = yield* raw;
      if (val && Number.isFinite(val.ssimulacra2) && !s2Pending) s2Memo.set(mKey, val);
      return val;
    })();
    if (raw && Number.isFinite(raw.ssimulacra2) && !s2Pending) s2Memo.set(mKey, raw);
    return raw;
  };
  return {
    pin(image, set) { if (set && keepOuts) pinned = image ? tagOf(image) : null; return keepOuts && !!findOut(image); },
    *measureMany(images, want) {
      if (!images.length) return [];
      const canBatch = !journaling() && !refused && !noMaps && !color.transform && okBytes &&
        (want?.p !== undefined || want?.margin !== undefined) && !want.ssimulacra2 && !want.butteraugli &&
        !(phoneGpuOn() && images[0]?._ipPacked) &&
        !gpuRebuildMap() && gpuCellsMap() && images.every(img => !img.ycbcr && (rebuildable(img) || !!img.lazyStrategy));
      if (canBatch) return yield* timedSteps('device-maps', mapLookMany(images, want));
      const out = [];
      for (const img of images) {
        const val = measure(img, want);
        out.push(typeof val?.next === 'function' ? yield* val : val);
      }
      return out;
    },
    *measureSteps(image, want) {
      if (phoneGpuOn() && image?._ipPacked && mapRoute(image, want)) return yield* timedSteps('device-maps', mapLook(image, want));
      if (journaling() && streamsInJournal(image, want)) return yield* timedSteps('band-score', streamedSteps(image));
      if (journaling() && mapsInJournal(image, want)) return yield* mapSteps(image);
      const value = measure(image, want);
      return typeof value?.next === 'function' ? yield* value : value;
    },
    measure,
    *begin(image, want) {
      if (helperReading(image, want) || libjxlStreams(image, want) || cpuRoute(image, want) || leftDevice('photo-rebuild', width * height) || started.has(image)) return;
      started.set(image, yield* startLook(image, want));
    },
    zoneSteps,
    later() { s2Later = true; },
    prepareSettle(singleRead = false) {
      bandStorage?.destroy(); bandStorage = null;
      if (singleRead) {
        finalSingle = true;
        if (refCache?.arena) { releaseReferenceArena(refCache.arena); refCache.arena = null; }
        if (refCache) { refCache._b = refCache._k = null; refCache.length = 0; }
        dropMetricPool();
      }
    },
    settle: settleCheck,
    beforeWrite() {
      bandStorage?.destroy(); bandStorage = null;
      for (let i = 0; i < outs.length; i++) if (outs[i] && (!pinned || outs[i].img !== pinned)) outs[i] = null;
      if (refCache) refCache._b = refCache._k = refCache._i = null;
      if (pixels > 2097152 && !journaling()) releaseRebuildKernels();
    },
    dropRef() {
      if (refCache?.arena) { releaseReferenceArena(refCache.arena); refCache.arena = null; refCache.ready = 0; }
      if (refCache) refCache._b = refCache._k = refCache._i = null;
      if (pixels > 2097152) dropMetricPool();
    },
    trim(allOuts = false) {
      bandStorage?.destroy(); bandStorage = null;
      if (allOuts) { if (keepOuts) recycleOuts(outs); outs = [null, null]; pinned = null; }
      else for (let i = 0; i < outs.length; i++) if (outs[i] && (!pinned || outs[i].img !== pinned)) outs[i] = null;
    },
    destroy() { s2Memo.clear(); s2Pending = null; cpu?.destroy(); cpu = null; bandStorage?.destroy(); bandStorage = null; probe32 = null; if (keepOuts) recycleOuts(outs); outs = [null, null]; pinned = null; if (leanHost || pixels > 2097152) { releaseRebuildKernels(); dropTransientPools(); } if (refCache?.arena) { releaseReferenceArena(refCache.arena); refCache.arena = null; } if (refCache) { refCache._b = refCache._k = null; refCache.length = 0; } s2Held.state?.release(); cellsHeld.release?.(); rebuildHeld.release?.(); },
  };
}

export const wholeRebuildMeasure = /* @__PURE__ */ (() => Object.assign((data, width, height, color, signal, plan) => rebuildMeasure(data, width, height, color, signal, plan), {[Symbol.for('rapier-jxl.whole-rebuild')]: true}))();
