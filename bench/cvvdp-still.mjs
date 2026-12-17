// SPDX-License-Identifier: MIT
// ColorVideoVDP 0.5.7: Copyright (c) 2024, Graphics and Displays Group, University of Cambridge (MIT).

import {readFileSync, statSync, mkdtempSync, rmSync, existsSync} from 'node:fs';
import {inflateSync} from 'node:zlib';
import {resolve, dirname, join, basename, extname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {execFileSync} from 'node:child_process';
import {tmpdir} from 'node:os';
import {compileWat} from './jxl-wat-compile.mjs';

const CSF_WEBER_FIXED_BT_B64 = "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";

export const CVVDP_PARAMS = Object.freeze({
  version: '0.5.7',
  maskP: 2.264355182647705,
  maskC: -0.7954971194267273,
  puDilate: 3,
  beta: 2,
  betaTch: 4,
  betaSch: 4,
  sensitivityCorrection: -0.2797423303127289,
  jodA: 0.0439569391310215,
  jodExp: 0.9302042722702026,
  maskQ: Object.freeze([1.302622675895691, 2.8885908126831055, 3.6807713508605957]),
  chChromW: 1.0,
  xcmWeights: Object.freeze([
    -0.18950104713439941, -5.962151050567627, -4.31834602355957, -1.9321587085723877,
    2.5655593872070312, 0.34406712651252747, -2.719646453857422, -0.4970424771308899,
    3.8118371963500977, -1.0051705837249756, -0.5193376541137695, -0.5653647780418396,
    -7.054771423339844, -5.527150630950928, -3.5106418132781982, -2.08804988861084,
  ]),
  basebandWeight: Object.freeze([0.0036334486212581396, 1.6627724170684814, 4.11874532699585]),
  dMax: 2.5642454624176025,
  imageInt: 0.577918291091919,
});

export const COLOR_SPACES = Object.freeze({
  sRGB: {EOTF: 'sRGB', RGB2X: [0.4124564, 0.3575761, 0.1804375], RGB2Y: [0.2126729, 0.7151522, 0.0721750], RGB2Z: [0.0193339, 0.1191920, 0.9503041]},
  'BT.709': {EOTF: 'sRGB', RGB2X: [0.4124564, 0.3575761, 0.1804375], RGB2Y: [0.2126729, 0.7151522, 0.0721750], RGB2Z: [0.0193339, 0.1191920, 0.9503041]},
  'BT.709-linear': {EOTF: 'linear', RGB2X: [0.4124564, 0.3575761, 0.1804375], RGB2Y: [0.2126729, 0.7151522, 0.0721750], RGB2Z: [0.0193339, 0.1191920, 0.9503041]},
  'Adobe RGB (1998)': {EOTF: '2.2', RGB2X: [0.5767309, 0.1855540, 0.1881852], RGB2Y: [0.2973769, 0.6273491, 0.0752741], RGB2Z: [0.0270343, 0.0706872, 0.9911085]},
  'Display P3 Apple': {EOTF: 'sRGB', RGB2X: [0.4866, 0.2657, 0.1982], RGB2Y: [0.2290, 0.6917, 0.0793], RGB2Z: [0, 0.0451, 1.0437]},
  'BT.2020-PQ': {EOTF: 'PQ', RGB2X: [0.6370, 0.1446, 0.1689], RGB2Y: [0.2627, 0.6780, 0.0593], RGB2Z: [0.0000, 0.0281, 1.0610]},
  'BT.2020-HLG': {EOTF: 'HLG', RGB2X: [0.6370, 0.1446, 0.1689], RGB2Y: [0.2627, 0.6780, 0.0593], RGB2Z: [0.0000, 0.0281, 1.0610]},
  'BT.2020-linear': {EOTF: 'linear', RGB2X: [0.6370, 0.1446, 0.1689], RGB2Y: [0.2627, 0.6780, 0.0593], RGB2Z: [0.0000, 0.0281, 1.0610]},
});

export const DISPLAY_MODELS = Object.freeze({
  standard_fhd: {resolution: [1920, 1080], viewing_distance_meters: 0.6, diagonal_size_inches: 24, max_luminance: 200, contrast: 1000, E_ambient: 250},
  standard_4k: {resolution: [3840, 2160], viewing_distance_meters: 0.7472, diagonal_size_inches: 30, max_luminance: 200, contrast: 1000, E_ambient: 250},
  standard_hdr_pq: {colorspace: 'BT.2020-PQ', resolution: [3840, 2160], viewing_distance_meters: 0.7472, diagonal_size_inches: 30, max_luminance: 1500, contrast: 1000000, E_ambient: 10},
  standard_hdr_hlg: {colorspace: 'BT.2020-HLG', resolution: [3840, 2160], viewing_distance_meters: 0.7472, diagonal_size_inches: 30, max_luminance: 1500, contrast: 1000000, E_ambient: 10},
  standard_hdr_linear: {colorspace: 'BT.709-linear', resolution: [3840, 2160], viewing_distance_meters: 0.7472, diagonal_size_inches: 30, max_luminance: 1500, contrast: 1000000, E_ambient: 10},
  standard_hdr_linear_dark: {colorspace: 'BT.709-linear', resolution: [3840, 2160], viewing_distance_meters: 0.7472, diagonal_size_inches: 30, max_luminance: 1500, contrast: 1000000, E_ambient: 0},
  standard_hdr_linear_zoom: {colorspace: 'BT.709-linear', resolution: [3840, 2160], viewing_distance_meters: 0.25, diagonal_size_inches: 30, max_luminance: 10000, contrast: 1000000, E_ambient: 10},
  standard_hmd: {resolution: [1440, 1600], fov_diagonal: 110.0, viewing_distance_meters: 3, max_luminance: 100, min_luminance: 0.1},
  standard_phone: {resolution: [2400, 1080], viewing_distance_meters: 0.4, diagonal_size_inches: 6, max_luminance: 500, min_luminance: 0.05, E_ambient: 250},
  sdr_4k_30: {resolution: [3840, 2160], viewing_distance_meters: 0.6, diagonal_size_inches: 30, max_luminance: 100, contrast: 1000, E_ambient: 250},
  sdr_fhd_24: {resolution: [1920, 1080], viewing_distance_meters: 0.6, diagonal_size_inches: 24, max_luminance: 100, contrast: 1000, E_ambient: 250},
  eizo_CG3146: {resolution: [4096, 2160], viewing_distance_meters: 0.73406, diagonal_size_inches: 31.063, max_luminance: 300, contrast: 3000, E_ambient: 0},
});

const XYZ_TO_LMS2006 = [
  [0.187596268556126, 0.585168649077728, -0.026384263306304],
  [-0.133397430663221, 0.405505777260049, 0.034502127690364],
  [0.000244379021663, -0.000542995890619, 0.019406849066323],
];

const LMS2006_TO_DKLD65 = [
  [1.0, 1.0, 0.0],
  [1.0, -2.311130179947035, 0.0],
  [-1.0, -1.0, 50.977571328718781],
];

function matMul3(a, b) {
  const out = new Float32Array(9);
  for (let i = 0; i < 3; i++) {
    for (let j = 0; j < 3; j++) {
      let s = 0;
      for (let k = 0; k < 3; k++) s = Math.fround(s + Math.fround(Math.fround(a[i][k]) * Math.fround(b[k][j])));
      out[i * 3 + j] = s;
    }
  }
  return out;
}

function loadConfigOverrides(configPaths = []) {
  if (!configPaths || configPaths.length === 0) return {models: DISPLAY_MODELS, colorSpaces: COLOR_SPACES, params: CVVDP_PARAMS};
  let models = {...DISPLAY_MODELS};
  let colorSpaces = {...COLOR_SPACES};
  let params = {...CVVDP_PARAMS};
  const applyJson = (filePath) => {
    const name = basename(filePath);
    const data = JSON.parse(readFileSync(filePath, 'utf8'));
    if (name.startsWith('display_models')) models = {...models, ...data};
    else if (name.startsWith('color_spaces')) colorSpaces = {...colorSpaces, ...data};
    else if (name.startsWith('cvvdp_parameters')) {
      params = {
        ...params,
        version: data.version ?? params.version,
        maskP: data.mask_p ?? params.maskP,
        maskC: data.mask_c ?? params.maskC,
        puDilate: data.pu_dilate ?? params.puDilate,
        beta: data.beta ?? params.beta,
        betaTch: data.beta_tch ?? params.betaTch,
        betaSch: data.beta_sch ?? params.betaSch,
        sensitivityCorrection: data.sensitivity_correction ?? params.sensitivityCorrection,
        jodA: data.jod_a ?? params.jodA,
        jodExp: data.jod_exp ?? params.jodExp,
        maskQ: data.mask_q ?? params.maskQ,
        chChromW: data.ch_chrom_w ?? params.chChromW,
        xcmWeights: data.xcm_weights ?? params.xcmWeights,
        basebandWeight: data.baseband_weight ? data.baseband_weight.slice(0, 3) : params.basebandWeight,
        dMax: data.d_max ?? params.dMax,
        imageInt: data.image_int ?? params.imageInt,
      };
    }
  };
  for (const p of configPaths) {
    const st = statSync(p);
    if (st.isDirectory()) {
      for (const base of ['display_models.json', 'color_spaces.json', 'cvvdp_parameters.json']) {
        const candidate = join(p, base);
        if (existsSync(candidate)) applyJson(candidate);
      }
    } else if (st.isFile()) {
      applyJson(p);
    }
  }
  return {models, colorSpaces, params};
}

function rgb2dklMatrix(colorspaceName = 'sRGB', colorSpaces = COLOR_SPACES) {
  const cs = colorSpaces[colorspaceName];
  if (!cs) throw new Error(`Unknown ColorVideoVDP color space: ${colorspaceName}`);
  const m1 = matMul3(LMS2006_TO_DKLD65, XYZ_TO_LMS2006);
  const dklFromXyz = [[m1[0], m1[1], m1[2]], [m1[3], m1[4], m1[5]], [m1[6], m1[7], m1[8]]];
  return matMul3(dklFromXyz, [cs.RGB2X, cs.RGB2Y, cs.RGB2Z]);
}

export function computeDisplayPpd(model) {
  if (model.pixels_per_degree != null) return Number(model.pixels_per_degree);
  const [w, h] = model.resolution;
  const ar = w / h;
  const distM = model.viewing_distance_meters != null
    ? model.viewing_distance_meters
    : model.viewing_distance_inches != null
      ? model.viewing_distance_inches * 0.0254
      : 3.0;
  let dispW = 0;
  if (model.diagonal_size_inches != null || model.diagonal_size_meters != null) {
    const diagIn = model.diagonal_size_meters != null ? model.diagonal_size_meters / 0.0254 : model.diagonal_size_inches;
    const heightMm = Math.sqrt(((diagIn * 25.4) ** 2) / (1 + ar * ar));
    dispW = (ar * heightMm) / 1000;
  } else if (model.fov_diagonal != null) {
    const distPx = Math.hypot(w, h) / (2 * Math.tan((model.fov_diagonal * 0.5 * Math.PI) / 180));
    const heightRad = 2 * Math.atan((h * 0.5) / distPx);
    const heightM = 2 * Math.tan(heightRad * 0.5) * distM;
    dispW = heightM * ar;
  } else {
    throw new Error('Display geometry lacks diagonal size or fov_diagonal');
  }
  const pixDeg = (2 * 180 * Math.atan((0.5 * dispW) / w / distM)) / Math.PI;
  return 1 / pixDeg;
}

let cachedCsfLut = null;
function getCsfLut() {
  if (cachedCsfLut) return cachedCsfLut;
  const bt = inflateSync(Buffer.from(CSF_WEBER_FIXED_BT_B64, 'base64'));
  const count = 3136;
  const raw = new Uint8Array(count * 4);
  for (let i = 0; i < count; i++) {
    raw[i * 4] = bt[i];
    raw[i * 4 + 1] = bt[count + i];
    raw[i * 4 + 2] = bt[2 * count + i];
    raw[i * 4 + 3] = bt[3 * count + i];
  }
  const f32 = new Float32Array(raw.buffer, raw.byteOffset, count);
  const L_bkg = f32.subarray(0, 32);
  const rho = f32.subarray(32, 64);
  const logL = new Float32Array(32);
  const logRho = new Float32Array(32);
  for (let i = 0; i < 32; i++) {
    logL[i] = Math.fround(Math.log10(L_bkg[i]));
    logRho[i] = Math.fround(Math.log10(rho[i]));
  }
  const o0 = [
    f32.subarray(64, 64 + 1024),
    f32.subarray(64 + 1024, 64 + 2048),
    f32.subarray(64 + 2048, 64 + 3072),
  ];
  return cachedCsfLut = {L_bkg, rho, logL, logRho, o0};
}

function csfCurveLogS(rhoVal) {
  const {logRho, o0} = getCsfLut();
  const lr = Math.fround(Math.log10(Math.fround(rhoVal)));
  let idx = 32;
  for (let i = 0; i < 32; i++) {
    if (lr <= logRho[i]) { idx = i; break; }
  }
  idx = Math.max(0, Math.min(30, idx - 1));
  const x0 = logRho[idx], x1 = logRho[idx + 1];
  const t = Math.fround(Math.fround(lr - x0) / Math.fround(x1 - x0));
  const curves = [new Float32Array(32), new Float32Array(32), new Float32Array(32)];
  for (let cc = 0; cc < 3; cc++) {
    const mat = o0[cc];
    for (let l = 0; l < 32; l++) {
      const y0 = mat[l * 32 + idx], y1 = mat[l * 32 + idx + 1];
      curves[cc][l] = Math.fround(y0 + Math.fround(Math.fround(y1 - y0) * t));
    }
  }
  return curves;
}

function buildGaussian13(sigma = CVVDP_PARAMS.puDilate) {
  const k = new Float32Array(13);
  let sum = 0;
  for (let i = 0; i < 13; i++) {
    const x = i - 6;
    const v = Math.fround(Math.exp(-0.5 * ((x / sigma) ** 2)));
    k[i] = v;
    sum = Math.fround(sum + v);
  }
  for (let i = 0; i < 13; i++) k[i] = Math.fround(k[i] / sum);
  return k.subarray(0, 7);
}

const PU_KERNEL_7 = buildGaussian13();

export function planCvvdpPyramid(width, height, ppd) {
  const minDim = Math.min(width, height);
  const maxLevels = Math.floor(Math.log2(minDim)) - 1;
  const halfPpd = ppd * 0.5;
  let maxBand = maxLevels;
  for (let i = 0; i < 15; i++) {
    const freq = (i === 0 ? 1.0 : 0.3228 * (2 ** -(i - 1))) * halfPpd;
    if (freq <= 0.2) { maxBand = i; break; }
  }
  const pyrHeight = Math.max(0, Math.min(maxBand + 1, Math.max(0, maxLevels)));
  const bandCount = pyrHeight + 1;
  const bandFreqs = new Float64Array(bandCount);
  bandFreqs[0] = halfPpd;
  for (let f = 0; f < pyrHeight; f++) bandFreqs[f + 1] = 0.3228 * (2 ** -f) * halfPpd;
  bandFreqs[bandCount - 1] = 0.1;
  const shapes = [];
  let cw = width, ch = height;
  for (let b = 0; b < bandCount; b++) {
    shapes.push([ch, cw]);
    cw = (cw + 1) >> 1;
    ch = (ch + 1) >> 1;
  }
  return {pyrHeight, bandCount, bandFreqs, shapes};
}

const watDklSample = (ptrExpr) => `(f32x4.add
  (f32x4.add (v128.load (i32.add (local.get $cfg) (i32.shl (i32.load8_u ${ptrExpr}) (i32.const 4))))
             (v128.load offset=4096 (i32.add (local.get $cfg) (i32.shl (i32.load8_u offset=1 ${ptrExpr}) (i32.const 4)))))
  (v128.load offset=8192 (i32.add (local.get $cfg) (i32.shl (i32.load8_u offset=2 ${ptrExpr}) (i32.const 4)))))`;

const CVVDP_WAT = `
(module
  (import "env" "memory" (memory 1))

  (func $log2_v4 (param $y v128) (result v128)
    (local $adj v128) (local $e v128) (local $t v128) (local $t2 v128) (local $t4 v128)
    (local $p0 v128) (local $p1 v128) (local $p2 v128)
    (local.set $adj (i32x4.add (local.get $y) (i32x4.splat (i32.const 0x004afb0d))))
    (local.set $e (f32x4.convert_i32x4_s (i32x4.sub (i32x4.shr_u (local.get $adj) (i32.const 23))
      (i32x4.splat (i32.const 127)))))
    (local.set $t (f32x4.sub
      (i32x4.add (v128.and (local.get $adj) (i32x4.splat (i32.const 0x007fffff)))
                 (i32x4.splat (i32.const 0x3f3504f3)))
      (f32x4.splat (f32.const 1.0))))
    (local.set $t2 (f32x4.mul (local.get $t) (local.get $t)))
    (local.set $t4 (f32x4.mul (local.get $t2) (local.get $t2)))
    (local.set $p0 (f32x4.add (i32x4.splat (i32.const 0x3fb8aa68))
      (f32x4.mul (i32x4.splat (i32.const -0x40c75fb7)) (local.get $t))))
    (local.set $p1 (f32x4.add (i32x4.splat (i32.const 0x3ef5b8ce))
      (f32x4.mul (i32x4.splat (i32.const -0x4144224e)) (local.get $t))))
    (local.set $p2 (f32x4.add (i32x4.splat (i32.const 0x3ea2407b))
      (f32x4.mul (i32x4.splat (i32.const -0x41b0db15)) (local.get $t))))
    (f32x4.add (local.get $e) (f32x4.mul (local.get $t)
      (f32x4.add (f32x4.add (local.get $p0) (f32x4.mul (local.get $p1) (local.get $t2)))
                 (f32x4.mul (local.get $p2) (local.get $t4))))))

  (func $exp2_v4 (param $y v128) (result v128)
    (local $yc v128) (local $kf v128) (local $f v128) (local $f2 v128)
    (local $p0 v128) (local $p1 v128)
    (local.set $yc (f32x4.min (f32x4.max (local.get $y) (f32x4.splat (f32.const -126.0))) (f32x4.splat (f32.const 127.0))))
    (local.set $kf (f32x4.nearest (local.get $yc)))
    (local.set $f (f32x4.sub (local.get $yc) (local.get $kf)))
    (local.set $f2 (f32x4.mul (local.get $f) (local.get $f)))
    (local.set $p0 (f32x4.add (f32x4.splat (f32.const 1.0))
      (f32x4.mul (i32x4.splat (i32.const 0x3f317061)) (local.get $f))))
    (local.set $p1 (f32x4.add (i32x4.splat (i32.const 0x3e75fd26))
      (f32x4.mul (i32x4.splat (i32.const 0x3d650e71)) (local.get $f))))
    (local.set $p0 (f32x4.add (local.get $p0)
      (f32x4.mul (local.get $f2) (f32x4.add (local.get $p1)
        (f32x4.mul (i32x4.splat (i32.const 0x3c1e5fb0)) (local.get $f2))))))
    (v128.and
      (f32x4.ge (local.get $y) (f32x4.splat (f32.const -126.0)))
      (f32x4.mul (local.get $p0)
        (i32x4.shl (i32x4.add (i32x4.trunc_sat_f32x4_s (local.get $kf)) (i32x4.splat (i32.const 127))) (i32.const 23)))))

  (func $safe_pow_v4 (param $x v128) (param $p v128) (param $epsP v128) (result v128)
    (local $adj v128) (local $e v128) (local $t v128) (local $t2 v128) (local $t4 v128)
    (local $lp0 v128) (local $lp1 v128) (local $lp2 v128) (local $ly v128)
    (local $yc v128) (local $kf v128) (local $f v128) (local $f2 v128) (local $ep0 v128) (local $ep1 v128)
    (local.set $adj (i32x4.add (f32x4.add (local.get $x) (f32x4.splat (f32.const 1e-5))) (i32x4.splat (i32.const 0x004afb0d))))
    (local.set $e (f32x4.convert_i32x4_s (i32x4.sub (i32x4.shr_u (local.get $adj) (i32.const 23))
      (i32x4.splat (i32.const 127)))))
    (local.set $t (f32x4.sub
      (i32x4.add (v128.and (local.get $adj) (i32x4.splat (i32.const 0x007fffff)))
                 (i32x4.splat (i32.const 0x3f3504f3)))
      (f32x4.splat (f32.const 1.0))))
    (local.set $t2 (f32x4.mul (local.get $t) (local.get $t)))
    (local.set $t4 (f32x4.mul (local.get $t2) (local.get $t2)))
    (local.set $lp0 (f32x4.add (i32x4.splat (i32.const 0x3fb8aa68))
      (f32x4.mul (i32x4.splat (i32.const -0x40c75fb7)) (local.get $t))))
    (local.set $lp1 (f32x4.add (i32x4.splat (i32.const 0x3ef5b8ce))
      (f32x4.mul (i32x4.splat (i32.const -0x4144224e)) (local.get $t))))
    (local.set $lp2 (f32x4.add (i32x4.splat (i32.const 0x3ea2407b))
      (f32x4.mul (i32x4.splat (i32.const -0x41b0db15)) (local.get $t))))
    (local.set $ly (f32x4.mul (local.get $p)
      (f32x4.add (local.get $e) (f32x4.mul (local.get $t)
        (f32x4.add (f32x4.add (local.get $lp0) (f32x4.mul (local.get $lp1) (local.get $t2)))
                   (f32x4.mul (local.get $lp2) (local.get $t4)))))))
    (local.set $yc (f32x4.min (f32x4.max (local.get $ly) (f32x4.splat (f32.const -126.0))) (f32x4.splat (f32.const 127.0))))
    (local.set $kf (f32x4.nearest (local.get $yc)))
    (local.set $f (f32x4.sub (local.get $yc) (local.get $kf)))
    (local.set $f2 (f32x4.mul (local.get $f) (local.get $f)))
    (local.set $ep0 (f32x4.add (f32x4.splat (f32.const 1.0))
      (f32x4.mul (i32x4.splat (i32.const 0x3f317061)) (local.get $f))))
    (local.set $ep1 (f32x4.add (i32x4.splat (i32.const 0x3e75fd26))
      (f32x4.mul (i32x4.splat (i32.const 0x3d650e71)) (local.get $f))))
    (local.set $ep0 (f32x4.add (local.get $ep0)
      (f32x4.mul (local.get $f2) (f32x4.add (local.get $ep1)
        (f32x4.mul (i32x4.splat (i32.const 0x3c1e5fb0)) (local.get $f2))))))
    (f32x4.max
      (f32x4.sub
        (v128.and
          (f32x4.ge (local.get $ly) (f32x4.splat (f32.const -126.0)))
          (f32x4.mul (local.get $ep0)
            (i32x4.shl (i32x4.add (i32x4.trunc_sat_f32x4_s (local.get $kf)) (i32x4.splat (i32.const 127))) (i32.const 23))))
        (local.get $epsP))
      (f32x4.splat (f32.const 0.0))))

  (func (export "unfilterPng")
    (param $src i32) (param $dst i32) (param $height i32) (param $stride i32) (param $bpp i32) (result i32)
    (local $y i32) (local $pos i32) (local $row i32) (local $up i32) (local $flt i32) (local $i i32)
    (local $a i32) (local $b i32) (local $c i32) (local $p i32)
    (local $pa i32) (local $pb i32) (local $pc i32) (local $pr i32) (local $vecLim i32)
    (local.set $pos (local.get $src))
    (local.set $vecLim (i32.sub (local.get $stride) (i32.const 16)))
    (block $yDone (loop $yLoop
      (br_if $yDone (i32.ge_s (local.get $y) (local.get $height)))
      (local.set $flt (i32.load8_u (local.get $pos)))
      (local.set $pos (i32.add (local.get $pos) (i32.const 1)))
      (local.set $row (i32.add (local.get $dst) (i32.mul (local.get $y) (local.get $stride))))
      (local.set $up (i32.sub (local.get $row) (local.get $stride)))
      (local.set $i (i32.const 0))
      (if (i32.eqz (local.get $flt))
        (then (memory.copy (local.get $row) (local.get $pos) (local.get $stride)))
        (else
          (if (i32.eq (local.get $flt) (i32.const 1))
            (then
              (block $s1Done (loop $s1
                (br_if $s1Done (i32.ge_s (local.get $i) (local.get $stride)))
                (local.set $a (if (result i32) (i32.ge_s (local.get $i) (local.get $bpp))
                  (then (i32.load8_u (i32.sub (i32.add (local.get $row) (local.get $i)) (local.get $bpp))))
                  (else (i32.const 0))))
                (i32.store8 (i32.add (local.get $row) (local.get $i))
                  (i32.add (i32.load8_u (i32.add (local.get $pos) (local.get $i))) (local.get $a)))
                (local.set $i (i32.add (local.get $i) (i32.const 1)))
                (br $s1))))
            (else
              (if (i32.eq (local.get $flt) (i32.const 2))
                (then
                  (if (i32.eqz (local.get $y))
                    (then (memory.copy (local.get $row) (local.get $pos) (local.get $stride)))
                    (else
                      (block $t2Done (loop $t2
                        (br_if $t2Done (i32.ge_s (local.get $i) (local.get $stride)))
                        (i32.store8 (i32.add (local.get $row) (local.get $i))
                          (i32.add (i32.load8_u (i32.add (local.get $pos) (local.get $i)))
                                   (i32.load8_u (i32.add (local.get $up) (local.get $i)))))
                        (local.set $i (i32.add (local.get $i) (i32.const 1)))
                        (br $t2))))))
                (else
                  (if (i32.eq (local.get $flt) (i32.const 3))
                    (then
                      (block $s3Done (loop $s3
                        (br_if $s3Done (i32.ge_s (local.get $i) (local.get $stride)))
                        (local.set $a (if (result i32) (i32.ge_s (local.get $i) (local.get $bpp))
                          (then (i32.load8_u (i32.sub (i32.add (local.get $row) (local.get $i)) (local.get $bpp))))
                          (else (i32.const 0))))
                        (local.set $b (if (result i32) (i32.gt_s (local.get $y) (i32.const 0))
                          (then (i32.load8_u (i32.add (local.get $up) (local.get $i))))
                          (else (i32.const 0))))
                        (i32.store8 (i32.add (local.get $row) (local.get $i))
                          (i32.add (i32.load8_u (i32.add (local.get $pos) (local.get $i)))
                                   (i32.shr_u (i32.add (local.get $a) (local.get $b)) (i32.const 1))))
                        (local.set $i (i32.add (local.get $i) (i32.const 1)))
                        (br $s3))))
                    (else
                      (block $s4Done (loop $s4
                        (br_if $s4Done (i32.ge_s (local.get $i) (local.get $stride)))
                        (local.set $a (if (result i32) (i32.ge_s (local.get $i) (local.get $bpp))
                          (then (i32.load8_u (i32.sub (i32.add (local.get $row) (local.get $i)) (local.get $bpp))))
                          (else (i32.const 0))))
                        (local.set $b (if (result i32) (i32.gt_s (local.get $y) (i32.const 0))
                          (then (i32.load8_u (i32.add (local.get $up) (local.get $i))))
                          (else (i32.const 0))))
                        (local.set $c (if (result i32) (i32.and (i32.gt_s (local.get $y) (i32.const 0)) (i32.ge_s (local.get $i) (local.get $bpp)))
                          (then (i32.load8_u (i32.sub (i32.add (local.get $up) (local.get $i)) (local.get $bpp))))
                          (else (i32.const 0))))
                        (local.set $p (i32.sub (i32.add (local.get $a) (local.get $b)) (local.get $c)))
                        (local.set $pa (i32.sub (local.get $p) (local.get $a)))
                        (if (i32.lt_s (local.get $pa) (i32.const 0)) (then (local.set $pa (i32.sub (i32.const 0) (local.get $pa)))))
                        (local.set $pb (i32.sub (local.get $p) (local.get $b)))
                        (if (i32.lt_s (local.get $pb) (i32.const 0)) (then (local.set $pb (i32.sub (i32.const 0) (local.get $pb)))))
                        (local.set $pc (i32.sub (local.get $p) (local.get $c)))
                        (if (i32.lt_s (local.get $pc) (i32.const 0)) (then (local.set $pc (i32.sub (i32.const 0) (local.get $pc)))))
                        (local.set $pr (select (local.get $a)
                          (select (local.get $b) (local.get $c) (i32.le_s (local.get $pb) (local.get $pc)))
                          (i32.and (i32.le_s (local.get $pa) (local.get $pb)) (i32.le_s (local.get $pa) (local.get $pc)))))
                        (i32.store8 (i32.add (local.get $row) (local.get $i))
                          (i32.add (i32.load8_u (i32.add (local.get $pos) (local.get $i))) (local.get $pr)))
                        (local.set $i (i32.add (local.get $i) (i32.const 1)))
                        (br $s4)))))))))))
      (local.set $pos (i32.add (local.get $pos) (local.get $stride)))
      (local.set $y (i32.add (local.get $y) (i32.const 1)))
      (br $yLoop)))
    (i32.sub (local.get $pos) (local.get $src)))

  (func $dkl_row_u8 (param $src i32) (param $stride i32) (param $w i32) (param $cfg i32) (param $o0 i32) (param $o1 i32) (param $o2 i32)
    (local $x i32) (local $p i32) (local $padEnd i32)
    (local $v0 v128) (local $v1 v128) (local $v2 v128) (local $v3 v128)
    (local $t0 v128) (local $t1 v128) (local $t2 v128)
    (local.set $p (local.get $src))
    (block $vecDone (loop $vec
      (br_if $vecDone (i32.gt_s (i32.add (local.get $x) (i32.const 4)) (local.get $w)))
      (local.set $v0 ${watDklSample('(local.get $p)')})
      (local.set $p (i32.add (local.get $p) (local.get $stride)))
      (local.set $v1 ${watDklSample('(local.get $p)')})
      (local.set $p (i32.add (local.get $p) (local.get $stride)))
      (local.set $v2 ${watDklSample('(local.get $p)')})
      (local.set $p (i32.add (local.get $p) (local.get $stride)))
      (local.set $v3 ${watDklSample('(local.get $p)')})
      (local.set $p (i32.add (local.get $p) (local.get $stride)))
      (local.set $t0 (i8x16.shuffle 0 1 2 3 16 17 18 19 4 5 6 7 20 21 22 23 (local.get $v0) (local.get $v1)))
      (local.set $t1 (i8x16.shuffle 0 1 2 3 16 17 18 19 4 5 6 7 20 21 22 23 (local.get $v2) (local.get $v3)))
      (local.set $t2 (i8x16.shuffle 8 9 10 11 24 25 26 27 12 13 14 15 28 29 30 31 (local.get $v0) (local.get $v1)))
      (local.set $v0 (i8x16.shuffle 8 9 10 11 24 25 26 27 12 13 14 15 28 29 30 31 (local.get $v2) (local.get $v3)))
      (v128.store (i32.add (local.get $o0) (i32.shl (local.get $x) (i32.const 2)))
        (i8x16.shuffle 0 1 2 3 4 5 6 7 16 17 18 19 20 21 22 23 (local.get $t0) (local.get $t1)))
      (v128.store (i32.add (local.get $o1) (i32.shl (local.get $x) (i32.const 2)))
        (i8x16.shuffle 8 9 10 11 12 13 14 15 24 25 26 27 28 29 30 31 (local.get $t0) (local.get $t1)))
      (v128.store (i32.add (local.get $o2) (i32.shl (local.get $x) (i32.const 2)))
        (i8x16.shuffle 0 1 2 3 4 5 6 7 16 17 18 19 20 21 22 23 (local.get $t2) (local.get $v0)))
      (local.set $x (i32.add (local.get $x) (i32.const 4)))
      (br $vec)))
    (block $tailDone (loop $tail
      (br_if $tailDone (i32.ge_s (local.get $x) (local.get $w)))
      (local.set $v0 ${watDklSample('(local.get $p)')})
      (f32.store (i32.add (local.get $o0) (i32.shl (local.get $x) (i32.const 2))) (f32x4.extract_lane 0 (local.get $v0)))
      (f32.store (i32.add (local.get $o1) (i32.shl (local.get $x) (i32.const 2))) (f32x4.extract_lane 1 (local.get $v0)))
      (f32.store (i32.add (local.get $o2) (i32.shl (local.get $x) (i32.const 2))) (f32x4.extract_lane 2 (local.get $v0)))
      (local.set $p (i32.add (local.get $p) (local.get $stride)))
      (local.set $x (i32.add (local.get $x) (i32.const 1)))
      (br $tail)))
    (local.set $padEnd (i32.and (i32.add (local.get $w) (i32.const 3)) (i32.const -4)))
    (block $zDone (loop $zLoop
      (br_if $zDone (i32.ge_s (local.get $x) (local.get $padEnd)))
      (f32.store (i32.add (local.get $o0) (i32.shl (local.get $x) (i32.const 2))) (f32.const 0.0))
      (f32.store (i32.add (local.get $o1) (i32.shl (local.get $x) (i32.const 2))) (f32.const 0.0))
      (f32.store (i32.add (local.get $o2) (i32.shl (local.get $x) (i32.const 2))) (f32.const 0.0))
      (local.set $x (i32.add (local.get $x) (i32.const 1)))
      (br $zLoop))))

  (func $load_fine_row (param $srcPtr i32) (param $kind i32) (param $planeBytes i32) (param $w i32) (param $localY i32) (param $cfg i32) (param $o0 i32) (param $o1 i32) (param $o2 i32)
    (local $rowBytes i32) (local $srcOff i32) (local $x i32) (local $padEnd i32)
    (if (i32.eq (local.get $kind) (i32.const 1))
      (then
        (local.set $rowBytes (i32.shl (local.get $w) (i32.const 2)))
        (local.set $srcOff (i32.add (local.get $srcPtr) (i32.mul (local.get $localY) (local.get $rowBytes))))
        (memory.copy (local.get $o0) (local.get $srcOff) (local.get $rowBytes))
        (memory.copy (local.get $o1) (i32.add (local.get $srcOff) (local.get $planeBytes)) (local.get $rowBytes))
        (memory.copy (local.get $o2) (i32.add (local.get $srcOff) (i32.shl (local.get $planeBytes) (i32.const 1))) (local.get $rowBytes))
        (local.set $x (local.get $w))
        (local.set $padEnd (i32.and (i32.add (local.get $w) (i32.const 3)) (i32.const -4)))
        (block $zDone (loop $zLoop
          (br_if $zDone (i32.ge_s (local.get $x) (local.get $padEnd)))
          (f32.store (i32.add (local.get $o0) (i32.shl (local.get $x) (i32.const 2))) (f32.const 0.0))
          (f32.store (i32.add (local.get $o1) (i32.shl (local.get $x) (i32.const 2))) (f32.const 0.0))
          (f32.store (i32.add (local.get $o2) (i32.shl (local.get $x) (i32.const 2))) (f32.const 0.0))
          (local.set $x (i32.add (local.get $x) (i32.const 1)))
          (br $zLoop))))
      (else
        (call $dkl_row_u8
          (i32.add (local.get $srcPtr) (i32.mul (i32.mul (local.get $localY) (local.get $w)) (local.get $kind)))
          (local.get $kind) (local.get $w) (local.get $cfg)
          (local.get $o0) (local.get $o1) (local.get $o2)))))

  (func $reduce_v_row (param $r0 i32) (param $r1 i32) (param $r2 i32) (param $r3 i32) (param $r4 i32) (param $out i32) (param $w i32)
    (local $x i32) (local $off i32) (local $k0 v128) (local $k1 v128) (local $k2 v128)
    (local.set $k0 (f32x4.splat (f32.const 0.05)))
    (local.set $k1 (f32x4.splat (f32.const 0.25)))
    (local.set $k2 (f32x4.splat (f32.const 0.40)))
    (block $done (loop $loop
      (br_if $done (i32.ge_s (local.get $x) (local.get $w)))
      (local.set $off (i32.shl (local.get $x) (i32.const 2)))
      (v128.store (i32.add (local.get $out) (local.get $off))
        (f32x4.add
          (f32x4.add
            (f32x4.mul (local.get $k0) (f32x4.add (v128.load (i32.add (local.get $r0) (local.get $off)))
                                                  (v128.load (i32.add (local.get $r4) (local.get $off)))))
            (f32x4.mul (local.get $k1) (f32x4.add (v128.load (i32.add (local.get $r1) (local.get $off)))
                                                  (v128.load (i32.add (local.get $r3) (local.get $off))))))
          (f32x4.mul (local.get $k2) (v128.load (i32.add (local.get $r2) (local.get $off))))))
      (local.set $x (i32.add (local.get $x) (i32.const 4)))
      (br $loop))))

  (func $reduce_h_row (param $src i32) (param $dst i32) (param $w i32) (param $rightOdd i32)
    (local $wOut i32) (local $ox i32) (local $p i32) (local $cx i32) (local $vecLim i32) (local $sum f32)
    (local $v0 v128) (local $v1 v128) (local $v2 v128) (local $k0 v128) (local $k1 v128) (local $k2 v128)
    (local $m2 v128) (local $m1 v128) (local $c0 v128) (local $p1 v128) (local $p2 v128)
    (local.set $wOut (i32.shr_s (i32.add (local.get $w) (i32.const 1)) (i32.const 1)))
    (f32.store (i32.sub (local.get $src) (i32.const 8)) (f32.load offset=4 (local.get $src)))
    (f32.store (i32.sub (local.get $src) (i32.const 4)) (f32.load (local.get $src)))
    (local.set $k0 (f32x4.splat (f32.const 0.05)))
    (local.set $k1 (f32x4.splat (f32.const 0.25)))
    (local.set $k2 (f32x4.splat (f32.const 0.40)))
    (local.set $vecLim (i32.sub (local.get $wOut) (i32.const 4)))
    (block $vecDone (loop $vec
      (br_if $vecDone (i32.ge_s (local.get $ox) (local.get $vecLim)))
      (local.set $p (i32.add (local.get $src) (i32.sub (i32.shl (local.get $ox) (i32.const 3)) (i32.const 8))))
      (local.set $v0 (v128.load (local.get $p)))
      (local.set $v1 (v128.load offset=16 (local.get $p)))
      (local.set $v2 (v128.load offset=32 (local.get $p)))
      (local.set $m2 (i8x16.shuffle 0 1 2 3 8 9 10 11 16 17 18 19 24 25 26 27 (local.get $v0) (local.get $v1)))
      (local.set $m1 (i8x16.shuffle 4 5 6 7 12 13 14 15 20 21 22 23 28 29 30 31 (local.get $v0) (local.get $v1)))
      (local.set $c0 (i8x16.shuffle 4 5 6 7 8 9 10 11 12 13 14 15 16 17 18 19 (local.get $m2) (local.get $v2)))
      (local.set $p1 (i8x16.shuffle 4 5 6 7 8 9 10 11 12 13 14 15 20 21 22 23 (local.get $m1) (local.get $v2)))
      (local.set $p2 (i8x16.shuffle 4 5 6 7 8 9 10 11 12 13 14 15 24 25 26 27 (local.get $c0) (local.get $v2)))
      (v128.store (i32.add (local.get $dst) (i32.shl (local.get $ox) (i32.const 2)))
        (f32x4.add
          (f32x4.add (f32x4.mul (local.get $k0) (f32x4.add (local.get $m2) (local.get $p2)))
                     (f32x4.mul (local.get $k1) (f32x4.add (local.get $m1) (local.get $p1))))
          (f32x4.mul (local.get $k2) (local.get $c0))))
      (local.set $ox (i32.add (local.get $ox) (i32.const 4)))
      (br $vec)))
    (block $tailDone (loop $tail
      (br_if $tailDone (i32.ge_s (local.get $ox) (local.get $wOut)))
      (local.set $cx (i32.shl (local.get $ox) (i32.const 1)))
      (local.set $sum (f32.mul (f32.const 0.40) (f32.load (i32.add (local.get $src) (i32.shl (local.get $cx) (i32.const 2))))))
      (if (i32.ge_s (i32.sub (local.get $cx) (i32.const 2)) (i32.const 0))
        (then (local.set $sum (f32.add (local.get $sum) (f32.mul (f32.const 0.05) (f32.load (i32.add (local.get $src) (i32.shl (i32.sub (local.get $cx) (i32.const 2)) (i32.const 2)))))))))
      (if (i32.ge_s (i32.sub (local.get $cx) (i32.const 1)) (i32.const 0))
        (then (local.set $sum (f32.add (local.get $sum) (f32.mul (f32.const 0.25) (f32.load (i32.add (local.get $src) (i32.shl (i32.sub (local.get $cx) (i32.const 1)) (i32.const 2)))))))))
      (if (i32.lt_s (i32.add (local.get $cx) (i32.const 1)) (local.get $w))
        (then (local.set $sum (f32.add (local.get $sum) (f32.mul (f32.const 0.25) (f32.load (i32.add (local.get $src) (i32.shl (i32.add (local.get $cx) (i32.const 1)) (i32.const 2)))))))))
      (if (i32.lt_s (i32.add (local.get $cx) (i32.const 2)) (local.get $w))
        (then (local.set $sum (f32.add (local.get $sum) (f32.mul (f32.const 0.05) (f32.load (i32.add (local.get $src) (i32.shl (i32.add (local.get $cx) (i32.const 2)) (i32.const 2)))))))))
      (if (i32.eqz (local.get $ox))
        (then (local.set $sum (f32.add (local.get $sum)
          (f32.add (f32.mul (f32.const 0.25) (f32.load (local.get $src)))
                   (f32.mul (f32.const 0.05) (f32.load offset=4 (local.get $src))))))))
      (if (i32.eq (local.get $ox) (i32.sub (local.get $wOut) (i32.const 1)))
        (then
          (if (local.get $rightOdd)
            (then (local.set $sum (f32.add (local.get $sum)
              (f32.add (f32.mul (f32.const 0.25) (f32.load (i32.add (local.get $src) (i32.shl (i32.sub (local.get $w) (i32.const 1)) (i32.const 2)))))
                       (f32.mul (f32.const 0.05) (f32.load (i32.add (local.get $src) (i32.shl (i32.sub (local.get $w) (i32.const 2)) (i32.const 2)))))))))
            (else (local.set $sum (f32.add (local.get $sum)
              (f32.mul (f32.const 0.05) (f32.load (i32.add (local.get $src) (i32.shl (i32.sub (local.get $w) (i32.const 1)) (i32.const 2)))))))))))
      (f32.store (i32.add (local.get $dst) (i32.shl (local.get $ox) (i32.const 2))) (local.get $sum))
      (local.set $ox (i32.add (local.get $ox) (i32.const 1)))
      (br $tail))))

  (func $sym_row (param $t i32) (param $h i32) (result i32)
    (if (result i32) (i32.lt_s (local.get $t) (i32.const 0))
      (then (i32.sub (i32.const -1) (local.get $t)))
      (else
        (if (result i32) (i32.ge_s (local.get $t) (local.get $h))
          (then (i32.sub (i32.sub (i32.shl (local.get $h) (i32.const 1)) (i32.const 1)) (local.get $t)))
          (else (local.get $t))))))

  (func (export "reduceStrip")
    (param $w i32) (param $h i32) (param $srcPtr i32) (param $srcKind i32) (param $srcPlaneBytes i32) (param $srcOriginRow i32)
    (param $dstGPtr i32) (param $dstPlaneBytes i32) (param $cfg i32) (param $scratch i32)
    (param $cy0 i32) (param $cy1 i32)
    (local $wOut i32) (local $rowPitch i32) (local $rightOdd i32)
    (local $gRing i32) (local $tmpV i32) (local $inLoaded i32)
    (local $oy i32) (local $cy i32) (local $needIn i32) (local $slot i32)
    (local $rm2 i32) (local $rm1 i32) (local $r0 i32) (local $rp1 i32) (local $rp2 i32)
    (local $c i32) (local $gCh i32) (local $nextRowBytes i32)
    (local.set $wOut (i32.shr_s (i32.add (local.get $w) (i32.const 1)) (i32.const 1)))
    (local.set $rowPitch (i32.shl (i32.and (i32.add (local.get $w) (i32.const 27)) (i32.const -4)) (i32.const 2)))
    ;; Match pycvvdp lpyr_dec.py line 206 which checks x.shape[-2] mod 2 == 1 ($h & 1).
    (local.set $rightOdd (i32.and (local.get $h) (i32.const 1)))
    (local.set $gRing (i32.add (local.get $scratch) (i32.const 64)))
    (local.set $tmpV (i32.add (local.get $gRing) (i32.mul (i32.const 24) (local.get $rowPitch))))
    (local.set $inLoaded (select (i32.sub (i32.shl (local.get $cy0) (i32.const 1)) (i32.const 2))
                                 (i32.const 0) (i32.gt_s (local.get $cy0) (i32.const 1))))
    (local.set $nextRowBytes (i32.shl (local.get $wOut) (i32.const 2)))
    (local.set $oy (local.get $cy0))
    (block $done (loop $rows
      (br_if $done (i32.ge_s (local.get $oy) (local.get $cy1)))
      (local.set $cy (i32.shl (local.get $oy) (i32.const 1)))
      (local.set $needIn (i32.add (local.get $cy) (i32.const 3)))
      (if (i32.gt_s (local.get $needIn) (local.get $h)) (then (local.set $needIn (local.get $h))))
      (block $ldDone (loop $ld
        (br_if $ldDone (i32.ge_s (local.get $inLoaded) (local.get $needIn)))
        (local.set $slot (i32.mul (i32.and (local.get $inLoaded) (i32.const 7)) (local.get $rowPitch)))
        (call $load_fine_row (local.get $srcPtr) (local.get $srcKind) (local.get $srcPlaneBytes)
          (local.get $w) (i32.sub (local.get $inLoaded) (local.get $srcOriginRow)) (local.get $cfg)
          (i32.add (local.get $gRing) (local.get $slot))
          (i32.add (i32.add (local.get $gRing) (i32.mul (i32.const 8) (local.get $rowPitch))) (local.get $slot))
          (i32.add (i32.add (local.get $gRing) (i32.mul (i32.const 16) (local.get $rowPitch))) (local.get $slot)))
        (local.set $inLoaded (i32.add (local.get $inLoaded) (i32.const 1)))
        (br $ld)))
      (local.set $rm2 (call $sym_row (i32.sub (local.get $cy) (i32.const 2)) (local.get $h)))
      (local.set $rm1 (call $sym_row (i32.sub (local.get $cy) (i32.const 1)) (local.get $h)))
      (local.set $r0  (local.get $cy))
      (local.set $rp1 (call $sym_row (i32.add (local.get $cy) (i32.const 1)) (local.get $h)))
      (local.set $rp2 (call $sym_row (i32.add (local.get $cy) (i32.const 2)) (local.get $h)))
      (local.set $c (i32.const 0))
      (loop $ch
        (local.set $gCh (i32.add (local.get $gRing) (i32.mul (i32.mul (local.get $c) (i32.const 8)) (local.get $rowPitch))))
        (call $reduce_v_row
          (i32.add (local.get $gCh) (i32.mul (i32.and (local.get $rm2) (i32.const 7)) (local.get $rowPitch)))
          (i32.add (local.get $gCh) (i32.mul (i32.and (local.get $rm1) (i32.const 7)) (local.get $rowPitch)))
          (i32.add (local.get $gCh) (i32.mul (i32.and (local.get $r0)  (i32.const 7)) (local.get $rowPitch)))
          (i32.add (local.get $gCh) (i32.mul (i32.and (local.get $rp1) (i32.const 7)) (local.get $rowPitch)))
          (i32.add (local.get $gCh) (i32.mul (i32.and (local.get $rp2) (i32.const 7)) (local.get $rowPitch)))
          (local.get $tmpV) (local.get $w))
        (call $reduce_h_row (local.get $tmpV)
          (i32.add (local.get $dstGPtr) (i32.add (i32.mul (local.get $c) (local.get $dstPlaneBytes)) (i32.mul (local.get $oy) (local.get $nextRowBytes))))
          (local.get $w) (local.get $rightOdd))
        (br_if $ch (i32.lt_s (local.tee $c (i32.add (local.get $c) (i32.const 1))) (i32.const 3))))
      (local.set $oy (i32.add (local.get $oy) (i32.const 1)))
      (br $rows))))

  (func $expand_row3
    (param $coarseGPtr i32) (param $cPlaneBytes i32) (param $wOut i32) (param $hOut i32) (param $tmpEV i32)
    (param $ex0 i32) (param $ex1 i32) (param $ex2 i32) (param $fy i32)
    (local $k i32) (local $km i32) (local $kp i32) (local $odd i32)
    (local $cRowBytes i32) (local $c i32) (local $cBase i32)
    (local $rm i32) (local $rc i32) (local $rp i32) (local $x i32) (local $off i32)
    (local $exDst i32) (local $p i32) (local $d i32) (local $last f32)
    (local $lm v128) (local $cv v128) (local $rv v128) (local $ev v128) (local $od v128)
    (local $k01 v128) (local $k08 v128) (local $k05 v128)
    (local.set $k01 (f32x4.splat (f32.const 0.1)))
    (local.set $k08 (f32x4.splat (f32.const 0.8)))
    (local.set $k05 (f32x4.splat (f32.const 0.5)))
    (local.set $k (i32.shr_s (local.get $fy) (i32.const 1)))
    (local.set $km (select (i32.sub (local.get $k) (i32.const 1)) (i32.const 0) (i32.gt_s (local.get $k) (i32.const 0))))
    (local.set $kp (select (i32.add (local.get $k) (i32.const 1)) (i32.sub (local.get $hOut) (i32.const 1))
                           (i32.lt_s (i32.add (local.get $k) (i32.const 1)) (local.get $hOut))))
    (local.set $odd (i32.and (local.get $fy) (i32.const 1)))
    (local.set $cRowBytes (i32.shl (local.get $wOut) (i32.const 2)))
    (loop $ch
      (local.set $cBase (i32.add (local.get $coarseGPtr) (i32.mul (local.get $c) (local.get $cPlaneBytes))))
      (local.set $rm (i32.add (local.get $cBase) (i32.mul (local.get $km) (local.get $cRowBytes))))
      (local.set $rc (i32.add (local.get $cBase) (i32.mul (local.get $k)  (local.get $cRowBytes))))
      (local.set $rp (i32.add (local.get $cBase) (i32.mul (local.get $kp) (local.get $cRowBytes))))
      (local.set $x (i32.const 0))
      (if (local.get $odd)
        (then
          (block $d1 (loop $l1
            (br_if $d1 (i32.ge_s (local.get $x) (local.get $wOut)))
            (local.set $off (i32.shl (local.get $x) (i32.const 2)))
            (v128.store (i32.add (local.get $tmpEV) (local.get $off))
              (f32x4.mul (local.get $k05)
                (f32x4.add (v128.load (i32.add (local.get $rc) (local.get $off)))
                           (v128.load (i32.add (local.get $rp) (local.get $off))))))
            (local.set $x (i32.add (local.get $x) (i32.const 4)))
            (br $l1))))
        (else
          (block $d0 (loop $l0
            (br_if $d0 (i32.ge_s (local.get $x) (local.get $wOut)))
            (local.set $off (i32.shl (local.get $x) (i32.const 2)))
            (v128.store (i32.add (local.get $tmpEV) (local.get $off))
              (f32x4.add
                (f32x4.mul (local.get $k01)
                  (f32x4.add (v128.load (i32.add (local.get $rm) (local.get $off)))
                             (v128.load (i32.add (local.get $rp) (local.get $off)))))
                (f32x4.mul (local.get $k08) (v128.load (i32.add (local.get $rc) (local.get $off))))))
            (local.set $x (i32.add (local.get $x) (i32.const 4)))
            (br $l0)))))
      (f32.store (i32.sub (local.get $tmpEV) (i32.const 4)) (f32.load (local.get $tmpEV)))
      (local.set $last (f32.load (i32.add (local.get $tmpEV) (i32.shl (i32.sub (local.get $wOut) (i32.const 1)) (i32.const 2)))))
      (v128.store (i32.add (local.get $tmpEV) (i32.shl (local.get $wOut) (i32.const 2))) (f32x4.splat (local.get $last)))
      (v128.store offset=16 (i32.add (local.get $tmpEV) (i32.shl (local.get $wOut) (i32.const 2))) (f32x4.splat (local.get $last)))
      (local.set $exDst (select (local.get $ex0) (select (local.get $ex1) (local.get $ex2) (i32.eq (local.get $c) (i32.const 1))) (i32.eqz (local.get $c))))
      (local.set $x (i32.const 0))
      (block $hDone (loop $hLoop
        (br_if $hDone (i32.ge_s (local.get $x) (local.get $wOut)))
        (local.set $p (i32.add (local.get $tmpEV) (i32.shl (local.get $x) (i32.const 2))))
        (local.set $lm (v128.load (i32.sub (local.get $p) (i32.const 4))))
        (local.set $cv (v128.load (local.get $p)))
        (local.set $rv (v128.load offset=4 (local.get $p)))
        (local.set $ev (f32x4.add
          (f32x4.mul (local.get $k01) (f32x4.add (local.get $lm) (local.get $rv)))
          (f32x4.mul (local.get $k08) (local.get $cv))))
        (local.set $od (f32x4.mul (local.get $k05) (f32x4.add (local.get $cv) (local.get $rv))))
        (local.set $d (i32.add (local.get $exDst) (i32.shl (local.get $x) (i32.const 3))))
        (v128.store (local.get $d) (i8x16.shuffle 0 1 2 3 16 17 18 19 4 5 6 7 20 21 22 23 (local.get $ev) (local.get $od)))
        (v128.store offset=16 (local.get $d) (i8x16.shuffle 8 9 10 11 24 25 26 27 12 13 14 15 28 29 30 31 (local.get $ev) (local.get $od)))
        (local.set $x (i32.add (local.get $x) (i32.const 4)))
        (br $hLoop)))
      (br_if $ch (i32.lt_s (local.tee $c (i32.add (local.get $c) (i32.const 1))) (i32.const 3)))))

  (func $csf_gather4 (param $cBase i32) (param $offsets v128) (param $fr v128) (result v128)
    (local $a v128) (local $b v128) (local $y0 v128) (local $y1 v128)
    (local.set $a
      (v128.load64_lane 1 (i32.add (local.get $cBase) (i32x4.extract_lane 1 (local.get $offsets)))
        (v128.load64_zero (i32.add (local.get $cBase) (i32x4.extract_lane 0 (local.get $offsets))))))
    (local.set $b
      (v128.load64_lane 1 (i32.add (local.get $cBase) (i32x4.extract_lane 3 (local.get $offsets)))
        (v128.load64_zero (i32.add (local.get $cBase) (i32x4.extract_lane 2 (local.get $offsets))))))
    (local.set $y0 (i8x16.shuffle 0 1 2 3 8 9 10 11 16 17 18 19 24 25 26 27 (local.get $a) (local.get $b)))
    (local.set $y1 (i8x16.shuffle 4 5 6 7 12 13 14 15 20 21 22 23 28 29 30 31 (local.get $a) (local.get $b)))
    (call $exp2_v4 (f32x4.add (local.get $y0) (f32x4.mul (local.get $y1) (local.get $fr)))))

  (func $pu_blur_h_row (param $src i32) (param $dst i32) (param $w i32) (param $cfg i32)
    (local $end i32) (local $k i32) (local $p i32) (local $kp i32)
    (local $k0 v128) (local $k1 v128) (local $k2 v128) (local $k3 v128) (local $k4 v128) (local $k5 v128) (local $k6 v128)
    (local $acc v128) (local $a v128) (local $b v128) (local $c v128) (local $d v128)
    (local.set $end (i32.add (local.get $src) (i32.shl (i32.sub (local.get $w) (i32.const 1)) (i32.const 2))))
    (local.set $k (i32.const 4))
    (loop $pad
      (f32.store (i32.sub (local.get $src) (local.get $k)) (f32.load (i32.add (local.get $src) (local.get $k))))
      (f32.store (i32.add (local.get $end) (local.get $k)) (f32.load (i32.sub (local.get $end) (local.get $k))))
      (br_if $pad (i32.le_s (local.tee $k (i32.add (local.get $k) (i32.const 4))) (i32.const 24))))
    (v128.store offset=28 (local.get $end) (f32x4.splat (f32.const 0.0)))
    (local.set $kp (i32.add (local.get $cfg) (i32.const 12288)))
    (local.set $k0 (v128.load32_splat (local.get $kp)))
    (local.set $k1 (v128.load32_splat offset=4 (local.get $kp)))
    (local.set $k2 (v128.load32_splat offset=8 (local.get $kp)))
    (local.set $k3 (v128.load32_splat offset=12 (local.get $kp)))
    (local.set $k4 (v128.load32_splat offset=16 (local.get $kp)))
    (local.set $k5 (v128.load32_splat offset=20 (local.get $kp)))
    (local.set $k6 (v128.load32_splat offset=24 (local.get $kp)))
    (local.set $p (i32.sub (local.get $src) (i32.const 24)))
    (if (i32.le_s (local.get $w) (i32.const 0)) (then (return)))
    (local.set $a (v128.load (local.get $p)))
    (local.set $b (v128.load offset=16 (local.get $p)))
    (local.set $c (v128.load offset=32 (local.get $p)))
    (loop $loop
      (local.set $d (v128.load offset=48 (local.get $p)))
      (local.set $acc (f32x4.mul (local.get $k0) (f32x4.add (local.get $a) (local.get $d))))
      (local.set $acc (f32x4.add (local.get $acc) (f32x4.mul (local.get $k1) (f32x4.add (v128.load offset=4 (local.get $p)) (v128.load offset=44 (local.get $p))))))
      (local.set $acc (f32x4.add (local.get $acc) (f32x4.mul (local.get $k2) (f32x4.add (v128.load offset=8 (local.get $p)) (v128.load offset=40 (local.get $p))))))
      (local.set $acc (f32x4.add (local.get $acc) (f32x4.mul (local.get $k3) (f32x4.add (v128.load offset=12 (local.get $p)) (v128.load offset=36 (local.get $p))))))
      (local.set $acc (f32x4.add (local.get $acc) (f32x4.mul (local.get $k4) (f32x4.add (local.get $b) (local.get $c)))))
      (local.set $acc (f32x4.add (local.get $acc) (f32x4.mul (local.get $k5) (f32x4.add (v128.load offset=20 (local.get $p)) (v128.load offset=28 (local.get $p))))))
      (local.set $acc (f32x4.add (local.get $acc) (f32x4.mul (local.get $k6) (v128.load offset=24 (local.get $p)))))
      (v128.store (local.get $dst) (local.get $acc))
      (local.set $p (i32.add (local.get $p) (i32.const 16)))
      (local.set $a (local.get $b))
      (local.set $b (local.get $c))
      (local.set $c (local.get $d))
      (local.set $dst (i32.add (local.get $dst) (i32.const 16)))
      (br_if $loop (i32.gt_s (local.tee $w (i32.sub (local.get $w) (i32.const 4))) (i32.const 0)))))

  (func $refl (param $i i32) (param $n i32) (result i32)
    (if (result i32) (i32.lt_s (local.get $i) (i32.const 0))
      (then (i32.sub (i32.const 0) (local.get $i)))
      (else
        (if (result i32) (i32.ge_s (local.get $i) (local.get $n))
          (then (i32.sub (i32.sub (i32.shl (local.get $n) (i32.const 1)) (i32.const 2)) (local.get $i)))
          (else (local.get $i))))))

  (func $prep_band_row
    (param $w i32) (param $gRef i32) (param $gTest i32) (param $exRef i32) (param $exTest i32)
    (param $diffRow0 i32) (param $minRow0 i32) (param $hBlurRing0 i32)
    (param $yh i32) (param $rowPitch i32) (param $skipBlur i32) (param $cfg i32)
    (local $x i32) (local $off i32) (local $cBase i32) (local $c i32) (local $hSlotOff i32)
    (local $lr v128) (local $lt v128) (local $invLr v128) (local $invLt v128)
    (local $ind v128) (local $idx v128) (local $fr v128)
    (local $lMin v128) (local $lInv v128) (local $lim v128)
    (local $sGain v128) (local $rp v128) (local $tp v128)
    (local.set $lMin (v128.load32_splat offset=12424 (local.get $cfg)))
    (local.set $lInv (v128.load32_splat offset=12428 (local.get $cfg)))
    (local.set $lim (f32x4.splat (f32.const 1000.0)))
    (local.set $cBase (i32.add (local.get $cfg) (i32.const 13312)))
    (block $done (loop $loop
      (br_if $done (i32.ge_s (local.get $x) (local.get $w)))
      (local.set $off (i32.shl (local.get $x) (i32.const 2)))
      (local.set $lr (f32x4.max (v128.load (i32.add (local.get $exRef) (local.get $off))) (f32x4.splat (f32.const 0.01))))
      (local.set $lt (f32x4.max (v128.load (i32.add (local.get $exTest) (local.get $off))) (f32x4.splat (f32.const 0.01))))
      (local.set $invLr (f32x4.div (f32x4.splat (f32.const 1.0)) (local.get $lr)))
      (local.set $invLt (f32x4.div (f32x4.splat (f32.const 1.0)) (local.get $lt)))
      (local.set $ind (f32x4.mul (f32x4.sub (call $log2_v4 (local.get $lr)) (local.get $lMin)) (local.get $lInv)))
      (local.set $ind (f32x4.min (f32x4.max (local.get $ind) (f32x4.splat (f32.const 0.0))) (f32x4.splat (f32.const 31.0))))
      (local.set $idx (i32x4.trunc_sat_f32x4_s (local.get $ind)))
      (local.set $fr (f32x4.sub (local.get $ind) (f32x4.convert_i32x4_s (local.get $idx))))
      (local.set $idx (i32x4.shl (local.get $idx) (i32.const 3)))
      (local.set $c (i32.const 0))
      (loop $ch
        (local.set $sGain (call $csf_gather4 (i32.add (local.get $cBase) (i32.mul (local.get $c) (i32.const 264))) (local.get $idx) (local.get $fr)))
        (local.set $rp (f32x4.mul (local.get $sGain)
          (f32x4.min (f32x4.mul (f32x4.sub
            (v128.load (i32.add (i32.add (local.get $gRef) (i32.mul (local.get $c) (local.get $rowPitch))) (local.get $off)))
            (v128.load (i32.add (i32.add (local.get $exRef) (i32.mul (local.get $c) (local.get $rowPitch))) (local.get $off))))
            (local.get $invLr)) (local.get $lim))))
        (local.set $tp (f32x4.mul (local.get $sGain)
          (f32x4.min (f32x4.mul (f32x4.sub
            (v128.load (i32.add (i32.add (local.get $gTest) (i32.mul (local.get $c) (local.get $rowPitch))) (local.get $off)))
            (v128.load (i32.add (i32.add (local.get $exTest) (i32.mul (local.get $c) (local.get $rowPitch))) (local.get $off))))
            (local.get $invLt)) (local.get $lim))))
        (v128.store (i32.add (i32.add (local.get $diffRow0) (i32.mul (local.get $c) (i32.mul (i32.const 8) (local.get $rowPitch)))) (local.get $off))
          (f32x4.abs (f32x4.sub (local.get $tp) (local.get $rp))))
        (v128.store (i32.add (i32.add (local.get $minRow0) (i32.mul (local.get $c) (local.get $rowPitch))) (local.get $off))
          (f32x4.min (f32x4.abs (local.get $tp)) (f32x4.abs (local.get $rp))))
        (br_if $ch (i32.lt_s (local.tee $c (i32.add (local.get $c) (i32.const 1))) (i32.const 3))))
      (local.set $x (i32.add (local.get $x) (i32.const 4)))
      (br $loop)))
    (local.set $hSlotOff (i32.mul (i32.and (local.get $yh) (i32.const 15)) (local.get $rowPitch)))
    (local.set $c (i32.const 0))
    (loop $blurCh
      (if (local.get $skipBlur)
        (then
          (memory.copy
            (i32.add (i32.add (local.get $hBlurRing0) (i32.mul (local.get $c) (i32.mul (i32.const 16) (local.get $rowPitch)))) (local.get $hSlotOff))
            (i32.add (local.get $minRow0) (i32.mul (local.get $c) (local.get $rowPitch)))
            (i32.shl (i32.and (i32.add (local.get $w) (i32.const 3)) (i32.const -4)) (i32.const 2))))
        (else
          (call $pu_blur_h_row
            (i32.add (local.get $minRow0) (i32.mul (local.get $c) (local.get $rowPitch)))
            (i32.add (i32.add (local.get $hBlurRing0) (i32.mul (local.get $c) (i32.mul (i32.const 16) (local.get $rowPitch)))) (local.get $hSlotOff))
            (local.get $w) (local.get $cfg))))
      (br_if $blurCh (i32.lt_s (local.tee $c (i32.add (local.get $c) (i32.const 1))) (i32.const 3)))))

  (func $finish_band_row
    (param $w i32) (param $h i32) (param $y i32) (param $diffRing0 i32) (param $hBlurRing0 i32)
    (param $cqRow0 i32) (param $rowPitch i32) (param $skipBlur i32) (param $cfg i32)
    (local $bytes i32) (local $centerOff i32) (local $c i32) (local $ringBytes i32) (local $ringCh i32) (local $dstCh i32) (local $off i32)
    (local $u0 i32) (local $l0 i32) (local $u1 i32) (local $l1 i32) (local $u2 i32) (local $l2 i32)
    (local $u3 i32) (local $l3 i32) (local $u4 i32) (local $l4 i32) (local $u5 i32) (local $l5 i32) (local $ctr i32)
    (local $rOff i32) (local $x i32) (local $vecW i32) (local $diffSlot i32) (local $dPtr i32) (local $tap i32)
    (local $k0 v128) (local $k1 v128) (local $k2 v128) (local $k3 v128) (local $k4 v128) (local $k5 v128) (local $k6 v128)
    (local $mcScale v128) (local $qExp v128) (local $qEps v128)
    (local $pExp v128) (local $pEps v128) (local $dMax v128) (local $one v128) (local $eps v128) (local $eps2 v128)
    (local $x00 v128) (local $x10 v128) (local $x20 v128) (local $x01 v128) (local $x11 v128) (local $x21 v128) (local $x02 v128) (local $x12 v128) (local $x22 v128)
    (local $cq0 v128) (local $cq1 v128) (local $cq2 v128) (local $m v128) (local $du v128) (local $dv v128) (local $de v128) (local $sp2 v128)
    (local $sum0 v128) (local $sum1 v128) (local $sum2 v128)
    (local $tailSum f64)
    (local.set $bytes (i32.shl (i32.and (i32.add (local.get $w) (i32.const 3)) (i32.const -4)) (i32.const 2)))
    (local.set $ringBytes (i32.mul (i32.const 16) (local.get $rowPitch)))
    (local.set $centerOff (i32.mul (i32.and (local.get $y) (i32.const 15)) (local.get $rowPitch)))
    (local.set $mcScale (v128.load32_splat offset=12432 (local.get $cfg)))
    (if (i32.eqz (local.get $skipBlur))
      (then
        (local.set $u0 (i32.const 0))
        (loop $locateRows
          (local.set $l0 (i32.sub (i32.const 6) (local.get $u0)))
          (local.set $tap (i32.add (local.get $cfg) (i32.shl (local.get $u0) (i32.const 3))))
          (i32.store offset=13056 (local.get $tap)
            (i32.mul (i32.and (call $refl (i32.sub (local.get $y) (local.get $l0)) (local.get $h)) (i32.const 15)) (local.get $rowPitch)))
          (i32.store offset=13060 (local.get $tap)
            (i32.mul (i32.and (call $refl (i32.add (local.get $y) (local.get $l0)) (local.get $h)) (i32.const 15)) (local.get $rowPitch)))
          (br_if $locateRows (i32.lt_s (local.tee $u0 (i32.add (local.get $u0) (i32.const 1))) (i32.const 6))))))
    (local.set $c (i32.const 0))
    (loop $vch
      (local.set $ringCh (i32.add (local.get $hBlurRing0) (i32.mul (local.get $c) (local.get $ringBytes))))
      (local.set $dstCh (i32.add (local.get $cqRow0) (i32.mul (local.get $c) (local.get $rowPitch))))
      (local.set $rOff (i32.add (local.get $cfg) (i32.shl (local.get $c) (i32.const 2))))
      (local.set $qExp (v128.load32_splat offset=12396 (local.get $rOff)))
      (local.set $qEps (v128.load32_splat offset=12408 (local.get $rOff)))
      (local.set $ctr (i32.add (local.get $ringCh) (local.get $centerOff)))
      (if (local.get $skipBlur)
        (then
          (local.set $off (i32.const 0))
          (loop $cp
            (local.set $dv (f32x4.mul (local.get $mcScale) (v128.load (i32.add (local.get $ctr) (local.get $off)))))
            (v128.store (i32.add (local.get $dstCh) (local.get $off))
              (call $safe_pow_v4 (f32x4.abs (local.get $dv)) (local.get $qExp) (local.get $qEps)))
            (br_if $cp (i32.lt_u (local.tee $off (i32.add (local.get $off) (i32.const 16))) (local.get $bytes)))))
        (else
          (local.set $k6 (v128.load32_splat offset=12312 (local.get $cfg)))
          (local.set $off (i32.const 0))
          (loop $init
            (v128.store (i32.add (local.get $dstCh) (local.get $off))
              (f32x4.mul (local.get $k6) (v128.load (i32.add (local.get $ctr) (local.get $off)))))
            (br_if $init (i32.lt_u (local.tee $off (i32.add (local.get $off) (i32.const 16))) (local.get $bytes))))
          (local.set $u0 (i32.const 0))
          (loop $taps
            (local.set $tap (i32.add (local.get $cfg) (i32.shl (local.get $u0) (i32.const 3))))
            (local.set $k0 (v128.load32_splat offset=12288 (i32.add (local.get $cfg) (i32.shl (local.get $u0) (i32.const 2)))))
            (local.set $u1 (i32.add (local.get $ringCh) (i32.load offset=13056 (local.get $tap))))
            (local.set $l1 (i32.add (local.get $ringCh) (i32.load offset=13060 (local.get $tap))))
            (local.set $off (i32.const 0))
            (loop $cols
              (v128.store (i32.add (local.get $dstCh) (local.get $off))
                (f32x4.add (v128.load (i32.add (local.get $dstCh) (local.get $off)))
                  (f32x4.mul (local.get $k0)
                    (f32x4.add (v128.load (i32.add (local.get $u1) (local.get $off)))
                               (v128.load (i32.add (local.get $l1) (local.get $off)))))))
              (br_if $cols (i32.lt_u (local.tee $off (i32.add (local.get $off) (i32.const 16))) (local.get $bytes))))
            (br_if $taps (i32.lt_u (local.tee $u0 (i32.add (local.get $u0) (i32.const 1))) (i32.const 6))))
          (local.set $off (i32.const 0))
          (loop $powLoop
            (local.set $dv (f32x4.mul (v128.load (i32.add (local.get $dstCh) (local.get $off))) (local.get $mcScale)))
            (v128.store (i32.add (local.get $dstCh) (local.get $off))
              (call $safe_pow_v4 (f32x4.abs (local.get $dv)) (local.get $qExp) (local.get $qEps)))
            (br_if $powLoop (i32.lt_u (local.tee $off (i32.add (local.get $off) (i32.const 16))) (local.get $bytes))))))
      (br_if $vch (i32.lt_s (local.tee $c (i32.add (local.get $c) (i32.const 1))) (i32.const 3))))

    (local.set $pExp (v128.load32_splat offset=12388 (local.get $cfg)))
    (local.set $pEps (v128.load32_splat offset=12392 (local.get $cfg)))
    (local.set $dMax (v128.load32_splat offset=12420 (local.get $cfg)))
    (local.set $one (f32x4.splat (f32.const 1.0)))
    (local.set $eps (f32x4.splat (f32.const 1e-5)))
    (local.set $eps2 (f32x4.splat (f32.const 1e-10)))
    (local.set $x00 (v128.load32_splat offset=12352 (local.get $cfg)))
    (local.set $x10 (v128.load32_splat offset=12364 (local.get $cfg)))
    (local.set $x20 (v128.load32_splat offset=12376 (local.get $cfg)))
    (local.set $x01 (v128.load32_splat offset=12356 (local.get $cfg)))
    (local.set $x11 (v128.load32_splat offset=12368 (local.get $cfg)))
    (local.set $x21 (v128.load32_splat offset=12380 (local.get $cfg)))
    (local.set $x02 (v128.load32_splat offset=12360 (local.get $cfg)))
    (local.set $x12 (v128.load32_splat offset=12372 (local.get $cfg)))
    (local.set $x22 (v128.load32_splat offset=12384 (local.get $cfg)))
    (local.set $diffSlot (i32.add (local.get $diffRing0) (i32.mul (i32.and (local.get $y) (i32.const 7)) (local.get $rowPitch))))
    (local.set $vecW (i32.and (local.get $w) (i32.const -4)))
    (local.set $sum0 (i32x4.splat (i32.const 0)))
    (local.set $sum1 (i32x4.splat (i32.const 0)))
    (local.set $sum2 (i32x4.splat (i32.const 0)))
    (local.set $x (i32.const 0))
    (block $vDone (loop $vLoop
      (br_if $vDone (i32.ge_s (local.get $x) (local.get $vecW)))
      (local.set $off (i32.shl (local.get $x) (i32.const 2)))
      (local.set $cq0 (v128.load (i32.add (local.get $cqRow0) (local.get $off))))
      (local.set $cq1 (v128.load (i32.add (i32.add (local.get $cqRow0) (local.get $rowPitch)) (local.get $off))))
      (local.set $cq2 (v128.load (i32.add (i32.add (local.get $cqRow0) (i32.shl (local.get $rowPitch) (i32.const 1))) (local.get $off))))

      ;; Channel 0
      (local.set $m (f32x4.add (f32x4.add
        (f32x4.mul (local.get $cq0) (local.get $x00))
        (f32x4.mul (local.get $cq1) (local.get $x10)))
        (f32x4.mul (local.get $cq2) (local.get $x20))))
      (local.set $du (f32x4.div
        (call $safe_pow_v4 (v128.load (i32.add (local.get $diffSlot) (local.get $off))) (local.get $pExp) (local.get $pEps))
        (f32x4.add (local.get $one) (local.get $m))))
      (local.set $dv (f32x4.div (f32x4.mul (local.get $dMax) (local.get $du)) (f32x4.add (local.get $dMax) (local.get $du))))
      (local.set $de (f32x4.add (local.get $dv) (local.get $eps)))
      (local.set $sp2 (f32x4.max (f32x4.sub (f32x4.mul (local.get $de) (local.get $de)) (local.get $eps2)) (f32x4.splat (f32.const 0.0))))
      (local.set $sum0 (f64x2.add (local.get $sum0)
        (f64x2.add (f64x2.promote_low_f32x4 (local.get $sp2))
                   (f64x2.promote_low_f32x4 (i8x16.shuffle 8 9 10 11 12 13 14 15 0 1 2 3 4 5 6 7 (local.get $sp2) (local.get $sp2))))))

      ;; Channel 1
      (local.set $m (f32x4.add (f32x4.add
        (f32x4.mul (local.get $cq0) (local.get $x01))
        (f32x4.mul (local.get $cq1) (local.get $x11)))
        (f32x4.mul (local.get $cq2) (local.get $x21))))
      (local.set $du (f32x4.div
        (call $safe_pow_v4 (v128.load (i32.add (i32.add (local.get $diffSlot) (i32.mul (i32.const 8) (local.get $rowPitch))) (local.get $off))) (local.get $pExp) (local.get $pEps))
        (f32x4.add (local.get $one) (local.get $m))))
      (local.set $dv (f32x4.div (f32x4.mul (local.get $dMax) (local.get $du)) (f32x4.add (local.get $dMax) (local.get $du))))
      (local.set $de (f32x4.add (local.get $dv) (local.get $eps)))
      (local.set $sp2 (f32x4.max (f32x4.sub (f32x4.mul (local.get $de) (local.get $de)) (local.get $eps2)) (f32x4.splat (f32.const 0.0))))
      (local.set $sum1 (f64x2.add (local.get $sum1)
        (f64x2.add (f64x2.promote_low_f32x4 (local.get $sp2))
                   (f64x2.promote_low_f32x4 (i8x16.shuffle 8 9 10 11 12 13 14 15 0 1 2 3 4 5 6 7 (local.get $sp2) (local.get $sp2))))))

      ;; Channel 2
      (local.set $m (f32x4.add (f32x4.add
        (f32x4.mul (local.get $cq0) (local.get $x02))
        (f32x4.mul (local.get $cq1) (local.get $x12)))
        (f32x4.mul (local.get $cq2) (local.get $x22))))
      (local.set $du (f32x4.div
        (call $safe_pow_v4 (v128.load (i32.add (i32.add (local.get $diffSlot) (i32.mul (i32.const 16) (local.get $rowPitch))) (local.get $off))) (local.get $pExp) (local.get $pEps))
        (f32x4.add (local.get $one) (local.get $m))))
      (local.set $dv (f32x4.div (f32x4.mul (local.get $dMax) (local.get $du)) (f32x4.add (local.get $dMax) (local.get $du))))
      (local.set $de (f32x4.add (local.get $dv) (local.get $eps)))
      (local.set $sp2 (f32x4.max (f32x4.sub (f32x4.mul (local.get $de) (local.get $de)) (local.get $eps2)) (f32x4.splat (f32.const 0.0))))
      (local.set $sum2 (f64x2.add (local.get $sum2)
        (f64x2.add (f64x2.promote_low_f32x4 (local.get $sp2))
                   (f64x2.promote_low_f32x4 (i8x16.shuffle 8 9 10 11 12 13 14 15 0 1 2 3 4 5 6 7 (local.get $sp2) (local.get $sp2))))))

      (local.set $x (i32.add (local.get $x) (i32.const 4)))
      (br $vLoop)))

    (f64.store offset=15360 (local.get $cfg)
      (f64.add (f64.load offset=15360 (local.get $cfg))
        (f64.add (f64x2.extract_lane 0 (local.get $sum0)) (f64x2.extract_lane 1 (local.get $sum0)))))
    (f64.store offset=15368 (local.get $cfg)
      (f64.add (f64.load offset=15368 (local.get $cfg))
        (f64.add (f64x2.extract_lane 0 (local.get $sum1)) (f64x2.extract_lane 1 (local.get $sum1)))))
    (f64.store offset=15376 (local.get $cfg)
      (f64.add (f64.load offset=15376 (local.get $cfg))
        (f64.add (f64x2.extract_lane 0 (local.get $sum2)) (f64x2.extract_lane 1 (local.get $sum2)))))

    ;; Handle remaining 1..3 columns when width is not a multiple of 4.
    (if (i32.lt_s (local.get $vecW) (local.get $w))
      (then
        (local.set $off (i32.shl (local.get $vecW) (i32.const 2)))
        (local.set $cq0 (v128.load (i32.add (local.get $cqRow0) (local.get $off))))
        (local.set $cq1 (v128.load (i32.add (i32.add (local.get $cqRow0) (local.get $rowPitch)) (local.get $off))))
        (local.set $cq2 (v128.load (i32.add (i32.add (local.get $cqRow0) (i32.shl (local.get $rowPitch) (i32.const 1))) (local.get $off))))
        (local.set $c (i32.const 0))
        (loop $tailCh
          (local.set $rOff (i32.add (local.get $cfg) (i32.shl (local.get $c) (i32.const 2))))
          (local.set $m (f32x4.add (f32x4.add
            (f32x4.mul (local.get $cq0) (v128.load32_splat offset=12352 (local.get $rOff)))
            (f32x4.mul (local.get $cq1) (v128.load32_splat offset=12364 (local.get $rOff))))
            (f32x4.mul (local.get $cq2) (v128.load32_splat offset=12376 (local.get $rOff)))))
          (local.set $dPtr (i32.add (i32.add (local.get $diffSlot) (i32.mul (local.get $c) (i32.mul (i32.const 8) (local.get $rowPitch)))) (local.get $off)))
          (local.set $du (f32x4.div
            (call $safe_pow_v4 (v128.load (local.get $dPtr)) (local.get $pExp) (local.get $pEps))
            (f32x4.add (local.get $one) (local.get $m))))
          (local.set $dv (f32x4.div (f32x4.mul (local.get $dMax) (local.get $du)) (f32x4.add (local.get $dMax) (local.get $du))))
          (local.set $de (f32x4.add (local.get $dv) (local.get $eps)))
          (local.set $sp2 (f32x4.max (f32x4.sub (f32x4.mul (local.get $de) (local.get $de)) (local.get $eps2)) (f32x4.splat (f32.const 0.0))))
          (local.set $tailSum (f64.promote_f32 (f32x4.extract_lane 0 (local.get $sp2))))
          (if (i32.gt_s (i32.sub (local.get $w) (local.get $vecW)) (i32.const 1))
            (then (local.set $tailSum (f64.add (local.get $tailSum) (f64.promote_f32 (f32x4.extract_lane 1 (local.get $sp2)))))))
          (if (i32.gt_s (i32.sub (local.get $w) (local.get $vecW)) (i32.const 2))
            (then (local.set $tailSum (f64.add (local.get $tailSum) (f64.promote_f32 (f32x4.extract_lane 2 (local.get $sp2)))))))
          (local.set $tap (i32.add (local.get $cfg) (i32.shl (local.get $c) (i32.const 3))))
          (f64.store offset=15360 (local.get $tap) (f64.add (f64.load offset=15360 (local.get $tap)) (local.get $tailSum)))
          (br_if $tailCh (i32.lt_s (local.tee $c (i32.add (local.get $c) (i32.const 1))) (i32.const 3)))))))

  (func (export "scoreBandStrip")
    (param $w i32) (param $h i32)
    (param $refPtr i32) (param $refKind i32) (param $refPlaneBytes i32) (param $refOriginRow i32)
    (param $testPtr i32) (param $testKind i32) (param $testPlaneBytes i32) (param $testOriginRow i32)
    (param $coarseRefPtr i32) (param $coarseTestPtr i32) (param $coarsePlaneBytes i32)
    (param $skipBlur i32) (param $cfg i32) (param $scratch i32) (param $y0 i32) (param $y1 i32)
    (local $wOut i32) (local $hOut i32) (local $rowPitch i32) (local $cPitch i32)
    (local $nextYh i32) (local $needYh i32) (local $y i32)
    (local $hBlurRing0 i32) (local $diffRing0 i32) (local $gRef i32) (local $gTest i32)
    (local $exRef i32) (local $exTest i32) (local $minRow0 i32) (local $cqRow0 i32) (local $tmpEV i32)
    (local.set $wOut (i32.shr_s (i32.add (local.get $w) (i32.const 1)) (i32.const 1)))
    (local.set $hOut (i32.shr_s (i32.add (local.get $h) (i32.const 1)) (i32.const 1)))
    (local.set $rowPitch (i32.shl (i32.and (i32.add (local.get $w) (i32.const 27)) (i32.const -4)) (i32.const 2)))
    (local.set $cPitch (i32.shl (i32.and (i32.add (local.get $wOut) (i32.const 19)) (i32.const -4)) (i32.const 2)))
    (local.set $hBlurRing0 (i32.add (local.get $scratch) (i32.const 64)))
    (local.set $diffRing0 (i32.add (local.get $hBlurRing0) (i32.mul (i32.const 48) (local.get $rowPitch))))
    (local.set $gRef (i32.add (local.get $diffRing0) (i32.mul (i32.const 24) (local.get $rowPitch))))
    (local.set $gTest (i32.add (local.get $gRef) (i32.mul (i32.const 3) (local.get $rowPitch))))
    (local.set $exRef (i32.add (local.get $gTest) (i32.mul (i32.const 3) (local.get $rowPitch))))
    (local.set $exTest (i32.add (local.get $exRef) (i32.mul (i32.const 3) (local.get $rowPitch))))
    (local.set $minRow0 (i32.add (local.get $exTest) (i32.mul (i32.const 3) (local.get $rowPitch))))
    (local.set $cqRow0 (i32.add (local.get $minRow0) (i32.mul (i32.const 3) (local.get $rowPitch))))
    (local.set $tmpEV (i32.add (local.get $cqRow0) (i32.mul (i32.const 3) (local.get $rowPitch))))

    (if (i32.eqz (local.get $y0))
      (then
        (i32.store (local.get $scratch) (i32.const 0))
        (v128.store offset=15360 (local.get $cfg) (i32x4.splat (i32.const 0)))
        (v128.store offset=15376 (local.get $cfg) (i32x4.splat (i32.const 0)))))
    (local.set $nextYh (i32.load (local.get $scratch)))
    (local.set $y (local.get $y0))
    (block $done (loop $rows
      (br_if $done (i32.ge_s (local.get $y) (local.get $y1)))
      (local.set $needYh (select (i32.add (local.get $y) (i32.const 1)) (i32.add (local.get $y) (i32.const 7)) (local.get $skipBlur)))
      (if (i32.gt_s (local.get $needYh) (local.get $h)) (then (local.set $needYh (local.get $h))))
      (block $prepDone (loop $prep
        (br_if $prepDone (i32.ge_s (local.get $nextYh) (local.get $needYh)))
        (call $expand_row3 (local.get $coarseRefPtr) (local.get $coarsePlaneBytes) (local.get $wOut) (local.get $hOut) (local.get $tmpEV)
          (local.get $exRef) (i32.add (local.get $exRef) (local.get $rowPitch)) (i32.add (local.get $exRef) (i32.shl (local.get $rowPitch) (i32.const 1)))
          (local.get $nextYh))
        (call $expand_row3 (local.get $coarseTestPtr) (local.get $coarsePlaneBytes) (local.get $wOut) (local.get $hOut) (local.get $tmpEV)
          (local.get $exTest) (i32.add (local.get $exTest) (local.get $rowPitch)) (i32.add (local.get $exTest) (i32.shl (local.get $rowPitch) (i32.const 1)))
          (local.get $nextYh))
        (call $load_fine_row (local.get $refPtr) (local.get $refKind) (local.get $refPlaneBytes) (local.get $w)
          (i32.sub (local.get $nextYh) (local.get $refOriginRow)) (local.get $cfg)
          (local.get $gRef) (i32.add (local.get $gRef) (local.get $rowPitch)) (i32.add (local.get $gRef) (i32.shl (local.get $rowPitch) (i32.const 1))))
        (call $load_fine_row (local.get $testPtr) (local.get $testKind) (local.get $testPlaneBytes) (local.get $w)
          (i32.sub (local.get $nextYh) (local.get $testOriginRow)) (local.get $cfg)
          (local.get $gTest) (i32.add (local.get $gTest) (local.get $rowPitch)) (i32.add (local.get $gTest) (i32.shl (local.get $rowPitch) (i32.const 1))))
        (call $prep_band_row (local.get $w) (local.get $gRef) (local.get $gTest) (local.get $exRef) (local.get $exTest)
          (i32.add (local.get $diffRing0) (i32.mul (i32.and (local.get $nextYh) (i32.const 7)) (local.get $rowPitch)))
          (local.get $minRow0) (local.get $hBlurRing0) (local.get $nextYh) (local.get $rowPitch) (local.get $skipBlur) (local.get $cfg))
        (local.set $nextYh (i32.add (local.get $nextYh) (i32.const 1)))
        (br $prep)))
      (call $finish_band_row (local.get $w) (local.get $h) (local.get $y)
        (local.get $diffRing0) (local.get $hBlurRing0) (local.get $cqRow0) (local.get $rowPitch) (local.get $skipBlur) (local.get $cfg))
      (local.set $y (i32.add (local.get $y) (i32.const 1)))
      (br $rows)))
    (i32.store (local.get $scratch) (local.get $nextYh)))
)`;

let cachedWasmModule = null;
let sharedWasmState = null;

function getCvvdpModule() {
  return cachedWasmModule ??= new WebAssembly.Module(compileWat(CVVDP_WAT));
}

function acquireWasmState(bytesNeeded) {
  const neededPages = Math.max(16, Math.ceil(bytesNeeded / 65536));
  if (!sharedWasmState) {
    const memory = new WebAssembly.Memory({initial: neededPages, maximum: Math.max(neededPages, 8192)});
    const exports = new WebAssembly.Instance(getCvvdpModule(), {env: {memory}}).exports;
    sharedWasmState = {
      memory,
      exports,
      u8: new Uint8Array(memory.buffer),
      f32: new Float32Array(memory.buffer),
      f64: new Float64Array(memory.buffer),
    };
    return sharedWasmState;
  }
  const curPages = sharedWasmState.memory.buffer.byteLength >>> 16;
  if (neededPages > curPages) {
    sharedWasmState.memory.grow(neededPages - curPages);
    sharedWasmState.u8 = new Uint8Array(sharedWasmState.memory.buffer);
    sharedWasmState.f32 = new Float32Array(sharedWasmState.memory.buffer);
    sharedWasmState.f64 = new Float64Array(sharedWasmState.memory.buffer);
  }
  return sharedWasmState;
}

function srgbToLinear(v) {
  return v > 0.04045 ? ((v + 0.055) / 1.055) ** 2.4 : v / 12.92;
}

function pqToLinear(v) {
  const n = 0.1593017578125, m = 78.84375, c1 = 0.8359375, c2 = 18.8515625, c3 = 18.6875;
  const imT = v <= 0 ? 0 : v ** (1 / m);
  const num = Math.max(0, imT - c1);
  return 10000 * ((num / (c2 - c3 * imT)) ** (1 / n));
}

function resolveDisplaySpec(displayOpt = 'standard_fhd', ppdOverride = null, models = DISPLAY_MODELS, colorSpaces = COLOR_SPACES) {
  const model = typeof displayOpt === 'string' ? models[displayOpt] : displayOpt;
  if (!model) throw new Error(`Unknown display model "${displayOpt}". Supported: ${Object.keys(models).join(', ')}`);
  const colorspaceName = model.colorspace ?? 'sRGB';
  const cs = colorSpaces[colorspaceName];
  if (!cs) throw new Error(`Unknown color space "${colorspaceName}"`);
  const eotf = model.EOTF ?? cs.EOTF;
  const yPeak = Number(model.max_luminance);
  const contrast = model.min_luminance != null ? yPeak / Number(model.min_luminance) : Number(model.contrast ?? 500);
  const eAmbient = Number(model.E_ambient ?? 0);
  const kRefl = Number(model.k_refl ?? 0.005);
  const exposure = Number(model.exposure ?? 1);
  const yBlack = yPeak / contrast;
  const yRefl = (eAmbient / Math.PI) * kRefl;
  const ppd = ppdOverride != null ? Number(ppdOverride) : computeDisplayPpd(model);
  const rgb2dkl = rgb2dklMatrix(colorspaceName, colorSpaces);
  return {name: typeof displayOpt === 'string' ? displayOpt : 'custom', colorspaceName, eotf, yPeak, contrast, eAmbient, kRefl, exposure, yBlack, yRefl, ppd, rgb2dkl};
}

function channelSampleToLum(v01, disp) {
  const vc = Math.max(0, Math.min(1, v01));
  if (disp.eotf === 'sRGB') {
    const lin = disp.exposure === 1 ? srgbToLinear(vc) : Math.max(0, Math.min(1, srgbToLinear(vc) * disp.exposure));
    return Math.fround((disp.yPeak - disp.yBlack) * lin + disp.yBlack + disp.yRefl);
  }
  if (disp.eotf === 'PQ') {
    const lin = Math.max(0.005, Math.min(disp.yPeak, pqToLinear(vc) * disp.exposure));
    return Math.fround(lin + disp.yBlack + disp.yRefl);
  }
  if (disp.eotf === 'linear') {
    const lin = Math.max(Math.max(0.005, disp.yBlack), Math.min(disp.yPeak, v01 * disp.exposure));
    return Math.fround(lin + disp.yRefl);
  }
  const gamma = Number(disp.eotf);
  if (Number.isFinite(gamma)) {
    const lin = Math.max(0, Math.min(1, (vc ** gamma) * disp.exposure));
    return Math.fround((disp.yPeak - disp.yBlack) * lin + disp.yBlack + disp.yRefl);
  }
  throw new Error(`Unsupported separable EOTF: ${disp.eotf}`);
}

function writeWasmConfig(f32, disp, params, use8BitLut) {
  if (use8BitLut) {
    for (let i = 0; i < 256; i++) {
      const lum = channelSampleToLum(i / 255, disp);
      for (let k = 0; k < 3; k++) {
        const base = (k * 256 + i) * 4;
        f32[base] = Math.fround(disp.rgb2dkl[k] * lum);
        f32[base + 1] = Math.fround(disp.rgb2dkl[3 + k] * lum);
        f32[base + 2] = Math.fround(disp.rgb2dkl[6 + k] * lum);
        f32[base + 3] = 0;
      }
    }
  }
  const puK = params.puDilate === CVVDP_PARAMS.puDilate ? PU_KERNEL_7 : buildGaussian13(params.puDilate);
  for (let i = 0; i < 7; i++) f32[3072 + i] = puK[i];
  const xcm = params.xcmWeights;
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 3; c++) f32[3088 + r * 3 + c] = Math.fround(2 ** xcm[r * 4 + c]);
  }
  f32[3097] = Math.fround(params.maskP);
  f32[3098] = Math.fround(1e-5 ** params.maskP);
  for (let c = 0; c < 3; c++) {
    f32[3099 + c] = Math.fround(params.maskQ[c]);
    f32[3102 + c] = Math.fround(1e-5 ** params.maskQ[c]);
  }
  f32[3105] = Math.fround(10 ** params.dMax);
  f32[3106] = Math.fround(Math.log2(0.005));
  f32[3107] = Math.fround(31 / (Math.log2(10000) - Math.log2(0.005)));
  f32[3108] = Math.fround(10 ** params.maskC);
}

