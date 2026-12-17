// SPDX-License-Identifier: MIT
import {complete, BitWriter} from './bits.mjs';
import {unit, carried, stage, readEach, readAll, journaling, JOIN, PASSED} from './step-journal.mjs';
import {packLevels, unpackLevels, packedOnly} from './photo-levels.mjs';
import {photoXYBSteps} from './photo-xyb.mjs';
import {photoXYBBand, PHOTO_BAND_MARGIN} from './photo-bands.mjs';
import {V6, SMALL_V6, SMALL_V6_FINE, SPLIT_SMALL_DC, v6For, smallPicture, singleGroup, smallPictures, GABORISH, HIGH_Q_PICTURE, uploadFlat, uploadGrain, grainOf, uploadBandPicture, SMALL_PIXELS, SMALL_CLUSTERS, UPLOAD_CLUSTERS} from './photo-v6-settings.mjs';
import {screenLike} from './screen-samples.mjs';
import {varDCTSteps, blockContexts, acContexts, DCT8_DENSITY, seedLfSections, vdLfGroupCount} from './vardct.mjs';
import {lfCoder, lfCoderFor} from './lf-coding.mjs';
import {kernelHooks, ensured, missing, declined} from './kernel-hooks.mjs';
import {arenaKernels, releaseArena} from './kernels.mjs';
import {ARENA_BYTES} from './arena.mjs';
import {ordersFromCounts} from './coefficient-effort.mjs';
import {buildAnsCoding, ansGroupWriter, writeModularAnsHistograms} from './ans.mjs';
import {TokenCounts, prefixGroupWriter, tokenCountsData, tokenCountsFrom} from './entropy.mjs';
import {SCAN} from './dct8-contexts.mjs';
import {GROUP_DIM} from './frame.mjs';
import {fault, outOfMemory, hostShort} from './fault.mjs';
import {progressiveRequested} from './progressive-mode.mjs';
import {keepsSplitTokens} from './memory-device.mjs';
import {onCallEnd} from './call-scope.mjs';

let floorStrips = /* @__PURE__ */ new WeakMap();
if (typeof __RAPIER_JXL_TEACH__ === 'undefined' || __RAPIER_JXL_TEACH__ === true) onCallEnd(() => { floorStrips = new WeakMap(); }, () => { floorStrips = new WeakMap(); });
export function clearFloorStrips(data) { if (data && typeof data === 'object') floorStrips.delete(data); else floorStrips = new WeakMap(); }
export function saveFloorStrips(data, entry) { if (data && typeof data === 'object') floorStrips.set(data, entry); }
export function moveFloorStrips(from, to) { const e = from && floorStrips.get(from); if (e && to && from !== to) { floorStrips.delete(from); floorStrips.set(to, e); } }
export const packFloorStrip = (typeof __RAPIER_JXL_CAPTURE_PHOTO__ !== 'undefined' && __RAPIER_JXL_CAPTURE_PHOTO__ === true) ? null : function packFloorStrip(strip, top) {
  const stride = strip.components[0].stride, rows = strip.components[0].rows, groups = Math.ceil(stride / 32);
  const channels = strip.components.map((comp, c) => {
    const coeffs = comp.coeffs, counts = strip.nonZero[c].slice();
    let total = 0;
    for (let b = 0; b < counts.length; b++) total += counts[b];
    const at = new Uint8Array(total), levels = new Int16Array(total), dc = new Int16Array(counts.length);
    const starts = new Uint32Array(rows), groupStarts = new Uint32Array(rows * groups), natural = new Uint32Array(64);
    const w32 = coeffs.byteOffset % 4 === 0 ? new Uint32Array(coeffs.buffer, coeffs.byteOffset, coeffs.length >> 1) : null;
    for (let r = 0, n = 0; r < rows; r++) {
      starts[r] = n;
      for (let bx = 0; bx < stride; bx++) {
        if ((bx & 31) === 0) groupStarts[r * groups + (bx >> 5)] = n;
        const b = r * stride + bx, base = b << 6;
        dc[b] = coeffs[base];
        let left = counts[b];
        if (!left) continue;
        if (w32) {
          const v1 = coeffs[base + 1];
          if (v1) { at[n] = 1; levels[n++] = v1; natural[1]++; if (!--left) continue; }
          for (let w = (base >> 1) + 1; left; w++) {
            const pair = w32[w];
            if (!pair) continue;
            const k0 = (w << 1) - base, a0 = coeffs[base + k0];
            if (a0) { at[n] = k0; levels[n++] = a0; natural[k0]++; if (!--left) break; }
            const a1 = coeffs[base + k0 + 1];
            if (a1) { at[n] = k0 + 1; levels[n++] = a1; natural[k0 + 1]++; --left; }
          }
        } else {
          for (let k = 1; left; k++) {
            const v = coeffs[base + k];
            if (v) { at[n] = k; levels[n++] = v; natural[k]++; left--; }
          }
        }
      }
    }
    return {at, levels, counts, dc, starts, groupStarts, natural, quant: comp.quant, h: comp.h, v: comp.v};
  });
  const {components: _c, nonZero: _nz, cfl, alpha, ...rest} = strip;
  return {top, height: strip.height, rows, stride, groups, alpha: !!alpha, cfl: {width: cfl.width, x: cfl.x.slice(), b: cfl.b.slice()}, rest, channels};
}
const assembleFloorBand = (typeof __RAPIER_JXL_CAPTURE_PHOTO__ !== 'undefined' && __RAPIER_JXL_CAPTURE_PHOTO__ === true) ? null : function assembleFloorBand(entry, data, bandTop, bandHeight) {
  if (bandTop % 64 !== 0) return null;
  const pieces = [];
  for (let y = bandTop; y < bandTop + bandHeight; y += 64) {
    const p = entry.strips.get(y);
    if (!p || p.height !== Math.min(64, entry.height - y)) return null;
    pieces.push(p);
  }
  if (!pieces.length) return null;
  const first = pieces[0], stride = first.stride, groups = first.groups;
  const totalRows = pieces.reduce((s, p) => s + p.rows, 0), cflRows = pieces.reduce((s, p) => s + p.cfl.x.length, 0);
  const cflX = new Int8Array(cflRows), cflB = new Int8Array(cflRows);
  let cflAt = 0;
  for (const p of pieces) { cflX.set(p.cfl.x, cflAt); cflB.set(p.cfl.b, cflAt); cflAt += p.cfl.x.length; }
  const components = [0, 1, 2].map(c => {
    const totalLevels = pieces.reduce((s, p) => s + p.channels[c].at.length, 0);
    const at = new Uint8Array(totalLevels), levels = new Int16Array(totalLevels);
    const counts = new Uint8Array(totalRows * stride), dc = new Int16Array(totalRows * stride);
    const starts = new Uint32Array(totalRows), groupStarts = new Uint32Array(totalRows * groups), natural = new Uint32Array(64);
    let lvOff = 0, rowOff = 0;
    for (const p of pieces) {
      const ch = p.channels[c];
      at.set(ch.at, lvOff); levels.set(ch.levels, lvOff);
      counts.set(ch.counts, rowOff * stride); dc.set(ch.dc, rowOff * stride);
      for (let r = 0; r < p.rows; r++) {
        starts[rowOff + r] = ch.starts[r] + lvOff;
        for (let g = 0; g < groups; g++) groupStarts[(rowOff + r) * groups + g] = ch.groupStarts[r * groups + g] + lvOff;
      }
      for (let k = 1; k < 64; k++) natural[k] += ch.natural[k];
      lvOff += ch.at.length; rowOff += p.rows;
    }
    const ch0 = first.channels[c];
    return {h: ch0.h, v: ch0.v, stride, rows: totalRows, quant: ch0.quant, coeffs: null,
      packed: {at, levels, counts, starts, groupStarts, segment: stride, dc, natural, length: totalRows * stride * 64}};
  });
  return {...first.rest, width: entry.width, height: bandHeight, components, nonZero: components.map(c => c.packed.counts),
    cfl: {width: first.cfl.width, x: cflX, b: cflB}, alpha: pieces.some(p => p.alpha) ? data : null};
}
import {timed, timedSteps} from './stage-trace.mjs';
import {shown, hasShownWatchers} from './photo-shown.mjs';

