// SPDX-License-Identifier: MIT
import {JxlBits} from './decode-bits.mjs';
import {decodeImage, decodeImageSteps, outputFormat} from './decode-image.mjs';
import {decodeFrameSections, jpegShifts, restoreFrame} from './decode-frame.mjs';
import {power2} from './decode-header.mjs';
import {frameFeatures} from './decode-parts.mjs';
import {transformColor, nativeEncoding, sameEncoding, targetEncoding, xybSrgbConstants} from './decode-color.mjs';
import {rgbaPixels} from './decode-compose.mjs';
import {decodeKernels, trimDecodeKernels, xybDitherRows} from './decode-kernels.mjs';
import {ditherTable, ditherSample8} from './dither-table.mjs';
import {plainFrame} from './decode-region.mjs';
import {restorationStages, restorePlanes} from './vardct-restore.mjs';

export const DECODE_BANDS = /* @__PURE__ */ Symbol.for('rapier-jxl.decode.bands');
const PARALLEL_MODULAR_PIXELS = 786432;
const PARALLEL_VARDCT_PIXELS = 2500000;
const PIXELS_PER_SLICE = 450000;

const groupRows = f => Math.ceil(f.height / 256);
const rgbaArray = (format, length) => new (format === 'float32' ? Float32Array : format === 'uint16' ? Uint16Array : Uint8Array)(length);
const FORMAT_CODE = {uint8: 0, uint16: 1, float32: 2};
const canReference = (f, options) => !f.isLast && !(options?.firstFrame && (f.type === 0 || f.type === 3) && f.duration !== 0) && (f.duration === 0 || f.saveAsReference !== 0);
const straightExtras = (h, f, options) => h.extraChannels.every((e, i) => !e.dimShift && f.extraUpsampling[i] === 1 && (e.type !== 2 || !options.renderSpotColors));
const depthSpec = d => [d.float ? 1 : 0, d.float ? 0 : power2(d.bits) - 1, d.bits, d.exponentBits ?? 0];

function directColor(h, options, allowGray = false) {
  if (options.applyOrientation && h.orientation !== 1) return false;
  const original = nativeEncoding(h);
  if (original.wantICC) return !h.xyb && options.colorSpace === 'original' && (original.iccSpace === 'RGB ' || allowGray && original.iccSpace === 'GRAY');
  const transfer = original.transferFunction ?? (original.gamma === undefined ? 'srgb' : 'gamma');
  if (!(original.space === 'rgb' || allowGray && !h.xyb && original.space === 'gray') || h.xyb && transfer !== 'srgb') return false;
  return options.colorSpace === 'original' || typeof options.colorSpace === 'string' && options.colorSpace !== 'xyb' && sameEncoding(original, targetEncoding(options.colorSpace));
}

function modularBandable(h, f, options) {
  return !!f && f.modular && f.type === 0 && !options.components && !options.planes && !h.preview &&
    (f.isLast || f.duration !== 0) && !canReference(f, options) && f.blending.every(b => b.mode === 0) &&
    !f.x0 && !f.y0 && f.width === h.width && f.height === h.height && f.encodedWidth === f.width && f.encodedHeight === f.height &&
    !h.xyb && !f.ycbcr && f.upsampling === 1 && !f.lfLevel && !f.useLFFrame && !(f.flags & 19n) &&
    !f.filter.gaborish && !f.filter.epf.iters && f.passes.count === 1 && f.jpegUpsampling.every(u => u === 0) &&
    straightExtras(h, f, options) && directColor(h, options, true);
}

function bandable(h, f, options, forArea = false) {
  if (!f || options.components || h.preview || !(f.isLast || f.duration !== 0) || canReference(f, options) ||
      !f.blending.every(b => b.mode === 0) || f.x0 || f.y0 || f.width !== h.width || f.height !== h.height) return false;
  if (!forArea && modularBandable(h, f, options)) return true;
  if (!directColor(h, options)) return false;
  if (forArea || !h.extraChannels.length) return windowable(h, f, options, options.borrowed && options.withoutNoise);
  return plainFrame(options.borrowed && options.withoutNoise ? {...f, flags: f.flags & ~1n} : f) &&
    straightExtras(h, f, options) && !(options.unpremultiplyAlpha && h.extraChannels.some(e => e.type === 0 && e.associated));
}

function scatterTile(src, gw, gh, dst, width, gx, gy, mul = 1) {
  if (gx === 0 && gw === width) dst.set(src.subarray(0, gw * gh * mul), gy * width * mul);
  else for (let r = 0; r < gh; r++) dst.set(src.subarray(r * gw * mul, (r + 1) * gw * mul), ((gy + r) * width + gx) * mul);
}

const LE32 = /* @__PURE__ */ (() => new Uint8Array(Uint32Array.of(1).buffer)[0] === 1)();

