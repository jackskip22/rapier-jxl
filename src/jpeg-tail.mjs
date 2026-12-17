// SPDX-License-Identifier: MIT
import {withTail, admitTail, packTailSteps, isoGainMap, validIsoGainMap, gainMapOf, mpfImages, mpfScan, MAX_NESTING} from './jpeg-reconstruction.mjs';
import {carried, stage, PASSED} from './step-journal.mjs';

const WINDOW = 131072;
function* nextJPEG(jpeg, end, skip = 0) {
  return yield* stage('tail-search', function* () {
    let at = skip, found = false;
    while (!found && at + 2 < jpeg.length - end) {
      const next = yield* carried('tail-search-window', () => {
        const part = jpeg.subarray(end + at, Math.min(jpeg.length, end + at + WINDOW + 2));
        let i = 0;
        while (i + 2 < part.length && !(part[i] === 255 && part[i + 1] === 216 && part[i + 2] === 255)) i++;
        return {at: at + i, found: i + 2 < part.length};
      });
      if (next !== PASSED) ({at, found} = next);
    }
    return at;
  });
}

export function* longTail(jpeg, end, file, depth, next, _maxPixels, gainMap = null, knownGainMap = null) {
  const inlinePromoted = (typeof __RAPIER_JXL_TEACH__ === 'undefined' || __RAPIER_JXL_TEACH__ === true) && arguments[8] === true;
  const tailLength = jpeg.length - end;
  let out = null, skip = 0;
  const promoted = !depth && gainMap ? (yield* stage('tail-gain-map', function* () { return knownGainMap || gainMap(jpeg, end); })) : null;
  let tryPromoted = promoted && promoted.start >= end && promoted.start + 2 < jpeg.length;
  for (let tries = 0; !out && tries < 5 && depth + 2 <= MAX_NESTING; tries++) {
    let soi;
    if (tryPromoted) {
      soi = promoted.start - end;
      tryPromoted = false;
    } else {
      soi = yield* nextJPEG(jpeg, end, skip);
      if (soi + 2 >= tailLength) break;
      skip = soi + 2;
    }
    try {
      admitTail(soi);
      const inner = yield* next(jpeg.subarray(end + soi));
      const packed = inlinePromoted ? null : (yield* packTailSteps(jpeg.subarray(end, end + soi)));
      const size = inlinePromoted ? null : Uint8Array.of(packed.length >>> 24, (packed.length >>> 16) & 255, (packed.length >>> 8) & 255, packed.length & 255);
      const primaryIso = !depth ? isoGainMap(jpeg) : null;
      const declared = !depth && primaryIso?.length === 4 && primaryIso[0] === 0 && primaryIso[1] === 0 &&
        !mpfScan(jpeg).bad && mpfImages(jpeg).some(image => image.start === end + soi);
      const declaredMeta = declared ? isoGainMap(jpeg.subarray(end + soi)) : null;
      const metadata = declaredMeta && validIsoGainMap(declaredMeta) ? declaredMeta.slice()
        : promoted?.start === end + soi ? promoted.metadata : null;
      if (metadata && metadata.length > 4 && metadata.length < 65536) {
        const {bundle, rest} = gainMapOf(inner, metadata);
        out = inlinePromoted ? withTail(file, null, 0, [], bundle) : withTail(file, 2, soi, [size, packed, rest], bundle);
      } else if (!inlinePromoted) out = withTail(file, 1, soi, [size, packed, inner]);
    } catch (error) {
      if (error.code !== 'JXL_JPEG' && error.code !== 'JXL_DIMENSIONS') throw error;
    }
  }
  if (!out) {
    if (inlinePromoted) out = file;
    else { admitTail(tailLength); out = withTail(file, 0, tailLength, [yield* packTailSteps(jpeg.subarray(end))]); }
  }
  return out;
}
