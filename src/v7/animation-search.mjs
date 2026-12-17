// SPDX-License-Identifier: MIT
import {photoAnimationMeasure} from '../photo-animation-measure.mjs';
import {preparePictureMeasure} from '../photo-picture-measure.mjs';
import {rebuildPicture, rebuildable} from '../photo-rebuild.mjs';
import {power} from '../color-transform.mjs';
import {check, fail} from './primitives.mjs';
import {measuredFileSearch} from './measured-search.mjs';
import {photoOutputMeasurements} from '../photo-output-policy.mjs';
import {exactFiles, quickFiles} from '../animation-frames.mjs';
import {animOpt} from '../photo-quality-table.mjs';

const FINAL_TRIES = 4;

const SRGB_TO_P3 = [0.8224619687, 0.1775380313, 0, 0.0331941988, 0.9668058012, 0, 0.0170826307, 0.0723974407, 0.9105199286];
const oetfByte = v => {
  if (v <= 0) return 0;
  if (v >= 1) return 255;
  const s = v <= 0.0031308 ? v * 12.92 : 1.055 * power(v, 1 / 2.4) - 0.055;
  return Math.max(0, Math.min(255, Math.round(s * 255)));
};

function p3RGBA(picture, linear) {
  const n = picture.width * picture.height, out = new Uint8Array(n * 4);
  const [R, G, B] = linear;
  for (let i = 0; i < n; i++) {
    const r = R[i], g = G[i], b = B[i];
    out[i * 4] = oetfByte(SRGB_TO_P3[0] * r + SRGB_TO_P3[1] * g + SRGB_TO_P3[2] * b);
    out[i * 4 + 1] = oetfByte(SRGB_TO_P3[3] * r + SRGB_TO_P3[4] * g + SRGB_TO_P3[5] * b);
    out[i * 4 + 2] = oetfByte(SRGB_TO_P3[6] * r + SRGB_TO_P3[7] * g + SRGB_TO_P3[8] * b);
    out[i * 4 + 3] = picture.alpha ? picture.alpha[i * 4 + 3] : 255;
  }
  return out;
}

export function rebuildInSpace(picture, isP3, needXYB = true) {
  if (!rebuildable(picture)) return null;
  const gamma = !!picture.ycbcr, {width, height} = picture;
  const made = rebuildPicture(picture, {rgba: !isP3 || gamma, linear: !gamma, gamma, xyb: needXYB && !gamma && !isP3});
  return {width, height, kind: gamma ? 'gamma' : 'linear', planes: gamma ? made.gamma : made.linear,
    ...(made.xyb && {xyb: made.xyb}),
    rgba: isP3 && !gamma ? p3RGBA(picture, made.linear) : made.rgba};
}