function stageGeneralDklRows(img, disp, isColor, f32, dstByteOffset, planeBytes, firstRow, endRow) {
  const {width, channels, data, depth} = img;
  const maxVal = depth === 16 ? 65535 : (depth === 8 ? 255 : 1);
  const invMax = 1 / maxVal;
  const m = disp.rgb2dkl;
  const p0 = dstByteOffset >> 2;
  const p1 = (dstByteOffset + planeBytes) >> 2;
  const p2 = (dstByteOffset + 2 * planeBytes) >> 2;
  const isHlg = disp.eotf === 'HLG';
  const hlgA = 0.17883277, hlgB = 1 - 4 * hlgA, hlgC = 0.5 - hlgA * Math.log(4 * hlgA);
  const hlgGamma = disp.yPeak > 1000
    ? 1.2 + 0.42 * Math.log10(disp.yPeak / 1000) - 0.07623 * Math.log10(Math.max(1e-6, disp.eAmbient) / 5)
    : 1.2;

  for (let y = firstRow; y < endRow; y++) {
    const outRow = (y - firstRow) * width;
    let inIdx = y * width * channels;
    for (let x = 0; x < width; x++, inIdx += channels) {
      if (!isColor) {
        const v = data[inIdx] * invMax;
        const lum = channelSampleToLum(v, disp);
        f32[p0 + outRow + x] = lum;
        f32[p1 + outRow + x] = lum;
        f32[p2 + outRow + x] = lum;
        continue;
      }
      const vr = data[inIdx] * invMax;
      const vg = channels >= 3 ? data[inIdx + 1] * invMax : vr;
      const vb = channels >= 3 ? data[inIdx + 2] * invMax : vr;
      let yr, yg, yb;
      if (isHlg) {
        const cr = Math.max(0, Math.min(1, vr)), cg = Math.max(0, Math.min(1, vg)), cb = Math.max(0, Math.min(1, vb));
        const sr = cr <= 0.5 ? (cr * cr) / 3 : (Math.exp((cr - hlgC) / hlgA) + hlgB) / 12;
        const sg = cg <= 0.5 ? (cg * cg) / 3 : (Math.exp((cg - hlgC) / hlgA) + hlgB) / 12;
        const sb = cb <= 0.5 ? (cb * cb) / 3 : (Math.exp((cb - hlgC) / hlgA) + hlgB) / 12;
        const ys = 0.2627 * sr + 0.6780 * sg + 0.0593 * sb;
        const gain = ys > 0 ? ys ** (hlgGamma - 1) : 0;
        const lr = disp.exposure === 1 ? sr * gain : Math.max(0, Math.min(1, sr * gain * disp.exposure));
        const lg = disp.exposure === 1 ? sg * gain : Math.max(0, Math.min(1, sg * gain * disp.exposure));
        const lb = disp.exposure === 1 ? sb * gain : Math.max(0, Math.min(1, sb * gain * disp.exposure));
        yr = Math.fround((disp.yPeak - disp.yBlack) * lr + disp.yBlack + disp.yRefl);
        yg = Math.fround((disp.yPeak - disp.yBlack) * lg + disp.yBlack + disp.yRefl);
        yb = Math.fround((disp.yPeak - disp.yBlack) * lb + disp.yBlack + disp.yRefl);
      } else {
        yr = channelSampleToLum(vr, disp);
        yg = channelSampleToLum(vg, disp);
        yb = channelSampleToLum(vb, disp);
      }
      f32[p0 + outRow + x] = Math.fround(Math.fround(Math.fround(yr * m[0]) + Math.fround(yg * m[1])) + Math.fround(yb * m[2]));
      f32[p1 + outRow + x] = Math.fround(Math.fround(Math.fround(yr * m[3]) + Math.fround(yg * m[4])) + Math.fround(yb * m[5]));
      f32[p2 + outRow + x] = Math.fround(Math.fround(Math.fround(yr * m[6]) + Math.fround(yg * m[7])) + Math.fround(yb * m[8]));
    }
  }
}

