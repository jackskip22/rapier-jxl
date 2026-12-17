import {timed} from './stage-trace.mjs';
// SPDX-License-Identifier: MIT
import {evalVisualLexerRecipe} from './visual-lexer-model.mjs';
import {OPSIN_LUT, evalVisualLexerFromRgbaWasm, evalVisualLexerGuideWasm, readVisualLexerVote, visualLexerPacketShape} from './visual-lexer-core.mjs';
import {VISUAL_LEXER_SEED} from './visual-lexer-seed.mjs';
import {VISUAL_LEXER_SEED_LARGE} from './visual-lexer-seed-large.mjs';
import {onCallEnd, onTransientDrop} from './call-scope.mjs';
import {wasmBytes} from './wasm-text.mjs';

import {DC_GROUP_DIM} from './frame.mjs';
import {lowLexer} from './look-table.mjs';
import {chooseLowLfGroup} from './visual-lexer-low.mjs';

const COMPACT = /* @__PURE__ */ Object.freeze({compactDct8: true, tableBands: 6, dct8Bands: 8});

export function planWithVisualLexer(rgba, width, height, quality, readingIntent, {onlyWherePays = true, packet, memo = null, effort = 6} = {}) {
  const p = evalVisualLexerRecipe(rgba, width, height, readingIntent, false, quality, packet, onlyWherePays, memo);
  if (!p) return null;
  const deadzoneMap = p.deadzoneMap;
  return {
    quality: p.quality,
    slope: p.slope,
    layout: p.layout,
    providerBlocks: true,
    epfScale: p.epfScale,
    ...(p.fieldScale && (effort >= 6 || (packet?.[3] ?? 0) > 8 || packet?.[2] === 2 || p.epfScale < 1) && {field: p.fieldScale}),
    ...(p.sharpness && {sharpness: p.sharpness}),
    options: {...COMPACT, ...(deadzoneMap && {deadzoneMap})},
  };
}

function chooseLfGroup(packet, rgba, width, height, intent) {
  const across = Math.ceil(width / DC_GROUP_DIM), down = Math.ceil(height / DC_GROUP_DIM);
  const q = Math.max(0, Math.min(8192, Math.round(intent * 8192)));
  const wholeGroup = DC_GROUP_DIM * DC_GROUP_DIM, native = width * height > wholeGroup;
  const limit = native ? 2 * 1024 * 1024 : wholeGroup;
  const extraLimit = width * height >= 11 * 1024 * 1024 ? width * height * 3 / 8 : 0;
  let group = -1, best = 0, read = 0, extra = -1, extraBest = 0, extraRead = 0, patch;
  for (let g = 0; g < across * down && (read < 8 || (extraLimit && extraRead < 4)); g++) {
    const x = (g % across) * DC_GROUP_DIM, y = Math.floor(g / across) * DC_GROUP_DIM;
    const w = Math.min(width - x, DC_GROUP_DIM), h = Math.floor(Math.min(height - y, DC_GROUP_DIM)), area = w * h;
    const larger = area > limit;
    if (area < 512 * 512 || (larger ? area > extraLimit || extraRead >= 4 : read >= 8)) continue;
    patch ??= new Uint8Array(64 * 64 * 4);
    if (larger) extraRead++; else read++;
    let confident = 0;
    for (const fy of [1, 3]) for (const fx of [1, 3]) {
      const sx = x + Math.floor((w - 64) * fx / 4), sy = y + Math.floor((h - 64) * fy / 4);
      for (let row = 0; row < 64; row++) {
        const start = ((sy + row) * width + sx) * 4;
        patch.set(rgba.subarray(start, start + 256), row * 256);
      }
      const raw = evalVisualLexerFromRgbaWasm(packet, patch, 64, 64, q, 0);
      const vote = readVisualLexerVote(raw, 64, false);
      if (vote.pays) confident += vote.hiMarginCells;
    }
    const score = area * (24 * 256 - confident);
    if (larger) {
      if (score > extraBest) { extraBest = score; extra = g; }
    } else if (score > best) { best = score; group = g; }
  }
  if (extra < 0) return group;
  return group < 0 ? extra : [group, extra];
}

const FLAT = /* @__PURE__ */ Object.freeze({providerBlocks: true, options: COMPACT});

let testPlan = null;
export const planForTests = plan => { testPlan = plan; };
export const lexerBlocksOn = () => (typeof __RAPIER_JXL_TEACH__ !== 'undefined' && __RAPIER_JXL_TEACH__ === false) ||
  globalThis.__RAPIER_JXL_LEXER_BLOCKS !== false;
