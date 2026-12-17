import {checkField, QUALITY_RULE, FINITE_RULE, EFFORT_9_RULE, EFFORT_RAPIER_RULE, EFFORT_10_RULE, FULL_MODULE_WORDS, BOOL_RULE, MAX_ERROR_RULE} from './options-table.mjs';
import {ENCODE_DEFAULTS, CAPTURE_DEFAULTS} from './defaults.mjs';
import {fail, snapshotOptions} from './primitives.mjs';
import {isPlainRecord} from './records.mjs';
import {photoTarget} from '../photo-target.mjs';

const MEASURES = /* @__PURE__ */ new Set(['ssimulacra2']);

function soleEntry(value) {
  if (!isPlainRecord(value)) return [null, null];
  const snap = snapshotOptions(value, 'fidelity', [], true);
  const keys = Object.keys(snap);
  return keys.length === 1 ? [keys[0], snap] : [null, null];
}

export function exactFidelity(value) {
  if (value === 'exact') return true;
  const [key, snap] = soleEntry(value);
  return key === 'quality' && snap.quality === 100;
}
export function measuredFidelity(value) {
  const [key] = soleEntry(value);
  return MEASURES.has(key);
}

function qualityOf({quality}) {
  checkField('quality', quality ?? null, QUALITY_RULE);
  return quality;
}

const photoIntent = value => qualityOf(value) / 100;

export function encodeFidelity(value = ENCODE_DEFAULTS.fidelity, rapier = false) {
  if (value === 'exact') return {quality: 100};
  const [key, snap] = soleEntry(value);
  if (key === 'quality') {
    const qualityIntent = photoIntent(snap);
    return qualityIntent === 1 ? {quality: 100} : {quality: 90, qualityIntent};
  }
  if (MEASURES.has(key)) {
    if (rapier || (typeof __RAPIER_JXL_RAPIER__ !== 'undefined' && __RAPIER_JXL_RAPIER__ === true)) throw fail('JXL_UNSUPPORTED', key + ': use ' + FULL_MODULE_WORDS);
    const score = snap[key];
    checkField(key, score ?? null, FINITE_RULE);
    return {quality: 90, target: photoTarget({[key]: score})};
  }
  throw fail('JXL_OPTIONS', "fidelity: 'exact', {quality} or {ssimulacra2}");
}

export function encodeEffort(effort, _fidelity, ten = false, rapier = false) {
  const offersTen = ten && (typeof __RAPIER_JXL_EFFORT_TEN__ === 'undefined' || __RAPIER_JXL_EFFORT_TEN__ === true);
  const isRapier = !offersTen && (rapier || (typeof __RAPIER_JXL_RAPIER__ !== 'undefined' && __RAPIER_JXL_RAPIER__ === true));
  if (isRapier && (effort === 1 || effort === 10))
    throw fail('JXL_UNSUPPORTED', effort === 10 ? "effort 10: import {encode} from 'jpegxl/max'" : 'effort 1: use ' + FULL_MODULE_WORDS);
  checkField('effort', effort ?? null, offersTen ? EFFORT_10_RULE : isRapier ? EFFORT_RAPIER_RULE : EFFORT_9_RULE);
  return effort;
}

export function progressiveSetting(progressive, fidelity) {
  checkField('progressive', progressive, BOOL_RULE);
  if (progressive === true && fidelity.quality === 100) throw fail('JXL_OPTIONS', 'progressive: not with exact');
}

export function captureFidelity(value = CAPTURE_DEFAULTS.fidelity) {
  if (value === 'exact') return 0;
  const [key, snap] = soleEntry(value);
  if (key === 'quality') throw fail('JXL_UNSUPPORTED', 'quality: use jpegxl/capture-complete');
  if (key === 'maxError') {
    const {maxError} = snap;
    checkField('maxError', maxError ?? null, MAX_ERROR_RULE);
    return maxError;
  }
  throw fail('JXL_OPTIONS', "fidelity: 'exact' or {maxError: 0-8}");
}

export function capturePhotoFidelity(value = CAPTURE_DEFAULTS.fidelity) {
  if (value === 'exact') return {maxError: 0};
  const [key, snap] = soleEntry(value);
  if (key === 'maxError') return {maxError: captureFidelity(snap)};
  if (key === 'quality') {
    const qualityIntent = photoIntent(snap);
    return qualityIntent === 1 ? {maxError: 0} : {qualityIntent};
  }
  throw fail('JXL_OPTIONS', "fidelity: 'exact', {maxError: 0-8} or {quality: 1-100}");
}