const trace = typeof __RAPIER_JXL_PROBES__ === 'undefined' ? label => { const t = globalThis.__jxlTrace; if (t) t.push([label, performance.now()]); } : () => {};
export const splitRoute = (width, height) => width * height > 64 * 64 && !((typeof __RAPIER_JXL_PROGRESSIVE__ === 'undefined' || __RAPIER_JXL_PROGRESSIVE__ === true) && progressiveRequested());

export function splitBands(height, parts, unit = GROUP_DIM) {
  const rows = Math.ceil(height / unit), count = Math.max(1, Math.min(parts, rows)), bands = [];
  let from = 0;
  for (let k = 0; k < count; k++) {
    const take = Math.floor((rows + k) / count);
    bands.push({top: from * unit, height: Math.min(height, (from + take) * unit) - from * unit});
    from += take;
  }
  return bands;
}

const held = new Map();
let splitScratch = [];

function bandStep(message) {
  const {key, width, height, quality, data, screen, gaborish, offset, color} = message;
  const v6 = message.small ? (smallPictures() ? SMALL_V6_FINE : SMALL_V6) : V6;
  const sdc = message.smoothDc || message.smallDc ? {...(message.smoothDc && {smoothDc: true}), ...(message.smallDc && {smallDc: true, adaptiveLF: true})} : null;
  const basePicture = message.full && !message.upload ? {...v6, ...GABORISH} : uploadBandPicture(!!message.uploadFlat, grainOf(message.grain), quality);
  const tunedPicture = message.highQ && !message.uploadFlat ? HIGH_Q_PICTURE : basePicture;
  const rawPic = gaborish && color ? {...v6, ...GABORISH, tune: tunedPicture.tune, calibrationRow: tunedPicture.calibrationRow, ...color} : tunedPicture;
  const picture = sdc ? {...rawPic, ...sdc} : rawPic;
  const image = timed('colour-transform', () => message.prepacked ?? message.image?.() ?? (gaborish ? photoXYBBand(data, width, height, quality, message.pack ? {...picture, packed: true} : picture, offset)
    : complete(photoXYBSteps(data, width, height, quality, color ? {...v6, fast: true, ...color, ...sdc} : screen ? {...v6, fast: true, calibrationRow: 'screen', ...sdc} : {...v6, fast: true, fastBand: true, packed: !!message.pack, ...sdc}))));
  const orderCounts = image.components.map(() => new Uint32Array(64));
  const dc = image.components.map(c => c.packed ? c.packed.dc : new Int16Array(c.coeffs.length / 64));
  const natural = new Uint32Array(64);
  image.components.forEach(({coeffs, packed}, c) => {
    if (packed) { for (let k = 1; k < 64; k++) orderCounts[c][k] = packed.natural[SCAN[k]]; return; }
    const plane = dc[c];
    natural.fill(0);
    for (let from = 0; from < coeffs.length; from += 65536) {
      const end = Math.min(from + 65536, coeffs.length);
      if (!(kernelHooks.nonzero ?? ensured().nonzero ?? missing())(coeffs, from, end, natural)) throw declined('nonzero');
    }
    for (let k = 1; k < 64; k++) orderCounts[c][k] = natural[SCAN[k]];
    for (let at = 0, b = 0; at < coeffs.length; at += 64, b++) plane[b] = coeffs[at];
  });
  const meta = {...image, components: image.components.map(({h, v, stride, rows, quant}) => ({h, v, stride, rows, quant})), alpha: !!image.alpha};
  held.set(key, {image: message.pack && !image.components[0].packed ? packLevels(image) : image, width, height, lumaDc: message.full ? Int32Array.from(dc[1]) : null});
  delete meta.nonZero; delete meta.cfl;
  for (const component of image.components) if (component.packed) component.packed.dc = null;
  const back = message.giveBack && gaborish && data && data.byteOffset === 0 && data.buffer instanceof ArrayBuffer ? data.buffer : null;
  return [{split: 'band', key, orderCounts, dc, cfl: image.cfl, meta, ...(back ? {pixels: back} : {})},
    [...orderCounts.map(a => a.buffer), ...dc.map(a => a.buffer), image.cfl.x.buffer, image.cfl.b.buffer, ...(back ? [back] : [])]];
}

const splitContexts = c => c ? {...c, bucketOf: v => { let b = 0; for (const t of c.thresholds) if (v > t) b++; return b; }, ...acContexts(c.map, c.numDc, c.numCtxs)} : blockContexts(new Int32Array(0), 0, false);
const splitBuckets = (band, contexts) => {
  if (!band.lumaDc || !contexts.thresholds.length) return {lumaBuckets: null, lumaW: 0};
  const lumaBuckets = new Uint8Array(band.lumaDc.length);
  for (let i = 0; i < lumaBuckets.length; i++) lumaBuckets[i] = contexts.bucketOf(band.lumaDc[i]);
  return {lumaBuckets, lumaW: Math.ceil(band.width / 8)};
};
function countState(band, orders, contexts) {
  const {image, width, height} = band;
  return {groupsX: Math.ceil(width / GROUP_DIM), contexts, ...splitBuckets(band, contexts), nzeros: [0, 1, 2].map(() => new Int32Array(32 * 32)),
    xsizeBlocks: Math.ceil(width / 8), ysizeBlocks: Math.ceil(height / 8), comps: image.components, grey: false,
    orders: orders ? orders.map(order => order.map(k => SCAN[k])) : [SCAN, SCAN, SCAN], counted: !!(image.nonZero), blockCounts: image.nonZero || image.components.map(c => new Uint8Array((c.coeffs?.length ?? c.packed.length) / 64)),
    nonZero: image.nonZero, hshifts: [0, 0, 0], vshifts: [0, 0, 0]};
}
function countStep(message, into = null) {
  const {key, orders} = message, band = held.get(key);
  const {image, width, height} = band;
  const contexts = splitContexts(message.contexts), ladder = !!message.contexts;
  const groupsX = Math.ceil(width / GROUP_DIM), groups = groupsX * Math.ceil(height / GROUP_DIM);
  const state = countState(band, orders, contexts);
  const counts = into ?? new TokenCounts(contexts.contexts);
  band.tokens = []; band.state = state; band.groups = groups;
  if (message.keep) kernelHooks.keptScope?.('enter');
  band.kept = message.keep ? [] : null;
  for (let g = 0; g < groups; g++) {
    const sink = {counts, coding: null, w: null, defer: true, keep: !!message.keep};
    if (!(kernelHooks.acGroup ?? ensured().acGroup ?? missing())(state, g, 0, sink, DCT8_DENSITY)) throw declined('acGroup');
    band.tokens.push(null); if (band.kept) band.kept[g] = sink.kept ?? null;
  }
  kernelHooks.acDeferred?.();
  packedOnly(image);
  if (!ladder && band.tokens.every(Boolean)) { band.image = null; band.state = null; }
  if (into) return null;
  const large = [], used = [];
  for (let ctx = 0; ctx < counts.contexts; ctx++) if (counts.totals[ctx]) used.push(ctx);
  const small = new Uint32Array(used.length * 64), totals = new Float64Array(used.length), slab = counts.rowSlab();
  used.forEach((ctx, i) => {
    const off = counts.rowAt(ctx);
    if (off >= 0) small.set(slab.subarray(off, off + 64), i * 64);
    totals[i] = counts.totals[ctx];
  });
  counts.forEachLarge((map, ctx) => { large.push(ctx, [...map.keys()], [...map.values()]); });
  const list = Int32Array.from(used);
  return [{split: 'count', key, contexts: list, small, totals, large}, [list.buffer, small.buffer, totals.buffer]];
}

