// SPDX-License-Identifier: MIT
import {unifiedMeterBands, unifiedMeterBandBytes, unifiedMeterStripMaskBytes, planPyramid25, finishJodFromBands, exactExp2} from './unified-meter.mjs';
import {bandedOutputs} from './photo-reconstruct-bands.mjs';
import {rebuildable} from './photo-rebuild.mjs';
import {materialize} from './materialize.mjs';
import {nativeBandOf} from './photo-output.mjs';
import {selectedYCbCrOutputs, selectedYCbCrLinear} from './photo-ycbcr-shown.mjs';
import {unit, stage, journaling, journalInputScope} from './step-journal.mjs';
import {unifiedMeterJournalPairScore} from './unified-meter-journal.mjs';
import {unifiedRebuildStrips} from './photo-unified-strips.mjs';
import {stripRanges} from './unified-meter-strip-transport.mjs';
import {offloading, offloadWorkers} from './offload.mjs';
import {scoreBandStorage} from './photo-band-storage.mjs';
import {bandRecipe} from './photo-layout-picture.mjs';
import {recipeKeyOf} from './photo-recipe-key.mjs';
import {adaptiveScoreBandRows} from './e8-allcores.mjs';
import {wholeBudget, WHOLE_BYTES} from './memory-device.mjs';
import {recipeAuto} from './photo-quality-table.mjs';
import {fault} from './fault.mjs';
import {captureComposeOver} from './capture-kernels.mjs';
import {linearFromTransform, codedBytesFromLinear} from './color-bytes.mjs';
import {kernelBuffer} from './kernel-runtime.mjs';
import {twinReference, dropTwinReference, twinCandidate, twinField} from './meter-cell-twin.mjs';
import {twinTakeSteps, twinFieldsSteps} from './photo-twin-cells.mjs';
import {phoneGpuOn, ipRebuildRgba} from './int-phone.mjs';

const ROWS = 256, BAND_ROWS = 64, TWIN_CHUNK_BYTES = 32 * 1024 * 1024;
const tagOf = image => recipeKeyOf(image);
const TILE = Object.freeze({side: 1024, under: 0.49, join: 8});
const tileEdges = n => { const at = []; for (let s = 0; s < n; s += TILE.side) at.push(s); if (at.length > 1 && n - at.at(-1) < TILE.join) at.pop(); return at; };