function modularTileEmitter(h, width, colorCount, data, fmtCode, un, extraChannels, yOffset = 0) {
  const alphaIdx = colorCount ? h.extraChannels.findIndex(e => e.type === 0) : -1;
  const specs = [...Array(colorCount).fill(depthSpec(h.bitDepth)), ...h.extraChannels.map(e => depthSpec(e.bitDepth))];
  const intDirect8 = LE32 && colorCount > 0 && !un && fmtCode === 0 && !h.bitDepth.float && h.bitDepth.bits === 8 &&
    extraChannels.length === (alphaIdx >= 0 ? 1 : 0) &&
    (alphaIdx < 0 || (!h.extraChannels[alphaIdx].bitDepth.float && h.extraChannels[alphaIdx].bitDepth.bits === 8));
  const intDirect16 = colorCount > 0 && !un && fmtCode === 1 && !h.bitDepth.float && h.bitDepth.bits === 16 &&
    extraChannels.length === (alphaIdx >= 0 ? 1 : 0) &&
    (alphaIdx < 0 || (!h.extraChannels[alphaIdx].bitDepth.float && h.extraChannels[alphaIdx].bitDepth.bits === 16));
  const u32Data = intDirect8 && (data.byteOffset & 3) === 0 ? new Uint32Array(data.buffer, data.byteOffset, data.length >>> 2) : null;
  return (gx, gy0, gw, gh, chs) => {
    const n = gw * gh, gy = gy0 - yOffset, dy = gy;
    if (!n) return;
    if (u32Data) {
      const c0 = chs[0], c1 = colorCount === 1 ? c0 : chs[1], c2 = colorCount === 1 ? c0 : chs[2];
      const ca = alphaIdx >= 0 ? chs[colorCount + alphaIdx] : null;
      const k0 = c0.constant, k1 = c1.constant, k2 = c2.constant, ka = ca ? ca.constant : 255;
      const d0 = c0.data, d1 = c1.data, d2 = c2.data, da = ca ? ca.data : null;
      const clamp8 = v => v < 0 ? 0 : v > 255 ? 255 : v;
      if (ca && extraChannels.length) {
        const aDst = extraChannels[alphaIdx].data, inv = 1 / 255;
        if (ka !== undefined) {
          const af = Math.fround(clamp8(ka) * inv);
          if (af !== 0) {
            if (gx === 0 && gw === width) aDst.fill(af, gy * width, (gy + gh) * width);
            else for (let r = 0; r < gh; r++) aDst.fill(af, (gy + r) * width + gx, (gy + r) * width + gx + gw);
          }
        } else {
          for (let r = 0; r < gh; r++) {
            let s = r * gw, dst = (gy + r) * width + gx;
            for (let end = s + gw; s < end; s++, dst++) aDst[dst] = clamp8(da[s]) * inv;
          }
        }
      }
      if (k0 !== undefined && k1 !== undefined && k2 !== undefined && ka !== undefined) {
        const word = (clamp8(k0) | (clamp8(k1) << 8) | (clamp8(k2) << 16) | (clamp8(ka) << 24)) >>> 0;
        if (gx === 0 && gw === width) u32Data.fill(word, gy * width, (gy + gh) * width);
        else for (let r = 0; r < gh; r++) u32Data.fill(word, (gy + r) * width + gx, (gy + r) * width + gx + gw);
        return;
      }
      if (k0 === undefined && k1 === undefined && k2 === undefined && (!da ? ka === 255 : ka === undefined)) {
        const kernels = decodeKernels(), wBuf = kernels.buffer;
        const off0 = d0.buffer === wBuf ? d0.byteOffset : -1;
        const off1 = colorCount === 1 ? off0 : d1.buffer === wBuf ? d1.byteOffset : -1;
        const off2 = colorCount === 1 ? off0 : d2.buffer === wBuf ? d2.byteOffset : -1;
        const offA = !da ? 0 : da.buffer === wBuf ? da.byteOffset : -1;
        if (off0 >= 0 && off1 >= 0 && off2 >= 0 && offA >= 0) {
          const rowsPer = Math.max(1, Math.min(gh, Math.floor(65536 / gw))), chunk = rowsPer * gw;
          const [outAt] = kernels.reserve([chunk * 4], kernels.end);
          const i32 = kernels.i32, u8 = kernels.u8, ga = kernels.args >> 2;
          i32[ga + 1] = 3; i32[ga + 6] = outAt; i32[ga + 7] = 0; i32[ga + 8] = 0; i32[ga + 9] = 0;
          for (let r0 = 0; r0 < gh; r0 += rowsPer) {
            const rows = Math.min(rowsPer, gh - r0), m = rows * gw, byteShift = r0 * gw * 4;
            const p0 = off0 + byteShift;
            i32[ga] = m;
            i32[ga + 2] = p0;
            i32[ga + 3] = colorCount === 1 ? p0 : off1 + byteShift;
            i32[ga + 4] = colorCount === 1 ? p0 : off2 + byteShift;
            i32[ga + 5] = !da ? 0 : offA + byteShift;
            kernels.rgba(kernels.args);
            scatterTile(u8.subarray(outAt, outAt + m * 4), gw, rows, data, width, gx, gy + r0, 4);
          }
          return;
        }
        if (colorCount === 3 && !da && ka === 255) {
          for (let r = 0; r < gh; r++) {
            let s = r * gw, dst = (gy + r) * width + gx;
            for (let end = s + gw; s < end; s++, dst++) {
              let v0 = d0[s], v1 = d1[s], v2 = d2[s];
              if ((v0 | v1 | v2) >>> 8) { v0 = clamp8(v0); v1 = clamp8(v1); v2 = clamp8(v2); }
              u32Data[dst] = v0 | (v1 << 8) | (v2 << 16) | 0xff000000;
            }
          }
          return;
        }
      }
      const v0c = k0 !== undefined ? clamp8(k0) : 0, v1c = k1 !== undefined ? clamp8(k1) : 0;
      const v2c = k2 !== undefined ? clamp8(k2) : 0, vac = ka !== undefined ? clamp8(ka) : 255;
      for (let r = 0; r < gh; r++) {
        let s = r * gw, dst = (gy + r) * width + gx;
        for (let end = s + gw; s < end; s++, dst++) {
          const v0 = k0 !== undefined ? v0c : clamp8(d0[s]);
          const v1 = k1 !== undefined ? v1c : clamp8(d1[s]);
          const v2 = k2 !== undefined ? v2c : clamp8(d2[s]);
          const va = ka !== undefined ? vac : clamp8(da[s]);
          u32Data[dst] = v0 | (v1 << 8) | (v2 << 16) | (va << 24);
        }
      }
      return;
    }
    if (intDirect16) {
      const c0 = chs[0], c1 = colorCount === 1 ? c0 : chs[1], c2 = colorCount === 1 ? c0 : chs[2];
      const ca = alphaIdx >= 0 ? chs[colorCount + alphaIdx] : null;
      const k0 = c0.constant, k1 = c1.constant, k2 = c2.constant, ka = ca ? ca.constant : 65535;
      const d0 = c0.data, d1 = c1.data, d2 = c2.data, da = ca ? ca.data : null;
      const clamp16 = v => v < 0 ? 0 : v > 65535 ? 65535 : v;
      if (ca && extraChannels.length) {
        const aDst = extraChannels[alphaIdx].data, inv = 1 / 65535;
        for (let r = 0; r < gh; r++) {
          let s = r * gw, dst = (gy + r) * width + gx;
          for (let end = s + gw; s < end; s++, dst++) aDst[dst] = (ka !== undefined ? clamp16(ka) : clamp16(da[s])) * inv;
        }
      }
      const v0c = k0 !== undefined ? clamp16(k0) : 0, v1c = k1 !== undefined ? clamp16(k1) : 0;
      const v2c = k2 !== undefined ? clamp16(k2) : 0, vac = ka !== undefined ? clamp16(ka) : 65535;
      for (let r = 0; r < gh; r++) {
        let s = r * gw, dst = ((gy + r) * width + gx) * 4;
        for (let end = s + gw; s < end; s++, dst += 4) {
          data[dst] = k0 !== undefined ? v0c : clamp16(d0[s]);
          data[dst + 1] = k1 !== undefined ? v1c : clamp16(d1[s]);
          data[dst + 2] = k2 !== undefined ? v2c : clamp16(d2[s]);
          data[dst + 3] = ka !== undefined ? vac : clamp16(da[s]);
        }
      }
      return;
    }
    const kernels = decodeKernels(), rowsPer = Math.max(1, Math.min(gh, Math.floor(65536 / gw))), chunk = rowsPer * gw;
    const wasmOff = chs.map(c => c.constant === undefined && c.data.buffer === kernels.buffer ? c.data.byteOffset : -1);
    const needStage = chs.map((c, i) => wasmOff[i] < 0 && (i < colorCount || i === colorCount + alphaIdx || c.constant === undefined));
    const at = kernels.reserve([...needStage.map(s => s ? chunk * 4 : 0), colorCount ? chunk * 4 * data.BYTES_PER_ELEMENT : 4], kernels.end);
    const outAt = at[chs.length];
    for (let i = 0; i < chs.length; i++) {
      const sp = specs[i], c = chs[i];
      if (wasmOff[i] >= 0) {
        if (i === 0 && colorCount === 3 && wasmOff[1] === wasmOff[0] + n * 4 && wasmOff[2] === wasmOff[1] + n * 4) {
          kernels.samples(n * 3, wasmOff[0], ...sp); i = 2; continue;
        }
        kernels.samples(n, wasmOff[i], ...sp);
        if (i >= colorCount) scatterTile(new Float32Array(kernels.buffer, wasmOff[i], n), gw, gh, extraChannels[i - colorCount].data, width, gx, dy);
      } else if (c.constant !== undefined) {
        const scratch = needStage[i] ? at[i] : outAt;
        kernels.i32[scratch / 4] = c.constant; kernels.samples(1, scratch, ...sp);
        const raw = kernels.i32[scratch / 4];
        if (i >= colorCount && raw !== 0) {
          const dst = extraChannels[i - colorCount].data, dst32 = new Int32Array(dst.buffer, dst.byteOffset, dst.length);
          if (gx === 0 && gw === width) dst32.fill(raw, dy * width, (dy + gh) * width);
          else for (let r = 0; r < gh; r++) dst32.fill(raw, (dy + r) * width + gx, (dy + r) * width + gx + gw);
        }
        if (needStage[i]) new Int32Array(kernels.buffer, at[i], chunk).fill(raw);
      }
    }
    if (!colorCount && !needStage.some(Boolean)) return;
    const outView = colorCount ? new data.constructor(kernels.buffer, outAt, chunk * 4) : null, ga = kernels.args / 4;
    for (let r0 = 0; r0 < gh; r0 += rowsPer) {
      const rows = Math.min(rowsPer, gh - r0), m = rows * gw;
      for (let i = 0; i < chs.length; i++) if (wasmOff[i] < 0 && chs[i].constant === undefined && needStage[i]) {
        new Int32Array(kernels.buffer, at[i], m).set(chs[i].data.subarray(r0 * gw, r0 * gw + m));
        kernels.samples(m, at[i], ...specs[i]);
        if (i >= colorCount) scatterTile(new Float32Array(kernels.buffer, at[i], m), gw, rows, extraChannels[i - colorCount].data, width, gx, dy + r0);
      }
      if (colorCount) {
        const ptr = idx => wasmOff[idx] >= 0 ? wasmOff[idx] + r0 * gw * 4 : at[idx];
        const p0 = ptr(0), p1 = colorCount === 1 ? p0 : ptr(1), p2 = colorCount === 1 ? p0 : ptr(2);
        if (fmtCode === 0) {
          kernels.i32.set([rows, gw, p0, p1, p2, alphaIdx >= 0 ? ptr(colorCount + alphaIdx) : 0, outAt, un, 0, 0, gx, gy0 + r0, colorCount === 1 ? 1 : 0], ga);
          kernels.rgbaDither(kernels.args);
        } else {
          kernels.i32.set([m, fmtCode, p0, p1, p2, alphaIdx >= 0 ? ptr(colorCount + alphaIdx) : 0, outAt, un, 0, 0], ga);
          kernels.rgba(kernels.args);
        }
        scatterTile(outView, gw, rows, data, width, gx, dy + r0, 4);
      }
    }
  };
}

