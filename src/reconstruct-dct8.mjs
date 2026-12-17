// SPDX-License-Identifier: MIT
import {float16Bits} from './bits.mjs';
import {fault} from './fault.mjs';

export const RECON_ONE = [1 - 0.05465007330715401, 1 - 0.07005449891748593, 1 - 0.049935103337343655];
const RC_COS = (n, d) => Math.cos(Math.PI * n / d);
export function halfBits(bits) {
  const sign = bits & 0x8000 ? -1 : 1, e = (bits >> 10) & 31, m = bits & 1023;
  return sign * (e ? (1 + m / 1024) * Math.pow(2, e - 15) : m / 1024 * Math.pow(2, -14));
}
export function half(value) {
  return halfBits(float16Bits(value));
}
const WHITE_DCT = 1724.4294, WHITE_Y = 0.84531;
export function xybDcBits(channel, quant0, quantScale, smoothDc = false) {
  const unit = 255 * 8 * quantScale / 128;
  let bits = float16Bits(quant0 / unit);
  if (!smoothDc) return bits;
  while (bits < 0x7bff) {
    const f16 = halfBits(bits), step = f16 * unit;
    if (step >= quant0 - 1e-9) {
      if (channel !== 1) return bits;
      const dc32 = Math.floor(Math.fround(Math.fround(WHITE_DCT) * Math.fround(quantScale / step)) + 0.5);
      const dc64 = Math.floor(WHITE_DCT * (quantScale / step) + 0.5);
      if (Math.fround(Math.min(dc32, dc64) * Math.fround(f16 / 128)) >= WHITE_Y) return bits;
    }
    bits++;
  }
  return bits;
}
export const xybDcStep = (channel, quant0, quantScale, smoothDc = false) =>
  halfBits(xybDcBits(channel, quant0, quantScale, smoothDc)) / 128 * (255 * 8 * quantScale);

const epfSkip = (image, single) => !!image.highQEpf || ((typeof __RAPIER_JXL_TEACH__ === 'undefined' || __RAPIER_JXL_TEACH__ === true) && globalThis.__RAPIER_JXL_EPF_SKIP === true) ||
  (single && Math.max(image.width, image.height) <= 256 && !((typeof __RAPIER_JXL_TEACH__ === 'undefined' || __RAPIER_JXL_TEACH__ === true) && globalThis.__RAPIER_JXL_SMALL_PICTURES === false));
export function activeEpf(image, single = true) {
  const epf = image.epf || 0;
  if (!epfSkip(image, single)) return epf;
  if (!epf || (image.epfIterations ?? 1) !== 1) return epf;
  const quantScale = image.quantScale || 1, qm = half(epf), qf = image.quantFields, sharp = image.sharpness;
  let field = image.quantFieldBase || 1, shift = 1;
  while (field / (8 * 255 * quantScale) < 1 / 16384) { field *= 2; shift *= 2; }
  if (!qf && !sharp) {
    const sig = qm / Math.max(1, Math.min(256, field));
    return sig < 0.3 && Math.fround(sig) < 0.3 ? 0 : epf;
  }
  for (let i = 0, n = qf ? qf.length : sharp.length; i < n; i++) {
    const sig = (qm / (qf ? Math.max(1, Math.min(256, qf[i] * shift)) : field)) * ((sharp ? sharp[i] : 7) / 7);
    if (!(sig < 0.3 && Math.fround(sig) < 0.3)) return epf;
  }
  return 0;
}

function fillInverseBasis(n, out, from = 0, end = n, left = 0, right = n) {
  const width = right - left;
  for (let k = from; k < end; k++) for (let x = left; x < right; x++)
    out[(k - from) * width + x - left] = (k ? 1.4142135623730951 : 1) * RC_COS((2 * x + 1) * k, 2 * n);
  return out;
}
export function inverseBasis(n) {
  return fillInverseBasis(n, new Float64Array(n * n));
}

export function reconstructDCT8Planes(image, rgb = false, ycbcr = false, band) {
  if (image.strategyData) throw fault('JXL_INTERNAL', 'reconstruct-dct8:strategy');
  const comps = image.components, stride = comps[0].stride, rows = comps[0].rows, W = stride * 8, H = rows * 8;
  const QS = image.quantScale || 256;
  const cfl = image.cfl, base = image.quantFieldBase || 1, fields = image.quantFields;
  const outPlanes = [0, 1, 2].map(() => new Float32Array(W * H));
  if (stride === 0 || rows === 0) return {W, H, planes: outPlanes};
  for (let c = 0; c < 3; c++) {
    band.quantViews[c].set(comps[c].quant);
    band.dcView[c] = (image.xyb && image.smoothDc ? halfBits(xybDcBits(c, comps[c].quant[0], QS, true)) : half(comps[c].quant[0] / (255 * 8 * QS) * 128)) / 128 * 255 * 8;
  }
  const inverse = (bx0, by0, bw, bh) => {
    const first = by0 * stride + bx0, count = bw * bh;
    for (let c = 0; c < 3; c++) band.coeffViews[c].set(comps[c].coeffs.subarray(first * 64, (first + count) * 64));
    if (fields) band.fieldView.set(fields.subarray(first, first + count));
    const tx = bx0 >> 3, ty = by0 >> 3, tw = ((bx0 + bw + 7) >> 3) - tx;
    if (cfl) {
      const th = ((by0 + bh + 7) >> 3) - ty;
      for (let y = 0; y < th; y++) {
        const start = (ty + y) * cfl.width + tx;
        band.cflXView.set(cfl.x.subarray(start, start + tw), y * tw);
        band.cflBView.set(cfl.b.subarray(start, start + tw), y * tw);
      }
    }
    band.dequant8(band.coeff[0], band.coeff[1] - band.coeff[0], count, bw, bx0 & 7, by0 & 7, tw,
      band.quant, band.dc, band.one, fields ? band.field : 0, cfl ? band.cflX : 0, band.cflB, QS, base, rgb, ycbcr);
    const sw = bw * 8;
    const strip = band.strip.subarray(0, count * 64);
    for (let c = 0; c < 3; c++) {
      band.idct8f32(band.coeff[c], bw * bh, band.basis, band.out, sw * 4, bw, band.tmp);
      const plane = outPlanes[c];
      if (bw === stride) plane.set(strip, by0 * 8 * W);
      else for (let y = 0; y < bh * 8; y++) plane.set(strip.subarray(y * sw, y * sw + sw), (by0 * 8 + y) * W + bx0 * 8);
    }
  };
  for (let by = 0; by < rows;) {
    if (stride <= band.blocks) {
      const bh = Math.min(rows - by, Math.floor(band.blocks / stride));
      inverse(0, by, stride, bh);
      by += bh;
    } else {
      for (let bx = 0; bx < stride; bx += band.blocks) inverse(bx, by, Math.min(band.blocks, stride - bx), 1);
      by++;
    }
  }
  return {W, H, planes: outPlanes};
}