function safePowF32(x, p) {
  const eps = Math.fround(1e-5);
  return Math.fround(Math.fround((Math.fround(x + eps)) ** p) - Math.fround(eps ** p));
}

function lpNorm1DF32(arr, p, normalize = false) {
  const n = normalize ? arr.length : 1;
  let s = 0;
  for (let i = 0; i < arr.length; i++) s = Math.fround(s + safePowF32(arr[i], p));
  return safePowF32(Math.fround(s / n), 1 / p);
}

const align16 = n => (n + 15) & ~15;

function normalizeInputImage(img) {
  if (!img || !Number.isSafeInteger(img.width) || !Number.isSafeInteger(img.height) || img.width <= 0 || img.height <= 0) {
    throw new TypeError('Image requires positive integer width and height');
  }
  const depth = img.depth ?? (img.data instanceof Uint16Array ? 16 : img.data instanceof Float32Array ? 32 : 8);
  const channels = img.channels ?? Math.round(img.data.length / (img.width * img.height));
  if (![1, 2, 3, 4].includes(channels) || img.data.length < img.width * img.height * channels) {
    throw new TypeError(`Unsupported channel layout: channels=${channels}, length=${img.data?.length}`);
  }
  const effChannels = channels === 2 ? 1 : (channels === 4 ? 3 : channels);
  return {width: img.width, height: img.height, depth, channels, effChannels, data: img.data};
}

