// SPDX-License-Identifier: MIT
import {stage, carried, PASSED, journalRequest} from './step-journal.mjs';
import {complete} from './bits.mjs';
import {rgbCoefficientSteps, photoCoefficientSteps, photoQualityStep, areaFieldBase, strengthOf} from './photo-dct.mjs';
import {quantFieldValue, quantFieldBase} from './vardct-planes.mjs';
import {fixedStrategyImage} from './varblock-core.mjs';
import {TRANSFORMS} from './vardct-transforms.mjs';
import {pruneRareTransforms} from './visual-lexer-core.mjs';
import {seedLexer} from './visual-lexer-plan.mjs';
import {measuredLook} from './photo-quality-table.mjs';
import {coefficientAnsSteps} from './coefficient-ans.mjs';
import {ssimulacra2Reference} from './ssimulacra2.mjs';
import {photoNativeScores} from './photo-native-scores.mjs';
import {measuredTarget, djxlResidual} from './photo-browser-margin.mjs';
import {photoRegionTarget, clipPhotoRect, cutPhotoRGBA} from './photo-region-helpers.mjs';
import {plainLayout, planeLayoutSteps as layoutImage} from './photo-plane-levels.mjs';
import {photoMeasuredSteps, spannedSteps} from './photo-measured-steps.mjs';
import {gcPlaneBound} from './gpu-arithmetic.mjs';
import {qualitySteps} from './photo-quality-search.mjs';
import {cpuMeasure} from './photo-measure.mjs';
import {twinCellMap} from './meter-cell-twin.mjs';
import {writeImageSteps} from './photo-image-write.mjs';
import {pageFrameSteps} from './photo-frame-bands.mjs';
import {rgbCoefficientBandsSteps} from './photo-coefficient-bands.mjs';
import {gammaPicture, linearPicture, pictureOutputs, cropGuard, qualifyPhotoImage} from './photo-region-score.mjs';
import {P3_TRANSFORM} from './color-transform.mjs';
import {photoReference} from './photo-reference.mjs';
import {fault} from './fault.mjs';


const check = signal => { if (signal?.aborted) throw signal.reason; };
const LEVEL = [0.65, 0.65, 0.5, 0.5, 0.65, 0.65];

function fillRGBPhotoPlanes(pixels, width, height, stride, planes, from, to, ycbcr = false) {
  const W = stride * 8;
  for (let at = from, y = Math.floor(from / W); at < to; y++) {
    const end = Math.min(to, (y + 1) * W);
    for (let x = at - y * W; at < end; x++, at++) {
      const p = (Math.min(height - 1, y) * width + Math.min(width - 1, x)) * 4;
      const r = pixels[p], g = pixels[p + 1], b = pixels[p + 2];
      if (ycbcr) {
        planes[0][at] = -0.168735892 * r - 0.331264108 * g + 0.5 * b;
        planes[1][at] = 0.299 * r + 0.587 * g + 0.114 * b - 128;
        planes[2][at] = 0.5 * r - 0.418687589 * g - 0.081312411 * b;
      } else {
        planes[0][at] = r - g; planes[1][at] = g; planes[2][at] = b - g;
      }
    }
  }
}
const rgbPhotoUnit = (areas, quality) => quantFieldBase(16, areaFieldBase(areas, quality, 'regions', areas?.some(a => a.quality !== quality)).peak);
function fillRGBPhotoScaledFields(source, fields, from, to, unit = 16) {
  for (let at = from; at < to; at++) fields[at] = source[at] * unit;
  return fields;
}
function rgbPhotoBlockBase(plain, planes, quantFields, planeBound, unit = 16) {
  const ordered = plain.ycbcr ? [1, 0, 2].map(i => plain.components[i]) : plain.components;
  return {...plain, ...(plain.ycbcr && {frameOrder: true}), quantScale: 16 * unit, quantFieldBase: (plain.quantFieldBase || 2) * unit, planes, planeBound, quantFields,
    components: ordered.map(c => ({...c, quant: Float64Array.from(c.quant, q => q * unit)}))};
}
function plainCoefficients(pixels, width, height, quality, colorSpace, areas, ycbcr, crops) {
  return complete(ycbcr ? photoCoefficientSteps(pixels, width, height, quality, colorSpace, false, true, areas, {crops})
    : rgbCoefficientSteps(pixels, width, height, quality, colorSpace, areas));
}
function blockBase(pixels, width, height, plain, unit, needBound = true) {
  const stride = plain.components[0].stride, rows = plain.components[0].rows, W = stride * 8, H = rows * 8;
  const planes = [0, 1, 2].map(() => new Float64Array(W * H));
  fillRGBPhotoPlanes(pixels, width, height, stride, planes, 0, W * H, plain.ycbcr === true);
  const planeBound = !(typeof __RAPIER_JXL_NO_GPU__ !== 'undefined' && __RAPIER_JXL_NO_GPU__ === true) && needBound ? gcPlaneBound(planes) : 255;
  const fields = plain.quantFields && fillRGBPhotoScaledFields(plain.quantFields, new Uint16Array(plain.quantFields.length), 0, plain.quantFields.length, unit);
  return {...rgbPhotoBlockBase(plain, planes, fields, planeBound, unit), planeRows: () => ({planes, top: 0, stride: W}), devicePlanes: {}};
}

function rgbPhotoFieldBlock(fields, stride, bx, by, bw, bh) {
  const q = fields[by * stride + bx];
  for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) if (fields[(by + y) * stride + bx + x] !== q) return false;
  return true;
}
function fieldAdmission(base) {
  const fields = ('photoBoundaries' in base ? base.photoBoundaries : base.quantFields), stride = base.components[0].stride;
  return !fields ? undefined : (_id, bx, by, bw, bh) => rgbPhotoFieldBlock(fields, stride, bx, by, bw, bh);
}