function renderModularBand(readers, h, f, options, first = 0, end = Math.ceil(f.height / f.groupDim)) {
  const width = f.width, top = first * f.groupDim, bottom = Math.min(f.height, end * f.groupDim), sliceHeight = bottom - top;
  const sliced = first > 0 || end < Math.ceil(f.height / f.groupDim);
  const format = outputFormat(h, options), colorCount = f.encodedColorChannels;
  const un = options.unpremultiplyAlpha && h.extraChannels.some(e => e.type === 0 && e.associated) ? 1 : 0;
  const bits = readers.map(x => x ? x.bit : 0);
  const section = decodeFrameSections(readers, h, f, {
    readFeatures: frameFeatures, maxSamples: options.maxSamples, maxModularWork: options.maxModularWork,
    modularDirect(modular) {
      if (sliced && modular.channels.some((c, i) => i < modular.metaChannels || c.width <= f.groupDim && c.height <= f.groupDim)) return null;
      const data = rgbaArray(format, width * sliceHeight * 4);
      const extraChannels = h.extraChannels.map(e => ({...e, width, height: sliceHeight, data: new Float32Array(width * sliceHeight)}));
      return {data, extraChannels, ...(sliced && {first, end, sliceHeight}),
        onGroup: modularTileEmitter(h, width, colorCount, data, FORMAT_CODE[format], un, extraChannels, top)};
    },
  });
  if (!section) { for (let i = 0; i < readers.length; i++) if (readers[i]) readers[i].bit = bits[i]; return null; }
  if (sliced) return {modular: true, top, bottom, format, data: section.data, extraChannels: section.extraChannels};
  return bandFrame(h, f, Array.from({length: colorCount}, () => new Float32Array(0)), section.data, format, section.extraChannels);
}