export function scoreStill(refInput, testInput, {
  display = 'standard_fhd',
  ppd = null,
  djxl = process.env.JXL_DJXL ?? null,
  configPaths = [],
} = {}) {
  const refImg = normalizeInputImage(isImageObject(refInput) ? refInput : decodeImageInput(refInput, djxl));
  const testImg = normalizeInputImage(isImageObject(testInput) ? testInput : decodeImageInput(testInput, djxl));
  if (refImg.width !== testImg.width || refImg.height !== testImg.height) {
    throw new RangeError(`Reference (${refImg.width}x${refImg.height}) and test (${testImg.width}x${testImg.height}) dimensions differ`);
  }
  const width = refImg.width, height = refImg.height;
  const {models, colorSpaces, params} = loadConfigOverrides(configPaths);
  const disp = resolveDisplaySpec(display, ppd, models, colorSpaces);
  const isColor = !(refImg.effChannels === 1 && testImg.effChannels === 1);
  const canLutRef = isColor && refImg.depth === 8 && (refImg.channels === 3 || refImg.channels === 4) && disp.eotf !== 'HLG' && disp.eotf !== 'linear';
  const canLutTest = isColor && testImg.depth === 8 && (testImg.channels === 3 || testImg.channels === 4) && disp.eotf !== 'HLG' && disp.eotf !== 'linear';

  const {pyrHeight, bandCount, bandFreqs, shapes} = planCvvdpPyramid(width, height, disp.ppd);
  const stripOutRows = 64;
  const maxStageRows = Math.min(height, Math.max(stripOutRows * 2 + 4, stripOutRows + 8));

  const CFG_BASE = 0;
  const CFG_SIZE = 16384;
  let cursor = CFG_SIZE;
  const take = bytes => { const at = cursor; cursor += align16(bytes + 64); return at; };

  const refKind0 = canLutRef ? refImg.channels : 1;
  const testKind0 = canLutTest ? testImg.channels : 1;
  const refStagePlaneBytes = width * maxStageRows * 4;
  const testStagePlaneBytes = width * maxStageRows * 4;
  const refStagePtr = take(canLutRef ? width * maxStageRows * refKind0 : refStagePlaneBytes * 3);
  const testStagePtr = take(canLutTest ? width * maxStageRows * testKind0 : testStagePlaneBytes * 3);

  const coarseRefPtrs = new Int32Array(bandCount);
  const coarseTestPtrs = new Int32Array(bandCount);
  const coarsePlaneBytes = new Int32Array(bandCount);
  for (let b = 1; b < bandCount; b++) {
    const [bh, bw] = shapes[b];
    const pBytes = align16(bh * bw * 4 + 32);
    coarsePlaneBytes[b] = pBytes;
    coarseRefPtrs[b] = take(pBytes * 3);
    coarseTestPtrs[b] = take(pBytes * 3);
  }
  if (pyrHeight === 0) {
    const pBytes = align16(height * width * 4 + 32);
    coarsePlaneBytes[0] = pBytes;
    coarseRefPtrs[0] = take(pBytes * 3);
    coarseTestPtrs[0] = take(pBytes * 3);
  }

  const rowPitch0 = (((width + 27) & ~3) * 4);
  const cPitch0 = (((((width + 1) >> 1) + 19) & ~3) * 4);
  const scratchBytes = 128 + 90 * rowPitch0 + cPitch0;
  const scratchPtr = take(scratchBytes);

  const {exports, u8, f32, f64} = acquireWasmState(cursor);
  writeWasmConfig(f32, disp, params, canLutRef || canLutTest);

  function stageInputRows(img, canLut, stagePtr, planeBytes, firstRow, endRow) {
    if (firstRow >= endRow) return;
    if (canLut) {
      const rowBytes = width * img.channels;
      const slice = img.data.subarray(firstRow * rowBytes, endRow * rowBytes);
      u8.set(new Uint8Array(slice.buffer, slice.byteOffset, slice.byteLength), stagePtr);
    } else {
      stageGeneralDklRows(img, disp, isColor, f32, stagePtr, planeBytes, firstRow, endRow);
    }
  }

  if (pyrHeight === 0) {
    stageGeneralDklRows(refImg, disp, isColor, f32, coarseRefPtrs[0], coarsePlaneBytes[0], 0, height);
    stageGeneralDklRows(testImg, disp, isColor, f32, coarseTestPtrs[0], coarsePlaneBytes[0], 0, height);
  } else {
    const [h1] = shapes[1];
    for (let cy0 = 0; cy0 < h1; cy0 += 32) {
      const cy1 = Math.min(h1, cy0 + 32);
      const inFirst = Math.max(0, 2 * cy0 - 2);
      const inEnd = Math.min(height, 2 * cy1 + 1);
      stageInputRows(refImg, canLutRef, refStagePtr, refStagePlaneBytes, inFirst, inEnd);
      exports.reduceStrip(width, height, refStagePtr, refKind0, refStagePlaneBytes, inFirst,
        coarseRefPtrs[1], coarsePlaneBytes[1], CFG_BASE, scratchPtr, cy0, cy1);
      stageInputRows(testImg, canLutTest, testStagePtr, testStagePlaneBytes, inFirst, inEnd);
      exports.reduceStrip(width, height, testStagePtr, testKind0, testStagePlaneBytes, inFirst,
        coarseTestPtrs[1], coarsePlaneBytes[1], CFG_BASE, scratchPtr, cy0, cy1);
    }
    for (let b = 1; b < pyrHeight; b++) {
      const [bh, bw] = shapes[b], [ch] = shapes[b + 1];
      exports.reduceStrip(bw, bh, coarseRefPtrs[b], 1, coarsePlaneBytes[b], 0,
        coarseRefPtrs[b + 1], coarsePlaneBytes[b + 1], CFG_BASE, scratchPtr, 0, ch);
      exports.reduceStrip(bw, bh, coarseTestPtrs[b], 1, coarsePlaneBytes[b], 0,
        coarseTestPtrs[b + 1], coarsePlaneBytes[b + 1], CFG_BASE, scratchPtr, 0, ch);
    }
  }

  const sensCorr = Math.fround(10 ** (params.sensitivityCorrection / 20));
  const chGain = [1.0, 1.45, 1.0];
  const LOG2_10 = Math.LOG2E * Math.LN10;
  const qPerCh = [new Float32Array(bandCount), new Float32Array(bandCount), new Float32Array(bandCount)];

  function installBandCsf(bb) {
    const curves = csfCurveLogS(bandFreqs[bb]);
    const bandMul = (bb > 0 && bb < pyrHeight) ? 2.0 : 1.0;
    for (let cc = 0; cc < 3; cc++) {
      const addLog2 = Math.log2(sensCorr * bandMul * chGain[cc]);
      const curve33 = new Float32Array(33);
      for (let i = 0; i < 32; i++) curve33[i] = Math.fround(curves[cc][i] * LOG2_10 + addLog2);
      curve33[32] = curve33[31];
      const baseF32 = (13312 + cc * 264) >> 2;
      for (let i = 0; i < 33; i++) {
        f32[baseF32 + 2 * i] = curve33[i];
        f32[baseF32 + 2 * i + 1] = i < 32 ? Math.fround(curve33[i + 1] - curve33[i]) : 0;
      }
    }
  }

  for (let bb = 0; bb < pyrHeight; bb++) {
    installBandCsf(bb);
    const [bh, bw] = shapes[bb];
    const skipBlur = (bh <= 6 || bw <= 6) ? 1 : 0;
    if (bb === 0) {
      let stagedUpTo = 0;
      for (let y0 = 0; y0 < bh; y0 += stripOutRows) {
        const y1 = Math.min(bh, y0 + stripOutRows);
        const needEnd = Math.min(bh, skipBlur ? y1 : y1 + 6);
        const originRow = stagedUpTo;
        stageInputRows(refImg, canLutRef, refStagePtr, refStagePlaneBytes, originRow, needEnd);
        stageInputRows(testImg, canLutTest, testStagePtr, testStagePlaneBytes, originRow, needEnd);
        exports.scoreBandStrip(
          bw, bh,
          refStagePtr, refKind0, refStagePlaneBytes, originRow,
          testStagePtr, testKind0, testStagePlaneBytes, originRow,
          coarseRefPtrs[1], coarseTestPtrs[1], coarsePlaneBytes[1],
          skipBlur, CFG_BASE, scratchPtr, y0, y1,
        );
        stagedUpTo = needEnd;
      }
    } else {
      exports.scoreBandStrip(
        bw, bh,
        coarseRefPtrs[bb], 1, coarsePlaneBytes[bb], 0,
        coarseTestPtrs[bb], 1, coarsePlaneBytes[bb], 0,
        coarseRefPtrs[bb + 1], coarseTestPtrs[bb + 1], coarsePlaneBytes[bb + 1],
        skipBlur, CFG_BASE, scratchPtr, 0, bh,
      );
    }
    const nPix = bh * bw;
    for (let cc = 0; cc < 3; cc++) {
      const meanSq = Math.fround(f64[(15360 >> 3) + cc] / nPix);
      qPerCh[cc][bb] = safePowF32(meanSq, 0.5);
    }
  }

  {
    const bb = pyrHeight;
    const [bbH, bbW] = shapes[bb];
    const bbN = bbH * bbW;
    const rBase = coarseRefPtrs[bb] >> 2;
    const tBase = coarseTestPtrs[bb] >> 2;
    const pStep = coarsePlaneBytes[bb] >> 2;
    let sumRefY = 0, sumTestY = 0;
    for (let i = 0; i < bbN; i++) {
      sumRefY += Math.max(f32[rBase + i], 0.01);
      sumTestY += Math.max(f32[tBase + i], 0.01);
    }
    const lBkgRef = Math.fround(sumRefY / bbN);
    const lBkgTest = Math.fround(sumTestY / bbN);
    const logLRef = Math.fround(Math.log10(lBkgRef));
    const {logL} = getCsfLut();
    const curves = csfCurveLogS(bandFreqs[bb]);
    const ind = Math.max(0, Math.min(31, (logLRef - logL[0]) / (logL[31] - logL[0]) * 31));
    const imin = Math.trunc(ind), imax = Math.min(31, imin + 1), ifrc = ind - imin;
    const bandMul = 1.0;

    for (let cc = 0; cc < 3; cc++) {
      const logSVal = curves[cc][imin] * (1 - ifrc) + curves[cc][imax] * ifrc;
      const S = Math.fround((10 ** logSVal) * sensCorr);
      let sSq = 0;
      const rcOff = rBase + cc * pStep, tcOff = tBase + cc * pStep;
      for (let i = 0; i < bbN; i++) {
        const cRef = Math.min(Math.fround(f32[rcOff + i] / lBkgRef), 1000.0) * bandMul;
        const cTest = Math.min(Math.fround(f32[tcOff + i] / lBkgTest), 1000.0) * bandMul;
        const D = Math.fround(Math.abs(Math.fround(cTest - cRef)) * S);
        const de = Math.fround(D + Math.fround(1e-5));
        sSq += Math.max(0, Math.fround(Math.fround(de * de) - Math.fround(1e-10)));
      }
      qPerCh[cc][bb] = safePowF32(Math.fround(sSq / bbN), 0.5);
    }
  }

  const chWeights = [1.0, params.chChromW, params.chChromW];
  const qSc = new Float32Array(3);
  for (let cc = 0; cc < 3; cc++) {
    const weighted = new Float32Array(bandCount);
    for (let b = 0; b < bandCount; b++) {
      const bw = b === pyrHeight ? params.basebandWeight[cc] : 1.0;
      weighted[b] = Math.fround(qPerCh[cc][b] * chWeights[cc] * bw);
    }
    qSc[cc] = lpNorm1DF32(weighted, params.betaSch, false);
  }
  const qTc = lpNorm1DF32(qSc, params.betaTch, false);
  const q = Math.fround(qTc * Math.fround(params.imageInt));
  const jodA = params.jodA, jodExp = params.jodExp;
  const jod = q <= 0.1
    ? 10.0 - jodA * (0.1 ** (jodExp - 1.0)) * q
    : 10.0 - jodA * (q ** jodExp);

  return {jod, q, qTc, qSc, qPerCh, width, height, ppd: disp.ppd, display: disp.name};
}

