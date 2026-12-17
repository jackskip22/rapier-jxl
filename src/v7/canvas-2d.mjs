// SPDX-License-Identifier: MIT
import {fail, proveRead, lostBlank, LOST} from './primitives.mjs';
import {withCost} from './ownership.mjs';

export function bitmapReadable() {
  if (typeof createImageBitmap !== 'function' || typeof OffscreenCanvas !== 'function') return false;
  let canvas;
  try {
    canvas = new OffscreenCanvas(1, 1);
    return !!canvas.getContext('2d', {willReadFrequently: true});
  } catch { return false; }
  finally { if (canvas) canvas.width = canvas.height = 0; }
}

export function open2d(canvas, message = 'canvas 2D: OffscreenCanvas or RGBA pixels') {
  try { return canvas.getContext('2d', {willReadFrequently: true}); }
  catch (cause) { throw Object.assign(fail('JXL_INPUT', message), {cause}); }
}

export const isHalf2d = context => {
  const a = context?.getContextAttributes?.();
  return a?.colorType === 'float16' || a?.pixelFormat === 'float16';
};

export function isHalfForeign(canvas) {
  for (const id of ['webgl2', 'webgl', 'experimental-webgl', 'webgpu']) {
    let c; try { c = canvas.getContext(id); } catch {}
    if (!c || c.isContextLost?.()) continue;
    if (id === 'webgpu') {
      const cfg = c.getConfiguration?.();
      return !!(cfg && (cfg.format === 'rgba16float' || cfg.format === 'rgba32float' || cfg.toneMapping?.mode === 'extended'));
    }
    const fmt = c.drawingBufferFormat;
    return fmt !== undefined && fmt !== 0x8058 && fmt !== 0x8c43 || c.drawingBufferToneMapping?.mode === 'extended';
  }
  return false;
}

export function glGpuSpace(canvas, lostMessage = LOST, missingMessage = 'canvas context: 2D, WebGL or WebGPU') {
  for (const id of ['webgl2', 'webgl', 'webgpu']) {
    let c; try { c = canvas.getContext(id); } catch {}
    if (c?.isContextLost?.()) throw fail('JXL_INPUT', lostMessage);
    if (c) return c.drawingBufferColorSpace ?? c.getConfiguration?.()?.colorSpace ?? 'srgb';
  }
  throw fail('JXL_INPUT', missingMessage);
}

export function copy2d(from, width, height, colorSpace, onCanvas, half = false) {
  const canvas = typeof OffscreenCanvas === 'function' ? new OffscreenCanvas(width, height) : null;
  if (!canvas || typeof canvas.getContext !== 'function')
    throw fail(half ? 'JXL_UNSUPPORTED' : 'JXL_PLATFORM', half ? 'float16 canvas: pass float16 pixels' : 'no 2D canvas: pass RGBA pixels');
  onCanvas?.(canvas);
  canvas.width = width; canvas.height = height;
  const drawn = canvas.getContext('2d', {willReadFrequently: true, colorSpace, ...(half && {colorType: 'float16'})});
  if (!drawn) throw fail(half ? 'JXL_UNSUPPORTED' : 'JXL_PLATFORM', half ? 'float16 canvas: pass float16 pixels' : 'no 2D canvas: pass RGBA pixels');
  if (half && !isHalf2d(drawn)) throw fail('JXL_UNSUPPORTED', 'float16 canvas: pass float16 pixels');
  drawn.drawImage(from, 0, 0);
  return {canvas, drawn};
}

export function read2d(context, width, height, requested, half, message = 'canvas read: redraw or RGBA pixels') {
  const colorSpace = requested ?? context.getContextAttributes?.().colorSpace ?? 'srgb';
  proveRead(context);
  let pixels;
  try { pixels = context.getImageData(0, 0, width, height, half ? {colorSpace, pixelFormat: 'rgba-float16'} : {colorSpace}); }
  catch (cause) {
    if (half && cause instanceof TypeError) throw Object.assign(fail('JXL_UNSUPPORTED', 'float16 canvas: rgba-float16 readback required'), {cause});
    throw Object.assign(fail('JXL_INPUT', message), {cause});
  }
  if (lostBlank(context, pixels.data)) throw fail('JXL_INPUT', LOST);
  if (half && pixels.data.BYTES_PER_ELEMENT !== 2) throw fail('JXL_UNSUPPORTED', 'float16 canvas: rgba-float16 readback required');
  const data = half ? new Uint16Array(pixels.data.buffer, pixels.data.byteOffset, pixels.data.length) : pixels.data;
  withCost(data, data.byteLength);
  return {data, width, height, colorSpace: pixels.colorSpace ?? 'srgb', ...(half && {transferFunction: 'srgb', sampleFormat: 'float16'})};
}