function writeAlphaChannel(data, alpha, format, width = 0, ox = 0, oy = 0) {
  const a = alpha.data, n = a.length;
  if (format === 'float32') {
    const dst = new Int32Array(data.buffer, data.byteOffset, data.length), src = new Int32Array(a.buffer, a.byteOffset, n);
    for (let i = 0; i < n; i++) dst[i * 4 + 3] = src[i];
  } else if (format === 'uint8' && width > 0) {
    const d = ditherTable(), rows = n / width;
    for (let y = 0, i = 0; y < rows; y++) for (let x = 0; x < width; x++, i++) data[i * 4 + 3] = ditherSample8(a[i], ox + x, oy + y, 3, d);
  } else {
    const max = format === 'uint16' ? 65535 : 255, hi = max + 0.5;
    for (let i = 0; i < n; i++) { const t = a[i] * max + 0.5; data[i * 4 + 3] = t >= hi ? max : t >= 1 ? t | 0 : 0; }
  }
}

function fastXybConstants(h, f, options, format) {
  if (options.planes || format !== 'uint8' || !h.xyb || f.ycbcr) return null;
  const orig = nativeEncoding(h);
  if (orig.wantICC || orig.space !== 'rgb' || (orig.transferFunction ?? (orig.gamma === undefined ? 'srgb' : 'gamma')) !== 'srgb') return null;
  return xybSrgbConstants(h, orig);
}

function renderBand(readers, h, f, options, first, end, emit = null, left = 0, right = Math.ceil(f.width / 256), extraRegion = null) {
  const width = Math.min(f.width, right * 256) - left * 256, top = first * 256, bottom = Math.min(f.height, end * 256), format = outputFormat(h, options);
  const planes = emit || !options.planes ? null : [0, 1, 2].map(() => new Float32Array((bottom - top) * width)), data = emit ? null : rgbaArray(format, (bottom - top) * width * 4);
  const target = (a, b) => planes ? planes.map(p => p.subarray((a - top) * width, (b - top) * width)) : [0, 1, 2].map(() => new Float32Array((b - a) * width));
  const fastConsts = fastXybConstants(h, f, options, format), bandX = f.x0 + left * 256;
  const restored = (a, b, rows) => {
    const count = b - a, bandY = f.y0 + a, inKernels = band.kernel && rows[0].buffer !== planes?.[0].buffer, rgbaRows = data?.subarray((a - top) * width * 4, (b - top) * width * 4);
    const outTarget = inKernels && format === 'uint8' ? new Uint8Array(rows[0].buffer, band.kernel.rgba, count * width * 4) : inKernels ? null : rgbaRows;
    if (inKernels && fastConsts && outTarget) {
      xybDitherRows(decodeKernels(),count, width, rows[0], rows[1], rows[2], fastConsts, outTarget, bandX, bandY);
      if (!emit) rgbaRows.set(outTarget);
      else emit(a, null, outTarget.slice());
      return;
    }
    const rgba8 = !options.planes && format === 'uint8' ? outTarget ?? new Uint8Array(count * width * 4) : null;
    const frame = transformColor({width, height: count, planes: rows, widths: [width, width, width], heights: [count, count, count], extraChannels: []},
      h, f, {colorSpace: 'original', inPlace: true, rgba8}, bandX, bandY);
    const rgba = frame.rgba8 ?? rgbaPixels(frame, format, options.unpremultiplyAlpha, options.renderSpotColors, outTarget, {at: band.kernel.rgba, bytes: band.kernel.rgbaBytes}, bandX, bandY);
    if (!inKernels) {
      if (planes && frame.planes[0] !== rows[0]) for (let c = 0; c < 3; c++) planes[c].set(frame.planes[c], (a - top) * width);
      return emit?.(a, options.planes ? frame.planes : null, rgba);
    }
    if (!emit) { if (planes) for (let c = 0; c < 3; c++) planes[c].set(frame.planes[c], (a - top) * width); if (rgba !== rgbaRows) rgbaRows.set(rgba); }
    else emit(a, options.planes ? frame.planes.map(p => p.slice()) : null, rgba.buffer === rows[0].buffer ? rgba.slice() : rgba);
  };
  const wantExtra = (!emit || !!extraRegion) && h.extraChannels.length > 0;
  const band = {
    first, end, left, right, sliceHeight: bottom - top, target, restored, wantExtra, extraRegion, extraOut: null,
    extraInit: wantExtra && !extraRegion ? () => {
      band.extraOut = h.extraChannels.map(e => ({...e, width, height: bottom - top, data: new Float32Array(width * (bottom - top))}));
      return modularTileEmitter(h, width, 0, null, 0, 0, band.extraOut, top);
    } : null,
  };
  const res = decodeFrameSections(readers, h, f, {readFeatures: frameFeatures,
    maxSamples: options.maxSamples, maxModularWork: options.maxModularWork, band});
  if (!res) return null;
  if (res.fallback) return {fallback: true};
  const {dct, extraChannels} = res;
  if (wantExtra && !emit) {
    const alpha = extraChannels.find(e => e.type === 0);
    if (alpha) writeAlphaChannel(data, alpha, format, width, bandX, top);
  }
  return {dct, planes, data, format, extraChannels: extraChannels ?? []};
}