function isImageObject(x) {
  return x != null && typeof x === 'object' && !Buffer.isBuffer(x) && !(x instanceof Uint8Array) && 'width' in x && 'height' in x && 'data' in x;
}

const PNG_SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const ADAM7 = [
  [0, 0, 8, 8], [4, 0, 8, 8], [0, 4, 4, 8], [2, 0, 4, 4],
  [0, 2, 2, 4], [1, 0, 2, 2], [0, 1, 1, 2],
];

function unfilterScanlines(raw, offset, height, bpp, rowBits) {
  const stride = Math.ceil(rowBits / 8);
  const inBytes = (stride + 1) * height;
  const dstBytes = stride * height;
  const srcPtr = align16(dstBytes + 64);
  const {exports, u8} = acquireWasmState(srcPtr + inBytes + 64);
  u8.set(raw.subarray(offset, offset + inBytes), srcPtr);
  const consumed = exports.unfilterPng(srcPtr, 0, height, stride, bpp);
  const out = Buffer.from(u8.slice(0, dstBytes));
  return {out, nextOffset: offset + consumed, stride};
}

function unpackSubByteRow(rowBuf, width, depth) {
  const out = new Uint8Array(width);
  const mask = (1 << depth) - 1;
  const perByte = 8 / depth;
  for (let x = 0; x < width; x++) {
    const byte = rowBuf[(x / perByte) | 0];
    const shift = 8 - depth * ((x % perByte) + 1);
    out[x] = (byte >>> shift) & mask;
  }
  return out;
}

