// SPDX-License-Identifier: MIT
import {gaborishRows} from './photo-v6-planes.mjs';
import {gaborishPlanes} from './photo-xyb.mjs';
import {photoXYBBand} from './photo-bands.mjs';
import {V6, SMALL_V6, GABORISH, uploadBandPicture, measuredUploadPicture, highQMeasuredPicture, smallPictures} from './photo-v6-settings.mjs';
import {bandedOutputs} from './photo-reconstruct-bands.mjs';
import {rebuildPicture} from './photo-rebuild.mjs';
import {rebuildKernels, releaseRebuildKernels} from './rebuild-kernels.mjs';
import {markArena, allocArenaTo, releaseArena} from './kernel-runtime.mjs';
import {codedBytesFromLinear} from './color-bytes.mjs';
import {nativeBandOf} from './photo-output.mjs';
import {layoutPicture, unpackLayout} from './photo-layout-picture.mjs';
import {packRow} from './photo-packed-picture.mjs';
import {maskEnergy} from './photo-mask.mjs';
import {xybStrategies} from './varblocks.mjs';
import {s2CellBand, s2CellBandRef, s2CellBandWithRef} from './s2-cells.mjs';
import {restorationSizes, RESTORE_ROWS} from './vardct-restore.mjs';
import {fault} from './fault.mjs';
import {scoreBandGeometry, scoreBandFits, SCORE_RECON_ROWS, SCORE_COEFF_ROWS} from './band-geometry.mjs';
import {scoreBandCapacity} from './photo-band-storage.mjs';

const CAPTURE_OR_UPLOAD = (typeof __RAPIER_JXL_CAPTURE_PHOTO__ !== 'undefined' && __RAPIER_JXL_CAPTURE_PHOTO__ === true) ||
  (typeof __RAPIER_JXL_UPLOAD__ !== 'undefined' && __RAPIER_JXL_UPLOAD__ === true);

export function scoreBandBytes(width, height, alpha = false) {
  const w = Math.ceil(width / 8) * 8, h = Math.min(Math.ceil(height / 8) * 8, SCORE_RECON_ROWS), p = w * h, blocks = p / 64;
  const blocks52 = (w / 8) * (Math.min(Math.ceil(height / 8) * 8, SCORE_COEFF_ROWS) / 8), page = n => Math.ceil(n / 65536) * 65536;
  const {inputBytes, outputBytes} = scoreBandCapacity(width, height, alpha);
  const workFrom = page(3674112 + 36 * blocks + 131072 + Math.ceil(w / 2048) * 16384 + 12 * p);
  const restore = restorationSizes(w, h, {gaborish: true, epf: {iters: 1}}, RESTORE_ROWS)
    .reduce((sum, n) => sum + Math.ceil(n / 16) * 16, 0);
  const rebuild = page(Math.max(workFrom + 192 * blocks52 * 4, workFrom + 12 * blocks52 * 64 + 4 * p + restore + 1114112));
  const planes = 24 * w * Math.min(Math.ceil(height / 8) * 8, 80), small = 48 * blocks52;
  return inputBytes + 2 * outputBytes + 272 * 65536 + rebuild + planes + small + 4 * 1048576;
}