function packSliceSections(readers, f, first, end) {
  const needed = [0];
  const pad = f.skipAdaptiveLFSmoothing ? 0 : 16;
  for (let g = 0; g < f.numLFGroups; g++) {
    if (!f.modular) {
      const y = Math.floor(g / f.lfGroupsX) * 2048;
      if (y + 2048 <= first * 256 - pad || y >= end * 256 + pad) continue;
    }
    needed.push(1 + g);
  }
  needed.push(1 + f.numLFGroups);
  for (let pass = 0; pass < f.passes.count; pass++) {
    for (let gy = first; gy < end; gy++) {
      for (let gx = 0; gx < f.groupsX; gx++) needed.push(2 + f.numLFGroups + pass * f.numGroups + gy * f.groupsX + gx);
    }
  }
  let totalBytes = 0;
  for (let i = 0; i < needed.length; i++) totalBytes += readers[needed[i]]?.bytes.length ?? 0;
  const payload = new Uint8Array(totalBytes), meta = new Int32Array(needed.length * 3);
  let offset = 0;
  for (let i = 0; i < needed.length; i++) {
    const idx = needed[i], r = readers[idx], len = r ? r.bytes.length : -1;
    meta[i * 3] = idx; meta[i * 3 + 1] = offset; meta[i * 3 + 2] = len;
    if (len > 0) { payload.set(r.bytes, offset); offset += len; }
  }
  return {payload, meta, count: readers.length};
}

function unpackSliceReaders(payload, meta, count) {
  const readers = new Array(count).fill(null);
  for (let i = 0; i < meta.length; i += 3) {
    const len = meta[i + 2];
    if (len >= 0) readers[meta[i]] = new JxlBits(payload.subarray(meta[i + 1], meta[i + 1] + len), true);
  }
  return readers;
}

function executeSlice(readers, h, f, sliceOptions, first, end) {
  if (f.modular) {
    const out = renderModularBand(readers, h, f, sliceOptions, first, end);
    if (!out) return {value: {fallback: true}, transfer: []};
    const extraData = out.extraChannels.map(e => e.data);
    return {value: {modular: true, first, end, top: out.top, bottom: out.bottom, format: out.format, data: out.data, extraData},
      transfer: [out.data.buffer, ...extraData.map(d => d.buffer)]};
  }
  const totalRows = groupRows(f), top = first * 256, bottom = Math.min(f.height, end * 256);
  const res = renderBand(readers, h, f, sliceOptions, first, end);
  if (res.fallback) return {value: {fallback: true}, transfer: []};
  const {dct, data, format, extraChannels} = res;
  const kept = dct.band.kept ?? [], extraData = extraChannels.map(e => e.data);
  const fullSigma = f.filter?.epf?.iters ? dct.sigma() : null, cellsW = Math.ceil(f.width / 8), cellsH = Math.ceil(f.height / 8);
  let sigmaTop = null, sigmaTopRow = 0, sigmaBot = null, sigmaBotRow = 0;
  if (fullSigma) {
    if (first > 0) {
      sigmaTopRow = first * 32;
      const rows = Math.min(2, cellsH - sigmaTopRow);
      if (rows > 0) sigmaTop = fullSigma.slice(sigmaTopRow * cellsW, (sigmaTopRow + rows) * cellsW);
    }
    if (end < totalRows) {
      const endRow = end * 32;
      sigmaBotRow = Math.max(0, endRow - 2);
      sigmaBot = fullSigma.slice(sigmaBotRow * cellsW, endRow * cellsW);
    }
  }
  const buffers = new Set([data.buffer, ...extraData.map(d => d.buffer)]);
  for (const k of kept) for (const p of k.planes) buffers.add(p.buffer);
  if (sigmaTop) buffers.add(sigmaTop.buffer);
  if (sigmaBot) buffers.add(sigmaBot.buffer);
  return {
    value: {modular: false, first, end, top, bottom, format, data, extraData, kept, sigmaTop, sigmaTopRow, sigmaBot, sigmaBotRow},
    transfer: [...buffers],
  };
}

export function decodeBandSlice({payload, meta, readerCount, h, f, options, first, end}) {
  try {
    const readers = unpackSliceReaders(payload, meta, readerCount);
    return executeSlice(readers, h, f, options, first, end);
  } finally {
    trimDecodeKernels();
  }
}