export function decodePngBytes(bytes) {
  const b = Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (b.length < 24 || !b.subarray(0, 8).equals(PNG_SIG)) throw new Error('Input is not a valid PNG');
  let pos = 8, width = 0, height = 0, depth = 0, colorType = 0, interlace = 0;
  let plte = null;
  const idat = [];
  while (pos + 8 <= b.length) {
    const len = b.readUInt32BE(pos);
    const name = b.toString('latin1', pos + 4, pos + 8);
    const body = b.subarray(pos + 8, pos + 8 + len);
    if (name === 'IHDR') {
      width = body.readUInt32BE(0);
      height = body.readUInt32BE(4);
      depth = body[8];
      colorType = body[9];
      interlace = body[12];
    } else if (name === 'PLTE') plte = body;
    else if (name === 'IDAT') idat.push(body);
    else if (name === 'IEND') break;
    pos += 12 + len;
  }
  const chMap = {0: 1, 2: 3, 3: 1, 4: 2, 6: 4};
  const rawCh = chMap[colorType];
  if (!rawCh || (interlace !== 0 && interlace !== 1)) {
    throw new Error(`Unsupported PNG format: colorType=${colorType}, depth=${depth}, interlace=${interlace}`);
  }
  const raw = inflateSync(idat.length === 1 ? idat[0] : Buffer.concat(idat));
  const bpp = Math.max(1, (rawCh * depth) >> 3);

  const decodePassToSamples = (passBuf, stride, pw, ph) => {
    if (depth === 8) return new Uint8Array(passBuf.buffer, passBuf.byteOffset, pw * ph * rawCh);
    if (depth === 16) {
      const u16 = new Uint16Array(pw * ph * rawCh);
      for (let i = 0; i < u16.length; i++) u16[i] = passBuf.readUInt16BE(i * 2);
      return u16;
    }
    const scale = colorType === 0 ? 255 / ((1 << depth) - 1) : 1;
    const u8 = new Uint8Array(pw * ph);
    for (let y = 0; y < ph; y++) {
      const vals = unpackSubByteRow(passBuf.subarray(y * stride, (y + 1) * stride), pw, depth);
      for (let x = 0; x < pw; x++) u8[y * pw + x] = colorType === 0 ? Math.round(vals[x] * scale) : vals[x];
    }
    return u8;
  };

  let samples;
  if (interlace === 0) {
    const {out, stride} = unfilterScanlines(raw, 0, height, bpp, width * rawCh * depth);
    samples = decodePassToSamples(out, stride, width, height);
  } else {
    samples = depth === 16 ? new Uint16Array(width * height * rawCh) : new Uint8Array(width * height * rawCh);
    let offset = 0;
    for (const [x0, y0, dx, dy] of ADAM7) {
      const pw = Math.ceil((width - x0) / dx), ph = Math.ceil((height - y0) / dy);
      if (pw <= 0 || ph <= 0) continue;
      const {out, nextOffset, stride} = unfilterScanlines(raw, offset, ph, bpp, pw * rawCh * depth);
      offset = nextOffset;
      const pSamples = decodePassToSamples(out, stride, pw, ph);
      for (let py = 0; py < ph; py++) {
        for (let px = 0; px < pw; px++) {
          const dstIdx = ((y0 + py * dy) * width + (x0 + px * dx)) * rawCh;
          const srcIdx = (py * pw + px) * rawCh;
          for (let c = 0; c < rawCh; c++) samples[dstIdx + c] = pSamples[srcIdx + c];
        }
      }
    }
  }

  if (colorType === 3) {
    if (!plte) throw new Error('Indexed PNG missing PLTE chunk');
    const rgb = new Uint8Array(width * height * 3);
    for (let i = 0; i < width * height; i++) {
      const idx = samples[i] * 3;
      rgb[i * 3] = plte[idx];
      rgb[i * 3 + 1] = plte[idx + 1];
      rgb[i * 3 + 2] = plte[idx + 2];
    }
    return {width, height, depth: 8, channels: 3, data: rgb};
  }
  return {width, height, depth: depth === 16 ? 16 : 8, channels: rawCh, data: samples};
}

