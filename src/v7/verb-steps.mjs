// SPDX-License-Identifier: MIT
import {imageResult} from './result.mjs';
import {dimensions} from './primitives.mjs';

export const STEPS = Symbol.for('rapier-jxl.steps');
export const verbSteps = (id, verb, {taken, admit, rows = false, files = false}) => Object.freeze({kind: 'verb', id, verb, taken, admit, rows, files, result: imageResult});

export function journalPixels({data, width, height, colorSpace, colorEncoding, icc}, maxPixels) {
  dimensions(width, height, maxPixels);
  return {data, width, height, ...(colorSpace && {colorSpace}), ...(colorEncoding && {colorEncoding}), ...(icc && {icc})};
}