async function renderParallelFrame(readers, h, f, options, helper) {
  const rowDim = f.modular ? f.groupDim : 256, totalRows = Math.ceil(f.height / rowDim);
  const maxSlices = Math.min(totalRows, 1 + (options.__testSlices ? options.__testSlices - 1 : helper.max), Math.max(2, Math.floor((f.width * f.height) / PIXELS_PER_SLICE)));
  if (maxSlices < 2) return syncBandFrame(readers, h, f, options);

  const sliceOptions = {
    format: options.format, colorSpace: options.colorSpace, applyOrientation: options.applyOrientation,
    unpremultiplyAlpha: options.unpremultiplyAlpha, renderSpotColors: options.renderSpotColors,
    planes: false, withoutNoise: !!options.withoutNoise, maxSamples: options.maxSamples, maxModularWork: options.maxModularWork,
  };
  const {sections: _sections, ...fClean} = f;
  const bits = readers.map(x => x ? x.bit : 0);
  const restoreBits = () => { for (let i = 0; i < readers.length; i++) if (readers[i]) readers[i].bit = bits[i]; };

  let slice0End = totalRows, mainSlice = null, mainErr = null;
  const helperPromise = helper.execute(maxSlices - 1, liveHelpers => {
    const S = 1 + liveHelpers;
    slice0End = Math.floor(totalRows / S);
    const packed = [];
    for (let s = 1; s < S; s++) {
      const sFirst = Math.floor(s * totalRows / S), sEnd = Math.floor((s + 1) * totalRows / S);
      const {payload, meta, count} = packSliceSections(readers, f, sFirst, sEnd);
      packed.push([{payload, meta, readerCount: count, h, f: fClean, options: sliceOptions, first: sFirst, end: sEnd}, [payload.buffer, meta.buffer]]);
    }
    queueMicrotask(() => {
      try { if (slice0End < totalRows && !options.signal?.aborted) mainSlice = executeSlice(readers, h, f, sliceOptions, 0, slice0End).value; }
      catch (err) { mainErr = err; }
      finally { trimDecodeKernels(); }
    });
    return packed;
  }, options.signal);

  const remoteSlices = await helperPromise;
  if (options.signal?.aborted) throw options.signal.reason;
  if (mainErr) throw mainErr;
  if (!remoteSlices || !mainSlice || mainSlice.fallback || remoteSlices.some(s => !s || s.fallback)) {
    restoreBits();
    return syncBandFrame(readers, h, f, options);
  }

  const slices = [mainSlice, ...remoteSlices];
  mainSlice = null;
  const width = f.width, height = f.height, format = slices[0].format;
  const finalData = rgbaArray(format, width * height * 4);
  const finalExtras = h.extraChannels.map(e => ({...e, width, height, data: new Float32Array(width * height)}));

  if (f.modular) {
    for (const s of slices) {
      finalData.set(s.data, s.top * width * 4);
      s.data = null;
      for (let c = 0; c < finalExtras.length; c++) finalExtras[c].data.set(s.extraData[c], s.top * width);
      s.extraData = null;
    }
    return bandFrame(h, f, Array.from({length: f.encodedColorChannels}, () => new Float32Array(0)), finalData, format, finalExtras);
  }

  const radius = restorationStages(f.filter).reduce((n, st) => n + st.radius, 0);
  for (let i = 0; i < slices.length; i++) {
    const s = slices[i];
    const dTop = i > 0 ? Math.min(s.bottom, s.top + radius) : 0;
    const dBot = i < slices.length - 1 ? Math.max(dTop, s.bottom - radius) : height;
    if (dBot > dTop) finalData.set(s.data.subarray((dTop - s.top) * width * 4, (dBot - s.top) * width * 4), dTop * width * 4);
    s.data = null;
    for (let c = 0; c < finalExtras.length; c++) finalExtras[c].data.set(s.extraData[c], s.top * width);
    s.extraData = null;
  }

  if (radius > 0) {
    const kernels = decodeKernels(), allKept = slices.flatMap(s => s.kept);
    const cellsW = Math.ceil(width / 8), cellsH = Math.ceil(height / 8);
    let seamSigma = null;
    if (f.filter?.epf?.iters) {
      seamSigma = new Float32Array(cellsW * cellsH);
      for (const s of slices) {
        if (s.sigmaTop) seamSigma.set(s.sigmaTop, s.sigmaTopRow * cellsW);
        if (s.sigmaBot) seamSigma.set(s.sigmaBot, s.sigmaBotRow * cellsW);
      }
    }
    const fastConsts = fastXybConstants(h, f, options, format);
    const alphaIdx = h.extraChannels.findIndex(e => e.type === 0);
    for (let i = 1; i < slices.length; i++) {
      const seam = slices[i].top, a = Math.max(0, seam - radius), b = Math.min(height, seam + radius);
      if (a >= b) continue;
      const lo = Math.max(0, a - radius), hi = Math.min(height, b + radius), spanRows = hi - lo, outRows = b - a;
      const src = [0, 1, 2].map(c => {
        const plane = new Float32Array(spanRows * width);
        for (const k of allKept) {
          const kRows = k.planes[c].length / width;
          for (let y = Math.max(lo, k.top); y < Math.min(hi, k.top + kRows); y++)
            plane.set(k.planes[c].subarray((y - k.top) * width, (y - k.top + 1) * width), (y - lo) * width);
        }
        return plane;
      });
      const restored = restorePlanes(kernels, src, width, height, f.filter, seamSigma, 'final', undefined, a, b, lo, a);
      const rOff = restored.map(p => p.byteOffset);
      const seamTarget = finalData.subarray(a * width * 4, b * width * 4);
      if (fastConsts) {
        const [outAt] = kernels.reserve([outRows * width * 4], kernels.end);
        const outView = new Uint8Array(kernels.buffer, outAt, outRows * width * 4);
        xybDitherRows(kernels,outRows, width, new Float32Array(kernels.buffer, rOff[0], outRows * width),
          new Float32Array(kernels.buffer, rOff[1], outRows * width), new Float32Array(kernels.buffer, rOff[2], outRows * width), fastConsts, outView, 0, a);
        seamTarget.set(outView);
      } else {
        const planes = rOff.map(off => new Float32Array(kernels.buffer, off, outRows * width).slice());
        const frame = transformColor({width, height: outRows, planes, widths: [width, width, width], heights: [outRows, outRows, outRows], extraChannels: []},
          h, f, {colorSpace: 'original', inPlace: true}, 0, a);
        rgbaPixels(frame, format, options.unpremultiplyAlpha, options.renderSpotColors, seamTarget, null, 0, a);
      }
      if (alphaIdx >= 0) {
        writeAlphaChannel(seamTarget, {data: finalExtras[alphaIdx].data.subarray(a * width, b * width)}, format, width, 0, a);
      }
    }
  }
  for (const s of slices) { s.kept = null; s.sigmaTop = null; s.sigmaBot = null; }
  return bandFrame(h, f, [0, 1, 2].map(() => new Float32Array(0)), finalData, format, finalExtras);
}