function writeStep(message) {
  const {key, frame} = message, band = held.get(key), model = frame ? frame.coding : message.model, sections = [], transfer = [];
  const bare = (typeof __RAPIER_JXL_CAPTURE_PHOTO__ !== 'undefined' && __RAPIER_JXL_CAPTURE_PHOTO__ === true);
  let groupWriter = null;
  const writer = bare ? null : () => groupWriter ||= model.kind === 'prefix' ? prefixGroupWriter(model) : ansGroupWriter(model);
  const coding = bare ? {model, flush: model.kind !== 'prefix'} : {model, write: (w, ctx, value) => writer().write(w, ctx, value), writeTokens: (w, ctxs, tokens, n) => writer().writeTokens(w, ctxs, tokens, n),
    flush: model.kind === 'prefix' ? undefined : w => writer().flush(w), reset: () => groupWriter?.reset?.()};
  if (!(typeof __RAPIER_JXL_CAPTURE_PHOTO__ !== 'undefined' && __RAPIER_JXL_CAPTURE_PHOTO__ === true) && frame) {
    const contexts = splitContexts(frame.contexts), {image, width, height} = band;
    band.state = {groupsX: Math.ceil(width / GROUP_DIM), contexts, ...splitBuckets(band, contexts), nzeros: [0, 1, 2].map(() => new Int32Array(32 * 32)),
      xsizeBlocks: Math.ceil(width / 8), ysizeBlocks: Math.ceil(height / 8), comps: image.components, grey: false, orders: frame.orders,
      counted: !!image.nonZero, blockCounts: image.nonZero || image.components.map(c => new Uint8Array((c.coeffs?.length ?? c.packed.length) / 64)),
      nonZero: image.nonZero, hshifts: [0, 0, 0], vshifts: [0, 0, 0]};
    band.tokens = Array(band.groups ?? 0).fill(null); band.kept = null;
  }
  if (!message.keep) held.delete(key);
  if (!band.tokens) {
    band.state = countState(band, message.orders, splitContexts(null));
    band.groups = band.state.groupsX * Math.ceil(band.height / GROUP_DIM); band.tokens = Array(band.groups).fill(null); band.kept = null;
  }
  for (let g = 0; g < band.groups; g++) {
    const w = new BitWriter(4096);
    if (g + 1 < band.groups && kernelHooks.acGroupPair && !journaling()) {
      const next = new BitWriter(4096), done = kernelHooks.acGroupPair(band.state, g, g + 1, 0, {counts: null, coding, w, kept: band.kept?.[g]},
        {counts: null, coding, w: next, kept: band.kept?.[g + 1]}, DCT8_DENSITY);
      if (done) {
        for (const written of done === 2 ? [w, next] : [w]) {
          const bytes = written.bytes.slice(0, written.at + 8);
          sections.push({bytes, at: written.at, pending: written.pending, acc: written.acc}); transfer.push(bytes.buffer);
        }
        if (!message.keep && band.kept) { band.kept[g] = null; if (done === 2) band.kept[g + 1] = null; }
        if (done === 2) g++;
        continue;
      }
    }
    try {
      const byKernels = (kernelHooks.acGroup ?? ensured().acGroup ?? missing())(band.state, g, 0, {counts: null, coding, w, kept: band.kept?.[g]}, DCT8_DENSITY);
      if (byKernels === 2) {}
      else if (!bare && byKernels) coding.flush?.(w);
      else throw declined('acGroup');
    } finally { coding.reset?.(); }
    if (!message.keep && band.kept) band.kept[g] = null;
    const bytes = w.bytes.slice(0, w.at + 8);
    sections.push({bytes, at: w.at, pending: w.pending, acc: w.acc}); transfer.push(bytes.buffer);
  }
  if (band.image) packedOnly(band.image);
  if (frame && !message.keep) band.image = null;
  if (!message.keep) {
    band.kept = null;
    if (!held.size) kernelHooks.keptScope?.('rewind');
  }
  return [{split: 'write', key, sections}, transfer];
}

let dcStandIn = null;
export const dcStep = message => complete(dcSteps(message));
function selectedDcCoder(effort, rung, ordinary = true) {
  const incumbent = lfCoderFor(effort), challenger = lfCoder(rung);
  const dcSteps = function* (w, planes, plain, kernels) {
    const base = new BitWriter(256);
    let shared;
    const once = dst => {
      if (!shared) { shared = new BitWriter(256); plain(shared); }
      dst.append(shared);
    };
    if (ordinary) yield* incumbent.dcSteps(base, planes, once, kernels);
    else once(base);
    let best = base;
    try {
      const learned = new BitWriter(256);
      yield* challenger.dcSteps(learned, planes, once, kernels);
      if (learned.bitLength < base.bitLength) best = learned;
    } catch (error) { if (!candidateSizeFailure(error)) throw error; }
    w.append(best);
  };
  return {...incumbent, dcSteps, dc: (...args) => complete(dcSteps(...args))};
}
let raisedLf, selectedLf, selectedPlain;
export const raisedPlanLf = () => raisedLf ??= selectedDcCoder(6, 'rich');
function* dcSteps({key, image, groups, lf = 3, ans = true, lfGroup = -1}) {
  const count = vdLfGroupCount(image), mine = groups ?? Array.from({length: count}, (_, g) => g);
  const enabled = !(typeof __RAPIER_JXL_UPLOAD__ !== 'undefined' && __RAPIER_JXL_UPLOAD__ === true) &&
    (lf === 3 || lf === null);
  const picked = enabled && Array.isArray(lfGroup) ? mine.filter(g => lfGroup.includes(g)) : null;
  const chosen = enabled && (picked ? picked.length > 0 : lfGroup >= 0 && mine.includes(lfGroup));
  if (chosen && mine.length > (picked?.length ?? 1)) {
    const selected = picked ?? [lfGroup];
    const rest = yield* dcSteps({key, image, groups: mine.filter(g => !selected.includes(g)), lf, ans});
    const kept = yield* dcSteps({key, image, groups: selected, lf, ans, lfGroup});
    return {...rest, sections: [...rest.sections, ...kept.sections], modular16bit: rest.modular16bit && kept.modular16bit};
  }
  if (chosen && lf === 3) selectedLf ??= selectedDcCoder(3, 'quick');
  else if (chosen) selectedPlain ??= selectedDcCoder(3, 'quick', false);
  const lfCoder = chosen ? (lf ? selectedLf : selectedPlain) : lf ? lfCoderFor(lf) : undefined;
  const plan = {coding: () => ({bits: 0}), ...(ans ? {modularAns: writeModularAnsHistograms} : {}), ...(lfCoder ? {lfCoder} : {}), fast: true};
  const sectionKey = lfCoder ? 'lfSections' : ans ? 'ansDcSections' : 'dcSections';
  dcStandIn ??= new TokenCounts(blockContexts(new Int32Array(0), 0, false).contexts);
  const shared = {jpeg: image, countedByOrder: new Map([[null, [dcStandIn]]]),
    ...(ans ? {modularAns: writeModularAnsHistograms} : {}), ...(lfCoder ? {lfCoder} : {}), lfSections: [], ansDcSections: [], dcSections: []};
  const others = [];
  for (let g = 0; g < count; g++) if (!mine.includes(g)) others[g] = {bytes: new Uint8Array(0), at: 0, pending: 0, acc: 0};
  if (lfCoder) seedLfSections(image, plan, others);
  else others.forEach((group, g) => { shared[sectionKey][g] = Object.assign(new BitWriter(0), group); });
  const steps = varDCTSteps(image, plan, shared);
  try {
    let reply;
    for (let step; !mine.every(g => shared[sectionKey]?.[g]) && !(step = steps.next(reply)).done;) reply = typeof step.value === 'object' && step.value ? yield step.value : undefined;
  } finally { steps.return(); }
  const sections = mine.map(g => { const {bytes, at, pending, acc} = shared[sectionKey][g]; return {g, bytes, at, pending, acc}; });
  return {split: 'dc', key, sections, modular16bit: shared.modular16bit};
}

