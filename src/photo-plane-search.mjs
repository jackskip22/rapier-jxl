// SPDX-License-Identifier: MIT
import {xybStrategies, auditCosts, strategyRowsLayout} from './varblocks.mjs';
import {unit, journaling} from './step-journal.mjs';
import {offloading, offloadWorkers, callerIsSlow, noteCallerPace} from './offload.mjs';
import {perceptualMaskField, maskWeights} from './photo-mask.mjs';
import {trialDue, tryStage, leftDevice} from './device-trial.mjs';
import {traced, tracing} from './stage-trace.mjs';
import {planeRequest, planeMessage, planeLayoutSteps} from './photo-plane-levels.mjs';
import {strategyTeachingOptions} from './strategy-teach.mjs';
import {strategyInputs} from './varblock-core.mjs';
import {phoneGpuOn, ipPriceShapes, IP_SHAPE_IDS} from './int-phone.mjs';
import {turn} from './turn.mjs';
const check = signal => { if (signal?.aborted) throw signal.reason; };
const calcMask = base => perceptualMaskField(base.planes, base.components[0].stride, base.components[0].rows, base.planeRows && (by => base.planeRows(by * 8, by * 8 + 8))).weight;
const maskOf = base => base.maskWeight ?? (base.devicePlanes ? (base.devicePlanes.maskWeight ??= calcMask(base)) : calcMask(base));

