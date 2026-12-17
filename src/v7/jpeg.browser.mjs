// SPDX-License-Identifier: MIT
import {queueDoor, isResult} from './queue-door.mjs';
import {JPEG_SPEC} from './queue-spec-jpeg.mjs';
const isSmaller = v => v !== null && typeof v === 'object' && (v.bytes === null || v.bytes instanceof Uint8Array) && 'method' in v;
const door = queueDoor(JPEG_SPEC, {result: v => isResult(v) || isSmaller(v)});
export const recompress = door.call('recompress'), restore = door.call('restore'), smaller = door.call('smaller'), prepare = door.call('prepare');
export const {configure, close, supported} = door;