export function scoreBandWorkspace(width, height) {
  const w = Math.ceil(width / 8) * 8, h = Math.ceil(height / 8) * 8, geometry = scoreBandGeometry(width, height);
  const h384 = Math.min(h, SCORE_RECON_ROWS), p = w * h384, blocks = p / 64, blocks52 = (w / 8) * (Math.min(h, SCORE_COEFF_ROWS) / 8);
  const page = n => Math.ceil(n / 65536) * 65536;
  const workOffset = page(36 * blocks + 131072 + Math.ceil(w / 2048) * 16384 + 12 * p);
  const restore = restorationSizes(w, h384, {gaborish: true, epf: {iters: 1}}, RESTORE_ROWS)
    .reduce((sum, n) => sum + Math.ceil(n / 16) * 16, 0);
  const extraRebuild = page(Math.max(workOffset + 192 * blocks52 * 4, workOffset + 12 * blocks52 * 64 + 4 * p + restore + 1114112));
  const scratchHeadroom = page(5242880 + Math.max(24 * w * 80, 12 * blocks52 * 64));
  const small = new Int32Array(12 * blocks52);
  let planes = null, groupPlanes = null, multiPlanes = null, sAt = 0, wAt = 0, wasmEnd = 0, callIdx = 0, wasmI32 = null, tempRated = null;
  return {width, height, geometry, get planes() { return planes; }, get groupPlanes() { return groupPlanes; }, get gaborish() { return null; },
    fits: (w, h) => scoreBandFits(geometry, scoreBandGeometry(w, h)),
    ensurePlanes() {
      if (!planes) planes = [0, 1, 2].map(() => new Float64Array(w * Math.min(h, 80)));
    },
    ensureGroupPlanes(need) {
      if (!groupPlanes || groupPlanes[0].length < need) groupPlanes = [0, 1, 2].map(() => new Float64Array(Math.max(need, 280 * 280)));
      return groupPlanes;
    },
    ensureMultiPlanes(need) {
      if (!multiPlanes || multiPlanes[0].length < need) multiPlanes = [0, 1, 2].map(() => new Float64Array(need));
      return multiPlanes;
    },
    releaseMultiPlanes() { multiPlanes = null; },
    reset(w, h, rated = false, needRebuild = true) {
      if (!scoreBandFits(geometry, scoreBandGeometry(w, h))) throw fault('JXL_INTERNAL', 'photo-band-score:geometry');
      sAt = 0; callIdx = 0; wasmEnd = 0;
      if (rated) {
        tempRated = new Int32Array(206 * blocks52);
        wasmI32 = tempRated; wAt = 0;
      } else if (needRebuild) {
        tempRated = null;
        const rk = rebuildKernels();
        const [arenaStart] = rk.reserve([extraRebuild + scratchHeadroom]);
        wasmI32 = rk.i32; wAt = ((arenaStart + workOffset + 65535) & ~65535) >> 2;
        wasmEnd = arenaStart + extraRebuild;
      } else {
        tempRated = null; wasmI32 = null; wAt = 0;
      }
    },
    holdWasm(fn) {
      if (!wasmEnd) return fn();
      const mark = markArena();
      if (wasmEnd > mark) allocArenaTo(wasmEnd);
      try { return fn(); } finally { releaseArena(mark); }
    },
    releaseTemp() { if (wasmI32 === tempRated) wasmI32 = null; tempRated = null; wasmEnd = 0; },
    allocate(n) {
      if (!Number.isSafeInteger(n) || n < 0) throw fault('JXL_INTERNAL', 'photo-band-score:workspace');
      const idx = callIdx++;
      if (!tempRated && idx !== 1 && sAt + n <= small.length) {
        const values = small.subarray(sAt, sAt += n);
        values.fill(0);
        return values;
      }
      if (!wasmI32 || wAt + n > wasmI32.length) throw fault('JXL_INTERNAL', 'photo-band-score:workspace');
      const values = wasmI32.subarray(wAt, wAt += n);
      values.fill(0);
      return values;
    },
  };
}

const sourceOf = (rows, top, width) => {
  const end = top + rows.length / (width * 4);
  return {subarray(a, b) {
    if (a < top * width * 4 || b > end * width * 4) throw fault('JXL_INTERNAL', 'photo-band-score:bounds');
    return rows.subarray(a - top * width * 4, b - top * width * 4);
  }};
};