const blockOptions = base => ({perceptual: true, tableBands: 8, deadzone: LEVEL, model: 'simple', rate: [1, 3, 2, 0.6],
  lambda: 0.28, sizeScale: 1.03, ids: [4, 5, 6, 7, 8, 9, 10, 11], validBlock: fieldAdmission(base)});

function fillRGBPhotoQualityFields(original, active, scale, fieldScale, fields, from, to) {
  for (let i = from; i < to; i++) {
    const v = original[i];
    fields[i] = quantFieldValue(v * (active[i] ? scale * (fieldScale?.[i] ?? 1) : 1));
  }
  return fields;
}

function rgbProvider(pixels, width, height, plain, {quality, colorSpace, active, signal, ans, scoreScope, unit}) {
  const canonical = blockBase(pixels, width, height, plain, unit), original = canonical.quantFields ?? new Uint16Array(canonical.components[0].stride * canonical.components[0].rows).fill(canonical.quantFieldBase);
  const boundaries = canonical.quantFields, layout = plainLayout(canonical), written = new WeakMap();
  const make = (q, {fieldScale, sharpness, keepPlanes} = {}) => {
    check(signal);
    const scale = photoQualityStep(quality, 'regions') / photoQualityStep(q, 'regions');
    const fields = fillRGBPhotoQualityFields(original, active, scale, fieldScale, new Uint16Array(original.length), 0, original.length);
    const base = {...canonical, quantFields: fields, photoBoundaries: boundaries, ...(sharpness && {sharpness})};
    if (keepPlanes) return base;
    return fixedStrategyImage(base, width, height, {...blockOptions(base), layout}).image;
  };
  const provider = {width, height, base: make,
    blockOptions: base => ({...blockOptions(base), perceptual: false}),
    *image(q, options) {
      const base = make(q, {...options, keepPlanes: true}), settings = blockOptions(base);
      const image = yield* layoutImage(base, width, height, layout, settings, signal);
      scoreScope?.register(image, settings.deadzone);
      return image;
    },
    *layout(base, chosen, options) { return yield* layoutImage(base, width, height, chosen, options, signal); },
    *write(image, effort) {
      const bytes = yield* writeImageSteps(image, effort);
      written.set(bytes, image); return bytes;
    },
    estimate() { throw fault('JXL_INTERNAL', 'photo-rgb:estimate'); },
  };
  return {provider, written, canonical};
}
function rgbPhotoActiveBounds(r, width, height) {
  const x0 = Math.max(0, Math.floor(r.x)), x1 = Math.min(width, Math.ceil(r.x + r.width));
  const y0 = Math.max(0, Math.floor(r.y)), y1 = Math.min(height, Math.ceil(r.y + r.height));
  return {x0, x1, y0, y1};
}
function fillRGBPhotoActiveCells(active, width, bounds, exact, pixels, mask, from, to) {
  const {x0, x1, y0, y1} = bounds, stride = Math.ceil(width / 8);
  const bx0 = Math.floor(x0 / 8), by0 = Math.floor(y0 / 8), columns = Math.max(0, Math.ceil(x1 / 8) - bx0);
  for (let at = from; at < to; at++) {
    const by = by0 + Math.floor(at / columns), bx = bx0 + at % columns, cell = by * stride + bx;
    if (active[cell]) continue;
    for (let y = Math.max(y0, by * 8); y < Math.min(y1, by * 8 + 8) && !active[cell]; y++)
      for (let x = Math.max(x0, bx * 8); x < Math.min(x1, bx * 8 + 8); x++) {
        const p = y * width + x;
        if (!exact?.[p] && (!mask || pixels[p * 4 + 3] >= 128)) { active[cell] = 1; break; }
      }
  }
}
function activeCells(width, height, crops, exact, pixels, mask) {
  const stride = Math.ceil(width / 8), rows = Math.ceil(height / 8), active = new Uint8Array(stride * rows);
  for (const r of crops?.length ? crops : [{x: 0, y: 0, width, height}]) {
    const bounds = rgbPhotoActiveBounds(r, width, height), {x0, x1, y0, y1} = bounds;
    const count = Math.max(0, Math.ceil(x1 / 8) - Math.floor(x0 / 8)) * Math.max(0, Math.ceil(y1 / 8) - Math.floor(y0 / 8));
    fillRGBPhotoActiveCells(active, width, bounds, exact, pixels, mask, 0, count);
  }
  return active;
}
function* rgbPhotoBandSteps(pixels, width, height, {quality, colorSpace, areas, ycbcr = false, effort = 7, signal,
  reference = pixels, project = null, crops = areas, exact = null, mask = false, ans = null, origin = {x: 0, y: 0}, photoSearch = null, scoreScope = null} = {}) {
  check(signal);
  if (effort >= 6 && !photoSearch?.blocks) throw fault('JXL_INTERNAL', 'photo-rgb:search');
  const measured = photoSearch?.measured ?? photoMeasuredSteps;
  const plain = plainCoefficients(pixels, width, height, quality, colorSpace, areas, ycbcr, crops);
  const active = activeCells(width, height, crops, exact, pixels, mask), {provider, written, canonical} = rgbProvider(pixels, width, height, plain,
    {quality, colorSpace, active, signal, ans, scoreScope, unit: rgbPhotoUnit(areas, quality)});
  try { return yield* rgbPhotoSearchSteps(provider, written, canonical, plain, active, pixels, width, height,
    {quality, colorSpace, effort, signal, reference, project, exact, mask, origin, photoSearch, scoreScope, measured}); }
  finally { canonical.devicePlanes.release?.(); }
}
function* rgbPhotoSearchSteps(provider, written, canonical, plain, active, pixels, width, height,
  {quality, colorSpace, effort, signal, reference, project, exact, mask, origin, photoSearch, scoreScope, measured}) {
  let floor = effort >= 6 ? yield* photoSearch.blocks(canonical, width, height, blockOptions(canonical), signal)
    : {image: yield* provider.image(quality, {filter: 'plain'})};
  if (effort === 6 || effort === 7 || !active.some(Boolean)) return {...floor, plain};
  let rebuilt = null;
  const gammaOf = image => (rebuilt?.image === image ? rebuilt : rebuilt = {image, planes: gammaPicture(image, {reference, exact, pixels, mask})}).planes;
  const toLinear = image => linearPicture(image, {colorSpace, reference, exact, pixels, mask, project}, gammaOf(image));
  const cpu = cpuMeasure(reference, width, height, {native: true, immutable: true, reconstruct: toLinear,
    reference: colorSpace === 'display-p3' ? () => photoReference(reference, width, height, P3_TRANSFORM) : null,
    rgbaOutputs: image => pictureOutputs(image, {colorSpace, reference, exact, pixels, mask}, origin, gammaOf(image)),
    cellMap: twinCellMap,
    cacheBytes: Math.min(16 << 20, width * height * 48)});
  const measure = (image, want) => scoreScope ? scoreScope.score(image, want, cpu) : cpu(image, want);
  try {
    const own = measure(floor.image, {ssimulacra2: true, butteraugli: false});
    const ownBytes = yield* provider.write(floor.image, effort);
    if (effort < 7) {
      const best = yield* measured(qualitySteps(q => provider.image(q, {filter: 'plain'}), {ssimulacra2: own.ssimulacra2},
        {start: quality, low: 1, high: 99, probes: effort === 5 ? 6 : 12, initial: {quality, image: floor.image, scores: own}}), measure, signal);
      if (best.quality !== quality && best.scores.ssimulacra2 >= own.ssimulacra2) {
        const image = yield* provider.image(best.quality, {filter: 'plain'}), bytes = yield* provider.write(image, effort);
        if (bytes.length < ownBytes.length) floor = {image, candidate: 'plain', quality: best.quality};
      }
    } else {
      const found = yield* measured(photoSearch.score(provider, {ssimulacra2: own.ssimulacra2 + 0.04}, {
        candidates: effort >= 9 ? ['plain', 'blocks', 'field', 'closed'] : ['field'],
        effort, start: quality, aq: {...photoSearch.aq, active}, exactSize: true,
      }), measure, signal);
      if (found?.pass && found.bytes.length < ownBytes.length) floor = {image: written.get(found.bytes), candidate: found.candidate, quality: found.quality};
    }
    return {...floor, plain};
  } finally { cpu.destroy(); rebuilt = null; }
}