const arenaDcStep = function arenaDcStep(message) {
  const kernels = message.arena && !kernelHooks.entropy ? arenaKernels?.(ARENA_BYTES) : null;
  if (!kernels) return dcStep(message);
  kernelHooks.entropy = () => kernels;
  try { return dcStep(message); }
  catch (error) { if (!outOfMemory(error) && error?.code !== 'JXL_MEMORY') throw error; }
  finally { kernelHooks.entropy = null; releaseArena?.(); }
  return dcStep(message);
};

export const heldPieces = () => held.size;

export function serveSplit(message) {
  if ((typeof __RAPIER_JXL_CAPTURE_PHOTO__ !== 'undefined' && __RAPIER_JXL_CAPTURE_PHOTO__ === true)) return null;
  else {
    const [reply, transfer] = serveOne(message);
    reply.ticket = message?.ticket;
    return [reply, transfer];
  }
}

function serveOne(message) {
  try {
    if (message.split === 'band') return bandStep(message);
    if (message.split === 'count') return countStep(message);
    if (message.split === 'write') return writeStep(message);
    if (message.split === 'dc') { const reply = arenaDcStep(message); return [reply, reply.sections.map(s => s.bytes.buffer)]; }
    if (message.split === 'drop') { held.delete(message.key); if (!held.size) kernelHooks.keptScope?.('drop'); return [{split: 'drop', key: message.key}, []]; }
    throw fault('JXL_INTERNAL', 'photo-split:message');
  } catch (error) {
    held.delete(message?.key);
    return [{split: message?.split, key: message?.key, error: {name: String(error?.name ?? 'Error'), message: String(error?.message ?? error), ...(typeof error?.code === 'string' && {code: error.code})}}, []];
  }
}

export function addCounts(counts, {contexts, small, totals, large}) {
  const sums = counts.totals;
  for (let i = 0; i < contexts.length; i++) {
    const ctx = contexts[i], at = counts.ensureRow(ctx), into = counts.rowSlab(), from = i * 64;
    sums[ctx] += totals[i];
    for (let v = 0; v < 64; v++) into[at + v] += small[from + v];
  }
  for (let i = 0; i < large.length; i += 3) {
    const ctx = large[i], keys = large[i + 1], values = large[i + 2], map = counts.ensureLarge(ctx);
    for (let j = 0; j < keys.length; j++) map.set(keys[j], (map.get(keys[j]) || 0) + values[j]);
  }
}

export function splitImage(done, width, height, data, adaptive = true) {
  const orderCounts = [0, 1, 2].map(c => {
    const sum = new Uint32Array(64);
    for (const reply of done) for (let k = 0; k < 64; k++) sum[k] += reply.orderCounts[c][k];
    return sum;
  });
  const meta = done[0].meta, stride = Math.ceil(width / 8), blockRows = Math.ceil(height / 8);
  const orders = ordersFromCounts(orderCounts, 8, adaptive, stride * blockRows);
  const components = meta.components.map((c, k) => {
    const dc = new Int16Array(stride * blockRows);
    let at = 0;
    for (const reply of done) { dc.set(reply.dc[k], at); at += reply.dc[k].length; }
    return {...c, rows: blockRows, coeffs: new Int16Array(0), dc};
  });
  const cflWidth = done[0].cfl.width, cfl = {width: cflWidth, x: new Int8Array(cflWidth * Math.ceil(height / 64)), b: new Int8Array(cflWidth * Math.ceil(height / 64))};
  let at = 0;
  for (const reply of done) { cfl.x.set(reply.cfl.x, at); cfl.b.set(reply.cfl.b, at); at += reply.cfl.x.length; }
  return {image: {...meta, height, components, cfl, alpha: done.some(reply => reply.meta.alpha) ? data : null}, orders};
}
const SPLIT_CLUSTERS = UPLOAD_CLUSTERS;
export const splitShape = (width, height) =>
  width * height < SMALL_PIXELS ? {lf: null, clusters: SMALL_CLUSTERS} : {lf: 3, clusters: SPLIT_CLUSTERS};
const planOf = shape => ({lf, ...clusters}) => ({...shape, ...(lf !== undefined && {lf}), clusters});
const sameClusters = (a, b) => {
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every(key => Object.hasOwn(b, key) && Object.is(a[key], b[key]));
};
const furtherAc = (plans, at) => plans.some((plan, i) => i > at && !sameClusters(plans[at].clusters, plan.clusters));
const splitOptions = ({clusters}, uncached = false, counts = null) => ({smallestMap: true, ...(uncached && {uncached: true}), ...clusters, ...(smallPictures() && counts && counts.totals.reduce((a, b) => a + b, 0) <= 256 && {prefix: true}), kernels: kernelHooks.entropy?.()});
const splitCoding = (counts, plan, uncached = false) => buildAnsCoding(counts, splitOptions(plan, uncached, counts));
function* mapCodingSteps(counts, plan, fallback) {
  const steps = buildAnsCoding.steps(counts, splitOptions(plan, false, counts));
  let reply, failed = false;
  try {
    for (;;) {
      let step;
      try { step = steps.next(reply); }
      catch (error) { if (candidateSizeFailure(error)) break; throw error; }
      if (step.done) return step.value;
      reply = yield step.value;
    }
  } catch (error) { failed = true; throw error; }
  finally { try { steps.return?.(); } catch (error) { if (!failed) throw error; } }
  return yield* buildAnsCoding.steps(counts, splitOptions(fallback, false, counts));
}
function splitFrame(image, orders, counts, coding, dcGroups, {lf, clusters}) {
  const lfCoder = lf ? lfCoderFor(lf) : undefined;
  const plan = {coding: (c, o) => c === counts && o?.smallestMap && o?.seeds === clusters.seeds ? coding : buildAnsCoding(c, o),
    modularAns: writeModularAnsHistograms, ...(lfCoder ? {lfCoder} : {}), clusters, fast: true, orders, pooled: true, abortable: false, countedMap: true};
  const cache = {jpeg: image, countedByOrder: new Map([[orders, [counts]], [null, [counts]]]), modularAns: writeModularAnsHistograms, modular16bit: dcGroups.modular16bit, ownDc: true};
  if (lfCoder) { seedLfSections(image, plan, dcGroups.sections); Object.assign(cache, {lfCoder, lfSections: dcGroups.sections}); }
  else cache.ansDcSections = dcGroups.sections.map(section => Object.assign(new BitWriter(0), section));
  return varDCTSteps(image, plan, cache);
}