export async function measuredAnimation(animation, target, encodeAt, {start = 90, probes = 8, signal, onProgress, maxPixels} = {}) {
  check(signal);
  await preparePictureMeasure(); check(signal);
  const metric = photoAnimationMeasure(animation, {signal, maxPixels});
  if (!metric) return null;
  const isP3 = animation.colorSpace === 'display-p3';
  const want = {ssimulacra2: target.ssimulacra2 !== undefined, butteraugli: false};
  const probe = async (quality, progress) => {
    const watch = watched(metric, want, isP3);
    try {
      const bytes = await encodeAt(quality, progress, true, watch.prepare);
      check(signal);
      if (!(bytes instanceof Uint8Array)) throw fail('JXL_INTERNAL', "animation-search:output");
      return {quality, bytes, scores: watch.scores(bytes)};
    } finally { watch.destroy(); }
  };
  try {
    const selected = await measuredFileSearch(target, probe, metric.measure, {start, probes: Math.min(probes, 8), signal,
      onProgress: onProgress ? f => onProgress(f * 0.92) : undefined,
      exact: progress => encodeAt(100, progress)});
    if (!selected || selected.exact) return selected;
    const quick = quickFiles.has(selected.bytes), opt = animOpt();
    const lifts = opt ? [0, 0.25, 0.65, 1.4, 2.6, 4.0] : Array.from({length: FINAL_TRIES}, (_, s) => 1.2 * s);
    for (let step = 0; step < lifts.length; step++) {
      const qTry = Math.min(99.99, selected.quality + lifts[step]), watch = watched(metric, want, isP3);
      try {
        const fullBytes = await encodeAt(qTry, undefined, false, watch.prepare);
        check(signal);
        if (!(fullBytes instanceof Uint8Array)) continue;
        if (exactFiles.has(fullBytes)) return {bytes: fullBytes, quality: 100, exact: true, measurements: []};
        const scores = watch.scores(fullBytes);
        if (!scores || target.ssimulacra2 !== undefined && scores.ssimulacra2 < target.ssimulacra2) { if (lifts[step] >= 1.2) break; continue; }
        if (quick && fullBytes.length > selected.bytes.length) continue;
        let bestQ = qTry, bestBytes = fullBytes, bestScores = scores;
        if (opt && step === 0 && target.ssimulacra2 !== undefined) {
          let failQ = null, failM = null;
          for (let down = 0; down < 3; down++) {
            const bestM = bestScores.ssimulacra2 - target.ssimulacra2;
            if (!(bestM >= 0.05) || bestQ <= 1) break;
            let qDown;
            if (failQ !== null && failM < 0) {
              qDown = failQ + (0.005 - failM) * (bestQ - failQ) / (bestM - failM);
              qDown = Math.min(bestQ - 0.01, Math.max(failQ + 0.01, qDown));
            } else {
              qDown = bestQ - Math.min(2.5, Math.max(0.04, bestM * 1.15));
            }
            qDown = Math.max(1, Math.round(qDown * 100) / 100);
            if (qDown >= bestQ || qDown === failQ) break;
            const dw = watched(metric, want, isP3);
            try {
              const db = await encodeAt(qDown, undefined, false, dw.prepare); check(signal);
              if (!(db instanceof Uint8Array) || exactFiles.has(db)) break;
              const ds = dw.scores(db);
              if (!ds) break;
              const m = ds.ssimulacra2 - target.ssimulacra2;
              if (m >= 0 && db.length < bestBytes.length) { bestQ = qDown; bestBytes = db; bestScores = ds; }
              else if (m < 0) { failQ = qDown; failM = m; }
              else break;
            } finally { dw.destroy(); }
          }
        }
        return {...selected, quality: bestQ, bytes: bestBytes, measurements: photoOutputMeasurements(target, bestScores, 'decoded-output')};
      } finally { watch.destroy(); }
      if (qTry >= 99.99) break;
    }
    return selected;
  } finally { metric.destroy(); }
}

function watched(metric, want, isP3) {
  let result = null, observer = null;
  return {
    prepare: () => {
      result = null;
      observer = metric.observe((picture, additive) => {
        if (!additive) return rebuildInSpace(picture, isP3, false);
        if (!picture?.xyb || !rebuildable(picture)) return null;
        const {width, height} = picture, {xyb} = rebuildPicture(picture, {rgba: false, xyb: true});
        return {width, height, xyb};
      }, {want, native: !isP3});
      const finish = observer.finish;
      observer.finish = bytes => { const completed = finish(bytes); if (completed) result = completed; return completed; };
      return observer;
    },
    scores: bytes => {
      const scores = result?.bytes === bytes ? result.scores : null;
      if (want.ssimulacra2 && scores && !Number.isFinite(scores.ssimulacra2)) throw fail('JXL_INPUT', 'score: finite number');
      return scores;
    },
    destroy: () => observer?.destroy(),
  };
}

export async function checkedFile(animation, target, encodeOnce, {signal, maxPixels} = {}) {
  check(signal);
  await preparePictureMeasure(); check(signal);
  const metric = photoAnimationMeasure(animation, {signal, maxPixels});
  if (!metric) return null;
  const watch = watched(metric, {ssimulacra2: true, butteraugli: false}, animation.colorSpace === 'display-p3');
  try {
    const bytes = await encodeOnce(watch.prepare); check(signal);
    const scores = bytes instanceof Uint8Array ? watch.scores(bytes) : null;
    return scores && scores.ssimulacra2 >= target.ssimulacra2
      ? {bytes, measurements: photoOutputMeasurements(target, scores, 'decoded-output')} : null;
  } finally { watch.destroy(); metric.destroy(); }
}
