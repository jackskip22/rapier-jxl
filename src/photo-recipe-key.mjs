import {chromaParity} from './photo-v6-settings.mjs';
// SPDX-License-Identifier: MIT
import {RECIPE_META} from './varblock-core.mjs';

const keyMemo = /* @__PURE__ */ new WeakMap(), objIds = /* @__PURE__ */ new WeakMap();
let nextObjId = 1;
const idOfObj = o => {
  if (!o || (typeof o !== 'object' && typeof o !== 'function')) return 0;
  let id = objIds.get(o);
  if (!id) objIds.set(o, id = nextObjId++);
  return id;
};
const f64Buf = /* @__PURE__ */ new ArrayBuffer(8), f64View = /* @__PURE__ */ new Float64Array(f64Buf), u32View = /* @__PURE__ */ new Uint32Array(f64Buf);

export function recipeKeyOf(image) {
  if (!image || typeof image !== 'object') return image;
  if (typeof image.coefficientRows === 'function' || image.lazyStrategy?.held?.()) return image.lookTag ?? image;
  const hit = keyMemo.get(image);
  if (hit !== undefined) return hit;
  let a = 0x243f6a88 | 0, b = 0x85a308d3 | 0, c = 0x13198a2e | 0, d = 0x03707344 | 0;
  const mix = x => {
    x |= 0;
    a = Math.imul(a ^ x, 0x9e3779b1);
    b = Math.imul(b ^ ((a >>> 15) | (a << 17)), 0x85ebca77);
    c = Math.imul(c ^ ((b >>> 13) | (b << 19)) ^ x, 0xc2b2ae3d);
    d = Math.imul(d ^ ((c >>> 16) | (c << 16)), 0x27d4eb2f);
  };
  const num = v => {
    if (v === 0) { mix(0); mix(0); return; }
    f64View[0] = v;
    mix(u32View[0]); mix(u32View[1]);
  };
  const str = s => {
    mix(s.length);
    for (let i = 0; i < s.length; i++) mix(s.charCodeAt(i));
  };
  const bytes = view => {
    const u8 = new Uint8Array(view.buffer, view.byteOffset, view.byteLength), n = u8.byteLength, w = n >> 2;
    mix(n);
    if ((u8.byteOffset & 3) === 0) {
      const u32 = new Uint32Array(view.buffer, view.byteOffset, w);
      for (let i = 0; i < w; i++) mix(u32[i]);
    } else {
      for (let i = 0; i < w * 4; i += 4) mix(u8[i] | (u8[i + 1] << 8) | (u8[i + 2] << 16) | (u8[i + 3] << 24));
    }
    for (let i = w * 4; i < n; i++) mix(u8[i]);
  };
  const val = v => {
    if (v === undefined) { mix(0x101); return; }
    if (v === null) { mix(0x102); return; }
    const t = typeof v;
    if (t === 'boolean') { mix(v ? 0x104 : 0x103); return; }
    if (t === 'number') { mix(0x105); num(v); return; }
    if (t === 'string') { mix(0x106); str(v); return; }
    if (ArrayBuffer.isView(v)) {
      mix(0x107);
      if (v instanceof Int32Array || v instanceof Uint32Array || v instanceof Int16Array || v instanceof Int8Array || v instanceof Uint8Array) {
        mix(v.length);
        for (let i = 0; i < v.length; i++) mix(v[i]);
      } else if (v instanceof Float64Array || v instanceof Float32Array) {
        mix(v.length);
        for (let i = 0; i < v.length; i++) num(v[i]);
      } else bytes(v);
      return;
    }
    if (Array.isArray(v)) {
      mix(0x108); mix(v.length);
      for (let i = 0; i < v.length; i++) val(v[i]);
      return;
    }
    if (t === 'object') {
      mix(0x109);
      const ks = Object.keys(v).sort();
      mix(ks.length);
      for (let i = 0; i < ks.length; i++) { str(ks[i]); val(v[ks[i]]); }
    }
  };
  const rec = image.recipe ?? image[RECIPE_META] ?? null;
  if (!rec && image.lazyStrategy) return image.lookTag ?? image;
  const src = rec ? rec.base : image;
  mix((image.width ?? src.width) | 0); mix((image.height ?? src.height) | 0); mix(image.quantScale ?? src.quantScale ?? 0);
  mix(((image.xyb ?? src.xyb) ? 1 : 0) | ((image.ycbcr ?? src.ycbcr) ? 2 : 0) |
    ((image.adaptiveLFSmoothing ?? src.adaptiveLFSmoothing) ? 4 : 0) | ((image.smoothDc ?? src.smoothDc) ? 8 : 0));
  num(image.epf ?? src.epf ?? 0); mix(image.epfIterations ?? src.epfIterations ?? 1);
  mix(image.orientation ?? src.orientation ?? 1); mix(image.upsampling ?? src.upsampling ?? 1);
  val(image.gab ?? src.gab); val(image.colorSpace ?? src.colorSpace); mix(idOfObj(image.alpha ?? src.alpha));
  const comps = image.components ?? src.components;
  mix(comps ? comps.length : 0);
  if (comps) for (let i = 0; i < comps.length; i++) {
    const cp = comps[i];
    mix(cp.h ?? 1); mix(cp.v ?? 1); mix(cp.stride | 0); mix(cp.rows | 0);
    val(cp.quant);
  }
  const qf = image.quantFields ?? src.quantFields;
  if (qf) { mix(image.quantFieldBase ?? src.quantFieldBase ?? 0); val(qf); } else mix(-1);
  val(image.sharpness ?? src.sharpness ?? null);
  const cfl = image.cfl ?? src.cfl;
  if (cfl) { mix(cfl.width | 0); val(cfl.x); val(cfl.b); } else mix(-2);
  if (rec) {
    mix(0x52454331);
    val(rec.gaborish ?? null);
    mix(idOfObj(src.sourceRgba ?? src));
    const lay = rec.layout;
    if (lay instanceof Int32Array) {
      mix((lay.length / 3) | 0);
      for (let i = 0; i < lay.length; i++) mix(lay[i]);
    } else {
      mix(lay.length);
      for (let i = 0; i < lay.length; i++) { const e = lay[i]; mix(e.id); mix(e.bx); mix(e.by); }
    }
    const o = rec.options ?? {};
    let dz = o.deadzoneMap ?? null;
    if (dz) {
      let allOne = true;
      for (let i = 0; i < dz.length; i++) if (dz[i] !== 1) { allOne = false; break; }
      if (allOne) dz = null;
    }
    val(o.deadzone ?? image.deadzone ?? src.deadzone ?? null);
    val(dz);
    mix((o.gentleChromaDz ? 1 : 0) | (o.maskChroma ? 2 : 0) | (o.compactDct8 ? 4 : 0) |
      (o.perceptual ? 8 : 0) | ((o.pooledField ?? image.pooledField ?? src.pooledField ?? o.teachMergedQuantField ?? image.teachMergedQuantField) ? 16 : 0));
    mix(chromaParity() && typeof o.gentleChromaDz === 'number' ? o.gentleChromaDz : 0);
    mix(o.compactDct8 ? (o.dct8Bands ?? 8) : 0);
    mix(o.tableBands ?? (o.perceptual ? 8 : 12));
    num(o.sizeScale ?? 1); num(o.smallScale ?? 1);
    val(o.lowScale ?? null);
    for (const k of ['model', 'ids', 'rate', 'lambda', 'weights', 'detailWeight', 'inhom', 'inhom32', 'calm32', 'zeroRate', 'largeTilt', 'smallChroma']) if (o[k] !== undefined) { str(k); val(o[k]); }
  } else if (image.strategyData) {
    mix(0x53545231);
    mix((image.pooledField || image.teachMergedQuantField) ? 1 : 0);
    const sd = image.strategyData;
    if (sd.tables) {
      mix(sd.tables.length);
      for (let t = 0; t < sd.tables.length; t++) {
        const tb = sd.tables[t];
        if (!tb) { mix(-1); continue; }
        mix(t); mix(tb.w | 0); mix(tb.h | 0);
        val(tb.parameters ? tb.parameters.weights : tb.planes);
      }
    } else mix(0);
    if (comps) for (let ch = 0; ch < comps.length; ch++) {
      const cp = comps[ch];
      if (cp.dc) val(cp.dc);
      else if (cp.coeffs) {
        const cells = (cp.stride | 0) * (cp.rows | 0);
        mix(cells);
        for (let i = 0; i < cells; i++) mix(cp.coeffs[i * 64]);
      }
    }
    if (sd.compact) { mix(1); val(sd.compact.meta); val(sd.compact.levels); }
    else if (sd.blocks) {
      mix(2); mix(sd.blocks.length);
      for (let i = 0; i < sd.blocks.length; i++) {
        const bl = sd.blocks[i];
        mix(bl.id); mix(bl.bx); mix(bl.by);
        val(bl.dc ?? null);
        val(bl.levels ?? bl.coeffs);
      }
    }
  } else if (comps) {
    mix(0x504c4e31);
    for (let ch = 0; ch < comps.length; ch++) {
      const cp = comps[ch];
      if (cp.packed) { mix(1); val(cp.packed.dc); val(cp.packed.at); val(cp.packed.levels); }
      else { mix(2); val(cp.dc ?? null); val(cp.coeffs); }
    }
  }
  const hex = u => (u >>> 0).toString(16).padStart(8, '0');
  const key = hex(a) + hex(b) + hex(c) + hex(d);
  keyMemo.set(image, key);
  return key;
}