const SPLIT_BAND_BYTES = 8 << 20, SPLIT_KEEP_PIXELS = 5 << 20;
export function* photoSplitSteps(data, width, height, quality, {gaborish = false, uploadFlat: flat, grain, color, screen, smoothDc = false, grainEffort} = {}) {
  const split = splitStart(width, height, flat, grain, false, undefined, smoothDc, grainEffort);
  split.color = color;
  if (screen !== undefined) split.screen = screen;
  try {
    for (let k = 0; k < split.bands.length; k++) { splitBand(split, data, quality, gaborish, k); trace('split: band ' + k); yield (k + 1) / split.parts; }
    return yield* splitRest(split, data);
  } finally { splitEnd(split); }
}
export function photoSplitBands(data, width, height, quality, {gaborish = false, highQ = false, effort, uploadFlat: flat, grain, smoothDc = false, grainEffort = effort} = {}) {
  const split = splitStart(width, height, flat, grain, highQ, effort, smoothDc, grainEffort);
  try { for (let k = 0; k < split.bands.length; k++) splitBand(split, data, quality, gaborish, k); }
  catch (error) { splitEnd(split); throw error; }
  return split;
}
export const splitHasAlpha = split => split.done.some(reply => reply.meta.alpha);
export function* splitSteps(split) {
  try { return yield* splitRest(split, null); }
  finally { splitEnd(split); }
}
function splitStart(width, height, flat, grain, highQ = false, effort, smoothDc = false, grainEffort = effort) {
  const perRow = Math.ceil(width / 8) * (GROUP_DIM / 8) * 64 * 2 * 3, take = Math.max(1, Math.floor((journaling() ? SPLIT_BAND_BYTES / 2 : SPLIT_BAND_BYTES) / perRow));
  const bands = splitBands(height, Math.ceil(Math.ceil(height / GROUP_DIM) / take)), id = ++serial;
  return {width, height, bands, keys: bands.map((_, k) => id + ':' + k), parts: 3 * bands.length + 1, done: [], screen: null, uploadFlat: flat, grain, highQ: highQ || false, effort, grainEffort, smoothDc: !!smoothDc};
}
function splitBand(split, data, quality, gaborish, k, image) {
  const {width, height, bands} = split, band = bands[k], margin = gaborish ? PHOTO_BAND_MARGIN : 0;
  split.screen ??= !split.color && screenLike(data, width, height);
  split.uploadFlat ??= gaborish && uploadFlat(data, width, height);
  split.grain ??= gaborish && !split.uploadFlat && uploadGrain(data, width, height, split.grainEffort);
  if (gaborish && !image && !split.highQ && !split.color && !split.screen && !smallPicture(width, height)) {
    const cached = (typeof __RAPIER_JXL_CAPTURE_PHOTO__ !== 'undefined' && __RAPIER_JXL_CAPTURE_PHOTO__ === true) ? null : floorStrips.get(data);
    if (cached) {
      if (cached.width === width && cached.height === height && cached.quality === quality && cached.uploadFlat === !!split.uploadFlat && cached.grain === grainOf(split.grain) && !!cached.smoothDc === !!split.smoothDc) {
        const assembled = assembleFloorBand(cached, data, band.top, band.height);
        if (assembled) image = () => assembled;
      } else floorStrips.delete(data);
      if (k + 1 === bands.length) floorStrips.delete(data);
    }
  }
  const from = Math.max(0, band.top - margin), to = Math.min(height, band.top + band.height + margin);
  split.done.push(bandStep({key: split.keys[k], width, height: band.height, quality, data: image ? null : data.subarray(from * width * 4, to * width * 4),
    offset: band.top - from, screen: split.screen, gaborish, highQ: split.highQ, uploadFlat: split.uploadFlat, grain: split.grain, smoothDc: split.smoothDc, ...(smallPictures() && singleGroup(width, height) && quality >= SPLIT_SMALL_DC && {smallDc: true}), pack: true, color: split.color, image, small: !!v6For(width, height).smallFloor})[0]);
}
function* splitRest(split, data) {
  const {width, height, bands, keys, parts} = split;
  if (!data && split.done.some(reply => reply.meta.alpha)) throw fault('JXL_INTERNAL', 'photo-split:alpha-1');
  const {image, orders} = splitImage(split.done, width, height, data);
  const picture = hasShownWatchers() ? observedImage(split, image) : null;
  trace('split: image');
  split.done = [];
  const counts = new TokenCounts(blockContexts(new Int32Array(0), 0, false).contexts);
  const keep = !journaling() && keepsSplitTokens(width * height, 0, SPLIT_KEEP_PIXELS);
  for (let k = 0; k < bands.length; k++) { timed('coefficient-search', () => countStep({key: keys[k], orders, keep}, counts)); trace('split: count ' + k); yield (bands.length + k + 1) / parts; }
  const shape = splitShape(width, height), coding = timed('coefficient-search', () => splitCoding(counts, shape, true));
  trace('split: coding');
  const reply = timed('writer', () => dcStep({image, lf: shape.lf}));
  trace('split: dc');
  const dcGroups = {sections: [], modular16bit: reply.modular16bit};
  for (const {g, ...section} of reply.sections) dcGroups.sections[g] = section;
  const results = [];
  for (let k = 0; k < bands.length; k++) { results.push(...timed('writer', () => writeStep({key: keys[k], model: coding.model})[0].sections)); trace('split: write ' + k); yield (2 * bands.length + k + 1) / parts; }
  splitScratch = [];
  const steps = splitFrame(image, orders, counts, coding, dcGroups, shape);
  let step, answer, answered = false;
  while (!(step = steps.next(answer)).done) {
    answer = undefined;
    if (step.value?.kind !== 'ac-group') continue;
    if (results.length !== step.value.groups) throw fault('JXL_INTERNAL', 'photo-split:sections-1');
    answer = {results, errors: {}}; answered = true;
  }
  if (!answered) throw fault('JXL_INTERNAL', 'photo-split:ac-1');
  trace('split: frame');
  return shown(step.value, picture);
}
export function splitEnd(split) { for (const key of split.keys) held.delete(key); if (!held.size) kernelHooks.keptScope?.('rewind'); split.done = []; splitScratch = []; }

export function* photoSplitCandidates(data, width, height, quality, clusters, {gaborish = false, highQ = false, effort, uploadFlat: flat, grain, observe = null, screen, color, lfGroup, smoothDc = false, grainEffort = effort} = {}) {
  const split = splitStart(width, height, flat, grain, highQ, effort, smoothDc, grainEffort), plans = clusters.map(plan => ({...plan}));
  split.color = color;
  split.parts += plans.length * split.bands.length;
  let hurry = false;
  try {
    if (screen === undefined || gaborish && (split.uploadFlat === undefined || split.grain === undefined))
      [split.screen, split.uploadFlat, split.grain] = yield* unit('split-facts', () => {
        const flat = split.uploadFlat ?? (gaborish && uploadFlat(data, width, height));
        return [screen ?? screenLike(data, width, height), flat, split.grain ?? (gaborish && !flat && uploadGrain(data, width, height, grainEffort))];
      });
    else [split.screen, split.uploadFlat, split.grain] = [screen, split.uploadFlat ?? false, split.grain ?? false];
    for (let k = 0; k < split.bands.length; k++) {
      const image = !(typeof __RAPIER_JXL_CAPTURE_PHOTO__ !== 'undefined' && __RAPIER_JXL_CAPTURE_PHOTO__ === true) && split.color && !gaborish ? yield* tileRows(split, data, quality, k) : undefined;
      split.done[k] = yield* unit('band', () => { splitBand(split, data, quality, gaborish, k, image); return split.done[k]; });
      held.set(split.keys[k], yield* unit('band-levels', () => {
        if (!held.has(split.keys[k])) { const done = split.done; split.done = []; try { splitBand(split, data, quality, gaborish, k, image); } finally { split.done = done; } }
        return held.get(split.keys[k]);
      }, undefined, true, true));
      const reply = yield (k + 1) / split.parts; hurry ||= !!reply;
    }
    return yield* splitCandidateRest(split, data, plans, hurry, observe, lfGroup);
  } finally { splitEnd(split); }
}

const TILE_ROWS = 64;
const tileRows = (typeof __RAPIER_JXL_CAPTURE_PHOTO__ !== 'undefined' && __RAPIER_JXL_CAPTURE_PHOTO__ === true) ? null : function* tileRows(split, data, quality, k) {
  const {width, height} = split, band = split.bands[k], pieces = [];
  for (let top = band.top; top < band.top + band.height; top += TILE_ROWS) {
    const to = Math.min(height, top + TILE_ROWS, band.top + band.height);
    pieces.push(yield* stage('band-tiles', function* () {
      const image = complete(photoXYBSteps(data.subarray(top * width * 4, to * width * 4), width, to - top, quality, {...v6For(width, height), fast: true, ...split.color, ...(split.smoothDc && {smoothDc: true})}));
      const dc = image.components.map(({coeffs}) => Int16Array.from({length: coeffs.length / 64}, (_, b) => coeffs[b * 64]));
      return {...packLevels({...image, alpha: !!image.alpha, colorSpace: null}), dc};
    }, undefined, false, true));
  }
  const join = arrays => { const out = new arrays[0].constructor(arrays.reduce((n, a) => n + a.length, 0)); let at = 0; for (const a of arrays) { out.set(a, at); at += a.length; } return out; };
  return () => {
  readEach(pieces.map(piece => () => piece.components[0].packed.levels[JOIN]));
  const [first] = pieces;
  return {...first, dc: undefined, height: band.height, colorSpace: split.color.space, alpha: pieces.some(p => p.alpha) ? true : null,
    components: first.components.map((c, n) => {
      const packs = pieces.map(p => p.components[n].packed);
      let total = 0;
      const starts = join(packs.map(p => { const s = p.starts.map(v => v + total); total += p.levels.length; return s; }));
      const component = {...c, quant: c.quant.slice(), rows: pieces.reduce((r, p) => r + p.components[n].rows, 0), packed: {at: join(packs.map(p => p.at)), levels: join(packs.map(p => p.levels)),
        counts: join(packs.map(p => p.counts)), starts, segment: c.stride, length: packs.reduce((l, p) => l + p.length, 0)}};
      unpackLevels({components: [component]}, []);
      delete component.packed;
      const dc = join(pieces.map(p => p.dc[n]));
      for (let b = 0; b < dc.length; b++) component.coeffs[b * 64] = dc[b];
      return component;
    }),
    cfl: {width: first.cfl.width, x: join(pieces.map(p => p.cfl.x)), b: join(pieces.map(p => p.cfl.b))},
    ...first.nonZero && {nonZero: first.nonZero.map((_, n) => join(pieces.map(p => p.nonZero[n])))}};
  };
};