export const lexerQuantOn = () => (typeof __RAPIER_JXL_TEACH__ === 'undefined' || __RAPIER_JXL_TEACH__ === true) && globalThis.__RAPIER_JXL_LEXER_QUANT === true;

export const lexerQuantQuality = !(typeof __RAPIER_JXL_TEACH__ === 'undefined' || __RAPIER_JXL_TEACH__ === true) ? null : function lexerQuantQuality(guide, readingIntent, effort, fallbackQuality = 90) {
  const r = Math.max(1000, Math.min(9950, Math.round((readingIntent ?? (fallbackQuality / 100)) * 10000))) | 0;
  let q100;
  if (r <= 7500) q100 = ((5800 * r) / 7500) | 0;
  else if (r <= 8500) q100 = 5800 + (((r - 7500) * 2290) / 1000 | 0);
  else if (r <= 9000) q100 = 8090 + (((r - 8500) * 530) / 500 | 0);
  else if (r <= 9500) q100 = 8620 + (((r - 9000) * 620) / 500 | 0);
  else if (r <= 9800) q100 = 9240 + (((r - 9500) * 410) / 300 | 0);
  else q100 = 9650 + (((r - 9800) * 240) / 150 | 0);
  const meanGrad = guide ? (guide.meanGrad | 0) : 1400;
  const gradLift = Math.min(175, (((Math.max(0, meanGrad - 950) * Math.max(250, 10200 - r)) / 18500) | 0));
  const effortShift = effort === 6 ? -15 : effort === 5 ? 20 : 0;
  const pktResidual = guide?.trainedQuant ? (((guide.g0 | 0) * 100) >> 7) : 0;
  const total100 = Math.max(800, Math.min(9920, q100 + gradLift + effortShift + pktResidual));
  return total100 / 100;
}

export function lexerOfPacket(packet) {
  const parsed = visualLexerPacketShape(packet);
  const bpp = parsed.readLine ? parsed.readLine / 100 : undefined;
  if (typeof __RAPIER_JXL_VERSION__ === 'undefined' && testPlan) { const own = testPlan; return {packet, version: parsed.version, ran: false, bpp, testPlan: true, lfGroup: () => -1, plan: (...args) => own.plan(...args)}; }
  const memo = {guides: new Map()};
  const trainedQuant = parsed.version === 2 || parsed.C > 32;
  const lexer = {packet, version: parsed.version, C: parsed.C, ran: false, bpp,
    lfGroup(rgba, width, height, intent, onLexerEvaluated) {
      const group = timed('lexer-lf-group', () => ((typeof __RAPIER_JXL_TEACH__ !== 'undefined' && __RAPIER_JXL_TEACH__ === false) || lowLexer()) ? chooseLowLfGroup(rgba, width, height) : chooseLfGroup(packet, rgba, width, height, intent));
      if (Array.isArray(group) || group >= 0) {
        lexer.ran = true;
        if (lexer.id && typeof onLexerEvaluated === 'function') onLexerEvaluated(lexer.id);
      }
      return group;
    },
    guide(rgba, width, height, quality, readingIntent) {
      const qKey = `${width}x${height}:${Math.round((readingIntent ?? (quality / 100)) * 8192)}`;
      if (memo.guideRgba === rgba && memo.guides.has(qKey)) return memo.guides.get(qKey);
      if (memo.guideRgba !== rgba) { memo.guideRgba = rgba; memo.guides.clear(); }
      lexer.ran = true;
      const g = timed('lexer-plan', () => evalVisualLexerGuideWasm(packet, rgba, width, height, readingIntent, false, quality, memo));
      const out = {...g, trainedQuant};
      memo.guides.set(qKey, out);
      return out;
    },
    plan(rgba, width, height, quality, readingIntent, effort, onLexerEvaluated) {
      if (effort < 3 || effort > 6) return null;
      lexer.ran = true;
      if (lexer.id && typeof onLexerEvaluated === 'function') onLexerEvaluated(lexer.id);
      const made = timed('lexer-plan', () => planWithVisualLexer(rgba, width, height, quality, readingIntent, {packet, memo, effort}));
      if (!made) return FLAT;
      if ((typeof __RAPIER_JXL_TEACH__ === 'undefined' || __RAPIER_JXL_TEACH__ === true) && effort === 6 && width * height >= 1000000 && refineSeedEdgesOn() && made.layout)
        return {...made, layout: refineSeedEdgeBlocks(made.layout, rgba, width, height)};
      return made;
    }};
  return lexer;
}