function imageRecipe(image) {
  const layout = new Uint32Array(image.strategyData.blocks.length * 3);
  image.strategyData.blocks.forEach(({id, bx, by}, i) => layout.set([id, bx, by], i * 3));
  return {layout, fields: image.quantFields?.slice(), ...(image.sharpness && {sharpness: image.sharpness.slice()}), perceptual: image.perceptual === true,
    ...(image.pooledField && {pooledField: true}),
    ...((typeof __RAPIER_JXL_TEACH__ === 'undefined' || __RAPIER_JXL_TEACH__ === true) && {teachMergedQuantField: image.teachMergedQuantField})};
}
function rebuildImage(pixels, width, height, options, recipe) {
  const plain = plainCoefficients(pixels, width, height, options.quality, options.colorSpace, options.areas, options.ycbcr === true, options.crops);
  const base = blockBase(pixels, width, height, plain, rgbPhotoUnit(options.areas, options.quality));
  base.photoBoundaries = base.quantFields;
  if (recipe.fields) base.quantFields = recipe.fields;
  if (recipe.sharpness) base.sharpness = recipe.sharpness;
  const layout = Array.from({length: recipe.layout.length / 3}, (_, i) =>
    ({id: recipe.layout[i * 3], bx: recipe.layout[i * 3 + 1], by: recipe.layout[i * 3 + 2]}));
  return fixedStrategyImage(base, width, height, {...blockOptions(base), perceptual: recipe.perceptual, layout,
    ...(recipe.pooledField && {pooledField: true}),
    ...((typeof __RAPIER_JXL_TEACH__ === 'undefined' || __RAPIER_JXL_TEACH__ === true) && {teachMergedQuantField: recipe.teachMergedQuantField})}).image;
}

const regionLexer = carried => (typeof __RAPIER_JXL_TEACH__ === 'undefined' || __RAPIER_JXL_TEACH__ === true) &&
  (globalThis.__RAPIER_JXL_REGION_LEXER === true || carried === true);
const PLAN_COMPACT = Object.freeze({compactDct8: true, tableBands: 6, dct8Bands: 8});
const BANDED_PLAN_PIXELS = 524288, MAX_BANDED_PLAN_PIXELS = 1048576;
const regionDeadzone = quality => {
  const s = strengthOf(quality);
  return [0.65, 0.65, 0.5 + 0.08 * s, 0.5 + 0.14 * s, 0.65, 0.65];
};
export const isPlainLayout = layout => !layout || layout.every(b => b.id === 0);