export function unifiedRebuildMeasure(data, width, height, color, signal, plan, look, over = null) {
  const transform = color?.transform ?? null;
  let ycbcrHeld = null;
  const ycbcrCoded = (image, accept, top, end) => {
    const tag = tagOf(image);
    if (ycbcrHeld?.tag !== tag) ycbcrHeld = {tag, bytes: codedBytesFromLinear(selectedYCbCrLinear(image, color, signal), width * height, transform)};
    const rows = ycbcrHeld.bytes.subarray(top * width * 4, end * width * 4);
    accept(top, end - top, rows, rows);
  };
  const codedBand = (linear, from, count, out, at) => {
    const buffer = out.buffer, offset = out.byteOffset + at * 4;
    const bytes = codedBytesFromLinear(linear.map(p => Float32Array.from(p.subarray(from, from + count))), count, transform);
    new Uint8Array(buffer.byteLength === 0 && count ? kernelBuffer() : buffer, offset, count * 4).set(bytes);
  };
  if (!transform && (color?.space ?? 'srgb') !== 'srgb') throw fault('JXL_INTERNAL', 'unified measure: sRGB');
  let refPlanes = null;
  const linearRows = (rows, count) => ({colorSpace: 'linear-srgb', planes: linearFromTransform(rows, count * width, transform, [0, 1, 2].map(() => new Float32Array(count * width)))});
  const meterBands = !transform ? unifiedMeterBands : (w, h, options) => {
    const meter = unifiedMeterBands(w, h, {...options, linearInput: true}), push = meter.push.bind(meter);
    refPlanes ??= linearFromTransform(data, width * height, transform, [0, 1, 2].map(() => new Float32Array(width * height)));
    meter.push = (y, count, ref, pack, native) => {
      const shown = linearRows(pack, count), at = {colorSpace: 'linear-srgb', planes: refPlanes.map(p => p.subarray(y * width, (y + count) * width))};
      const same = native === undefined || (native.buffer === pack.buffer && native.byteOffset === pack.byteOffset);
      return native === undefined ? push(y, count, at, shown) : push(y, count, at, shown, same ? shown : linearRows(native, count));
    };
    return meter;
  };
  const helpable = !transform;
  const composeRows = over ? (rgba, top, rows) => {
    const n = rows * width * 4, out = rgba.subarray(0, n), alpha = over.alpha, from = top * width * 4;
    for (let at = 3; at < n; at += 4) out[at] = alpha[from + at];
    if (!captureComposeOver(out, out, width, rows, over.background)) throw fault('JXL_WASM', 'WebAssembly SIMD required');
  } : null;
  const nativeBand = nativeBandOf(width), pyramid = planPyramid25(width, height, 25.23);
  const xs = tileEdges(width), ys = tileEdges(height), tiled = !transform && xs.length * ys.length > 1;
  const poolTiles = tiled ? {xs, ys} : null;
  const planned = new Map(), arena = (w, h, keepMasks, mode) => {
    const key = w + ':' + h + ':' + keepMasks + ':' + mode;
    if (!planned.has(key)) planned.set(key, unifiedMeterBandBytes(w, h, {bandRows: BAND_ROWS, keepMasks,
      ...(mode === 'views2' ? {views: 2, ...(poolTiles && {poolTiles})} : mode === 'field' ? {wantCells: true, ...(poolTiles && {poolTiles})} : {coarse: true})}));
    return planned.get(key);
  };
  const pairBytes = kept => Math.max(arena(width, height, kept, 'views2'), 2 * arena(width, height, kept, 'field'));
  const maskReservation = pairBytes(true) - pairBytes(false) +
    (pyramid.pyrHeight ? arena(width, height, true, 'coarse') - arena(width, height, false, 'coarse') : 0);
  const pixels = width * height, cacheBudget = plan?.known ? (plan.cacheBytes ?? 0) : Math.max(0, wholeBudget(undefined, 0) - WHOLE_BYTES * pixels);
  const keepMasks = !journaling() && cacheBudget >= maskReservation;
  let pair = null, pairShared = false, pairFields = false, pairOne = false, pairComplete = false, scores = new Map(), pinned = null, destroyed = false;
  let fields = new Map(), twinMaps = new Map(), twinHeld = {};
  const dropTwin = () => { twinHeld.release?.(); twinHeld = {}; };
  const shownReservation = maskReservation + 8 * pixels;
  const keepShown = !journaling() && !plan?.known && cacheBudget >= shownReservation;
  let shown = null, floorOf = () => -Infinity;
  let stripReservation = 0;
  if (pyramid.pyrHeight > 3) for (let from = 0; from < height; from += 512)
    stripReservation += unifiedMeterStripMaskBytes(width, height, from, Math.min(height, from + 512)).reduce((sum, bytes) => sum + bytes, 0);
  const stripStore = !journaling() && !plan?.known && cacheBudget >= shownReservation + stripReservation ? {masks: []} : null;
  const check = () => {
    if (signal?.aborted) throw signal.reason;
    if (destroyed) throw fault('JXL_INTERNAL', 'unified measure: released');
  };
  const releasePair = () => {
    pair?.release();
    pair = null;
    pairShared = false;
    pairComplete = false;
  };
  const pairFor = (wantCells, one = false) => {
    check();
    const share = keepMasks && !journaling(), mode = {views: one ? 1 : 2, wantCells: Boolean(wantCells && pyramid.pyrHeight)};
    if (pair && (!pairComplete || (share ? !pairShared : (pairShared || pairFields !== wantCells || pairOne !== one)))) releasePair();
    if (!pair) {
      const options = {ppd: 25.23, asymC0: 1, asymStrength: 0.45, bandRows: BAND_ROWS, keepMasks,
        wantCells: share ? Boolean(pyramid.pyrHeight) : wantCells, ...(share && {cellsViews: 1, mode})};
      pair = meterBands(width, height, {...options, ...((share || !one) && {views: 2}), ...(poolTiles && {poolTiles})});
      pairShared = share;
      pairFields = wantCells;
      pairOne = one;
    } else if (pairShared) pair.rewind(mode);
    else pair.rewind();
    pairComplete = false;
    return pair;
  };
  const bandRows = !plan?.known && height <= 512 && pixels <= 4194304 && keepMasks ? 512 : ROWS;
  const rowReader = (original, packageOnly = false, plainPackage = packageOnly) => {
    check();
    const tag = tagOf(original), sameViews = Boolean(transform || !plainPackage);
    let image = original;
    if (!image.ycbcr && !rebuildable(image)) image = materialize(image);
    if (image.width !== width || image.height !== height) throw fault('JXL_INTERNAL', 'unified measure: dimensions');
    if (!image.ycbcr && !rebuildable(image)) throw fault('JXL_INTERNAL', 'unified measure: canonical rebuild required');
    const span = image.ycbcr ? ROWS : bandRows;
    let held = null, composePack = null, composeNative = null;
    const readRows = (y, count) => {
      check();
      if (!Number.isInteger(y) || !Number.isInteger(count) || y < 0 || count < 1 ||
          count > BAND_ROWS || y + count > height)
        throw fault('JXL_INTERNAL', 'unified measure: requested rows');
      const top = Math.floor(y / span) * span, end = Math.min(height, top + span);
      if (y + count > end) throw fault('JXL_INTERNAL', 'unified measure: reconstruction boundary');
      if (keepShown && sameViews && shown?.tag === tag && y + count <= shown.rows) {
        const from = y * width * 4, to = from + count * width * 4, packRows = shown.pack.subarray(from, to);
        return {refRows: data.subarray(from, to), packageRows: packRows, nativeRows: shown.same ? packRows : shown.native.subarray(from, to)};
      }
      if (!held || held.top !== top) {
        let calls = 0;
        const accept = (first, rows, pack, native) => {
          if (calls++ || first !== top || rows !== end - top ||
              pack.length < rows * width * 4 || (!packageOnly && native.length < rows * width * 4))
            throw fault('JXL_INTERNAL', 'unified measure: reconstruction rows');
          if (sameViews) pack = native;
          if (composeRows) {
            const bytes = rows * width * 4;
            composePack = composePack && composePack.length >= bytes ? composePack : new Uint8Array(span * width * 4);
            composePack.set(pack.subarray(0, bytes));
            pack = composePack.subarray(0, bytes);
            composeRows(pack, top, rows);
            if (packageOnly || sameViews) native = pack;
            else {
              composeNative = composeNative && composeNative.length >= bytes ? composeNative : new Uint8Array(span * width * 4);
              composeNative.set(native.subarray(0, bytes));
              native = composeNative.subarray(0, bytes);
              composeRows(native, top, rows);
            }
          }
          held = {top, pack, native};
        };
        if (image.ycbcr && transform) ycbcrCoded(image, accept, top, end);
        else if (image.ycbcr) selectedYCbCrOutputs(image, color ?? {}, signal, accept, top, end);
        else bandedOutputs(image, span, transform ? codedBand : packageOnly ? null : nativeBand, accept, top, end, null, null, packageOnly || !sameViews);
        if (calls !== 1) throw fault('JXL_INTERNAL', 'unified measure: incomplete reconstruction');
        if (keepShown && !packageOnly) {
          shown ??= {tag: null, rows: 0, same: sameViews, pack: new Uint8Array(width * height * 4), native: null};
          if (shown.tag !== tag || shown.same !== sameViews) { shown.tag = tag; shown.rows = 0; shown.same = sameViews; }
          if (shown.rows === top) {
            const bytes = (end - top) * width * 4;
            shown.pack.set(held.pack.subarray(0, bytes), top * width * 4);
            if (!sameViews) {
              shown.native ??= new Uint8Array(width * height * 4);
              shown.native.set(held.native.subarray(0, bytes), top * width * 4);
            }
            shown.rows = end;
          }
        }
      }
      const first = (y - top) * width * 4, last = first + count * width * 4;
      return {refRows: data.subarray(y * width * 4, (y + count) * width * 4),
        packageRows: held.pack.subarray(first, last), nativeRows: held.native.subarray(first, last)};
    };
    readRows.release = () => { held = null; image = null; };
    return readRows;
  };
  let tilesOf = new Map(), packTilesOf = new Map();
  const keep = (map, key, value, n) => { if (!map.has(key) && map.size >= n) map.delete(map.keys().next().value); map.set(key, value); };
  const worstOf = (a, b) => Math.min(...a.tileJods.flat(), ...b.tileJods.flat());
  const worstOne = a => Math.min(...a.tileJods.flat());
  const read = (image, wantCells = false) => {
    const rows = rowReader(image);
    try {
      const meter = pairFor(wantCells, true);
      for (let y = 0; y < height; y += BAND_ROWS) {
        const count = Math.min(BAND_ROWS, height - y), input = rows(y, count);
        meter.push(y, count, input.refRows, input.packageRows);
      }
      check();
      const one = meter.finish([], 0), answer = [one, one];
      pairComplete = true;
      if (one.tileJods) { const worst = worstOne(one); keep(tilesOf, tagOf(image), worst, 64); keep(packTilesOf, tagOf(image), worst, 64); }
      return answer;
    } catch (error) {
      releasePair();
      throw error;
    } finally { rows.release(); }
  };
  const readSteps = function* (image, wantCells = false) {
    const rows = rowReader(image);
    try {
      const meter = pairFor(wantCells, true);
      for (let y = 0; y < height; y += BAND_ROWS) {
        if (y > 0) { check(); yield 0; }
        const count = Math.min(BAND_ROWS, height - y), input = rows(y, count);
        meter.push(y, count, input.refRows, input.packageRows);
      }
      check();
      const one = meter.finish([], 0), answer = [one, one];
      pairComplete = true;
      if (one.tileJods) { const worst = worstOne(one); keep(tilesOf, tagOf(image), worst, 64); keep(packTilesOf, tagOf(image), worst, 64); }
      return answer;
    } catch (error) {
      releasePair();
      throw error;
    } finally { rows.release(); }
  };
  const pairRowReader = (originalA, originalB) => {
    check();
    const prep = original => {
      let image = original;
      if (!image.ycbcr && !rebuildable(image)) image = materialize(image);
      if (image.width !== width || image.height !== height) throw fault('JXL_INTERNAL', 'unified measure: dimensions');
      if (!image.ycbcr && !rebuildable(image)) throw fault('JXL_INTERNAL', 'unified measure: canonical rebuild required');
      return image;
    };
    const tagA = tagOf(originalA), tagB = tagOf(originalB);
    let imageA = prep(originalA), imageB = prep(originalB);
    const span = imageA.ycbcr || imageB.ycbcr ? ROWS : bandRows;
    const bandMax = Math.min(height, span) * width * 4;
    let bufA = new Uint8Array(bandMax), bufB = new Uint8Array(bandMax), heldTop = -1;
    const fill = (image, tag, out, top, end) => {
      const bytes = (end - top) * width * 4;
      if (keepShown && shown?.tag === tag && end <= shown.rows) {
        out.set(shown.pack.subarray(top * width * 4, end * width * 4));
        return;
      }
      let calls = 0;
      const accept = (first, rows, pack) => {
        if (calls++ || first !== top || rows !== end - top || pack.length < bytes)
          throw fault('JXL_INTERNAL', 'unified measure: reconstruction rows');
        out.set(pack.subarray(0, bytes));
        if (composeRows) composeRows(out, top, end - top);
      };
      if (image.ycbcr && transform) ycbcrCoded(image, (first, rows, pack) => accept(first, rows, pack), top, end);
      else if (image.ycbcr) selectedYCbCrOutputs(image, color ?? {}, signal, accept, top, end);
      else if (transform) bandedOutputs(image, span, codedBand, (first, rows, pack, native) => accept(first, rows, native), top, end, null, null, false);
      else bandedOutputs(image, span, nativeBand, (first, rows, pack, native) => accept(first, rows, native), top, end, null, null, false);
      if (calls !== 1) throw fault('JXL_INTERNAL', 'unified measure: incomplete reconstruction');
    };
    const readRows = (y, count) => {
      check();
      if (!Number.isInteger(y) || !Number.isInteger(count) || y < 0 || count < 1 ||
          count > BAND_ROWS || y + count > height)
        throw fault('JXL_INTERNAL', 'unified measure: requested rows');
      const top = Math.floor(y / span) * span, end = Math.min(height, top + span);
      if (y + count > end) throw fault('JXL_INTERNAL', 'unified measure: reconstruction boundary');
      if (heldTop !== top) {
        fill(imageA, tagA, bufA, top, end);
        fill(imageB, tagB, bufB, top, end);
        heldTop = top;
      }
      const first = (y - top) * width * 4, last = first + count * width * 4;
      return {refRows: data.subarray(y * width * 4, (y + count) * width * 4),
        packageRows: bufA.subarray(first, last), nativeRows: bufB.subarray(first, last)};
    };
    readRows.release = () => { bufA = bufB = imageA = imageB = null; heldTop = -1; };
    return readRows;
  };
  const packageRecord = res => {
    const packJod = res.jod;
    if (!Number.isFinite(packJod)) throw fault('JXL_INTERNAL', 'unified measure: finite score');
    if (tiled && res.tileJods) {
      const tile = worstOne(res);
      if (!Number.isFinite(tile)) throw fault('JXL_INTERNAL', 'unified measure: finite tile');
      const effJod = Math.min(packJod, look.toJod(Math.min(100, look.toLook(tile) + TILE.under)));
      const score = look.toLook(effJod);
      return {ssimulacra2: score, unifiedJod: effJod, unifiedPackLook: score, unifiedPackageOnly: true, unifiedTileJod: tile};
    }
    const score = look.toLook(packJod);
    return {ssimulacra2: score, unifiedJod: packJod, unifiedPackLook: score, unifiedPackageOnly: true};
  };
  const readPair = (imageA, imageB) => {
    const rows = pairRowReader(imageA, imageB);
    try {
      const meter = pairFor(false);
      for (let y = 0; y < height; y += BAND_ROWS) {
        const count = Math.min(BAND_ROWS, height - y), input = rows(y, count);
        meter.push(y, count, input.refRows, input.packageRows, input.nativeRows);
      }
      check();
      const answer = [meter.finish([], 0), meter.finish([], 1)];
      pairComplete = true;
      return answer.map(packageRecord);
    } catch (error) {
      releasePair();
      throw error;
    } finally { rows.release(); }
  };
  const readPairSteps = function* (imageA, imageB) {
    const rows = pairRowReader(imageA, imageB);
    try {
      const meter = pairFor(false);
      for (let y = 0; y < height; y += BAND_ROWS) {
        if (y > 0) { check(); yield 0; }
        const count = Math.min(BAND_ROWS, height - y), input = rows(y, count);
        meter.push(y, count, input.refRows, input.packageRows, input.nativeRows);
      }
      check();
      const answer = [meter.finish([], 0), meter.finish([], 1)];
      pairComplete = true;
      return answer.map(packageRecord);
    } catch (error) {
      releasePair();
      throw error;
    } finally { rows.release(); }
  };
  const helpedPair = function* (imageA, imageB, helpers) {
    const rows = pairRowReader(imageA, imageB);
    releasePair();
    try {
      const result = yield* unifiedRebuildStrips(data, width, height, pyramid, {
        ppd: 25.23, asymC0: 1, asymStrength: 0.45, bandRows: BAND_ROWS, ...(poolTiles && {poolTiles}),
      }, rows, helpers, check, stripStore);
      check();
      return result.map(packageRecord);
    } finally { rows.release(); }
  };
  const packLookOf = (image, packJod) => {
    if (!tiled) return look.toLook(packJod);
    if (!packTilesOf.has(tagOf(image))) read(image);
    const tile = packTilesOf.get(tagOf(image));
    return look.toLook(Math.min(packJod, look.toJod(Math.min(100, look.toLook(tile) + TILE.under))));
  };
  const record = (jod, pack, native, bounded = false, tile = undefined) => ({ssimulacra2: look.toLook(jod), unifiedJod: jod,
    ...(bounded ? {unifiedUpperBound: true} : {unifiedViews: {package: pack, native}}), ...(tile !== undefined && {unifiedTileJod: tile})});
  const cellsRecord = entry => {
    const {package: pack, native} = entry.value.unifiedViews;
    return {...record(Math.min(pack, native), pack, native), ssimulacra2: entry.cells.score, cells: entry.cells.cells.slice(), blocks: entry.cells.cells.slice(), norms: entry.cells.norms};
  };
  const tileJod = image => {
    if (!tilesOf.has(tagOf(image))) read(image);
    return tilesOf.get(tagOf(image));
  };
  const withTiles = (image, pack, native) => {
    const tile = tileJod(image);
    if (!Number.isFinite(tile)) throw fault('JXL_INTERNAL', 'unified measure: finite tile');
    return record(Math.min(pack, native, look.toJod(Math.min(100, look.toLook(tile) + TILE.under))), pack, native, false, tile);
  };
  const save = (image, pack, native, cells = null, twoQuality = false, packFull = null, nativeFull = null) => {
    const whole = Math.min(pack, native);
    if (!Number.isFinite(whole)) throw fault('JXL_INTERNAL', 'unified measure: finite score');
    const now = tiled && !cells && (twoQuality || !(look.toLook(whole) < floorOf()));
    const value = now ? withTiles(image, pack, native) : record(whole, pack, native);
    const prev = scores.get(tagOf(image));
    keep(scores, tagOf(image), {value, cells: cells ?? prev?.cells ?? null, open: tiled && !now ? {pack, native} : null,
      packFull: packFull ?? prev?.packFull ?? null, nativeFull: nativeFull ?? prev?.nativeFull ?? null, bands: prev?.bands ?? null}, 16);
    return twoQuality ? {...value, unifiedPackLook: packLookOf(image, pack)} : value;
  };
  const settled = (image, entry, twoQuality = false) => {
    const {package: pack, native} = entry.value.unifiedViews, whole = Math.min(pack, native);
    if (tiled && !twoQuality && look.toLook(whole) < floorOf()) return record(whole, pack, native);
    const withBands = v => entry.bands && !v.unifiedBands ? {...v, unifiedBands: entry.bands} : v;
    if (!entry.open) return withBands(twoQuality ? {...entry.value, unifiedPackLook: packLookOf(image, pack)} : entry.value);
    const value = withTiles(image, entry.open.pack, entry.open.native);
    scores.set(tagOf(image), {...entry, value, open: null});
    return withBands(twoQuality ? {...value, unifiedPackLook: packLookOf(image, pack)} : value);
  };
  const bounded = (full, minJod) => {
    if (minJod > 0 && pyramid.pyrHeight) {
      const q = full.qPerCh.map(channel => { const copy = channel.slice(); copy[0] = 0; return copy; });
      const upper = finishJodFromBands(q, pyramid.numBands, pyramid.pyrHeight);
      if (upper.jod < minJod) return {jod: upper.jod, earlyExit: true};
    }
    return {jod: full.jod, earlyExit: false};
  };
  let coarseMeter = null;
  let coarsePays = false;
  const coarseReject = (image, minScore) => {
    const floor = look.toJod(minScore);
    if (!(floor > 0) || !pyramid.pyrHeight) return null;
    const rows = rowReader(image);
    try {
      if (coarseMeter) coarseMeter.rewind();
      else coarseMeter = meterBands(width, height, {ppd: 25.23, asymC0: 1, asymStrength: 0.45,
        bandRows: BAND_ROWS, keepMasks, coarse: true});
      for (let y = 0; y < height; y += BAND_ROWS) {
        const count = Math.min(BAND_ROWS, height - y), input = rows(y, count);
        coarseMeter.push(y, count, input.refRows, input.packageRows);
      }
      check();
      const upper = coarseMeter.finish().jod;
      coarsePays = upper < floor && look.toLook(upper) < minScore;
      return coarsePays ? record(upper, null, null, true) : null;
    } catch (error) { coarseMeter?.release(); coarseMeter = null; throw error; }
    finally { rows.release(); }
  };
  const coarseRejectSteps = function* (image, minScore) {
    const floor = look.toJod(minScore);
    if (!(floor > 0) || !pyramid.pyrHeight) return null;
    const rows = rowReader(image);
    try {
      if (coarseMeter) coarseMeter.rewind();
      else coarseMeter = meterBands(width, height, {ppd: 25.23, asymC0: 1, asymStrength: 0.45,
        bandRows: BAND_ROWS, keepMasks, coarse: true});
      for (let y = 0; y < height; y += BAND_ROWS) {
        if (y > 0) { check(); yield 0; }
        const count = Math.min(BAND_ROWS, height - y), input = rows(y, count);
        coarseMeter.push(y, count, input.refRows, input.packageRows);
      }
      check();
      const upper = coarseMeter.finish().jod;
      coarsePays = upper < floor && look.toLook(upper) < minScore;
      return coarsePays ? record(upper, null, null, true) : null;
    } catch (error) { coarseMeter?.release(); coarseMeter = null; throw error; }
    finally { rows.release(); }
  };
  const measure = (image, want = {}) => {
    check();
    if (want.arithmetic === 'libjxl' || want.butteraugli) throw fault('JXL_INTERNAL', 'unified measure: second meter');
    if ((want.p !== undefined || want.margin !== undefined) && !want._zoneCells) return twinOneSteps(image);
    const cached = scores.get(tagOf(image));
    if (cached) {
      if (Number.isFinite(want.minScore) && cached.packFull && cached.nativeFull) {
        const floor = look.toJod(want.minScore);
        const lim = full => {
          const v = bounded(full, floor);
          return v.earlyExit && !(look.toLook(v.jod) < want.minScore) ? {jod: full.jod, earlyExit: false} : v;
        };
        const a = lim(cached.packFull);
        coarsePays = a.earlyExit;
        if (look.toLook(a.jod) < want.minScore) return record(a.jod, null, null, true);
        const b = lim(cached.nativeFull);
        if (look.toLook(b.jod) < want.minScore) return record(Math.min(a.jod, b.jod), null, null, true);
      }
      return settled(image, cached, !!want.twoQuality);
    }
    if (Number.isFinite(want.minScore) && !journaling() && (keepShown || coarsePays)) { const early = coarseReject(image, want.minScore); if (early) return early; }
    if (helpable && !journaling() && offloading('score-band') && offloadWorkers() > 0 && pyramid.pyrHeight > 3)
      return helped(image, want, offloadWorkers());
    return measured(image, want, ...read(image));
  };
  const measurePair = (imageA, imageB, want = {}) => {
    check();
    if (want.arithmetic === 'libjxl' || want.butteraugli) throw fault('JXL_INTERNAL', 'unified measure: second meter');
    const cachedA = scores.get(tagOf(imageA)), cachedB = scores.get(tagOf(imageB));
    if (cachedA && cachedB) return [settled(imageA, cachedA, true), settled(imageB, cachedB, true)];
    if (helpable && !journaling() && offloading('score-band') && offloadWorkers() > 0 && pyramid.pyrHeight > 3)
      return helpedPair(imageA, imageB, offloadWorkers());
    return readPair(imageA, imageB);
  };
  const helped = function* (image, want, helpers) {
    const canOffloadRebuild = !over && !!(image.recipe && image.lazyStrategy && !image.ycbcr && rebuildable(image) &&
      !(keepShown && shown?.tag === tagOf(image) && shown.rows >= height));
    const rows = rowReader(image), oneOnly = !canOffloadRebuild;
    releasePair();
    try {
      const raw = yield* unifiedRebuildStrips(data, width, height, pyramid, {
        ppd: 25.23, asymC0: 1, asymStrength: 0.45, bandRows: BAND_ROWS, ...(poolTiles && {poolTiles}),
      }, rows, helpers, check, stripStore, oneOnly, canOffloadRebuild ? image.recipe : null);
      check();
      const result = oneOnly ? [raw[0], raw[0]] : raw;
      if (result[0].tileJods) { keep(tilesOf, tagOf(image), oneOnly ? worstOne(result[0]) : worstOf(...result), 64); keep(packTilesOf, tagOf(image), worstOne(result[0]), 64); }
      return measured(image, want, ...result);
    } finally { rows.release(); }
  };
  const snap = full => full?.qPerCh ? {jod: full.jod, qPerCh: full.qPerCh.map(c => c.slice())} : null;
  const measured = (image, want, pack, native) => {
    const twoQ = !!want.twoQuality, same = pack === native;
    const pFull = snap(pack), nFull = same ? pFull : snap(native);
    if (Number.isFinite(want.minScore)) {
      const floor = look.toJod(want.minScore);
      const limited = full => {
        const value = bounded(full, floor);
        return value.earlyExit && !(look.toLook(value.jod) < want.minScore)
          ? {jod: full.jod, earlyExit: false} : value;
      };
      const a = limited(pack);
      coarsePays = a.earlyExit;
      if (look.toLook(a.jod) < want.minScore) return record(a.jod, null, null, true);
      check();
      const b = same ? a : limited(native);
      if (!same && look.toLook(b.jod) < want.minScore) return record(Math.min(a.jod, b.jod), null, null, true);
      return banded(image, save(image, a.jod, b.jod, null, twoQ, pFull, nFull), pack);
    }
    return banded(image, save(image, pack.jod, native.jod, null, twoQ, pFull, nFull), pack);
  };
  const banded = (image, out, pack) => {
    if (recipeAuto() && pack?.qPerCh?.[0]?.length >= 2 && pack.qSc?.length >= 3) {
      const bands = {y0: pack.qPerCh[0][0], y1: pack.qPerCh[0][1], ySc: pack.qSc[0], rgSc: pack.qSc[1], bySc: pack.qSc[2]};
      const entry = scores.get(tagOf(image));
      if (entry) entry.bands = bands;
      out.unifiedBands = bands;
    }
    return out;
  };
  const cells = image => {
    check();
    const cached = scores.get(tagOf(image));
    if (cached?.cells) return cached.cells;
    return fieldOf(image, ...read(image, true));
  };
  let zoneStorage = null;
  const lookOf = (answer, pixels) => {
    let score = look.toLook(answer.jod);
    if (tiled && answer.tileJods) for (const row of answer.tileJods) for (const jod of row)
      score = Math.min(score, look.toLook(jod) + TILE.under);
    return {score, norms: {kind: 'unified-jod', scale: look.id}, pixels};
  };
  const packageField = (image, want = {cells: true}, refNorms = null) => {
    const rows = rowReader(image, true), cells = want.cells !== false, pixels = want.pixels ?? null;
    try {
      const meter = pairFor(cells, true);
      for (let y = 0; y < height; y += BAND_ROWS) {
        const count = Math.min(BAND_ROWS, height - y), input = rows(y, count);
        if (pixels) pixels.set(input.packageRows.subarray(0, count * width * 4), y * width * 4);
        meter.push(y, count, input.refRows, input.packageRows);
      }
      check();
      const answer = meter.finish([], 0, null, refNorms?.weights ?? null);
      pairComplete = true;
      return cells ? {...fieldOf(image, answer, null, refNorms), pixels: !!pixels} : lookOf(answer, !!pixels);
    } catch (error) { releasePair(); throw error; }
    finally { rows.release(); }
  };
  const packageFieldSteps = function* (image, want = {cells: true}, refNorms = null) {
    const rows = rowReader(image, true), cells = want.cells !== false, pixels = want.pixels ?? null;
    try {
      const meter = pairFor(cells, true);
      for (let y = 0; y < height; y += BAND_ROWS) {
        if (y > 0) { check(); yield 0; }
        const count = Math.min(BAND_ROWS, height - y), input = rows(y, count);
        if (pixels) pixels.set(input.packageRows.subarray(0, count * width * 4), y * width * 4);
        meter.push(y, count, input.refRows, input.packageRows);
      }
      check();
      const answer = meter.finish([], 0, null, refNorms?.weights ?? null);
      pairComplete = true;
      return cells ? {...fieldOf(image, answer, null, refNorms), pixels: !!pixels} : lookOf(answer, !!pixels);
    } catch (error) { releasePair(); throw error; }
    finally { rows.release(); }
  };
  const zoneCells = function* (image, want = {cells: true}, refNorms = null) {
    check();
    const cells = want.cells !== false, pixels = want.pixels ?? null;
    const cached = !refNorms ? (scores.get(tagOf(image))?.cells ?? fields.get(tagOf(image))) : null;
    if (cached) return cells ? cached : {score: cached.score, norms: cached.norms, pixels: false};
    if (over || !helpable || !(image.recipe && image.lazyStrategy && image.rates && !image.ycbcr && rebuildable(image) && !journaling() &&
        offloading('score-band') && offloadWorkers() >= 1)) return yield* packageFieldSteps(image, want, refNorms);
    if (image.width !== width || image.height !== height) throw fault('JXL_INTERNAL', 'unified measure: dimensions');
    const stepRows = adaptiveScoreBandRows(height, offloadWorkers()), stride = Math.ceil(width / 8);
    const count = Math.ceil(height / stepRows), ahead = Math.min(count, offloadWorkers() + 1), tasks = new Map(), lookId = {};
    const hasAlpha = !!image.recipe.base?.alpha;
    if (zoneStorage && (zoneStorage.alpha !== hasAlpha || zoneStorage.count !== ahead || zoneStorage.stepRows !== stepRows)) { zoneStorage.destroy(); zoneStorage = null; }
    zoneStorage ??= scoreBandStorage(width, height, ahead, bandRecipe, hasAlpha, stepRows);
    const storage = zoneStorage;
    const taskAt = k => {
      const y0 = k * stepRows, y1 = Math.min(height, y0 + stepRows), task = storage.take({data, recipe: image.recipe, look: lookId, y0, y1, rated: 2});
      tasks.set(k, task);
      return task;
    };
    const striped = !cells && !!pixels && height > 512 && pyramid.pyrHeight > 3;
    let finished = false;
    try {
      const meter = striped ? null : pairFor(cells, true);
      yield {offload: 'prefetch', tasks: Array.from({length: ahead}, (_, k) => taskAt(k))};
      for (let k = 0; k < count; k++) {
        const task = tasks.get(k), made = yield {offload: 'run', task};
        check();
        const {y0, y1} = task, rows = y1 - y0, rated = made?.rates instanceof Float64Array && made.rates.length === stride * Math.ceil(rows / 8);
        tasks.delete(k);
        const box = made && rated ? (storage.receive(task, made), made) : storage.lost(task);
        if (made && rated) image.rates.set(made.rates, (y0 / 8) * stride);
        else bandedOutputs(image, stepRows, null, null, y0, y1, {package: box.pack, native: box.own});
        if (striped) {
          pixels.set(box.pack, y0 * width * 4);
        } else {
          for (let y = y0; y < y1; y += BAND_ROWS) {
            const n = Math.min(BAND_ROWS, y1 - y), from = (y - y0) * width * 4, to = from + n * width * 4;
            if (pixels) pixels.set(box.pack.subarray(from, to), y * width * 4);
            meter.push(y, n, data.subarray(y * width * 4, (y + n) * width * 4), box.pack.subarray(from, to));
          }
        }
        storage.release(box);
        if (k + ahead < count) yield {offload: 'prefetch', tasks: [taskAt(k + ahead)]};
      }
      check();
      if (striped) {
        releasePair();
        const packRows = (y, n) => { const from = y * width * 4, to = from + n * width * 4; return {refRows: data.subarray(from, to), packageRows: pixels.subarray(from, to)}; };
        const [answer] = yield* unifiedRebuildStrips(data, width, height, pyramid, {
          ppd: 25.23, asymC0: 1, asymStrength: 0.45, bandRows: BAND_ROWS, ...(poolTiles && {poolTiles}),
        }, packRows, offloadWorkers(), check, stripStore, true);
        check();
        finished = true;
        return lookOf(answer, true);
      }
      const answer = meter.finish([], 0, null, refNorms?.weights ?? null);
      pairComplete = true;
      finished = true;
      return cells ? {...fieldOf(image, answer, null, refNorms), pixels: !!pixels} : lookOf(answer, !!pixels);
    } finally {
      tasks.clear();
      if (!finished) { releasePair(); storage.destroy(); zoneStorage = null; }
    }
  };
  const fieldOf = (image, a, b = null, refNorms = null) => {
    const chosen = a;
    const stride = Math.ceil(width / 8), rows = Math.ceil(height / 8), count = stride * rows;
    const hasCells = chosen.cells?.length === count;
    if (!hasCells && (pyramid.pyrHeight || chosen.cells != null)) throw fault('JXL_INTERNAL', 'unified measure: cell field');
    const field = hasCells ? Float64Array.from(chosen.cells) : new Float64Array(count), wholeLook = look.toLook(chosen.jod);
    let score = wholeLook, tileMult = refNorms?.tileMult ?? null;
    if (tiled && chosen.tileJods) {
      const tileLooks = chosen.tileJods.map(r => r.map(j => look.toLook(j)));
      let minTile = Infinity;
      for (const r of tileLooks) for (const v of r) if (v < minTile) minTile = v;
      score = Math.min(wholeLook, minTile + TILE.under);
      if (!refNorms && minTile + TILE.under < wholeLook) {
        const tau = 0.25, wWhole = exactExp2(-(wholeLook - score) / tau * Math.LOG2E);
        let W = wWhole;
        const wTile = tileLooks.map(r => r.map(v => { const w = exactExp2(-((v + TILE.under) - score) / tau * Math.LOG2E); W += w; return w; }));
        const aWhole = Math.max(0.15, wWhole / W);
        tileMult = ys.map((y0, ti) => {
          const y1 = ti + 1 < ys.length ? ys[ti + 1] : height;
          const cy0 = y0 >> 3, cy1 = Math.ceil(y1 / 8);
          return xs.map((x0, tj) => {
            const x1 = tj + 1 < xs.length ? xs[tj + 1] : width;
            const cx0 = x0 >> 3, cx1 = Math.ceil(x1 / 8);
            const tCells = Math.max(1, (cy1 - cy0) * (cx1 - cx0));
            return aWhole + (wTile[ti][tj] / W) * (count / tCells);
          });
        });
      }
    }
    const loss = Math.max(0, 100 - score);
    let sum = 0;
    for (let i = 0; i < count; i++) {
      if (field[i] < 0 && field[i] > -1e-9) field[i] = 0;
      if (!(field[i] >= 0) || !Number.isFinite(field[i])) throw fault('JXL_INTERNAL', 'unified measure: finite cells');
    }
    if (tileMult) {
      for (let ti = 0; ti < ys.length; ti++) {
        const cy0 = ys[ti] >> 3, cy1 = Math.ceil((ti + 1 < ys.length ? ys[ti + 1] : height) / 8);
        for (let tj = 0; tj < xs.length; tj++) {
          const cx0 = xs[tj] >> 3, cx1 = Math.ceil((tj + 1 < xs.length ? xs[tj + 1] : width) / 8);
          const mult = tileMult[ti][tj];
          for (let cy = cy0; cy < cy1; cy++) {
            const rowOff = cy * stride;
            for (let cx = cx0; cx < cx1; cx++) field[rowOff + cx] *= mult;
          }
        }
      }
    }
    for (let i = 0; i < count; i++) sum += field[i];
    let factor;
    if (refNorms && Number.isFinite(refNorms.factor) && refNorms.factor >= 0) {
      factor = refNorms.factor;
      if (factor > 0) for (let i = 0; i < count; i++) field[i] *= factor;
      else field.fill(loss / count);
    } else if (sum > 0) {
      factor = loss / sum;
      for (let i = 0; i < count; i++) field[i] *= factor;
    } else {
      factor = 0;
      field.fill(loss / count);
    }
    const norms = refNorms ?? {kind: 'unified-jod', scale: look.id, weights: chosen.fieldWeights ?? null, factor, ...(tileMult && {tileMult})};
    const answer = {cells: field, score, norms};
    if (b && !refNorms) save(image, a.jod, b.jod, answer, false, snap(a), snap(b));
    else if (!refNorms) {
      const fk = tagOf(image);
      if (!fields.has(fk) && fields.size >= 8) fields.delete(fields.keys().next().value);
      fields.set(fk, answer);
    }
    return answer;
  };
  const twinRecord = entry => ({ssimulacra2: entry.score, cells: entry.cells.slice(), blocks: entry.cells.slice(), norms: entry.norms});
  const readPackagePixels = (image, out = new Uint8ClampedArray(width * height * 4)) => {
    const rows = rowReader(image, true);
    try {
      for (let y = 0; y < height; y += BAND_ROWS) {
        const count = Math.min(BAND_ROWS, height - y), input = rows(y, count);
        out.set(input.packageRows.subarray(0, count * width * 4), y * width * 4);
      }
      return out;
    } finally { rows.release(); }
  };
  const twinScale = (raw, score, norms = {kind: 'unified-jod', scale: look.id}) => {
    const count = Math.ceil(width / 8) * Math.ceil(height / 8);
    const scaled = raw?.length === count ? Float64Array.from(raw) : new Float64Array(count);
    const loss = Math.max(0, 100 - score);
    let sum = 0;
    for (let i = 0; i < count; i++) {
      if (scaled[i] < 0 && scaled[i] > -1e-9) scaled[i] = 0;
      if (!(scaled[i] >= 0) || !Number.isFinite(scaled[i])) throw fault('JXL_INTERNAL', 'unified measure: finite cells');
      sum += scaled[i];
    }
    if (sum > 0) {
      const factor = loss / sum;
      for (let i = 0; i < count; i++) scaled[i] *= factor;
    } else scaled.fill(loss / count);
    return {cells: scaled, score, norms};
  };
  const twinCpuField = image => {
    const ref = twinReference(data, width, height);
    if (!ref.bands) return null;
    const rgba = !over && phoneGpuOn() && image?._ipPacked && width >= 8 && height >= 8 ? ipRebuildRgba(image) : readPackagePixels(image);
    return twinField(ref, twinCandidate(ref, rgba));
  };
  const twinBatchSteps = function* (images) {
    check();
    const out = new Array(images.length), ref = twinReference(data, width, height);
    const chunk = Math.max(1, Math.floor(TWIN_CHUNK_BYTES / Math.max(4, width * height * 4)));
    let scratchPixels = null;
    const pending = [];
    const flush = function* () {
      if (!pending.length) return;
      const rawFields = ref.bands ? yield* twinFieldsSteps(pending.map(p => p.taken), data, width, height, twinHeld) : pending.map(() => null);
      pending.forEach(({index, tag, score, norms}, k) => {
        const entry = twinScale(rawFields[k], score, norms);
        keep(twinMaps, tag, entry, 8);
        out[index] = twinRecord(entry);
      });
      pending.length = 0;
      check();
    };
    for (let i = 0; i < images.length; i++) {
      check();
      const image = images[i], tag = tagOf(image), hit = twinMaps.get(tag);
      if (hit) { out[i] = twinRecord(hit); continue; }
      const packedPhone = !over && phoneGpuOn() && image?._ipPacked && width >= 8 && height >= 8;
      const pixels = ref.bands && !packedPhone
        ? (chunk === 1 ? (scratchPixels ??= new Uint8ClampedArray(width * height * 4)) : new Uint8ClampedArray(width * height * 4))
        : null;
      const field = yield* zoneCells(image, {cells: false, pixels});
      if (!ref.bands) {
        const entry = twinScale(null, field.score, field.norms);
        keep(twinMaps, tag, entry, 8);
        out[i] = twinRecord(entry);
        continue;
      }
      const taken = over || image.ycbcr
        ? {rgba: field.pixels ? pixels : readPackagePixels(image, pixels ?? undefined)}
        : yield* twinTakeSteps(image, data, width, height, twinHeld, field.pixels ? pixels : null);
      pending.push({index: i, tag, taken, score: field.score, norms: field.norms});
      if (pending.length >= chunk) yield* flush();
    }
    yield* flush();
    return out;
  };
  const twinOneSteps = function* (image) { return (yield* twinBatchSteps([image]))[0]; };
  return {measure, measurePair, cells,
    *cellsSteps(image, want = {cells: true}, norms = null) {
      if (!journaling()) return yield* zoneCells(image, want, norms);
      const value = yield* this.measureSteps(image, {p: 1, _zoneCells: true, ...(norms && {norms})});
      return {cells: value.cells, score: value.ssimulacra2, norms: value.norms ?? {kind: 'unified-jod', scale: look.id}};
    },
    get memoryBytes() {
      return (pair?.memoryBytes ?? 0) +
        (coarseMeter?.memoryBytes ?? 0) +
        (shown ? shown.pack.byteLength + (shown.same || !shown.native ? 0 : shown.native.byteLength) : 0) +
        (stripStore?.masks.flat().reduce((sum, rows) => sum + rows.byteLength, 0) ?? 0);
    },
    get retainedMasks() { return keepMasks; },
    edgeMasks() {
      if (typeof __RAPIER_JXL_CAPTURE_PHOTO__ !== 'undefined' && __RAPIER_JXL_CAPTURE_PHOTO__ === true) return null;
      if (pair && pairComplete) {
        const m1 = pair.refMaskM0(1), m2 = pair.refMaskM0(2);
        if (m1 && m2) return [m1, m2];
      }
      if (stripStore?.masks?.length && pyramid.pyrHeight > 3) {
        const ranges = stripRanges(height);
        if (ranges.length && ranges.every((_, k) => stripStore.masks[k]?.length >= 3)) {
          const take = b => {
            const [hb, wb] = pyramid.shapes[b], quad = hb > 6 && wb > 6 ? 1 : 0;
            const w = quad ? (wb + 1) >> 1 : wb, h = quad ? (hb + 1) >> 1 : hb, rowU16 = (w + 7) & ~7, rowB = rowU16 * 2;
            const out = new Uint16Array(h * rowU16), u8Out = new Uint8Array(out.buffer);
            for (let k = 0; k < ranges.length; k++) {
              const {from, to} = ranges[k], q0 = (from >> b) >> quad, q1 = to === height ? h : (to >> b) >> quad;
              const rowsB = (q1 - q0) * rowB, sm = stripStore.masks[k][b];
              u8Out.set(sm.subarray(3 * rowsB, 4 * rowsB), q0 * rowB);
            }
            return {data: out, w, h, rowU16};
          };
          return [take(1), take(2)];
        }
      }
      return null;
    },
    *measureMany(images, want = {}) {
      check();
      if (want.arithmetic === 'libjxl' || want.butteraugli) throw fault('JXL_INTERNAL', 'unified measure: second meter');
      if ((want.p !== undefined || want.margin !== undefined) && !want._zoneCells) return yield* twinBatchSteps(images);
      const values = [];
      for (const image of images) {
        values.push(yield* this.measureSteps(image, want));
        yield 0;
      }
      return values;
    },
    *measurePairSteps(imageA, imageB, want = {}) {
      if (!journaling()) {
        check();
        if (want.arithmetic === 'libjxl' || want.butteraugli) throw fault('JXL_INTERNAL', 'unified measure: second meter');
        const cachedA = scores.get(tagOf(imageA)), cachedB = scores.get(tagOf(imageB));
        if (cachedA && cachedB) return [settled(imageA, cachedA, true), settled(imageB, cachedB, true)];
        if (helpable && offloading('score-band') && offloadWorkers() > 0 && pyramid.pyrHeight > 3)
          return yield* helpedPair(imageA, imageB, offloadWorkers());
        return yield* readPairSteps(imageA, imageB);
      }
      return yield* stage('unified-look-pair', function* () {
        check();
        if (want.arithmetic === 'libjxl' || want.butteraugli) throw fault('JXL_INTERNAL', 'unified measure: second meter');
        const cachedA = scores.get(tagOf(imageA)), cachedB = scores.get(tagOf(imageB));
        if (cachedA && cachedB) return [settled(imageA, cachedA, true), settled(imageB, cachedB, true)];
        const inputKey = journalInputScope(), rows = pairRowReader(imageA, imageB);
        releasePair();
        try {
          const result = yield* unifiedMeterJournalPairScore({width, height, inputKey, options: {
            ppd: 25.23, asymC0: 1, asymStrength: 0.45, bandRows: BAND_ROWS, keepMasks: false, wantCells: false,
            ...(poolTiles && {poolTiles}),
          }}, rows, {signal});
          check();
          return [packageRecord(result.package), packageRecord(result.native)];
        } finally { rows.release(); }
      });
    },
    *measureSteps(image, want = {}) {
      if (!journaling()) {
        check();
        if (want.arithmetic === 'libjxl' || want.butteraugli) throw fault('JXL_INTERNAL', 'unified measure: second meter');
        if ((want.p !== undefined || want.margin !== undefined) && !want._zoneCells) return yield* twinOneSteps(image);
        const cached = scores.get(tagOf(image));
        if (cached) {
          if (Number.isFinite(want.minScore) && cached.packFull && cached.nativeFull) {
            const floor = look.toJod(want.minScore);
            const lim = full => {
              const v = bounded(full, floor);
              return v.earlyExit && !(look.toLook(v.jod) < want.minScore) ? {jod: full.jod, earlyExit: false} : v;
            };
            const a = lim(cached.packFull);
            coarsePays = a.earlyExit;
            if (look.toLook(a.jod) < want.minScore) return record(a.jod, null, null, true);
            const b = lim(cached.nativeFull);
            if (look.toLook(b.jod) < want.minScore) return record(Math.min(a.jod, b.jod), null, null, true);
          }
          return settled(image, cached, !!want.twoQuality);
        }
        if (Number.isFinite(want.minScore) && (keepShown || coarsePays)) { const early = yield* coarseRejectSteps(image, want.minScore); if (early) return early; }
        if (helpable && offloading('score-band') && offloadWorkers() > 0 && pyramid.pyrHeight > 3)
          return yield* helped(image, want, offloadWorkers());
        return measured(image, want, ...(yield* readSteps(image)));
      }
      return yield* stage('unified-look', function* () {
        check();
        if (want.arithmetic === 'libjxl' || want.butteraugli) throw fault('JXL_INTERNAL', 'unified measure: second meter');
        const twin = (want.p !== undefined || want.margin !== undefined) && !want._zoneCells;
        if (twin) {
          const hit = twinMaps.get(tagOf(image));
          if (hit) return twinRecord(hit);
          if (!want.twoQuality) want = {...want, twoQuality: true};
        }
        const wantCells = !!want._zoneCells, cached = scores.get(tagOf(image));
        if (wantCells && !want.norms && cached?.cells)
          return cellsRecord(cached);
        if (!wantCells && !twin && cached) return settled(image, cached, !!want.twoQuality);
        const inputKey = journalInputScope(), rows = rowReader(image, false, wantCells);
        releasePair();
        try {
          const result = yield* unifiedMeterJournalPairScore({width, height, inputKey, options: {
            ppd: 25.23, asymC0: 1, asymStrength: 0.45, bandRows: BAND_ROWS, keepMasks: false, wantCells,
            ...(wantCells && poolTiles && {poolTiles}),
            ...(!wantCells && want.twoQuality && poolTiles && {poolTiles}),
            ...(want.norms?.weights && {fieldWeights: want.norms.weights}),
          }}, rows, {signal});
          check();
          if (result.package.tileJods) { keep(tilesOf, tagOf(image), worstOf(result.package, result.native), 64); keep(packTilesOf, tagOf(image), worstOne(result.package), 64); }
          if (twin) {
            const {score, norms} = lookOf(result.package, false);
            const entry = yield* unit('unified-twin-cells', () => twinScale(twinCpuField(image), score, norms));
            keep(twinMaps, tagOf(image), entry, 8);
            return twinRecord(entry);
          }
          if (!wantCells) return measured(image, want, result.package, result.native);
          const ans = fieldOf(image, result.package, result.native, want.norms ?? null);
          if (want.norms) {
            const pack = result.package.jod, native = result.native.jod;
            return {...record(Math.min(pack, native), pack, native), ssimulacra2: ans.score, cells: ans.cells.slice(), blocks: ans.cells.slice(), norms: ans.norms};
          }
          return cellsRecord(scores.get(tagOf(image)));
        } finally { rows.release(); }
      });
    },
    *begin() {}, later() {}, settle() {},
    beforeWrite() { dropTwin(); zoneStorage?.destroy(); zoneStorage = null; if (shown && (!pinned || shown.tag !== pinned)) shown = null; },
    prepareSettle() { dropTwin(); dropTwinReference(data); twinMaps.clear(); zoneStorage?.destroy(); zoneStorage = null; fields.clear(); },
    trim(allOuts = false) { dropTwin(); if (allOuts) dropTwinReference(data); twinMaps.clear(); zoneStorage?.destroy(); zoneStorage = null; fields.clear(); if (allOuts) { shown = null; pinned = null; } else if (shown && (!pinned || shown.tag !== pinned)) shown = null; },
    pin(image, set = false) { const k = image !== null ? tagOf(image) : null; if (set) pinned = k; return k !== null && scores.has(k); },
    target(read) { floorOf = typeof read === 'function' ? read : () => -Infinity; },
    destroy() { if (destroyed) return; destroyed = true; ycbcrHeld = null; refPlanes = null; dropTwin(); dropTwinReference(data); twinMaps.clear(); shown = null; pinned = null; fields.clear(); zoneStorage?.destroy(); zoneStorage = null; if (stripStore) stripStore.masks.length = 0; releasePair(); coarseMeter?.release(); coarseMeter = null; tilesOf.clear(); packTilesOf.clear(); scores.clear(); },
  };
}

