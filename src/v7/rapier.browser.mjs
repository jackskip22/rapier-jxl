// SPDX-License-Identifier: MIT
import {queueDoor, decoderOf, helperLanes, isResult} from './queue-door.mjs';
import {helperReservation} from './helper-reservation.mjs';
import {webgpuUsable} from './webgpu.mjs';
import {preparedAlone, fail} from './primitives.mjs';
import {surfaceCall, admitEncodeDoor, admitEncodePlain} from './door-session.mjs';
import {FULL_MODULE_WORDS} from './options-table.mjs';
import {RAPIER_SPEC} from './queue-spec-rapier.mjs';

const unsupported = what => () => Promise.reject(fail('JXL_UNSUPPORTED', what + ': use ' + FULL_MODULE_WORDS));
const rules = {texture: FULL_MODULE_WORDS, noRows: true, plain: admitEncodePlain, jpeg: null,
  admit: (_name, opt) => admitEncodeDoor(opt, false, true).maxPixels};
const door = queueDoor(RAPIER_SPEC, {result: isResult, helpers: helperReservation, lanes: helperLanes(7), gpu: webgpuUsable});
export const encode = surfaceCall(door, 'encode', rules);
export const fit = unsupported('fit');
export const variants = unsupported('variants');
export const prepare = preparedAlone(door.call('prepare'));
export const configureDecoder = decoderOf(door);
export const {configure, close, supported} = door;