export function splitRegionLayout(layout, width, height, {exact = null, areas = null, quantFields = null, pixels = null, mask = false} = {}) {
  if (!layout?.length) return layout;
  const stride = Math.ceil(width / 8), rows = Math.ceil(height / 8), n8 = stride * rows;
  let exactCell = null;
  if (exact || (mask && pixels)) {
    exactCell = new Uint8Array(n8);
    for (let by = 0; by < rows; by++) {
      const y0 = by * 8, y1 = Math.min(height, y0 + 8);
      for (let bx = 0; bx < stride; bx++) {
        const x0 = bx * 8, x1 = Math.min(width, x0 + 8);
        let hasPhoto = 0;
        for (let y = y0; y < y1 && !hasPhoto; y++) {
          const rOff = y * width;
          for (let x = x0; x < x1; x++) {
            const p = rOff + x;
            if (!exact?.[p] && (!mask || pixels[p * 4 + 3] >= 128)) { hasPhoto = 1; break; }
          }
        }
        exactCell[by * stride + bx] = hasPhoto ? 0 : 1;
      }
    }
  }
  let areaOwner = null;
  if (areas?.length) {
    areaOwner = new Int32Array(n8);
    const areaBest = new Float64Array(n8).fill(-Infinity);
    for (let idx = 0; idx < areas.length; idx++) {
      const a = areas[idx];
      if (!Number.isFinite(a.quality)) continue;
      const by0 = Math.max(0, Math.ceil((a.y - 4) / 8)), bx0 = Math.max(0, Math.ceil((a.x - 4) / 8));
      for (let by = by0; by < rows && by * 8 + 4 < a.y + a.height; by++) {
        for (let bx = bx0; bx < stride && bx * 8 + 4 < a.x + a.width; bx++) {
          const cell = by * stride + bx;
          if (a.quality >= areaBest[cell]) { areaBest[cell] = a.quality; areaOwner[cell] = idx + 1; }
        }
      }
    }
  }
  const out = [];
  let split = false;
  for (const b of layout) {
    const t = TRANSFORMS[b.id];
    if (!t) { split = true; if (b.bx < stride && b.by < rows) out.push({id: 0, bx: b.bx, by: b.by}); continue; }
    const tw = Math.max(1, t.width >> 3), th = Math.max(1, t.height >> 3);
    if (b.id === 0) { if (b.bx < stride && b.by < rows) out.push(b); continue; }
    if (tw === 1 && th === 1) { split = true; if (b.bx < stride && b.by < rows) out.push({id: 0, bx: b.bx, by: b.by}); continue; }
    const c0 = b.by * stride + b.bx, own0 = areaOwner ? areaOwner[c0] : 0, qf0 = quantFields ? quantFields[c0] : 0;
    let ok = b.bx + tw <= stride && b.by + th <= rows;
    for (let dy = 0; dy < th && ok; dy++) {
      const row = (b.by + dy) * stride + b.bx;
      for (let dx = 0; dx < tw; dx++) {
        const c = row + dx;
        if ((exactCell && exactCell[c]) || (areaOwner && areaOwner[c] !== own0) || (quantFields && quantFields[c] !== qf0)) { ok = false; break; }
      }
    }
    if (ok) { out.push(b); continue; }
    split = true;
    for (let dy = 0; dy < th; dy++) for (let dx = 0; dx < tw; dx++)
      if (b.bx + dx < stride && b.by + dy < rows) out.push({id: 0, bx: b.bx + dx, by: b.by + dy});
  }
  return pruneRareTransforms(split ? out.sort((a, c) => (a.by - c.by) || (a.bx - c.bx)) : out);
}

export function regionPlanImage(pixels, width, height, plain, layout, {quality, areas = null, crops = areas, exact = null, mask = false, field = null, options = null} = {}) {
  const unit = rgbPhotoUnit(areas, quality), base = blockBase(pixels, width, height, plain, unit, false);
  base.photoBoundaries = base.quantFields;
  if (field) {
    const active = activeCells(width, height, crops, exact, pixels, mask);
    const orig = base.quantFields ?? new Uint16Array(base.components[0].stride * base.components[0].rows).fill(base.quantFieldBase);
    base.quantFields = fillRGBPhotoQualityFields(orig, active, 1, field, new Uint16Array(orig.length), 0, orig.length);
  }
  const baseOpts = options ?? PLAN_COMPACT;
  return fixedStrategyImage(base, width, height, {
    perceptual: false, model: 'simple', sizeScale: 1.03, deadzone: regionDeadzone(quality),
    ...(quality > 85 && {gentleChromaDz: true}), ...baseOpts, layout,
  }).image;
}

function* regionPlanBandedSteps(rows, width, height, layout, {quality, colorSpace, areas = null, crops = areas, ycbcr = true,
  exactRows = null, referenceRows = rows, mask = false, field = null, options = null, guard = null}) {
  const stride = Math.ceil(width / 8);
  const strategy = {
    *band(pixels, w, h, info) {
      const by0 = info.top >> 3, bandRows = Math.ceil(h / 8), by1 = by0 + bandRows;
      const bandLayout = layout.filter(b => b.by >= by0 && b.by < by1).map(b => b.by ? {...b, by: b.by - by0} : b);
      const bandField = field ? field.subarray(by0 * stride, by1 * stride) : null;
      const dz = options?.deadzoneMap;
      const bandOpts = dz ? {...options, deadzoneMap: dz.subarray(by0 * stride, by1 * stride)} : options;
      const plain = plainCoefficients(pixels, w, h, info.quality, info.colorSpace, info.areas, info.ycbcr === true, info.crops);
      const exact = exactRows?.(info.top, h) ?? null;
      return regionPlanImage(pixels, w, h, plain, bandLayout, {
        quality: info.quality, areas: info.areas, crops: info.crops, exact, mask, field: bandField, options: bandOpts,
      });
    },
    summary: image => ({recipe: imageRecipe(image)}),
    *after(image, top, full) {
      if (!guard) return;
      const h = image.height, picture = full();
      const src = rows(top, h).slice(), ref = referenceRows === rows ? src : referenceRows(top, h).slice();
      guard.add(src, picture, picture, top, ref, exactRows?.(top, h));
      if (!guard.passed()) throw GUARD_FAILED;
    },
  };
  return yield* rgbCoefficientBandsSteps(rows, width, height, {quality, colorSpace, areas, ycbcr, crops, strategy});
}