let seed = null, largeSeed = null;
const dropSeed = () => { seed = null; largeSeed = null; };
if (true || (typeof __RAPIER_JXL_TEACH__ === 'undefined' || __RAPIER_JXL_TEACH__ === true)) { onCallEnd(dropSeed, dropSeed); onTransientDrop(dropSeed); }
export const lexerLargeOn = () => (typeof __RAPIER_JXL_TEACH__ === 'undefined' || __RAPIER_JXL_TEACH__ === true) && globalThis.__RAPIER_JXL_LEXER_LARGE === true;
export function seedLexer(width = Infinity, height = Infinity, effort = 6) {
  if ((typeof __RAPIER_JXL_TEACH__ === 'undefined' || __RAPIER_JXL_TEACH__ === true) && globalThis.__RAPIER_JXL_LEXER_SEED instanceof Uint8Array)
    return Object.assign(lexerOfPacket(globalThis.__RAPIER_JXL_LEXER_SEED), {seed: true});
  if ((typeof __RAPIER_JXL_TEACH__ === 'undefined' || __RAPIER_JXL_TEACH__ === true) && lexerLargeOn() && effort >= 6) {
    largeSeed ??= wasmBytes(VISUAL_LEXER_SEED_LARGE);
    return Object.assign(lexerOfPacket(largeSeed), {seed: true});
  }
  seed ??= wasmBytes(VISUAL_LEXER_SEED);
  return Object.assign(lexerOfPacket(seed), {seed: true});
}