function decodePnmBytes(bytes) {
  const b = Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (b[0] !== 0x50 || (b[1] !== 0x35 && b[1] !== 0x36)) throw new Error('Not a binary PNM (P5/P6)');
  const channels = b[1] === 0x36 ? 3 : 1;
  let pos = 2;
  const tokens = [];
  while (tokens.length < 3 && pos < b.length) {
    while (pos < b.length && (b[pos] <= 32 || b[pos] === 0x23)) {
      if (b[pos] === 0x23) while (pos < b.length && b[pos] !== 0x0a) pos++;
      else pos++;
    }
    let tok = '';
    while (pos < b.length && b[pos] > 32 && b[pos] !== 0x23) tok += String.fromCharCode(b[pos++]);
    if (tok) tokens.push(Number(tok));
  }
  pos++;
  const [width, height, maxVal] = tokens;
  if (maxVal <= 255) {
    const data = new Uint8Array(b.buffer, b.byteOffset + pos, width * height * channels);
    return {width, height, depth: 8, channels, data};
  }
  const count = width * height * channels;
  const u16 = new Uint16Array(count);
  for (let i = 0; i < count; i++) u16[i] = b.readUInt16BE(pos + i * 2);
  return {width, height, depth: 16, channels, data: u16};
}

function findDefaultDjxl() {
  const here = dirname(fileURLToPath(import.meta.url));
  const candidates = [
    process.env.JXL_DJXL,
    resolve(process.cwd(), 'libjxl-0.13.0/tools/djxl'),
    resolve(here, '../../../libjxl-0.13.0/tools/djxl'),
  ].filter(Boolean);
  for (const c of candidates) if (existsSync(c)) return c;
  return null;
}

