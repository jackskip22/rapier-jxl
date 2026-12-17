// SPDX-License-Identifier: MIT
import {unifiedMeterBands, unifiedMeterJoin, unifiedMeterStripMaskBytes} from './unified-meter.mjs';
import {makeStripTask, stripSpan, stripRanges, stripReplyValid, assertStripPart, orderedStripParts,
  copyStripLayout, copyStripOptions, PUSH_ROWS, TOP_LEVEL} from './unified-meter-strip-transport.mjs';
import {bandRecipe} from './photo-layout-picture.mjs';
import {callerIsSlow} from './offload.mjs';
import {turn} from './turn.mjs';

const REBUILD_ROWS = 256;
const canShareMem = () => typeof SharedArrayBuffer === 'function' && globalThis.crossOriginIsolated !== false;

export function* unifiedRebuildStrips(reference, width, height, layout, options, readRows, helpers, check, store = null, one = false, recipe = null) {
  if (!Number.isSafeInteger(helpers) || helpers < 1) throw new RangeError('unified rebuild strips: helpers');
  if (!(reference instanceof Uint8Array || reference instanceof Uint8ClampedArray) || reference.length !== width * height * 4)
    throw new TypeError('unified rebuild strips: RGBA reference');
  layout = copyStripLayout(layout, width, height);
  options = copyStripOptions({...options, keepMasks: false});
  if (layout.pyrHeight <= TOP_LEVEL || options.wantCells || options.linear || options.linearInput)
    throw new RangeError('unified rebuild strips: scalar RGBA route');
  if (one) recipe = null;
  const ranges = stripRanges(height), parts = one ? [[]] : [[], []];
  const kept = k => store?.masks[k] ?? null;
  const countAt = (y, end) => Math.min(PUSH_ROWS, end - y, REBUILD_ROWS - y % REBUILD_ROWS);
  const shareRef = !!(recipe && canShareMem());
  const taskAt = k => {
    check();
    const span = stripSpan(width, height, ranges[k].from, ranges[k].to);
    const masks = kept(k);
    if (recipe) {
      const br = bandRecipe(recipe, span.inputY0, span.inputY1);
      const needRows = !(br.sharedDct || br.sharedPlanes);
      const srcTop = needRows ? Math.max(0, br.origin - 16) : span.inputY0;
      const srcEnd = needRows ? Math.min(height, br.origin + br.base.height + 16) : span.inputY1;
      const refRows = shareRef ? null : reference.slice(srcTop * span.rowBytes, srcEnd * span.rowBytes);
      return {
        kind: 'unified-rebuild-strip', version: 1,
        width, height, from: span.from, to: span.to, inputY0: span.inputY0, inputY1: span.inputY1,
        layout, options, views: 2,
        maskLengths: masks ? masks.map(m => m.length) : [],
        wantMasks: !!store && !masks,
        ...(shareRef ? {reference} : {refRows, srcTop}),
        ...(masks && {masks}),
        needRows, srcTop, srcEnd, recipe: br,
      };
    }
    const pack = new Uint8Array(span.planeBytes), native = one ? null : new Uint8Array(span.planeBytes);
    for (let y = span.inputY0; y < span.inputY1;) {
      const count = countAt(y, span.inputY1), rows = readRows(y, count), at = (y - span.inputY0) * span.rowBytes;
      pack.set(rows.packageRows, at);
      if (native) native.set(rows.nativeRows, at);
      y += count;
    }
    return makeStripTask({...span, layout, options, referenceRows: reference.subarray(span.inputY0 * span.rowBytes, span.inputY1 * span.rowBytes),
      pictureRows: pack, ...(native && {pictureRows2: native}), masks, wantMasks: !!store && !masks});
  };
  const local = (task, k) => {
    check();
    const masks = kept(k);
    const stream = unifiedMeterBands(width, height, {...options, rows: [task.from, task.to], top: TOP_LEVEL, bandRows: PUSH_ROWS,
      ...(one ? {} : {views: 2}), ...(masks && {masks}), ...(task.wantMasks && {wantMasks: true})});
    let part;
    try {
      for (let y = stream.first; y < stream.end;) {
        const count = countAt(y, stream.end), rows = readRows(y, count);
        if (one) stream.push(y, count, rows.refRows, rows.packageRows);
        else stream.push(y, count, rows.refRows, rows.packageRows, rows.nativeRows);
        y += count;
      }
      part = stream.finish();
    } finally { stream.release(); }
    return assertStripPart(task, part);
  };
  const take = (k, part) => {
    if (store && part.masks && !kept(k)) {
      const want = unifiedMeterStripMaskBytes(width, height, ranges[k].from, ranges[k].to, options);
      if (part.masks.every((m, b) => m.length === want[b])) store.masks[k] = part.masks;
    }
    const {from, to, y, ref} = part;
    parts[0].push({from, to, y, ref, dist: part.dist, rowSums: part.rowSums, ...(part.tileRows && {tileRows: part.tileRows})});
    if (!one) parts[1].push({from, to, y, ref: ref.slice(), dist: part.dist2, rowSums: part.rowSums2, ...(part.tileRows2 && {tileRows: part.tileRows2})});
  };
  const inFlight = [], inFlightIdx = [];
  const cap = Math.min(ranges.length, helpers);
  let nextFront = 0, nextBack = ranges.length - 1;
  const dispatchNext = () => {
    const added = [];
    while (inFlight.length < cap && nextFront <= nextBack) {
      const k = nextFront++;
      const task = taskAt(k);
      inFlight.push(task);
      inFlightIdx.push(k);
      added.push(task);
    }
    return added;
  };
  const finishAt = (slot, part) => {
    const [task] = inFlight.splice(slot, 1);
    const [k] = inFlightIdx.splice(slot, 1);
    check();
    if (part === undefined || !stripReplyValid(task, part)) part = local(task, k);
    take(k, part);
    return dispatchNext();
  };
  function* drainReady() {
    while (inFlight.length > 0) {
      const hit = yield {offload: 'race', tasks: inFlight, poll: true};
      if (!hit || typeof hit.idx !== 'number') break;
      const more = finishAt(hit.idx, hit.result);
      if (more.length) yield {offload: 'prefetch', tasks: more};
    }
  }
  try {
    const init = dispatchNext();
    if (init.length) yield {offload: 'prefetch', tasks: init};
    const canSteal = !!recipe && !callerIsSlow();
    while (inFlight.length > 0 || nextFront <= nextBack) {
      yield* drainReady();
      if (canSteal && nextFront <= nextBack && inFlight.length >= cap) {
        yield {await: turn()};
        yield* drainReady();
        if (nextFront <= nextBack && inFlight.length >= cap) {
          const k = nextBack--;
          const span = stripSpan(width, height, ranges[k].from, ranges[k].to);
          const masks = kept(k);
          const meta = {width, height, from: span.from, to: span.to, inputY0: span.inputY0, inputY1: span.inputY1,
            layout, options, views: 2, maskLengths: masks ? masks.map(m => m.length) : [], wantMasks: !!store && !masks};
          take(k, local(meta, k));
        }
        yield {await: turn()};
        yield* drainReady();
      } else if (inFlight.length > 0) {
        const hit = yield {offload: 'race', tasks: inFlight};
        let slot = 0, part;
        if (hit && typeof hit.idx === 'number') { slot = hit.idx; part = hit.result; }
        else part = yield {offload: 'run', task: inFlight[0]};
        const more = finishAt(slot, part);
        if (more.length) yield {offload: 'prefetch', tasks: more};
      } else {
        const more = dispatchNext();
        if (more.length) yield {offload: 'prefetch', tasks: more};
        else break;
      }
    }
    const result = [];
    for (const viewParts of parts) {
      check();
      result.push(unifiedMeterJoin(orderedStripParts(viewParts, width, height, layout), width, height, options));
      viewParts.length = 0;
    }
    return result;
  } finally {
    inFlight.length = 0;
    inFlightIdx.length = 0;
    for (const viewParts of parts) viewParts.length = 0;
  }
}
