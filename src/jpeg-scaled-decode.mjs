// SPDX-License-Identifier: MIT
import {LIMITS} from './limits.mjs';
import {ZIGZAG, jpegError, parseJPEG, openScanBands, namedEncoding} from './jfif.mjs';
import {jpegKernels, retireJpegKernels} from './jpeg-kernels.mjs';
import {orientSamples} from './sample-transforms.mjs';
import {prepareKernels, ensureKernels} from './kernels.mjs';
import {wasmRequired} from './capture-wasm-error.mjs';
import {check, dimensions} from './v7/primitives.mjs';
import {sliceBytes} from './step-journal.mjs';

export const JPEG_PIXELS_SYMBOL = Symbol.for('rapier-jxl.jpeg.pixels');
const JPEG_GEOMETRY_SYMBOL = Symbol.for('rapier-jxl.jpeg.geometry');

function makeSubsamplingPlan(width, height, components, ycbcr, scale) {
  const count = components.length;
  const outW = Math.max(1, Math.ceil(width * scale / 8));
  const outH = Math.max(1, Math.ceil(height * scale / 8));
  const hmax = Math.max(...components.map(c => c.h));
  const vmax = Math.max(...components.map(c => c.v));
  const mcusX = Math.ceil(width / (8 * hmax));
  const mcusY = Math.ceil(height / (8 * vmax));
  if (count === 1) {
    if (components[0].h !== hmax || components[0].v !== vmax) return null;
    return {
      scale, outW, outH, mcusX, mcusY, mxY: scale, myY: scale, mxC: scale, myC: scale,
      mode: 0, clampW: 0, clampH: 0, yBias: 128, cBias: 0,
    };
  }
  if (count !== 3) return null;
  const [c0, c1, c2] = components;
  if (c1.h !== c2.h || c1.v !== c2.v || c0.h !== hmax || c0.v !== vmax) return null;
  const rx = c0.h / c1.h, ry = c0.v / c1.v;
  if (![1, 2].includes(rx) || ![1, 2].includes(ry)) return null;
  if (!ycbcr && (rx !== 1 || ry !== 1)) return null;

  let mxC = scale, myC = scale, mode = ycbcr ? 1 : 5;
  if (rx === 2 && ry === 2) {
    if (scale <= 4) { mxC = scale * 2; myC = scale * 2; mode = 1; }
    else mode = 2;
  } else if (rx === 2 && ry === 1) {
    if (scale <= 4) { mxC = scale * 2; myC = scale; mode = 1; }
    else mode = 3;
  } else if (rx === 1 && ry === 2) {
    if (scale <= 4) { mxC = scale; myC = scale * 2; mode = 1; }
    else mode = 4;
  }
  const clampW = Math.max(0, Math.ceil(Math.ceil(width / rx) * mxC / 8) - 1);
  const clampH = Math.max(0, Math.ceil(Math.ceil(height / ry) * myC / 8) - 1);
  return {
    scale, outW, outH, mcusX, mcusY, mxY: scale, myY: scale, mxC, myC,
    mode, clampW, clampH, yBias: 128, cBias: ycbcr ? 0 : 128,
  };
}

const described = ({colorSpace, icc, renderingIntent}) => icc ? {icc} : renderingIntent && renderingIntent !== 'relative'
  ? {colorEncoding: namedEncoding(colorSpace, renderingIntent)} : {colorSpace};

export async function decodeJpegPixels(bytes, {maxPixels, signal, scale = 8, bands} = {}) {
  check(signal);
  if (!await prepareKernels() || !ensureKernels() || !jpegKernels()) throw wasmRequired();
  check(signal);
  bytes = sliceBytes(bytes);
  const sized = bands && ((width, height, orientation, color) => {
    let known;
    try { known = described(color()); } catch { return null; }
    return bands({width, height, orientation, ...known});
  });

  let decoded;
  try { decoded = await readScaled(bytes, maxPixels, scale, sized, signal); }
  finally { retireJpegKernels(); }
  check(signal);
  const transpose = decoded.orientation >= 5;
  const trueWidth = transpose ? decoded.origHeight : decoded.origWidth;
  const trueHeight = transpose ? decoded.origWidth : decoded.origHeight;
  dimensions(trueWidth, trueHeight, maxPixels);
  const description = described(decoded);
  if (decoded.data === null) return {width: decoded.origWidth, height: decoded.origHeight, orientation: decoded.orientation, ...description};

  let picture = {data: decoded.data, width: decoded.width, height: decoded.height, ...description};
  if (decoded.orientation > 1 && !decoded.alreadyOriented) {
    picture = await orientSamples({...picture, orientation: decoded.orientation}, {signal, maxPixels});
  }
  if (picture.width !== trueWidth || picture.height !== trueHeight) {
    Object.defineProperty(picture, JPEG_GEOMETRY_SYMBOL, {value: {width: trueWidth, height: trueHeight}, configurable: true});
  }
  return picture;
}

async function readScaled(bytes, maxPixels, scale, sized, signal) {
  const parsed = parseJPEG(bytes, false, {maxPixels: maxPixels ?? LIMITS.pixels, preserveICC: false, allowFourComponents: true, bands: 'scan'});
  check(signal);
  if (parsed.components.length === 4 && ![0, 2].includes(parsed.adobeTransform)) {
    throw jpegError(parsed.adobeTransform < 0
      ? 'CMYK/YCCK without APP14: pass RGBA pixels'
      : 'CMYK/YCCK APP14: pass RGBA pixels', 'JXL_UNSUPPORTED');
  }
  const feed = sized && scale === 8 ? sized(parsed.width, parsed.height, parsed.orientation, () => ({
    colorSpace: parsed.colorSpace, icc: parsed.iccBytes, renderingIntent: parsed.renderingIntent})) : null;
  let plan = makeSubsamplingPlan(parsed.width, parsed.height, parsed.components, parsed.ycbcr, scale);
  if (!plan && scale !== 8) {
    scale = 8;
    plan = makeSubsamplingPlan(parsed.width, parsed.height, parsed.components, parsed.ycbcr, 8);
  }
  let rgba = null, outW = parsed.width, outH = parsed.height;
  if (plan) { outW = plan.outW; outH = plan.outH; }
  else scale = 8;
  const bandSink = feed ?? ((y, rows, view) => {
    rgba ??= new Uint8Array(outW * outH * 4);
    rgba.set(view, y * outW * 4);
  });
  const openBands = maxMcus => openScanBands(bytes, parsed, maxMcus);
  let alreadyOriented = false, data = null;
  if (plan) {
    const got = jpegKernels().renderScanBands(bytes, parsed, plan, bandSink, ZIGZAG, feed ? 1 : parsed.orientation, openBands);
    alreadyOriented = !!got?.oriented;
    data = feed ? null : got?.oriented ?? rgba;
  } else {
    await jpegKernels().renderGeneralBands(bytes, parsed, bandSink, ZIGZAG, openBands);
    data = feed ? null : rgba;
  }
  const transpose = parsed.orientation >= 5;
  return {
    data,
    width: alreadyOriented && transpose ? outH : outW,
    height: alreadyOriented && transpose ? outW : outH,
    origWidth: parsed.width, origHeight: parsed.height,
    orientation: parsed.orientation, alreadyOriented,
    colorSpace: parsed.colorSpace, icc: parsed.iccBytes, renderingIntent: parsed.renderingIntent, scale,
  };
}