export function scoreBandOutputs(recipe, rows, top, width, height, y0, y1, workspace, into, rated = false, s2c = null, packageOnly = false) {
  if (!into) throw fault('JXL_INTERNAL', 'photo-band-score:into');
  let needTempRated = false;
  if (rated && recipe?.layout) {
    const lay = recipe.layout;
    for (let i = 0; i < lay.length; i += 3) {
      const id = lay[i];
      if (id === 1 || id === 2 || id === 3 || id === 12 || id === 13) { needTempRated = true; break; }
    }
  }
  try {
    const origin = recipe.origin, W = Math.ceil(width / 8) * 8;
    if (recipe.scaleOptions && s2c && rated) {
      const layout = unpackLayout(recipe.layout);
      const baseRows = recipe.base.components[0].rows, stride = recipe.base.components[0].stride;
      let planeRows = null;
      if (recipe.sharedDct) {
        planeRows = () => { throw fault('JXL_INTERNAL', 'photo-band-score:dct'); };
      } else if (recipe.sharedPlanes) {
        const sp = recipe.sharedPlanes;
        planeRows = () => ({planes: sp.planes, top: sp.top, stride: W});
      } else {
        const from = Math.max(0, origin - 8), to = Math.min(height, origin + recipe.base.height + 8);
        const need = W * Math.ceil((to - from) / 8) * 8;
        const pool = workspace?.ensureMultiPlanes?.(need) ?? [0, 1, 2].map(() => new Float64Array(need));
        const gp = gaborishPlanes(rows.subarray((from - top) * width * 4, (to - top) * width * 4), width, to - from, recipe.gaborish, pool);
        const shift = (origin - from) * W, bandPlanes = gp.map(p => p.subarray(shift));
        planeRows = () => ({planes: bandPlanes, top: 0, stride: W});
      }
      const base = {...recipe.base, ...(recipe.sharedDct && {dctPack: recipe.sharedDct}), planeRows};
      const s2Ref = s2CellBandRef(rows.subarray((y0 - top) * width * 4, (y1 - top) * width * 4), width, height, y0, y1, !!s2c.yOnly, s2c.meter);
      const fromRate = (y0 - origin) / 8 * stride, rateLen = Math.ceil((y1 - y0) / 8) * stride;
      let dzBuf = null;
      const ratesList = [], s2cParts = [];
      for (let s = 0; s < recipe.scaleOptions.length; s++) {
        workspace?.reset(width, height, needTempRated, true);
        const so = recipe.scaleOptions[s];
        let opts;
        if (so.deadzoneFill !== undefined) {
          dzBuf ??= new Float64Array(stride * baseRows);
          dzBuf.fill(so.deadzoneFill);
          const {deadzoneFill: _df, ...rest} = so;
          opts = {...rest, deadzoneMap: dzBuf, rated: true};
        } else {
          opts = {...so, rated: true};
        }
        const image = layoutPicture(base, width, base.height, layout, opts, false, workspace?.allocate);
        if (workspace?.holdWasm && image.lazyStrategy) {
          const rawRows = image.lazyStrategy.rows;
          image.lazyStrategy = {...image.lazyStrategy, rows: (...args) => workspace.holdWasm(() => rawRows(...args))};
        }
        const {package: pack} = bandedOutputs(image, y1 - y0, null, null, y0 - origin, y1 - origin, into);
        s2cParts.push(s2CellBandWithRef(s2Ref, pack));
        ratesList.push(image.rates.slice(fromRate, fromRate + rateLen));
      }
      return {pack: into.package, own: into.native, ratesList, s2cParts};
    }
    workspace?.releaseMultiPlanes?.();
    workspace?.reset(width, height, needTempRated, true);
    let planeRows = null;
    if (recipe.sharedDct) {
      planeRows = () => { throw fault('JXL_INTERNAL', 'photo-band-score:dct'); };
    } else if (recipe.sharedPlanes) {
      const sp = recipe.sharedPlanes;
      planeRows = () => ({planes: sp.planes, top: sp.top, stride: W});
    } else {
      const source = sourceOf(rows, top, width);
      workspace?.ensurePlanes?.();
      const planes = gaborishRows(source, width, height, recipe.gaborish, false, workspace?.planes);
      planeRows = (from, to, x0, x1) => {
        const band = planes(from + origin, to + origin, x0, x1);
        return {...band, top: band.top - origin, stride: W};
      };
    }
    const base = {...recipe.base, ...(recipe.sharedDct && {dctPack: recipe.sharedDct}), planeRows};
    const image = layoutPicture(base, width, base.height, unpackLayout(recipe.layout), rated ? {...recipe.options, rated: true} : recipe.options, false, workspace?.allocate);
    if (workspace?.holdWasm && image.lazyStrategy) {
      const rawRows = image.lazyStrategy.rows;
      image.lazyStrategy = {...image.lazyStrategy, rows: (...args) => workspace.holdWasm(() => rawRows(...args))};
    }
    if (recipe.gaborish?.transform) {
      const from = (y0 - origin) * width, count = (y1 - y0) * width;
      const made = rebuildPicture(image.lazyStrategy.rows(0, image.components[0].rows, true),
        {rgba: false, linear: true, views: true, transform: recipe.gaborish.transform, sliceFrom: from, sliceCount: count, transformOut: into.package});
      if (!made.transformed) codedBytesFromLinear(made.linear ? (made.sliced ? made.linear : made.linear.map(p => p.subarray(from, from + count))) : [], count, recipe.gaborish.transform, into.package);
      return {pack: into.package, own: into.native};
    }
    const {package: pack, native: own} = bandedOutputs(image, y1 - y0, s2c || packageOnly ? null : nativeBandOf(width, origin), null,
      y0 - origin, y1 - origin, into);
    const s2cPart = s2c ? s2CellBand(rows.subarray((y0 - top) * width * 4, (y1 - top) * width * 4), pack, width, height, y0, y1, !!s2c.yOnly, s2c.meter) : null;
    if (!rated) return {pack, own, ...(s2cPart && {s2cPart})};
    const stride = recipe.base.components[0].stride, from = (y0 - origin) / 8 * stride;
    return {pack, own, rates: image.rates.slice(from, from + Math.ceil((y1 - y0) / 8) * stride), ...(s2cPart && {s2cPart})};
  } finally {
    workspace?.releaseTemp?.();
  }
}

