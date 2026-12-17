// SPDX-License-Identifier: MIT
import {twinReference, twinCandidate, twinField} from './meter-cell-twin.mjs';
import {bandedRGBA} from './photo-reconstruct-bands.mjs';
import {phoneGpuOn, ipRebuildRgba} from './int-phone.mjs';
import {trialDue, tryStage, leftDevice} from './device-trial.mjs';

export function* twinTakeSteps(picture, referenceRgba, width, height, held, rgba = null) {
  if (phoneGpuOn() && picture?._ipPacked && width >= 8 && height >= 8) {
    const ref = twinReference(referenceRgba, width, height);
    const sums = yield {gpu: {kind: 'phone-rebuild-cells', image: picture, reference: referenceRgba, twin: ref, held}};
    return {field: twinField(ref, sums?.length === 3 ? sums : twinCandidate(ref, ipRebuildRgba(picture)))};
  }
  return {rgba: rgba ?? bandedRGBA(picture)};
}

export function* twinFieldsSteps(taken, referenceRgba, width, height, held) {
  const ref = twinReference(referenceRgba, width, height), pixels = width * height, device = width >= 8 && height >= 8;
  const out = taken.map(t => t.field ?? null), ids = taken.flatMap((t, k) => t.field ? [] : [k]);
  if (!ids.length) return out;
  const rgbas = ids.map(k => taken[k].rgba), cpu = () => rgbas.map(rgba => twinCandidate(ref, rgba));
  const req = {gpu: {kind: 'meter-twin', ref, rgbaList: rgbas, held}};
  let sums = !device || leftDevice('meter-twin', pixels) ? null
    : trialDue('meter-twin', pixels) ? yield* tryStage('meter-twin', pixels, req, function* () { return cpu(); })
    : yield req;
  if (!Array.isArray(sums) || sums.length !== ids.length) sums = cpu();
  ids.forEach((k, j) => { out[k] = twinField(ref, sums[j]); taken[k].rgba = null; });
  return out;
}
