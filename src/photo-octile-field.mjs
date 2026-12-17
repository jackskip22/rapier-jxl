// SPDX-License-Identifier: MIT
import {maskOctileRow} from './kernels.mjs';
import {maskWeights} from './photo-mask.mjs';
import {quantFieldValue} from './vardct-planes.mjs';
import {fault} from './fault.mjs';

export const octileQf = () => (typeof __RAPIER_JXL_TEACH__ === 'undefined' || __RAPIER_JXL_TEACH__ === true)
  && globalThis.__RAPIER_JXL_OCTILE_QF === true;

export function octileField(planes, stride, rows, rowsOf = () => ({planes, top: 0})) {
  if (!Number.isSafeInteger(stride) || stride < 1 || !Number.isSafeInteger(rows) || rows < 1)
    throw fault('JXL_INTERNAL', 'octile field: dimensions');
  const hf = new Float64Array(stride * rows);
  for (let by = 0; by < rows; by++) {
    const {planes: p, top} = rowsOf(by);
    maskOctileRow(p, top, stride, by, hf);
  }
  return maskWeights(hf, stride, rows);
}

export function withOctileField(base, field) {
  const {stride, rows} = base.components[0];
  if (!(field instanceof Float64Array) || field.length !== stride * rows)
    throw fault('JXL_INTERNAL', 'octile field: size');
  const quantFields = new Int32Array(field.length);
  for (let i = 0; i < field.length; i++) quantFields[i] = quantFieldValue(64 * field[i]);
  return {...base, quantFields, quantFieldBase: 64};
}