export function* splitCandidates(split, clusters) {
  try {
    const plans = clusters.map(plan => ({...plan}));
    split.parts += plans.length * split.bands.length;
    return yield* splitCandidateRest(split, null, plans);
  }
  finally { splitEnd(split); }
}

function splitComplete(image, orders, counts, coding, dcGroups, shape, results, retain = false) {
  const steps = splitFrame(image, orders, counts, coding, dcGroups, shape);
  let step, answer, answered = false;
  while (!(step = steps.next(answer)).done) {
    answer = undefined;
    if (step.value?.kind !== 'ac-group') continue;
    if (results.length !== step.value.groups) throw fault('JXL_INTERNAL', 'photo-split:sections-2');
    answer = {results: retain ? results.slice() : results, errors: {}}; answered = true;
  }
  if (!answered) throw fault('JXL_INTERNAL', 'photo-split:ac-2');
  return step.value;
}

function observedImage(split, image) {
  const {keys, bands} = split, stride = image.components[0].stride, scratch = [];
  const saved = keys.map(key => {
    const band = held.get(key).image;
    return {...band, components: band.components.map(c => ({...c, coeffs: null}))};
  });
  return {...image, coefficientRows(by0, by1) {
    const rows = by1 - by0, count = rows * stride, out = image.components.map(() => new Int16Array(count * 64));
    for (let k = 0; k < bands.length; k++) {
      const top = bands[k].top / 8, from = Math.max(by0, top), to = Math.min(by1, top + saved[k].components[0].rows);
      if (from >= to) continue;
      const band = saved[k];
      try {
        unpackLevels(band, scratch);
        for (let c = 0; c < out.length; c++) out[c].set(band.components[c].coeffs.subarray(
          (from - top) * stride * 64, (to - top) * stride * 64), (from - by0) * stride * 64);
      } finally { packedOnly(band); }
    }
    for (let c = 0; c < out.length; c++) for (let b = 0; b < count; b++)
      out[c][b * 64] = image.components[c].dc[by0 * stride + b];
    return out;
  }};
}

function* splitCandidateRest(split, data, clusters, hurry = false, observe = null, lfGroup) {
  const {width, height, bands, keys, parts} = split;
  const {image, orders} = yield* unit('split-image', () => {
    if (!data && split.done.some(reply => reply.meta.alpha)) throw fault('JXL_INTERNAL', 'photo-split:alpha-2');
    return splitImage(split.done, width, height, data);
  });
  const picture = observe || hasShownWatchers() ? observedImage(split, image) : null;
  observe?.(picture);
  split.done = [];
  let counts = new TokenCounts(blockContexts(new Int32Array(0), 0, false).contexts);
  const keepTokens = !journaling() && keepsSplitTokens(width * height, 0, SPLIT_KEEP_PIXELS);
  if (!journaling()) {
    for (let k = 0; k < bands.length; k++) {
      timed('coefficient-search', () => countStep({key: keys[k], orders, keep: keepTokens}, counts));
      const reply = yield (bands.length + k + 1) / parts; hurry ||= !!reply;
    }
  } else {
    const saved = yield* stage('split-counts', function* () {
      let last = null;
      for (let k = 0; k < bands.length; k++) {
        const row = yield* carried('count', () => { if (last) { counts = tokenCountsFrom(last); last = null; } timed('coefficient-search', () => countStep({key: keys[k], orders, keep: keepTokens}, counts)); return null; },
          () => tokenCountsData(counts));
        if (row !== null && row !== PASSED) last = row;
        const reply = yield (bands.length + k + 1) / parts; hurry ||= !!reply;
      }
      if (last) counts = tokenCountsFrom(last);
      return null;
    }, () => tokenCountsData(counts));
    if (saved) counts = tokenCountsFrom(saved);
  }
  let shape = splitShape(width, height);
  let mapFallback = null;
  if (!hurry && clusters.length === 1 && shape.clusters.mapLz === false && clusters[0].mapLz === true && sameClusters(shape.clusters, {...clusters[0], mapLz: false})) {
    mapFallback = shape; shape = {...shape, clusters: {...shape.clusters, mapLz: true}}; clusters = [];
  }
  const dcGroups = {sections: [], modular16bit: true};
  if (!journaling() && lfGroup === undefined) {
    const reply = timed('writer', () => dcStep({image, lf: shape.lf}));
    dcGroups.modular16bit = reply.modular16bit;
    for (const {g: at, ...section} of reply.sections) dcGroups.sections[at] = section;
  } else {
    for (let g = 0, count = vdLfGroupCount(image); g < count; g++) {
      const reply = yield* stage('split-dc', () => timedSteps('writer', dcSteps({image: {...image, components: image.components.map(c => ({...c}))}, groups: [g], lf: shape.lf, lfGroup})));
      dcGroups.modular16bit &&= reply.modular16bit;
      for (const {g: at, ...section} of reply.sections) dcGroups.sections[at] = section;
    }
  }
  const plans = [shape, ...clusters.map(planOf(shape))];
  let best = null, dcLf3 = shape.lf === 3 ? dcGroups : null, ac = null;
  for (let p = 0; p < plans.length; p++) {
    let atYield = false;
    try {
      if (plans[p].lf === 3 && !dcLf3) {
        dcLf3 = {sections: [], modular16bit: true};
        for (let g = 0, count = vdLfGroupCount(image); g < count; g++) {
          const reply = yield* stage('split-dc-lf3', () => dcSteps({image: {...image, components: image.components.map(c => ({...c}))}, groups: [g], lf: 3}));
          dcLf3.modular16bit &&= reply.modular16bit;
          for (const {g: at, ...section} of reply.sections) dcLf3.sections[at] = section;
        }
      }
      const dc = plans[p].lf === 3 ? dcLf3 : dcGroups;
      const reused = ac; ac = null;
      const coding = reused ? reused.coding : yield* timedSteps('coefficient-search', mapFallback ? mapCodingSteps(counts, plans[p], mapFallback) : buildAnsCoding.steps(counts, splitOptions(plans[p], plans.length === 1 && !journaling()))), written = reused ? reused.written : [];
      for (let k = 0; !reused && k < bands.length; k++) {
        written.push(yield* unit('write', () => timed('writer', () => writeStep({key: keys[k], model: coding.model, keep: furtherAc(plans, p), orders})[0].sections), undefined, false, true));
        atYield = true;
        const reply = yield ((2 + p) * bands.length + k + 1) / parts;
        atYield = false; hurry ||= !!reply;
      }
      const reuseNext = p + 1 < plans.length && sameClusters(plans[p].clusters, plans[p + 1].clusters);
      const bytes = yield* unit('frame-file', () => {
        const results = readAll(written).flat();
        if (!(typeof __RAPIER_JXL_UNSTEPPED__ !== 'undefined' && __RAPIER_JXL_UNSTEPPED__ === true)) readEach([...results, ...dc.sections].map(section => () => section.bytes[JOIN]).concat(image.components.map(c => () => c.dc[JOIN]), () => image.cfl?.x[JOIN]));
        return splitComplete(image, orders, counts, coding, dc, plans[p], results, reuseNext);
      }, undefined, false, true);
      if (!best || bytes.length < best.length) best = bytes;
      if (reuseNext) ac = {coding, written};
    } catch (error) {
      if (!atYield && best && candidateSizeFailure(error)) return shown(best, picture);
      throw error;
    }
    if (hurry) return shown(best, picture);
  }
  return shown(best, picture);
}
const candidateSizeFailure = error => (error?.code === 'JXL_SIZE' || error?.code === 'JXL_MEMORY') && !hostShort(error);