export function alphaUnifiedMeasure(data, width, height, color, signal, plan, look) {
  const n = width * height * 4;
  const composed = background => {
    const out = Uint8Array.from(data.subarray(0, n));
    if (!captureComposeOver(out, out, width, height, background)) throw fault('JXL_WASM', 'WebAssembly SIMD required');
    return out;
  };
  const views = [255, 0].map(background => unifiedRebuildMeasure(composed(background), width, height, color, signal, plan, look, {alpha: data, background}));
  const steps = value => typeof value?.next === 'function';
  const worse = (a, b) => {
    if (Array.isArray(a)) return a.map((value, i) => worse(value, b[i]));
    if (!a || !b) return a ?? b;
    const key = 'ssimulacra2' in a ? 'ssimulacra2' : 'score', out = {...(b[key] < a[key] ? b : a)};
    for (const field of ['cells', 'blocks']) if (a[field] && b[field]) out[field] = a[field].map((value, i) => Math.max(value, b[field][i]));
    return out;
  };
  const both = (call) => {
    const a = call(views[0]), b = call(views[1]);
    return steps(a) || steps(b) ? (function* () { return worse(steps(a) ? yield* a : a, steps(b) ? yield* b : b); })() : worse(a, b);
  };
  return {
    measure: (image, want) => both(view => view.measure(image, want)),
    measurePair: (imageA, imageB, want) => both(view => view.measurePair(imageA, imageB, want)),
    cells: (...args) => both(view => view.cells(...args)),
    *cellsSteps(...args) { return worse(yield* views[0].cellsSteps(...args), yield* views[1].cellsSteps(...args)); },
    *measureMany(...args) { return worse(yield* views[0].measureMany(...args), yield* views[1].measureMany(...args)); },
    *measurePairSteps(...args) { return worse(yield* views[0].measurePairSteps(...args), yield* views[1].measurePairSteps(...args)); },
    *measureSteps(...args) { return worse(yield* views[0].measureSteps(...args), yield* views[1].measureSteps(...args)); },
    get memoryBytes() { return views[0].memoryBytes + views[1].memoryBytes; },
    get retainedMasks() { return views[0].retainedMasks; },
    edgeMasks() { return null; },
    *begin() {}, later() {}, settle() {},
    beforeWrite() { for (const view of views) view.beforeWrite(); },
    prepareSettle() { for (const view of views) view.prepareSettle(); },
    trim(allOuts) { for (const view of views) view.trim(allOuts); },
    pin(image, set) { return views.map(view => view.pin(image, set)).every(Boolean); },
    target(read) { for (const view of views) view.target(read); },
    destroy() { for (const view of views) view.destroy(); },
  };
}