function rdKeepsPlan(floorBytesLen, planBytesLen, floorMeasurements, planMeasurements) {
  if (!(planBytesLen < floorBytesLen)) return false;
  if (!floorMeasurements?.length || floorMeasurements.length !== planMeasurements?.length) return true;
  const saved = (floorBytesLen - planBytesLen) / floorBytesLen;
  for (let i = 0; i < floorMeasurements.length; i++) {
    const drop = Math.max(0, floorMeasurements[i].score - planMeasurements[i].score);
    if (drop > 0.25 || saved < 0.15 * drop) return false;
  }
  return true;
}

function plainAcNonZero(plain) {
  let nz = 0;
  if (!plain.nonZero) return 0;
  for (let c = 0; c < 3; c++) {
    const arr = plain.nonZero[c];
    for (let i = 0; i < arr.length; i++) nz += arr[i];
  }
  return nz;
}
function strategyAcNonZero(image) {
  let nz = 0;
  for (const b of image.strategyData.blocks) {
    const {area, size, order, coeffs} = b;
    for (let c = 0; c < 3; c++) {
      const p = coeffs[c];
      for (let k = area; k < size; k++) if (p[order[k]]) nz++;
    }
  }
  return nz;
}
function layoutVariableCells(layout) {
  let cells = 0;
  for (const b of layout) if (b.id) {
    const t = TRANSFORMS[b.id];
    if (t) cells += Math.max(1, t.width >> 3) * Math.max(1, t.height >> 3);
  }
  return cells;
}

const PROBE_SIDE = 256;
function probeWindowForCrop(width, height, r) {
  const {x: x0, y: y0, width: w, height: h} = r;
  if (w < PROBE_SIDE || h < PROBE_SIDE || width < PROBE_SIDE || height < PROBE_SIDE) return null;
  const snap = (o, span, limit) => {
    const aligned = (o + ((span - PROBE_SIDE) >> 1) + 32) & ~63;
    return aligned + PROBE_SIDE <= limit ? Math.max(0, aligned) : (limit - PROBE_SIDE) & ~63;
  };
  const tx = snap(x0, w, width), ty = snap(y0, h, height);
  return tx >= 0 && ty >= 0 && tx + PROBE_SIDE <= width && ty + PROBE_SIDE <= height ? [tx, ty] : null;
}

function sliceSubImage(image, tx, ty, tw, th) {
  const stride = image.components[0].stride, bx0 = tx >> 3, by0 = ty >> 3, subStride = tw >> 3, subRows = th >> 3;
  const subCells = subStride * subRows, {cfl} = image;
  const copy2d = (src, T) => {
    const dst = new T(subCells);
    for (let r = 0; r < subRows; r++) dst.set(src.subarray((by0 + r) * stride + bx0, (by0 + r) * stride + bx0 + subStride), r * subStride);
    return dst;
  };
  let cflSub = null;
  if (cfl) {
    const cx0 = bx0 >> 3, cy0 = by0 >> 3, cw = Math.ceil(subStride / 8), ch = Math.ceil(subRows / 8);
    const x = new Int16Array(cw * ch), b = new Int16Array(cw * ch);
    for (let r = 0; r < ch; r++) {
      x.set(cfl.x.subarray((cy0 + r) * cfl.width + cx0, (cy0 + r) * cfl.width + cx0 + cw), r * cw);
      b.set(cfl.b.subarray((cy0 + r) * cfl.width + cx0, (cy0 + r) * cfl.width + cx0 + cw), r * cw);
    }
    cflSub = {width: cw, x, b};
  }
  if (!image.strategyData) {
    return {...image, width: tw, height: th, alpha: null,
      components: image.components.map(c => {
        const coeffs = new Int16Array(subCells * 64);
        for (let r = 0; r < subRows; r++) coeffs.set(c.coeffs.subarray(((by0 + r) * stride + bx0) * 64, ((by0 + r) * stride + bx0 + subStride) * 64), r * subStride * 64);
        return {...c, stride: subStride, rows: subRows, coeffs, ...(c.dc && {dc: copy2d(c.dc, Int32Array)})};
      }),
      quantFields: image.quantFields ? copy2d(image.quantFields, Uint16Array) : undefined,
      ...(cflSub && {cfl: cflSub})};
  }
  const blocks = [];
  for (const b of image.strategyData.blocks) {
    const t = TRANSFORMS[b.id], bw = t ? Math.max(1, t.width >> 3) : 1, bh = t ? Math.max(1, t.height >> 3) : 1;
    if (b.bx >= bx0 && b.bx + bw <= bx0 + subStride && b.by >= by0 && b.by + bh <= by0 + subRows)
      blocks.push({...b, bx: b.bx - bx0, by: b.by - by0});
  }
  if (blocks.reduce((s, b) => s + b.area, 0) !== subCells) return null;
  return {...image, width: tw, height: th, alpha: null,
    components: image.components.map(c => ({...c, stride: subStride, rows: subRows, dc: copy2d(c.dc, Int32Array)})),
    quantFields: image.quantFields ? copy2d(image.quantFields, Uint16Array) : undefined,
    strategyData: {...image.strategyData, stride: subStride, blocks},
    ...(cflSub && {cfl: cflSub})};
}

function cutExactMask(exact, sw, x0, y0, w, h) {
  const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) out.set(exact.subarray((y0 + y) * sw + x0, (y0 + y) * sw + x0 + w), y * w);
  return out;
}