const refineSeedEdgesOn = () => (typeof __RAPIER_JXL_TEACH__ === 'undefined' || __RAPIER_JXL_TEACH__ === true) && globalThis.__RAPIER_JXL_REFINE_SEED_EDGES === true;
export const refineSeedEdgeBlocks = !(typeof __RAPIER_JXL_TEACH__ === 'undefined' || __RAPIER_JXL_TEACH__ === true) ? null : function refineSeedEdgeBlocks(layout, rgba, width, height) {
  if (!layout?.length || width * height < 1000000) return layout;
  const bw = Math.ceil(width / 8), bh = Math.ceil(height / 8), n8 = bw * bh;
  const cellAct = new Int32Array(n8).fill(-1), cellMean = new Int32Array(n8);
  const measureCell = (cx, cy) => {
    const idx = cy * bw + cx;
    if (cellAct[idx] >= 0) return idx;
    const x0 = cx * 8, y0 = cy * 8, x1 = Math.min(width, x0 + 8), y1 = Math.min(height, y0 + 8);
    let sum = 0, gx = 0, gy = 0, cnt = 0;
    const sub = [0, 0, 0, 0];
    for (let y = y0; y < y1; y++) {
      const row = y * width;
      for (let x = x0; x < x1; x++) {
        const o = (row + x) * 4;
        const yv = (3 * OPSIN_LUT[rgba[o]] + 8 * OPSIN_LUT[rgba[o + 1]] + OPSIN_LUT[rgba[o + 2]]) >> 2;
        sum += yv; cnt++;
        const q = ((y - y0) >> 2) * 2 + ((x - x0) >> 2);
        if (x + 1 < x1) {
          const o2 = o + 4, d = Math.abs(((3 * OPSIN_LUT[rgba[o2]] + 8 * OPSIN_LUT[rgba[o2 + 1]] + OPSIN_LUT[rgba[o2 + 2]]) >> 2) - yv);
          gx += d; sub[q] += d;
        }
        if (y + 1 < y1) {
          const o2 = o + width * 4, d = Math.abs(((3 * OPSIN_LUT[rgba[o2]] + 8 * OPSIN_LUT[rgba[o2 + 1]] + OPSIN_LUT[rgba[o2 + 2]]) >> 2) - yv);
          gy += d; sub[q] += d;
        }
      }
    }
    cellMean[idx] = (sum / Math.max(1, cnt)) | 0;
    cellAct[idx] = gx + gy + Math.max(sub[0], sub[1], sub[2], sub[3]);
    return idx;
  };
  const CALM_ACT = 1800, EDGE_MIN = 2600, MEAN_JUMP = 90;
  const isCalmPair = (i0, i1) => cellAct[i0] <= CALM_ACT && cellAct[i1] <= CALM_ACT && Math.abs(cellMean[i0] - cellMean[i1]) <= MEAN_JUMP;
  const refineQuad = (qx, qy) => {
    if (qx + 2 > bw || qy + 2 > bh) {
      const r = [];
      for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 2; dx++) if (qx + dx < bw && qy + dy < bh) r.push({id: 0, bx: qx + dx, by: qy + dy});
      return r;
    }
    const i00 = measureCell(qx, qy), i10 = measureCell(qx + 1, qy), i01 = measureCell(qx, qy + 1), i11 = measureCell(qx + 1, qy + 1);
    const minA = Math.min(cellAct[i00], cellAct[i10], cellAct[i01], cellAct[i11]);
    const maxA = Math.max(cellAct[i00], cellAct[i10], cellAct[i01], cellAct[i11]);
    const meanSpan = Math.max(cellMean[i00], cellMean[i10], cellMean[i01], cellMean[i11]) - Math.min(cellMean[i00], cellMean[i10], cellMean[i01], cellMean[i11]);
    if (!((maxA >= EDGE_MIN && maxA * 2 > minA * 5 + 800) || (meanSpan > 160 && minA <= CALM_ACT))) return [{id: 4, bx: qx, by: qy}];
    const cL = isCalmPair(i00, i01), cR = isCalmPair(i10, i11), cT = isCalmPair(i00, i10), cB = isCalmPair(i01, i11);
    const vScore = (cL ? 1 : 0) + (cR ? 1 : 0), hScore = (cT ? 1 : 0) + (cB ? 1 : 0);
    if (vScore > hScore || (vScore > 0 && vScore === hScore && Math.abs(cellMean[i00] - cellMean[i01]) + Math.abs(cellMean[i10] - cellMean[i11]) <= Math.abs(cellMean[i00] - cellMean[i10]) + Math.abs(cellMean[i01] - cellMean[i11]))) {
      return [
        ...(cL ? [{id: 6, bx: qx, by: qy}] : [{id: 0, bx: qx, by: qy}, {id: 0, bx: qx, by: qy + 1}]),
        ...(cR ? [{id: 6, bx: qx + 1, by: qy}] : [{id: 0, bx: qx + 1, by: qy}, {id: 0, bx: qx + 1, by: qy + 1}]),
      ];
    }
    if (hScore > 0) {
      return [
        ...(cT ? [{id: 7, bx: qx, by: qy}] : [{id: 0, bx: qx, by: qy}, {id: 0, bx: qx + 1, by: qy}]),
        ...(cB ? [{id: 7, bx: qx, by: qy + 1}] : [{id: 0, bx: qx, by: qy + 1}, {id: 0, bx: qx + 1, by: qy + 1}]),
      ];
    }
    return [{id: 0, bx: qx, by: qy}, {id: 0, bx: qx + 1, by: qy}, {id: 0, bx: qx, by: qy + 1}, {id: 0, bx: qx + 1, by: qy + 1}];
  };
  const out = [];
  let changed = false;
  for (const b of layout) {
    if (b.id === 4) {
      const q = refineQuad(b.bx, b.by);
      if (q.length !== 1 || q[0].id !== 4) changed = true;
      out.push(...q);
    } else if (b.id === 5) {
      let minA = Infinity, maxA = 0, minM = Infinity, maxM = -Infinity;
      for (let dy = 0; dy < 4; dy++) for (let dx = 0; dx < 4; dx++) {
        if (b.bx + dx >= bw || b.by + dy >= bh) continue;
        const idx = measureCell(b.bx + dx, b.by + dy);
        if (cellAct[idx] < minA) minA = cellAct[idx];
        if (cellAct[idx] > maxA) maxA = cellAct[idx];
        if (cellMean[idx] < minM) minM = cellMean[idx];
        if (cellMean[idx] > maxM) maxM = cellMean[idx];
      }
      if (!((maxA >= EDGE_MIN && maxA * 2 > minA * 5 + 800) || (maxM - minM > 180 && minA <= CALM_ACT))) { out.push(b); continue; }
      changed = true;
      for (const [qx, qy] of [[0, 0], [2, 0], [0, 2], [2, 2]]) if (b.bx + qx < bw && b.by + qy < bh) out.push(...refineQuad(b.bx + qx, b.by + qy));
    } else out.push(b);
  }
  return changed ? out.sort((a, c) => (a.by - c.by) || (a.bx - c.bx)) : layout;
}