function syncBandFrame(readers, h, f, options) {
  if (f.modular) return renderModularBand(readers, h, f, options);
  const {planes, data, format, extraChannels} = renderBand(readers, h, f, options, 0, groupRows(f));
  return bandFrame(h, f, planes ?? [0, 1, 2].map(() => new Float32Array(0)), data, format, extraChannels);
}

function window(f, x, y, width, height) {
  return {first: Math.max(0, Math.floor(y / 256) - 1), end: Math.min(groupRows(f), Math.ceil((y + height) / 256) + 1),
    left: Math.max(0, Math.floor(x / 256) - 1), right: Math.min(Math.ceil(f.width / 256), Math.ceil((x + width) / 256) + 1)};
}
function regionBand(readers, h, f, options, area) {
  const {first, end, left, right} = window(f, area.x, area.y, area.width, area.height), width = Math.min(f.width, right * 256) - left * 256, x = area.x - left * 256;
  const format = outputFormat(h, options), data = rgbaArray(format, area.width * area.height * 4);
  const planes = options.planes ? [0, 1, 2].map(() => new Float32Array(area.width * area.height)) : null;
  const top = area.y, bottom = area.y + area.height;
  const bits = h.extraChannels.length ? readers.map(r => r ? r.bit : 0) : null;
  const rendered = renderBand(readers, h, f, options, first, end, (a, rowPlanes, rgba) => {
    const count = rgba.length / (width * 4);
    for (let y = Math.max(a, top); y < Math.min(a + count, bottom); y++) {
      const from = (y - a) * width + x, to = (y - top) * area.width;
      data.set(rgba.subarray(from * 4, (from + area.width) * 4), to * 4);
      if (planes) for (let c = 0; c < 3; c++) planes[c].set(rowPlanes[c].subarray(from, from + area.width), to);
    }
  }, left, right, h.extraChannels.length ? area : null);
  if (!rendered || rendered.fallback) { if (bits) for (let i = 0; i < readers.length; i++) if (readers[i]) readers[i].bit = bits[i]; return null; }
  const alpha = rendered.extraChannels.find(e => e.type === 0);
  if (alpha) writeAlphaChannel(data, alpha, format, area.width, area.x, area.y);
  return Object.assign(bandFrame({...h, width: area.width, height: area.height}, {...f, width: area.width, height: area.height},
    planes ?? [0, 1, 2].map(() => new Float32Array(0)), data, format, rendered.extraChannels), {regional: {x0: 0, y0: 0}});
}

const windowable = (h, f, options = null, withoutNoise = false) =>
  (!h.extraChannels.length || !!options && straightExtras(h, f, options) && !(options.unpremultiplyAlpha && h.extraChannels.some(e => e.type === 0 && e.associated))) &&
  plainFrame(withoutNoise ? {...f, flags: f.flags & ~1n} : f);
function regionFrame(readers, h, f, options, area, chroma = false) {
  const x0 = Math.max(area.x, f.x0) - f.x0, y0 = Math.max(area.y, f.y0) - f.y0;
  const width = Math.min(area.x + area.width, f.x0 + f.width) - f.x0 - x0, height = Math.min(area.y + area.height, f.y0 + f.height) - f.y0 - y0;
  const {first, end, left, right} = window(f, x0, y0, width, height), span = Math.min(f.width, right * 256) - left * 256, x = x0 - left * 256;
  const planes = [0, 1, 2].map(() => new Float32Array(width * height));
  const wantExtra = !chroma && h.extraChannels.length > 0, bits = wantExtra ? readers.map(r => r ? r.bit : 0) : null;
  const band = {first, end, left, right, wantExtra, extraRegion: wantExtra ? {x: x0, y: y0, width, height} : null,
    target: (a, b) => [0, 1, 2].map(() => new Float32Array((b - a) * span)), restored(a, b, rows) {
    for (let y = Math.max(a, y0); y < Math.min(b, y0 + height); y++) for (let c = 0; c < 3; c++) planes[c].set(rows[c].subarray((y - a) * span + x, (y - a) * span + x + width), (y - y0) * width);
  }};
  let sampled;
  if (chroma) {
    const {hs, vs} = jpegShifts(f.jpegUpsampling), top = first * 256, height = Math.min(f.height, end * 256) - top;
    const widths = hs.map(s => Math.ceil(span / 2 ** s)), heights = vs.map(s => Math.ceil(height / 2 ** s));
    sampled = {width: span, height, widths, heights, planes: widths.map((w, c) => new Float32Array(w * heights[c])), filtersApplied: true};
    band.subsampled = (a, rows) => rows.forEach((p, c) => sampled.planes[c].set(p, ((a - top) >> vs[c]) * widths[c]));
  }
  const section = decodeFrameSections(readers, h, f, {readFeatures: frameFeatures,
    maxSamples: options.maxSamples, maxModularWork: options.maxModularWork, band});
  if (!section || section.fallback) { if (bits) for (let i = 0; i < readers.length; i++) if (readers[i]) readers[i].bit = bits[i]; return null; }
  const {features} = section;
  if (sampled) band.restored(first * 256, Math.min(f.height, end * 256), restoreFrame(sampled, f).planes);
  return {width, height, widths: [width, width, width], heights: [height, height, height], planes, extraChannels: section.extraChannels ?? [], features, filtersApplied: true,
    x0: f.x0 + x0, y0: f.y0 + y0, saveBeforeColorTransform: f.saveBeforeColorTransform, regional: {x0: f.x0 + x0 - area.x, y0: f.y0 + y0 - area.y, width, height}};
}

