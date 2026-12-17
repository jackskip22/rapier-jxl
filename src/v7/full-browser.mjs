// SPDX-License-Identifier: MIT
import {queueDoor, decoderOf, helperLanes, isResult} from './queue-door.mjs';
import {helperReservation} from './helper-reservation.mjs';
import {webgpuUsable} from './webgpu.mjs';
import {readTexture} from './texture.mjs';
import {preparedAlone} from './primitives.mjs';
import {surfaceCall, variantsResult, admitEncodeDoor, admitFitDoor, admitVariantsDoor, admitEncodePlain, jpegSourceKeys} from './door-session.mjs';

import {FULL_MODULE_WORDS} from './options-table.mjs';
export function fullBrowser(spec, ten = false, rapier = false) {
  const isRapier = !ten && (rapier || (typeof __RAPIER_JXL_RAPIER__ !== 'undefined' && __RAPIER_JXL_RAPIER__ === true));
  const checkEnc = isRapier ? opt => admitEncodeDoor(opt, false, true) : admitEncodeDoor;
  const rules = {texture: isRapier ? FULL_MODULE_WORDS : readTexture, noRows: isRapier, plain: admitEncodePlain, jpeg: (typeof __RAPIER_JXL_RAPIER__ === 'undefined' ? isRapier : __RAPIER_JXL_RAPIER__ === true) ? null : jpegSourceKeys, admit: (name, opt, currentMax) => name === 'encode' ? admitEncodeDoor(opt, ten, isRapier).maxPixels
    : name === 'fit' ? admitFitDoor(opt, checkEnc) : admitVariantsDoor(opt, currentMax, checkEnc)};
  const door = queueDoor(spec, {result: variantsResult(isResult), helpers: helperReservation, lanes: helperLanes(7), gpu: webgpuUsable});
  return {encode: surfaceCall(door, 'encode', rules), fit: surfaceCall(door, 'fit', rules), variants: surfaceCall(door, 'variants', rules),
    prepare: preparedAlone(door.call('prepare')), configureDecoder: decoderOf(door), configure: door.configure, close: door.close, supported: door.supported};
}