let serial = 0, tickets = 0;
const SAMPLE_ROWS = 32;
export const plainSampleSmaller = (data, width, height, quality, filteredQuality, smoothDc = false, effort) => {
  const flat = uploadFlat(data, width, height), grain = !flat && uploadGrain(data, width, height, effort), stride = Math.ceil(width / 8);
  const zig = v => v < 0 ? -2 * v - 1 : 2 * v;
  const price = (q, gaborish) => {
    const margin = gaborish ? PHOTO_BAND_MARGIN : 0, keys = [], done = [], sums = [0, 1, 2].map(() => new Uint32Array(64));
    try {
      for (const at of [1 / 6, 1 / 2, 5 / 6]) {
        const top = Math.max(0, Math.min(height - SAMPLE_ROWS, Math.round((height * at - SAMPLE_ROWS / 2) / 8) * 8));
        const from = Math.max(0, top - margin), to = Math.min(height, top + SAMPLE_ROWS + margin), key = ++serial + ':s';
        keys.push(key);
        const r = bandStep({key, width, height: SAMPLE_ROWS, quality: q, data: data.subarray(from * width * 4, to * width * 4),
          offset: top - from, screen: false, gaborish, uploadFlat: flat, grain, smoothDc, pack: true, small: false})[0];
        done.push(r);
        sums.forEach((s, c) => { for (let k = 1; k < 64; k++) s[k] += r.orderCounts[c][k]; });
      }
      const orders = ordersFromCounts(sums, 8, true, stride * 12), side = new TokenCounts(4);
      const counts = new TokenCounts((dcStandIn ??= new TokenCounts(blockContexts(new Int32Array(0), 0, false).contexts)).contexts);
      for (const key of keys) countStep({key, orders}, counts);
      for (const {dc, cfl} of done) {
        dc.forEach((p, c) => {
          for (let r = 0, i = 0; r < 4; r++) for (let x = 0; x < stride; x++, i++)
            side.add(c, zig(p[i] - (r && x ? p[i - 1] + p[i - stride] >> 1 : x ? p[i - 1] : r ? p[i - stride] : 0)));
        });
        for (const a of [cfl.x, cfl.b]) for (const v of a) side.add(3, zig(v));
      }
      let bits = 0;
      for (const s of [counts, side]) for (let c = 0; c < s.contexts; c++) if (s.totals[c]) bits += s.cost([c]);
      return bits;
    } finally { kernelHooks.acDeferred?.(); for (const key of keys) held.delete(key); }
  };
  return price(quality, false) <= price(filteredQuality, true);
};
export const splitIds = () => ({id: ++serial, ticket: () => ++tickets});
export const splitAsker = (helpers, serve, issued) => (w, message, key, transfer = []) => {
  if (key !== undefined) message.key = key;
  message.ticket = ++tickets;
  let reply;
  try { reply = w ? Promise.resolve(helpers[w - 1].send(message, transfer)) : Promise.resolve(serve(message)[0]); }
  catch (error) { reply = Promise.reject(error); }
  const answer = reply.then(answer => { if (answer?.error) throw Object.assign(new Error(answer.error.message), {name: answer.error.name, ...(answer.error.code && {code: answer.error.code})}); return answer; });
  answer.catch(() => {});
  issued.push(answer);
  return answer;
};
export const splitRelease = key => held.delete(key);
const bandBuffers = [];
function bandCopy(view) {
  for (let i = 0; i < bandBuffers.length; i++) {
    const buffer = bandBuffers[i].deref();
    if (!buffer || !buffer.byteLength) { bandBuffers.splice(i--, 1); continue; }
    if (buffer.byteLength >= view.length) { bandBuffers.splice(i, 1); const copy = new Uint8Array(buffer, 0, view.length); copy.set(view); return copy; }
  }
  return view.slice();
}
function bandReturned(reply) {
  if (!(reply?.pixels instanceof ArrayBuffer)) return;
  if (typeof WeakRef === 'function' && bandBuffers.length < 8) bandBuffers.push(new WeakRef(reply.pixels));
  delete reply.pixels;
}
export function encodeSplit(data, width, height, quality, helpers, options = {}) {
  if (typeof __RAPIER_JXL_CAPTURE_PHOTO__ !== 'undefined' && __RAPIER_JXL_CAPTURE_PHOTO__ === true) return null;
  if (data.constructor !== Uint8Array) { const view = new Uint8Array(data.buffer, data.byteOffset, data.byteLength); moveFloorStrips(data, view); data = view; }
  return encodeSplitUsing(data, width, height, quality, helpers, options);
}
export function encodeSplitCandidates(data, width, height, quality, helpers, clusters, options = {}) {
  if ((typeof __RAPIER_JXL_CAPTURE_PHOTO__ !== 'undefined' && __RAPIER_JXL_CAPTURE_PHOTO__ === true)) return null;
  else {
    const pixels = new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
    moveFloorStrips(data, pixels);
    return encodeSplitUsing(pixels, width, height, quality, helpers, options, clusters.map(plan => ({...plan})));
  }
}
async function encodeSplitUsing(data, width, height, quality, helpers, {signal, gaborish = false, highQ = false, effort, color, screen: known, uploadFlat: knownFlat, grain: knownGrain, opaque = false, arena = false, lfGroup, smoothDc = false, grainEffort = effort} = {}, extraClusters = []) {
  const bands = splitBands(height, helpers.length + 1), id = ++serial;
  const screen = known ?? screenLike(data, width, height);
  const flat = gaborish && (knownFlat ?? uploadFlat(data, width, height));
  const grain = gaborish && !flat && (knownGrain ?? uploadGrain(data, width, height, grainEffort));
  const shared = typeof SharedArrayBuffer === 'function' && data.buffer instanceof SharedArrayBuffer;
  const issued = [], call = splitAsker(helpers, serveSplit, issued), ask = (k, message, transfer) => call(k, message, id + ':' + k, transfer);
  const margin = gaborish ? PHOTO_BAND_MARGIN : 0;
  const rows = band => {
    const from = Math.max(0, band.top - margin), to = Math.min(height, band.top + band.height + margin);
    return {pixels: data.subarray(from * width * 4, to * width * 4), offset: band.top - from};
  };
  const keys = bands.map((_, k) => id + ':' + k);
  const T = globalThis.__splitMarks, mark = T ? name => T.push([name, performance.now()]) : () => {};
  let best = null;
  try {
    mark('start');
    let cachedFloor = null;
    if (gaborish && !highQ && !color && !screen && !smallPicture(width, height)) {
      const cached = (typeof __RAPIER_JXL_CAPTURE_PHOTO__ !== 'undefined' && __RAPIER_JXL_CAPTURE_PHOTO__ === true) ? null : floorStrips.get(data);
      if (cached) {
        if (cached.width === width && cached.height === height && cached.quality === quality && cached.uploadFlat === !!flat && cached.grain === grainOf(grain) && !!cached.smoothDc === !!smoothDc)
          cachedFloor = cached;
        floorStrips.delete(data);
      }
    }
    const first = bands.map((band, k) => {
      if (!k) return null;
      const prepacked = cachedFloor && assembleFloorBand(cachedFloor, null, band.top, band.height);
      if (prepacked && !prepacked.alpha) {
        const xfer = [prepacked.cfl.x.buffer, prepacked.cfl.b.buffer];
        for (const c of prepacked.components) {
          const pk = c.packed;
          xfer.push(pk.at.buffer, pk.levels.buffer, pk.counts.buffer, pk.starts.buffer, pk.groupStarts.buffer, pk.dc.buffer, pk.natural.buffer);
        }
        const reply = ask(k, {split: 'band', width, height: band.height, quality, data: null, offset: 0, screen, gaborish, highQ: !!highQ, color, uploadFlat: flat, grain, ...(smallPictures() && singleGroup(width, height) && quality >= SPLIT_SMALL_DC && {smallDc: true}), pack: true, prepacked, small: !!v6For(width, height).smallFloor}, xfer);
        reply.catch(() => {});
        return reply;
      }
      const {pixels: view, offset} = rows(band), pixels = shared ? view : bandCopy(view);
      const reply = ask(k, {split: 'band', width, height: band.height, quality, data: pixels, offset, screen, gaborish, highQ: highQ || false, color, uploadFlat: flat, grain, smoothDc: !!smoothDc, ...(smallPictures() && singleGroup(width, height) && quality >= SPLIT_SMALL_DC && {smallDc: true}), pack: true, giveBack: !shared, small: !!v6For(width, height).smallFloor}, shared ? [] : [pixels.buffer])
        .then(answer => { bandReturned(answer); return answer; });
      reply.catch(() => {});
      return reply;
    });
    const ownAssembled = cachedFloor && assembleFloorBand(cachedFloor, data, bands[0].top, bands[0].height);
    const ownImage = ownAssembled ? () => ownAssembled : undefined;
    const own = ownImage ? {pixels: null, offset: 0} : rows(bands[0]);
    first[0] = ask(0, {split: 'band', width, height: bands[0].height, quality, data: own.pixels, offset: own.offset, screen, gaborish, highQ: highQ || false, color, uploadFlat: flat, grain, smoothDc: !!smoothDc, ...(smallPictures() && singleGroup(width, height) && quality >= SPLIT_SMALL_DC && {smallDc: true}), pack: true, image: ownImage, small: !!v6For(width, height).smallFloor});
    mark('own band');
    const done = await Promise.all(first);
    mark('bands');
    signal?.throwIfAborted();
    if (opaque && done.some(reply => reply.meta.alpha)) throw Object.assign(new Error('band: alpha'), {alpha: true});
    const {image, orders} = splitImage(done, width, height, data);
    const keepTokens = keepsSplitTokens(width * height, helpers.length, SPLIT_KEEP_PIXELS);
    const second = bands.map((_, k) => k ? ask(k, {split: 'count', orders, keep: keepTokens}) : null);
    let shape = splitShape(width, height), mapFallback = null;
    if (extraClusters.length === 1 && shape.clusters.mapLz === false && extraClusters[0].mapLz === true && sameClusters(shape.clusters, {...extraClusters[0], mapLz: false})) {
      mapFallback = shape; shape = {...shape, clusters: {...shape.clusters, mapLz: true}}; extraClusters = [];
    }
    const plans = [shape, ...extraClusters.map(planOf(shape))],
      dcCount = vdLfGroupCount(image), writers = Math.max(1, bands.length - 1), dcImage = {...image, alpha: null};
    const dcOf = slot => Array.from({length: dcCount}, (_, g) => g).filter(g => g % (writers + 1) === slot), dcHere = bands.length > 1 ? dcOf(writers) : [];
    const dcWriters = bands.length > 1
      ? Array.from({length: writers}, (_, h) => dcOf(h)).flatMap((groups, h) => groups.length ? [ask(h + 1, {split: 'dc', image: dcImage, groups, lf: shape.lf, arena, lfGroup})] : [])
      : [Promise.resolve(dcStep({image, lf: shape.lf, lfGroup}))];
    const counts = new TokenCounts(blockContexts(new Int32Array(0), 0, false).contexts);
    countStep({key: keys[0], orders, keep: keepTokens}, counts);
    mark('own count');
    const counted = await Promise.all(second);
    mark('counts');
    signal?.throwIfAborted();
    for (let k = 1; k < counted.length; k++) addCounts(counts, counted[k]);
    mark('merge');
    const coding = mapFallback ? complete(mapCodingSteps(counts, shape, mapFallback)) : splitCoding(counts, shape, plans.length === 1);
    mark('coding');
    const keep = furtherAc(plans, 0);
    const third = bands.map((_, k) => k ? ask(k, {split: 'write', model: coding.model, keep}) : null);
    third[0] = ask(0, {split: 'write', model: coding.model, keep});
    mark('own write');
    if (typeof __RAPIER_JXL_PROBES__ === 'undefined' && dcHere.length) globalThis.__jxlTrace?.push(['split: ' + dcHere.length + ' DC groups here', performance.now()]);
    if (dcHere.length) dcWriters.push(Promise.resolve(dcStep({image: {...dcImage, components: dcImage.components.map(c => ({...c}))}, groups: dcHere, lf: shape.lf, lfGroup})));
    const dcReplies = await Promise.all(dcWriters), dcGroups = {sections: [], modular16bit: dcReplies.every(reply => reply.modular16bit)};
    for (const reply of dcReplies) for (const {g, ...section} of reply.sections) dcGroups.sections[g] = section;
    mark('dc');
    const steps = splitFrame(image, orders, counts, coding, dcGroups, shape);
    let step, reply, answered = false, ac = null;
    while (!(step = steps.next(reply)).done) {
      reply = undefined;
      const value = step.value;
      if (value?.kind !== 'ac-group') continue;
      mark('global');
      const written = await Promise.all(third), results = [];
      mark('sections');
      for (const answer of written) results.push(...answer.sections);
      if (results.length !== value.groups) throw fault('JXL_INTERNAL', 'photo-split:sections-3');
      if (plans.length > 1 && sameClusters(shape.clusters, plans[1].clusters)) ac = {coding, results};
      reply = {results: ac ? results.slice() : results, errors: {}}; answered = true;
    }
    if (!answered) throw fault('JXL_INTERNAL', 'photo-split:ac-3');
    best = step.value;
    reply = undefined;
    if (extraClusters.length) { await Promise.allSettled(issued); issued.length = 0; third.fill(null); }
    let dcLf3 = shape.lf === 3 ? dcGroups : null;
    for (let p = 1; p < plans.length; p++) {
      signal?.throwIfAborted();
      const plan = plans[p], reused = ac; ac = null;
      const next = reused ? reused.coding : splitCoding(counts, plan);
      if (plan.lf === 3 && !dcLf3) {
        const reply = dcStep({image: {...dcImage, components: dcImage.components.map(c => ({...c}))}, lf: 3});
        dcLf3 = {sections: [], modular16bit: reply.modular16bit};
        for (const {g, ...section} of reply.sections) dcLf3.sections[g] = section;
      }
      let sections = reused?.results;
      if (!sections) {
        const keep = furtherAc(plans, p);
        const written = bands.map((_, k) => k ? ask(k, {split: 'write', model: next.model, keep}) : null);
        written[0] = ask(0, {split: 'write', model: next.model, keep});
        sections = (await Promise.all(written)).flatMap(answer => answer.sections);
      }
      signal?.throwIfAborted();
      const reuseNext = p + 1 < plans.length && sameClusters(plan.clusters, plans[p + 1].clusters);
      const bytes = splitComplete(image, orders, counts, next, plan.lf === 3 ? dcLf3 : dcGroups, plan, sections, reuseNext);
      if (bytes.length < best.length) best = bytes;
      if (reuseNext) ac = {coding: next, results: sections};
      await Promise.allSettled(issued); issued.length = 0;
    }
    await Promise.allSettled(issued);
    mark('end');
    if (extraClusters.length) signal?.throwIfAborted();
    return best;
  } catch (error) {
    await Promise.allSettled(issued);
    held.delete(keys[0]);
    const drops = [];
    for (let k = 1; k < bands.length; k++) {
      try { drops.push(Promise.resolve(helpers[k - 1].send({split: 'drop', key: keys[k], ticket: ++tickets}, []))); }
      catch {}
    }
    await Promise.allSettled(drops);
    if (extraClusters.length) signal?.throwIfAborted();
    if (error?.alpha) return null;
    if (extraClusters.length && best && candidateSizeFailure(error)) return best;
    throw error;
  }
}