function regionModular(readers, h, f, options, area) {
  if (f.type !== 0 || !f.modular || f.ycbcr || h.xyb || f.upsampling !== 1 || f.lfLevel || f.useLFFrame || f.flags & 19n ||
      f.encodedWidth !== f.width || f.encodedHeight !== f.height || f.filter.gaborish || f.filter.epf.iters ||
      h.extraChannels.some((c, i) => c.dimShift || f.extraUpsampling[i] !== 1)) return null;
  const x = Math.max(area.x, f.x0) - f.x0, y = Math.max(area.y, f.y0) - f.y0;
  const width = Math.min(area.x + area.width, f.x0 + f.width) - f.x0 - x, height = Math.min(area.y + area.height, f.y0 + f.height) - f.y0 - y;
  const bit = readers[0].bit, frame = decodeFrameSections(readers, h, f, {readFeatures: frameFeatures,
    maxSamples: options.maxSamples, maxModularWork: options.maxModularWork, region: {x, y, width, height}});
  if (!frame) { readers[0].bit = bit; return null; }
  return {...frame, filtersApplied: true, x0: f.x0 + x, y0: f.y0 + y, saveBeforeColorTransform: f.saveBeforeColorTransform,
    regional: {x0: f.x0 + x - area.x, y0: f.y0 + y - area.y, width, height}};
}

function bandFrame(h, f, planes, data, format, extraChannels = []) {
  const width = f.width, height = f.height;
  return {width, height, widths: planes.map(() => width), heights: planes.map(() => height), planes, extraChannels, x0: 0, y0: 0,
    colorEncoding: nativeEncoding(h), icc: h.colorEncoding.wantICC ? h.icc : undefined, ctDone: true, saveBeforeColorTransform: f.saveBeforeColorTransform, rgba: {format, planes, data}};
}

function stackable(h, frames, options) {
  if (options.components || h.preview || h.animation || h.extraChannels.length || frames.length < 2 || !directColor(h, options)) return false;
  let y = 0, slot = -1;
  for (const f of frames) {
    if (!windowable(h, f) || f.blending[0].mode !== 0 || slot >= 0 && f.blending[0].source !== slot || f.x0 !== 0 || f.width !== h.width || f.y0 !== y) return false;
    if (!f.isLast) { if (f.duration !== 0 || f.saveBeforeColorTransform) return false; slot = f.saveAsReference; }
    y += f.height;
  }
  return y === h.height;
}
function stacker(h, options) {
  const format = outputFormat(h, options), width = h.width, data = rgbaArray(format, width * h.height * 4);
  const planes = options.planes ? [0, 1, 2].map(() => new Float32Array(width * h.height)) : null;
  return {
    add(readers, f) {
      renderBand(readers, h, f, options, 0, groupRows(f), (a, rowPlanes, rgba) => {
        const at = (f.y0 + a) * width, rows = rgba.length / (width * 4);
        data.set(rgba, at * 4);
        if (planes) for (let c = 0; c < 3; c++) planes[c].set(rowPlanes[c].subarray(0, rows * width), at);
      });
    },
    frame: () => bandFrame(h, h, planes ?? [0, 1, 2].map(() => new Float32Array(0)), data, format),
  };
}

const banding = (options, render) => Object.assign(render, {bandable: (h, f) => bandable(h, f, options),
  stack: (h, frames) => stackable(h, frames, options) ? stacker(h, options) : null});
export function decodeBands(bytes, options, opened = null) {
  try { return decodeBands1(bytes, options, opened); } finally { trimDecodeKernels(); }
}
export async function decodeBandsAsync(bytes, options, opened = null) {
  const steps = decodeBandsSteps(bytes, options, opened);
  try {
    let sent;
    for (;;) {
      const step = steps.next(sent);
      if (step.done) return step.value;
      sent = step.value instanceof Promise ? await step.value : (await options.onFrame(...step.value), undefined);
    }
  } finally { try { steps.return?.(); } finally { trimDecodeKernels(); } }
}
function decodeBands1(bytes, options, opened) {
  return decodeImage(bytes, options, bandRenderer(options, false), opened);
}
function decodeBandsSteps(bytes, options, opened) {
  return decodeImageSteps(bytes, options, bandRenderer(options, true), opened);
}
const bandRenderer = (options, allowParallel = false) => banding(options, (readers, h, f, codestream, area) => {
  if (area && f.modular) return regionModular(readers, h, f, options, area);
  if (area && f.ycbcr && f.jpegUpsampling.some(Boolean) && !h.extraChannels.length && !f.filter.gaborish && !f.filter.epf.iters &&
      plainFrame({...f, jpegUpsampling: [0, 0, 0]})) return regionFrame(readers, h, f, options, area, true);
  if (area && !bandable(h, f, options, true)) return windowable(h, f, options, options.borrowed && options.withoutNoise) ? regionFrame(readers, h, f, options, area) : null;
  if (!bandable(h, f, options, !!area)) return null;
  if (area) return regionBand(readers, h, f, options, area);
  const helper = allowParallel ? options[DECODE_BANDS] : null;
  const rowDim = f.modular ? f.groupDim : 256, totalRows = Math.ceil(f.height / rowDim);
  const minPixels = options.__testSlices ? 65536 : f.modular ? PARALLEL_MODULAR_PIXELS : PARALLEL_VARDCT_PIXELS;
  if (helper?.max >= 1 && !options.planes && readers.length > 1 && totalRows >= 2 && f.width * f.height >= minPixels) {
    return renderParallelFrame(readers, h, f, options, helper);
  }
  return syncBandFrame(readers, h, f, options);
});