export function* planeSearchSteps(base, width, height, options, signal, layoutOnly = false) {
  if (!(typeof __RAPIER_JXL_CAPTURE_PHOTO__ !== 'undefined' && __RAPIER_JXL_CAPTURE_PHOTO__ === true) && phoneGpuOn() && base?._ipMw) {
    options = strategyTeachingOptions(options, base);
    const search = {...options, ...(base.pooledField && {pooledField: true}), maskWeight: options.maskWeight ?? base.maskWeight};
    const input = strategyInputs(base, width, height, {...search, smallTransforms: true});
    const ids = search.ids ?? IP_SHAPE_IDS;
    let layout = null;
    if (base._ipGpu) {
      const gpuRes = yield {gpu: {kind: 'phone-price', rgba: base._ipRgba, width, height, input, searchOpts: search, cfl: base.cfl, ipMw: base._ipMw, quantFields: base.quantFields, ids, pruneRare: !!search.pruneRare, gaborish: base._ipGab, capBytes: base._ipCap}};
      check(signal);
      if (gpuRes?.layout) layout = gpuRes.layout;
    }
    if (!layout) layout = ipPriceShapes(base._ipRgba, width, height, input, search, base.cfl, base._ipMw, base.quantFields, ids, !!search.pruneRare, base._ipCap, base._ipPlanes, base._ipGab).layout;
    if (layoutOnly) return {layout};
    return {image: yield* planeLayoutSteps(base, width, height, layout, search, signal), layout};
  }
  options = strategyTeachingOptions(options, base);
  if ((typeof __RAPIER_JXL_NO_GPU__ !== 'undefined' && __RAPIER_JXL_NO_GPU__ === true) || base?._phoneCall || leftDevice('photo-block-costs', width * height))
    return layoutOnly ? {layout: yield* planeSearchLayoutSteps(base, width, height, options, signal)} : xybStrategies(base, width, height, {...options, maskWeight: options.maskWeight ?? maskOf(base), priceOnly: true, keepChosen: true});
  if (!(typeof __RAPIER_JXL_NO_GPU__ !== 'undefined' && __RAPIER_JXL_NO_GPU__ === true)) {
  const search = {...options, maskWeight: options.maskWeight ?? maskOf(base)}, request = planeRequest(base, width, height, search);
  const ask = {gpu: planeMessage(request, {kind: 'photo-block-costs', audit: answer => auditCosts(base, width, height, search, answer)})};
  if (trialDue('photo-block-costs', width * height)) {
    const searched = yield* tryStage('photo-block-costs', width * height, ask, function* () {
      return layoutOnly ? {layout: yield* planeSearchLayoutSteps(base, width, height, options, signal)}
        : xybStrategies(base, width, height, {...search, priceOnly: true, keepChosen: true});
    }, {estimate: () => costsSlice(base, width, height, search), keep: priced => fromPriced(priced)});
    check(signal);
    return searched;
  }
  return yield* fromPriced(yield ask);
  function* fromPriced(priced) {
    check(signal);
    if (priced?.costs?.certified) {
      const chosen = xybStrategies(base, width, height, {...search, costs: priced.costs, costDoubt: priced.weightDoubt || 0, chooseOnly: true});
      if (layoutOnly) return {layout: chosen.open.length ? yield* planeSearchLayoutSteps(base, width, height, options, signal) : chosen.layout};
      const layout = chosen.open.length ? xybStrategies(base, width, height, {...search, priceOnly: true, chooseOnly: true}).layout : chosen.layout;
      return {image: yield* planeLayoutSteps(base, width, height, layout, search, signal), layout};
    }
    if (layoutOnly) return {layout: yield* planeSearchLayoutSteps(base, width, height, options, signal)};
    return xybStrategies(base, width, height, {...search, priceOnly: true, keepChosen: true});
  }
  }
}
function costsSlice(base, width, height, search) {
  const rows = base.components[0].rows;
  if (rows < 64) return null;
  const t0 = performance.now();
  let ms = 0;
  for (let by = 0; by < 16; by += 8) {
    const t = performance.now();
    xybStrategies(base, width, height, {...search, priceOnly: true, chooseOnly: true, regionRows: [by, by + 8]});
    ms = (performance.now() - t) * rows / 8;
  }
  if (tracing()) traced('trial:photo-block-costs:slice', performance.now() - t0);
  return ms;
}
export function* planeSearchLayoutSteps(base, width, height, options, signal) {
  options = strategyTeachingOptions(options, base);
  const stride = base.components[0].stride, rows = base.components[0].rows, bands = [];
  const canOffload = (typeof __RAPIER_JXL_CAPTURE_PHOTO__ === 'undefined' || !__RAPIER_JXL_CAPTURE_PHOTO__) &&
    (typeof __RAPIER_JXL_UPLOAD__ === 'undefined' || !__RAPIER_JXL_UPLOAD__) && !journaling() && offloading('score-band') && offloadWorkers() >= 1;
  const sharedPlanes = typeof SharedArrayBuffer === 'function' && base.planes?.[0]?.buffer instanceof SharedArrayBuffer ? base.planes : null;
  const sourceRgba = !sharedPlanes && base.sourceRgba && base.rowsRecipe ? base.sourceRgba : null;
  const arenaOf = (input, at0) => {
    let at = at0;
    const alloc = (Type, length) => {
      const sz = Type.BYTES_PER_ELEMENT;
      at = Math.ceil(at / sz) * sz;
      const out = new Type(input, at, length);
      at += length * sz;
      return out;
    };
    const copyArr = (Type, src) => { const out = alloc(Type, src.length); out.set(src); return out; };
    const copyVal = (v, seen = new Map()) => ArrayBuffer.isView(v) ? (seen.get(v) ?? (o => (seen.set(v, o), o))(copyArr(v instanceof Uint8Array ? Uint8Array : v.constructor, v)))
      : Array.isArray(v) ? v.map(e => copyVal(e, seen)) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([key, e]) => [key, copyVal(e, seen)])) : v;
    return [alloc, copyArr, copyVal];
  };
  let computedMask = options.maskWeight ?? base.maskWeight ?? base.devicePlanes?.maskWeight ?? null;
  if (!computedMask && canOffload && sourceRgba && !options.maps && !options.costs && !options.transforms) {
    const stepBy = 32, mCount = Math.ceil(rows / stepBy), maskAhead = Math.min(mCount, offloadWorkers() + 1);
    const srcCap = 4 * width * Math.min(height, 416), inputBytes = Math.ceil((srcCap + 65536) / 16) * 16;
    const free = Array.from({length: maskAhead}, () => new ArrayBuffer(inputBytes)), tasks = new Map(), look = {};
    const hf = new Float64Array(stride * rows);
    const makeMask = k => {
      const by0 = k * stepBy, by1 = Math.min(rows, by0 + stepBy), input = free.pop(), [, , copyVal] = arenaOf(input, srcCap);
      const top = Math.max(0, by0 * 8 - 64), end = Math.min(height, by1 * 8 + 96), rowsBuf = new Uint8Array(input, 0, (end - top) * width * 4);
      rowsBuf.set(sourceRgba.subarray(top * width * 4, end * width * 4));
      const task = {kind: 'mask-band', look, input, inputBytes, rows: rowsBuf, top, width, height, stride, by0, by1, gaborish: copyVal(base.rowsRecipe)};
      tasks.set(k, task);
      return task;
    };
    let ok = true;
    try {
      yield {offload: 'prefetch', tasks: Array.from({length: maskAhead}, (_, k) => makeMask(k))};
      for (let k = 0; k < mCount; k++) {
        check(signal);
        const task = tasks.get(k) ?? makeMask(k);
        tasks.delete(k);
        const reply = yield {offload: 'run', task};
        if (reply?.hf instanceof Float64Array && reply.input instanceof ArrayBuffer && reply.input.byteLength === inputBytes) {
          free.push(reply.input);
          hf.set(reply.hf, task.by0 * stride);
        } else { ok = false; break; }
        if (k + maskAhead < mCount) yield {offload: 'prefetch', tasks: [makeMask(k + maskAhead)]};
      }
      if (ok) {
        computedMask = maskWeights(hf, stride, rows).weight;
        if (base.devicePlanes) base.devicePlanes.maskWeight = computedMask;
      }
    } finally { free.length = 0; tasks.clear(); }
  }
  const search = {...options, maskWeight: computedMask ?? maskOf(base)};
  if (canOffload && (sharedPlanes || sourceRgba) && !search.maps && !search.costs && !search.transforms) {
    const W = offloadWorkers();
    const target = Math.max(24, 4 * (W + 1));
    let stepBy = 8;
    for (const step of [16, 8]) {
      if (Math.ceil(rows / step) >= target) { stepBy = step; break; }
    }
    const count = Math.ceil(rows / stepBy), ahead = Math.min(count, W + 1);
    const srcCap = sharedPlanes ? 0 : 4 * width * Math.min(height, stepBy * 8 + 160);
    const mw = search.maskWeight, em = search.edgeMask, qf = base.quantFields, sh = base.sharpness, cfl = base.cfl;
    const bandCells = stride * stepBy, bandTiles = (cfl?.width ?? Math.ceil(stride / 8)) * Math.ceil(stepBy / 8);
    const metaBytes = (mw ? bandCells * 8 : 0) + (em ? bandCells : 0) + (qf ? bandCells * 4 : 0) + (sh ? bandCells * 2 : 0) + (cfl ? bandTiles * 2 : 0) + 65536;
    const inputBytes = Math.ceil((srcCap + metaBytes) / 16) * 16;
    const free = Array.from({length: ahead}, () => new ArrayBuffer(inputBytes)), look = {};
    const outBands = new Array(count);
    const {maskWeight: _m, edgeMask: _em, ...plainOpts} = search;
    const makeBand = k => {
      const by0 = k * stepBy, by1 = Math.min(rows, by0 + stepBy);
      const input = free.pop(), [alloc, copyArr, copyVal] = arenaOf(input, srcCap);
      let rowsBuf = new Uint8Array(input, 0, 0), top = 0, sPlanes = null, planeTop = 0;
      if (sharedPlanes) {
        planeTop = by0 * 8;
        sPlanes = sharedPlanes.map(p => p.subarray(planeTop * stride * 8, Math.min(rows * 8, by1 * 8) * stride * 8));
      } else {
        top = Math.max(0, by0 * 8 - 64);
        const end = Math.min(height, by1 * 8 + 96);
        rowsBuf = new Uint8Array(input, 0, (end - top) * width * 4);
        rowsBuf.set(sourceRgba.subarray(top * width * 4, end * width * 4));
      }
      const cflTy0 = by0 >> 3, cflTy1 = Math.min(Math.ceil(rows / 8), Math.ceil(by1 / 8));
      const cflFrom = cfl ? cflTy0 * cfl.width : 0, cflTo = cfl ? cflTy1 * cfl.width : 0;
      const cellFrom = by0 * stride, cellTo = by1 * stride;
      return {
        kind: 'shape-band', look, input, inputBytes, rows: rowsBuf, top, width, height, by0, by1,
        fieldOrigin: [0, by0, stride],
        sharedPlanes: sPlanes, planeTop,
        gaborish: !sharedPlanes && base.rowsRecipe ? copyVal(base.rowsRecipe) : null,
        base: {
          width: base.width, height: base.height, stride, fullRows: rows,
          quants: base.components.map(c => copyVal(c.quant)),
          quantScale: base.quantScale, epf: base.epf, xyb: base.xyb, ycbcr: base.ycbcr,
          quantFieldBase: base.quantFieldBase, ...(base.pooledField && {pooledField: true}),
          quantFields: qf ? copyArr(qf.constructor, qf.subarray(cellFrom, cellTo)) : null,
          sharpness: sh ? copyArr(sh.constructor, sh.subarray(cellFrom, cellTo)) : null,
          cfl: cfl ? {width: cfl.width, x: copyArr(cfl.x.constructor, cfl.x.subarray(cflFrom, cflTo)), b: copyArr(cfl.b.constructor, cfl.b.subarray(cflFrom, cflTo))} : null,
        },
        maskWeight: mw ? copyArr(Float64Array, mw.subarray(cellFrom, cellTo)) : null,
        options: copyVal(em ? {...plainOpts, edgeMask: em.subarray(cellFrom, cellTo)} : plainOpts),
      };
    };
    const inFlight = [];
    let nextBand = 0, callerAllowed = !callerIsSlow(), callerSum = 0, callerN = 0, helperSum = 0, helperN = 0;
    const refill = () => {
      const added = [];
      while (inFlight.length < ahead && nextBand < count) {
        const k = nextBand++;
        const task = makeBand(k);
        inFlight.push({k, task});
        added.push(task);
      }
      return added;
    };
    const finishOne = (idx, reply) => {
      const {k, task} = inFlight.splice(idx, 1)[0];
      if (reply?.chosen instanceof Int32Array && reply.input instanceof ArrayBuffer && reply.input.byteLength === inputBytes) {
        free.push(reply.input);
        outBands[k] = {chosen: reply.chosen, useMask: reply.useMask, pruneRare: reply.pruneRare};
        if (reply.workMs > 0) { helperSum += reply.workMs; helperN++; }
      } else {
        free.push(task.input.byteLength === inputBytes ? task.input : new ArrayBuffer(inputBytes));
        outBands[k] = xybStrategies(base, width, height, {...search, priceOnly: true, chooseOnly: true, regionRows: [task.by0, task.by1]});
      }
      const more = refill();
      return more.length ? more : null;
    };
    function* drainReady() {
      while (inFlight.length > 0) {
        const hit = yield {offload: 'race', tasks: inFlight.map(x => x.task), poll: true};
        if (!hit) break;
        const more = finishOne(hit.idx, hit.result);
        if (more) yield {offload: 'prefetch', tasks: more};
      }
    }
    function* waitOne() {
      const hit = yield {offload: 'race', tasks: inFlight.map(x => x.task)};
      let idx = 0, result;
      if (hit && typeof hit.idx === 'number') { idx = hit.idx; result = hit.result; }
      else result = yield {offload: 'run', task: inFlight[0].task};
      const more = finishOne(idx, result);
      if (more) yield {offload: 'prefetch', tasks: more};
    }
    try {
      const init = refill();
      if (init.length) yield {offload: 'prefetch', tasks: init};
      while (inFlight.length > 0 || nextBand < count) {
        check(signal);
        yield* drainReady();
        if (callerAllowed && nextBand < count && inFlight.length >= W) {
          yield {await: turn()};
          check(signal);
          yield* drainReady();
          if (callerAllowed && nextBand < count && inFlight.length >= W) {
            const own = nextBand++, by0 = own * stepBy, by1 = Math.min(rows, by0 + stepBy);
            let dt = 0, totalLen = 0, useMask = false, pruneRare = false;
            const parts = [];
            for (let r = by0; r < by1; r += 4) {
              check(signal);
              const r1 = Math.min(by1, r + 4), t0 = performance.now();
              const sub = xybStrategies(base, width, height, {...search, priceOnly: true, chooseOnly: true, regionRows: [r, r1]});
              dt += performance.now() - t0;
              parts.push(sub.chosen); totalLen += sub.chosen.length;
              useMask = sub.useMask; pruneRare = sub.pruneRare;
              if (r1 < by1) { yield {await: turn()}; check(signal); yield* drainReady(); }
            }
            if (parts.length === 1) {
              outBands[own] = {chosen: parts[0], useMask, pruneRare};
            } else {
              const merged = new Int32Array(totalLen);
              let off = 0;
              for (const p of parts) { merged.set(p, off); off += p.length; }
              outBands[own] = {chosen: merged, useMask, pruneRare};
            }
            callerSum += dt; callerN++;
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
      return strategyRowsLayout(outBands);
    } finally { free.length = 0; inFlight.length = 0; }
  }
  for (let by = 0; by < rows; by += 32) {
    check(signal);
    bands.push(yield* unit('shape-band', () => xybStrategies(base, width, height, {...search, priceOnly: true, chooseOnly: true, regionRows: [by, by + 32]})));
  }
  return strategyRowsLayout(bands);
}