function fastQualifyLowRegion(planImage, plainImage, {pixels, reference, exact, width, height, crops, intent, mask, colorSpace, origin}) {
  const list = (crops?.length ? crops : [{x: 0, y: 0, width, height}]).map(r => clipPhotoRect(r, width, height)).filter(r => r.width >= 8 && r.height >= 8);
  if (!list.length) return false;
  for (const r of list) {
    const threshold = measuredTarget(photoRegionTarget(intent, Math.min(r.width, r.height), false));
    const win = probeWindowForCrop(width, height, r);
    if (win) {
      const [tx, ty] = win, subPlan = sliceSubImage(planImage, tx, ty, PROBE_SIDE, PROBE_SIDE);
      if (subPlan) {
        const subRef = cutPhotoRGBA(reference, width, tx, ty, PROBE_SIDE, PROBE_SIDE);
        const subPix = pixels === reference ? subRef : cutPhotoRGBA(pixels, width, tx, ty, PROBE_SIDE, PROBE_SIDE);
        const subEx = exact ? cutExactMask(exact, width, tx, ty, PROBE_SIDE, PROBE_SIDE) : null;
        const pos = {x: origin.x + tx, y: origin.y + ty}, opts = {colorSpace, reference: subRef, exact: subEx, pixels: subPix, mask};
        const outputs = [...pictureOutputs(subPlan, opts, pos)];
        const n = PROBE_SIDE * PROBE_SIDE;
        const ref = photoReference(subRef, PROBE_SIDE, PROBE_SIDE, colorSpace === 'display-p3' ? P3_TRANSFORM : null);
        const prepared = ssimulacra2Reference(ref, PROBE_SIDE, PROBE_SIDE, {immutable: true, cacheBytes: n * 48, arithmetic: 'binary64'});
        let sPlan;
        try {
          const scPlan = photoNativeScores({outputs}, null, PROBE_SIDE, PROBE_SIDE, {reference: prepared});
          sPlan = Math.min(scPlan.package, scPlan.native - djxlResidual(scPlan.native, n));
        } finally { prepared.release(); }
        if (!(sPlan >= threshold)) return false;
        continue;
      }
    }
    const rows = (top, count) => pixels.subarray(top * width * 4, (top + count) * width * 4);
    const referenceRows = reference === pixels ? rows : (top, count) => reference.subarray(top * width * 4, (top + count) * width * 4);
    const exactRows = exact ? (top, count) => exact.subarray(top * width, (top + count) * width) : null;
    const pRes = qualifyPhotoImage(planImage, {rows, referenceRows, exactRows, crops: [r], readingIntent: intent, mask, colorSpace, origin, regionLexer: true});
    if (!pRes.passed || pRes.measurements[0].score < threshold) return false;
    const fRes = qualifyPhotoImage(plainImage, {rows, referenceRows, exactRows, crops: [r], readingIntent: intent, mask, colorSpace, origin});
    if (fRes.passed && fRes.measurements[0].score - pRes.measurements[0].score > 0.15) return false;
  }
  return true;
}

export const regionLexerFrameBytes = !(typeof __RAPIER_JXL_TEACH__ === 'undefined' || __RAPIER_JXL_TEACH__ === true) ? null : function regionLexerFrameBytes({pixels, reference, width, height, quality, areas = null, photoCrops = null,
  colorSpace = 'srgb', effort = 5, placement, exact = null, intent, regionLexer: jobRegionLexer}) {
  if (!regionLexer(jobRegionLexer)) return null;
  if (width < 64 || height < 64 || quality >= 100 || intent === undefined || effort < 4 || effort > 5) return null;
  const plan = seedLexer().plan(pixels, width, height, quality, intent, effort);
  if (!plan?.layout) return null;
  const n8 = Math.ceil(width / 8) * Math.ceil(height / 8);
  if (layoutVariableCells(plan.layout) * 5 < n8 && !plan.field && !plan.options?.deadzoneMap) return null;
  const mask = placement?.mask === true, crops = photoCrops ?? areas;
  const origin = {x: placement?.crop?.x ?? 0, y: placement?.crop?.y ?? 0}, look = measuredLook(intent);
  const rows = (top, count) => pixels.subarray(top * width * 4, (top + count) * width * 4);
  const referenceRows = reference === pixels ? rows : (top, count) => reference.subarray(top * width * 4, (top + count) * width * 4);
  const exactRows = exact ? (top, count) => exact.subarray(top * width, (top + count) * width) : null;
  const plain = complete(photoCoefficientSteps(pixels, width, height, quality, colorSpace, false, true, areas, {crops: photoCrops}));
  const writePlain = () => complete(coefficientAnsSteps(placement === undefined ? {...plain, _regionLexer: true} : {...plain, placement, _regionLexer: true}, effort));
  const layout = splitRegionLayout(plan.layout, width, height, {exact, areas, quantFields: plain.quantFields, pixels, mask});
  if (layoutVariableCells(layout) * 5 < n8 && !plan.field && !plan.options?.deadzoneMap) return writePlain();
  if (width * height > BANDED_PLAN_PIXELS) {
    if (width * height > MAX_BANDED_PLAN_PIXELS || (crops?.length ?? 0) > 1) return writePlain();
    const guard = cropGuard(width, height, crops, intent, mask, null, null, colorSpace, origin);
    let planImage = null;
    try {
      planImage = complete(regionPlanBandedSteps(rows, width, height, layout, {
        quality, colorSpace, areas, crops: photoCrops, ycbcr: true, exactRows, referenceRows,
        mask, field: plan.field, options: plan.options, guard,
      }));
    } catch (error) {
      if (error !== GUARD_FAILED) throw error;
    }
    if (!planImage || !guard.complete()) return writePlain();
    return complete(writeImageSteps(planImage, effort, placement, ['standard:0']));
  }
  const planImage = regionPlanImage(pixels, width, height, plain, layout, {
    quality, areas, crops: photoCrops ?? areas, exact, mask, field: plan.field, options: plan.options,
  });
  const nzPlain = plainAcNonZero(plain), nzPlan = strategyAcNonZero(planImage), nzSaved = nzPlain - nzPlan;
  if (nzSaved < Math.max(192, nzPlain * 0.008)) return writePlain();
  if (!fastQualifyLowRegion(planImage, plain, {pixels, reference, exact, width, height, crops, intent, look, mask, colorSpace, origin}))
    return writePlain();
  const planBytes = complete(writeImageSteps(planImage, 4, placement, ['standard:0']));
  if (nzSaved >= Math.max(1024, nzPlain * 0.01)) return planBytes;
  const plainBytes = writePlain();
  return planBytes.length < plainBytes.length ? planBytes : plainBytes;
}