export const shapeBandChoices = CAPTURE_OR_UPLOAD ? null : function shapeBandChoices(task, workspace) {
  const {width, height, top, left = 0, cropW, cropH, rows, sharedPlanes, planeTop, gaborish, base: b, maskWeight, options, bx0, bx1, by0, by1, fieldOrigin} = task;
  workspace?.reset(width, height, false, false);
  const stride = b.stride, W = stride * 8;
  let planeRows;
  if (sharedPlanes) {
    planeRows = () => ({planes: sharedPlanes, top: planeTop, stride: W});
  } else if (cropW !== undefined && cropH !== undefined) {
    const Wc = Math.ceil(cropW / 8) * 8, Hc = Math.ceil(cropH / 8) * 8;
    const pool = workspace ? workspace.ensureGroupPlanes(Wc * Hc) : null;
    const gPlanes = gaborishPlanes(rows, cropW, cropH, gaborish, pool);
    planeRows = () => ({planes: gPlanes, top, left, stride: Wc});
  } else {
    const end = top + rows.length / (width * 4);
    const source = {subarray(a, e) {
      if (a < top * width * 4 || e > end * width * 4) throw fault('JXL_INTERNAL', 'photo-band-score:bounds');
      return rows.subarray(a - top * width * 4, e - top * width * 4);
    }};
    workspace?.ensurePlanes?.();
    const rowFn = gaborishRows(source, width, height, gaborish, false, workspace?.planes, workspace?.gaborish);
    planeRows = (f, t, x0, x1) => ({stride: W, ...rowFn(f, t, x0, x1)});
  }
  const empty = new Int16Array(0);
  const localBase = {
    width: b.width, height: b.height,
    components: b.quants.map(quant => ({h: 1, v: 1, stride, rows: b.fullRows, quant, coeffs: empty})),
    quantScale: b.quantScale, epf: b.epf, xyb: b.xyb, ycbcr: b.ycbcr,
    ...(b.quantFields && {quantFields: b.quantFields, quantFieldBase: b.quantFieldBase, ...(b.pooledField && {pooledField: true})}),
    ...(b.sharpness && {sharpness: b.sharpness}),
    ...(b.cfl && {cfl: b.cfl}),
    planeRows,
  };
  return xybStrategies(localBase, width, height, {
    ...options,
    ...(maskWeight && {maskWeight}),
    ...(fieldOrigin && {fieldOrigin}),
    priceOnly: true,
    chooseOnly: true,
    regionRows: [by0, by1],
    ...(bx0 !== undefined && bx1 !== undefined && {regionCols: [bx0, bx1]}),
  });
};

export const maskBandEnergy = CAPTURE_OR_UPLOAD ? null : function maskBandEnergy(task, workspace) {
  const {width, height, top, rows, gaborish, stride, by0, by1} = task;
  workspace?.reset(width, height, false, false);
  const source = sourceOf(rows, top, width);
  workspace?.ensurePlanes?.();
  const rowFn = gaborishRows(source, width, height, gaborish, false, workspace?.planes);
  const hf = new Float64Array((by1 - by0) * stride);
  for (let by = by0; by < by1; by++) {
    const {planes: p, top: pTop} = rowFn(by * 8, by * 8 + 8);
    maskEnergy(p, pTop - by0 * 8, stride, by - by0, by - by0 + 1, hf);
  }
  return hf;
};