export function decodeImageFile(filePath, djxlPath = null) {
  const ext = extname(filePath).toLowerCase();
  if (ext === '.jxl') {
    const djxl = djxlPath || findDefaultDjxl();
    if (!djxl) throw new Error(`Cannot decode "${filePath}": pass a decoded PNG/PPM or specify --djxl <path>`);
    const tmp = mkdtempSync(join(tmpdir(), 'cvvdp-jxl-'));
    try {
      const outPng = join(tmp, 'decoded.png');
      execFileSync(djxl, [filePath, outPng, '--quiet'], {stdio: 'pipe'});
      return decodePngBytes(readFileSync(outPng));
    } finally {
      rmSync(tmp, {recursive: true, force: true});
    }
  }
  const bytes = readFileSync(filePath);
  return decodeImageBytes(bytes);
}

export function decodeImageBytes(bytes) {
  const b = Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (b.length >= 8 && b.subarray(0, 8).equals(PNG_SIG)) return decodePngBytes(b);
  if (b.length >= 2 && b[0] === 0x50 && (b[1] === 0x35 || b[1] === 0x36)) return decodePnmBytes(b);
  throw new Error('Unsupported image buffer (expected PNG or binary PPM/PGM)');
}

function decodeImageInput(input, djxlPath) {
  if (typeof input === 'string') return decodeImageFile(input, djxlPath);
  if (Buffer.isBuffer(input) || input instanceof Uint8Array) return decodeImageBytes(input);
  throw new TypeError('Image input must be a file path, Buffer/Uint8Array, or {width, height, data}');
}

function printUsage(stream = process.stderr) {
  stream.write(
    'Usage: node repo/tools/cvvdp-still.mjs <reference> <test> [options]\n' +
    '       node repo/tools/cvvdp-still.mjs --ref <reference> --test <test> [options]\n\n' +
    'Options:\n' +
    '  -d, --display <name>      Display model (default: standard_fhd, or ? to list)\n' +
    '  --ppd, --pix-per-deg <n>  Override display pixels-per-degree\n' +
    '  -c, --config-paths <path> Optional JSON config file or folder override\n' +
    '  --djxl <path>             Optional djxl binary for .jxl inputs\n' +
    '  --digits <n>              Decimal digits in plain output (default: 4)\n' +
    '  --json                    Print JSON record with JOD, Q, dimensions and timing\n' +
    '  -q, --quiet               Print only the JOD number\n'
  );
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const argv = process.argv.slice(2);
  let refPath = null, testPath = null, display = 'standard_fhd', ppd = null, djxl = process.env.JXL_DJXL ?? null;
  let jsonOut = false, digits = 4;
  const configPaths = [];
  const positional = [];

  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '-h' || a === '--help') { printUsage(process.stdout); process.exit(0); }
    if (a === '--list-displays') { console.log(Object.keys(DISPLAY_MODELS).join('\n')); process.exit(0); }
    if ((a === '-r' || a === '--ref' || a === '--reference') && argv[i + 1]) refPath = argv[++i];
    else if ((a === '-t' || a === '--test' || a === '--distorted') && argv[i + 1]) testPath = argv[++i];
    else if ((a === '-d' || a === '--display') && argv[i + 1]) display = argv[++i];
    else if ((a === '--ppd' || a === '--pix-per-deg') && argv[i + 1]) ppd = Number(argv[++i]);
    else if ((a === '-c' || a === '--config-paths') && argv[i + 1]) configPaths.push(argv[++i]);
    else if (a === '--djxl' && argv[i + 1]) djxl = argv[++i];
    else if (a === '--digits' && argv[i + 1]) digits = Number(argv[++i]);
    else if (a === '--json') jsonOut = true;
    else if (a === '-q' || a === '--quiet') {   }
    else if (a.startsWith('-')) {
      console.error(`Unknown option: ${a}`);
      printUsage();
      process.exit(2);
    } else positional.push(a);
  }

  if (display === '?') {
    const {models} = loadConfigOverrides(configPaths);
    for (const [name, model] of Object.entries(models)) {
      console.log(`${name}\tppd=${computeDisplayPpd(model).toFixed(2)}\tLpeak=${model.max_luminance}`);
    }
    process.exit(0);
  }

  if (!refPath && positional.length >= 1) refPath = positional[0];
  if (!testPath && positional.length >= 2) testPath = positional[1];
  if (!refPath || !testPath || positional.length > 2) {
    printUsage();
    process.exit(2);
  }

  const t0 = process.hrtime.bigint();
  const refImg = decodeImageFile(refPath, djxl);
  const testImg = decodeImageFile(testPath, djxl);
  const tDecode = process.hrtime.bigint();
  const res = scoreStill(refImg, testImg, {display, ppd, djxl, configPaths});
  const tDone = process.hrtime.bigint();

  if (jsonOut) {
    console.log(JSON.stringify({
      metric: 'cvvdp',
      version: CVVDP_PARAMS.version,
      display: res.display,
      ppd: Number(res.ppd.toFixed(6)),
      width: res.width,
      height: res.height,
      jod: Number(res.jod.toFixed(6)),
      q: Number(res.q.toFixed(8)),
      scoreMs: Number(tDone - tDecode) / 1e6,
      totalMs: Number(tDone - t0) / 1e6,
    }));
  } else {
    console.log(res.jod.toFixed(digits));
  }
}