const GUARD_FAILED = Symbol('crop guard failed');
export function* regionPhotoFrameSteps(rows, width, height, options) {
  const {photoBlockEffort: effort = 7, readingIntent, readingLook, signal, photoCrops, referenceRows = rows, exactRows = null,
    project = null, photoAdmission = null, photoSearch = null, floorImage = null, floorBytes = null, floorCached = null, floorWriter = null,
    lexer = null, photoScoreMemo = null, ...frame} = options;
  const origin = {x: frame.placement?.crop?.x ?? 0, y: frame.placement?.crop?.y ?? 0}, ycbcr = !frame.placement?.patches;
  const writerEffort = Math.max(effort, frame.effort ?? effort);
  const memoFrame = photoScoreMemo?.frame(rows, width, height, options);
  if (floorImage) {
    if (!(typeof __RAPIER_JXL_TEACH__ === 'undefined' || __RAPIER_JXL_TEACH__ === true) || !regionLexer()) {
      const result = qualifyPhotoImage(floorImage, {rows, referenceRows, exactRows, crops: photoCrops ?? frame.areas,
        readingIntent, readingLook, mask: frame.placement?.mask === true, project, signal, colorSpace: frame.colorSpace, origin});
      check(signal); photoAdmission?.record(floorBytes, result.passed, result.measurements); return floorBytes;
    }
    const mask = frame.placement?.mask === true, crops = photoCrops ?? frame.areas;
    let floorResult = floorCached ? {passed: floorCached.passed, measurements: floorCached.scored} : null;
    const ensureFloor = () => floorResult ??= qualifyPhotoImage(floorImage, {rows, referenceRows, exactRows, crops,
      readingIntent, readingLook, mask, project, signal, colorSpace: frame.colorSpace, origin});
    if ((typeof __RAPIER_JXL_TEACH__ === 'undefined' || __RAPIER_JXL_TEACH__ === true) && regionLexer() && lexer && readingIntent !== undefined && frame.quality < 100 && width >= 64 && height >= 64) {
      const cacheKey = `${origin.x},${origin.y},${width}x${height}:${readingIntent}:${frame.areas ? frame.areas.map(a => `${a.x},${a.y},${a.width},${a.height}`).join(';') : '-'}`;
      let cached = (lexer.regionPlans ??= new Map()).get(cacheKey);
      let pixels = null, exact = null;
      if (cached === undefined) {
        pixels = rows(0, height);
        exact = exactRows ? exactRows(0, height) : null;
        const rawPlan = lexer.plan(pixels, width, height, frame.quality, readingIntent, 6);
        const split = rawPlan?.layout ? splitRegionLayout(rawPlan.layout, width, height, {
          exact, areas: frame.areas, quantFields: floorImage.quantFields, pixels, mask,
        }) : null;
        const n8 = Math.ceil(width / 8) * Math.ceil(height / 8);
        cached = split && (layoutVariableCells(split) * 5 >= n8 || rawPlan.field || rawPlan.options?.deadzoneMap)
          ? {layout: split, field: rawPlan.field ?? null, options: rawPlan.options ?? null} : null;
        lexer.regionPlans.set(cacheKey, cached);
      }
      if (cached && !(width * height > BANDED_PLAN_PIXELS && (width * height > MAX_BANDED_PLAN_PIXELS || (crops?.length ?? 0) > 1))) {
        let planImage = null, planPassed = false, planMeasurements = null, nzPlain = 0, nzSaved = 0;
        if (width * height > BANDED_PLAN_PIXELS) {
          const guard = cropGuard(width, height, crops, readingIntent, mask, project, signal, frame.colorSpace, origin, readingLook);
          try {
            planImage = yield* regionPlanBandedSteps(rows, width, height, cached.layout, {
              quality: frame.quality, colorSpace: frame.colorSpace, areas: frame.areas, crops: photoCrops, ycbcr,
              exactRows, referenceRows, mask, field: cached.field, options: cached.options, guard,
            });
            planPassed = guard.complete();
            planMeasurements = guard.measurements();
          } catch (error) {
            if (error !== GUARD_FAILED) throw error;
          }
        } else {
          pixels ??= rows(0, height);
          exact ??= exactRows ? exactRows(0, height) : null;
          const planQ = Math.min(99.5, frame.quality + 0.3);
          const planAreas = frame.areas?.map(a => Number.isFinite(a.quality) ? {...a, quality: Math.min(99.5, a.quality + 0.3)} : a);
          planImage = regionPlanImage(pixels, width, height, floorImage, cached.layout, {
            quality: planQ, areas: planAreas, crops, exact, mask, field: cached.field, options: cached.options,
          });
          nzPlain = plainAcNonZero(floorImage);
          nzSaved = nzPlain - strategyAcNonZero(planImage);
          if (nzSaved >= Math.max(192, nzPlain * 0.008)) {
            const pRes = qualifyPhotoImage(planImage, {rows, referenceRows, exactRows, crops,
              readingIntent, readingLook, mask, project, signal, colorSpace: frame.colorSpace, origin, regionLexer: true});
            planPassed = pRes.passed;
            planMeasurements = pRes.measurements;
          }
        }
        check(signal);
        if (planPassed && planImage) {
          const designs = frame.quality >= 86 ? ['standard:0', 'dcBuckets:wanted'] : ['standard:0'];
          const planBytes = yield* writeImageSteps(planImage, frame.effort ?? effort, frame.placement, designs);
          check(signal);
          if (nzSaved >= Math.max(1024, nzPlain * 0.012) && !floorCached && !floorBytes) {
            photoAdmission?.record(planBytes, true, planMeasurements);
            return planBytes;
          }
          const result = ensureFloor();
          check(signal);
          if (!result.passed) {
            photoAdmission?.record(planBytes, true, planMeasurements);
            return planBytes;
          }
          const fBytes = floorCached?.bytes ?? floorBytes ?? floorWriter();
          if (rdKeepsPlan(fBytes.length, planBytes.length, result.measurements, planMeasurements)) {
            photoAdmission?.record(planBytes, true, planMeasurements);
            return planBytes;
          }
          photoAdmission?.record(fBytes, true, result.measurements);
          return fBytes;
        }
      }
    }
    const result = ensureFloor();
    check(signal);
    if (!result.passed && !floorBytes && !floorCached && floorWriter && photoAdmission) {
      const rejected = new Uint8Array(0);
      photoAdmission.record(rejected, false, result.measurements);
      return rejected;
    }
    const fBytes = floorCached?.bytes ?? floorBytes ?? floorWriter();
    photoAdmission?.record(fBytes, result.passed, result.measurements);
    return fBytes;
  }
  const newGuard = () => cropGuard(width, height, photoCrops ?? frame.areas, readingIntent,
    frame.placement?.mask === true, project, signal, frame.colorSpace, origin, readingLook);
  const observe = guard => Object.assign((image, pixels, top) => guard.add(pixels, image, image, top,
    referenceRows(top, image.height), exactRows?.(top, image.height)), {state: guard.state, restore: guard.restore});
  if (effort === 4) {
    const guard = newGuard();
    const bytes = yield* pageFrameSteps(rows, width, height, {...frame, ycbcr, crops: photoCrops, observeBand: observe(guard)});
    check(signal); photoAdmission?.record(bytes, guard.complete(), guard.measurements()); return bytes;
  }
  const guard = newGuard(), recipes = new Map();
  const strategy = {*band(pixels, w, h, info) {
    if (info.again) {
      const recipe = recipes.get(info.top);
      if (!recipe) throw fault('JXL_INTERNAL', 'photo-rgb:recipe');
      return rebuildImage(pixels, w, h, info, recipe);
    }
    const source = pixels.slice(), reference = referenceRows(info.top, h).slice(), exact = exactRows?.(info.top, h);
    const crops = (photoCrops ?? frame.areas)?.map(r => ({...r, y: r.y - info.top}));
    let result = null;
    const recipe = yield* stage('photo-band', function* () {
      const scoreScope = memoFrame?.band(info.top, w, h);
      try {
        result = yield* rgbPhotoBandSteps(source, w, h, {...info, effort, signal, reference, crops, photoSearch, scoreScope,
          exact, mask: frame.placement?.mask === true,
          project: project && (rgba => project(rgba, info.top)), ans: frame.placement?.ans,
          origin: {x: origin.x, y: origin.y + info.top}});
        return imageRecipe(result.image);
      } finally { scoreScope?.release(); }
    }, undefined, true);
    result ??= {image: rebuildImage(source, w, h, info, recipe), plain: null};
    recipes.set(info.top, recipe);
    made = {image: result.image, plain: result.plain, source, reference, exact, info: {...info, width: w, height: h}};
    return result.image;
  },
  summary: image => ({recipe: imageRecipe(image)}),
  *after(image, top, full) {
    const band = made?.image === image ? made : null;
    made = null;
    if (!recipes.has(top)) recipes.set(top, image.extra?.recipe ?? imageRecipe(image));
    const saved = yield* carried('crop-guard', () => {
      const h = image.height, info = band?.info ?? {width, height: h, quality: frame.quality, colorSpace: frame.colorSpace, ycbcr,
        areas: frame.areas?.map(a => ({...a, y: a.y - top})), crops: photoCrops?.map(c => ({...c, y: c.y - top}))};
      const source = band?.source ?? rows(top, h).slice(), picture = band ? image : full();
      const plain = band?.plain ?? plainCoefficients(source, info.width, info.height, info.quality, info.colorSpace, info.areas, ycbcr, info.crops);
      guard.add(source, picture, plain, top, band?.reference ?? referenceRows(top, h).slice(), band ? band.exact : exactRows?.(top, h));
      return guard.state();
    });
    if (saved !== PASSED) guard.restore(saved);
    if (!guard.passed()) throw GUARD_FAILED;
  }};
  let made = null;
  let step, reply;
  const candidate = pageFrameSteps(rows, width, height, {...frame, effort: writerEffort, ycbcr, crops: photoCrops, strategy});
  try {
    while (!(step = candidate.next(reply)).done) {
      if (!guard.passed() && !journalRequest(step.value)) break;
      reply = yield typeof step.value === 'number' ? step.value * 0.95 : step.value;
    }
  } catch (error) { if (error !== GUARD_FAILED) throw error; } finally { candidate.return?.(); }
  check(signal);
  if (step?.done && guard.complete()) { photoAdmission?.record(step.value, true, guard.measurements()); return step.value; }
  const fallbackGuard = newGuard();
  const bytes = yield* spannedSteps(pageFrameSteps(rows, width, height, {...frame, ycbcr, crops: photoCrops, observeBand: observe(fallbackGuard)}), 0.95, 1);
  check(signal); photoAdmission?.record(bytes, fallbackGuard.complete(), fallbackGuard.measurements()); return bytes;
}