export const prepBandSource = CAPTURE_OR_UPLOAD ? null : function prepBandSource(task, workspace) {
  const {rows, width, h, y, from, quality, upload, smallest, flat, grain, small, smallDc, highQ, lowScale, recipe, calibrationRow, sharedPlanes} = task;
  workspace?.reset(width, Math.max(h, 64), false, false);
  let picture;
  if (upload) {
    const band = uploadBandPicture(flat, grain, quality);
    const {fastGaborish: _fg, uploadGrain: _ug, ...rest} = highQMeasuredPicture(smallest ? measuredUploadPicture(band, flat) : band, quality, highQ, flat);
    picture = rest;
  } else {
    picture = {...(small ? (smallPictures() ? {...SMALL_V6, dcScale: [1.05, 1.2, 0.4], smallDc: true} : SMALL_V6) : V6), ...GABORISH};
  }
  const opts = {...picture, ...(smallDc && {smallDc: true}), ...(lowScale && {lowScale}), ...(recipe && {recipe}), ...(calibrationRow ? {calibrationRow} : {}), noLevels: true, bandScratch: true, keepPlanes: true};
  const made = photoXYBBand(rows, width, h, quality, opts, y - from);
  const stride = Math.ceil(width / 8), bRows = Math.ceil(h / 8), W = stride * 8;
  if (sharedPlanes) {
    const dstOff = y * W;
    for (let c = 0; c < 3; c++) sharedPlanes[c].set(made.planes[c].arenaHandle ? made.planes[c].view() : made.planes[c], dstOff);
  }
  const hf = new Float64Array(bRows * stride);
  maskEnergy(made.planes, 0, stride, 0, bRows, hf);
  return {cflX: made.cfl.x, cflB: made.cfl.b, hf, opaque: !made.alpha};
};

export const packBandRow = CAPTURE_OR_UPLOAD ? null : function packBandRow(task, workspace) {
  const {recipe, rows, top, width, height, gy} = task;
  workspace?.reset(width, height, false, true);
  const origin = recipe.origin, W = Math.ceil(width / 8) * 8;
  let planeRows;
  if (recipe.sharedPlanes) {
    const sp = recipe.sharedPlanes;
    planeRows = () => ({planes: sp.planes, top: sp.top, stride: W});
  } else {
    const source = sourceOf(rows, top, width);
    workspace?.ensurePlanes?.();
    const planes = gaborishRows(source, width, height, recipe.gaborish, false, workspace?.planes);
    planeRows = (from, to, x0, x1) => {
      const band = planes(from + origin, to + origin, x0, x1);
      return {...band, top: band.top - origin, stride: W};
    };
  }
  const base = {...recipe.base, planeRows};
  const image = layoutPicture(base, width, base.height, unpackLayout(recipe.layout), recipe.options, false, workspace?.allocate);
  const band = workspace?.holdWasm ? workspace.holdWasm(() => image.lazyStrategy.rows(0, image.components[0].rows, true)) : image.lazyStrategy.rows(0, image.components[0].rows, true);
  return packRow(band, 0, gy * 32);
};
export const rebuildStripOutputs = CAPTURE_OR_UPLOAD ? null : function rebuildStripOutputs(recipe, rows, top, width, height, y0, y1, sink) {
  const origin = recipe.origin, W = Math.ceil(width / 8) * 8;
  let planeRows = null;
  if (recipe.sharedDct) {
    planeRows = () => { throw fault('JXL_INTERNAL', 'photo-band-score:dct'); };
  } else if (recipe.sharedPlanes) {
    const sp = recipe.sharedPlanes;
    planeRows = () => ({planes: sp.planes, top: sp.top, stride: W});
  } else {
    const source = sourceOf(rows, top, width);
    const planes = gaborishRows(source, width, height, recipe.gaborish, false);
    planeRows = (from, to, x0, x1) => {
      const band = planes(from + origin, to + origin, x0, x1);
      return {...band, top: band.top - origin, stride: W};
    };
  }
  const base = {...recipe.base, ...(recipe.sharedDct && {dctPack: recipe.sharedDct}), planeRows};
  const image = layoutPicture(base, width, base.height, unpackLayout(recipe.layout), recipe.options, false);
  bandedOutputs(image, y1 - y0, nativeBandOf(width, origin), sink, y0 - origin, y1 - origin);
};
export const dropBandWorkspace = CAPTURE_OR_UPLOAD ? null : () => releaseRebuildKernels();
