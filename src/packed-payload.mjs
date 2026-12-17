// SPDX-License-Identifier: MIT
export const lfSection = g => ({bytes: g.bytes.slice(0, g.at + 1), at: g.at, pending: g.pending, acc: g.acc, wide: !!g.wide});

const PLAIN_FIELD_KEYS = ['width', 'height', 'quantScale', 'adaptiveLFSmoothing', 'epf', 'epfIterations', 'xyb', 'ycbcr',
  'orientation', 'quantFieldBase', 'pooledField', 'modular16bit', 'level', 'useDCFrame',
  ...((typeof __RAPIER_JXL_TEACH__ === 'undefined' || __RAPIER_JXL_TEACH__ === true) ? ['teachMergedQuantField'] : [])];

export function serializePackedPicture(picture) {
  const raw = picture?._packedRaw;
  if (!raw || picture.alpha || picture.auxiliary || picture.extraChannels?.length || picture.placement) return null;
  if (raw.serialized) return raw.serialized;
  const fields = {};
  for (const k of PLAIN_FIELD_KEYS) if (raw.fields[k] !== undefined) fields[k] = raw.fields[k];
  if (typeof raw.fields.colorSpace === 'string') fields.colorSpace = raw.fields.colorSpace;
  if (raw.fields.quantFields) fields.quantFields = raw.fields.quantFields;
  if (raw.fields.sharpness) fields.sharpness = raw.fields.sharpness;
  if (raw.fields.cfl) fields.cfl = {width: raw.fields.cfl.width, x: raw.fields.cfl.x, b: raw.fields.cfl.b};
  if (raw.fields.gab) fields.gab = raw.fields.gab;
  const n = raw.blockRecords.length, blockMeta = new Int32Array(n * 4);
  for (let i = 0; i < n; i++) {
    const r = raw.blockRecords[i];
    blockMeta[i * 4] = r.id;
    blockMeta[i * 4 + 1] = r.bx;
    blockMeta[i * 4 + 2] = r.by;
    blockMeta[i * 4 + 3] = r.lumaAC ? 1 : 0;
  }
  const tables = raw.tables.map(t => t ? {w: t.w, h: t.h, planes: t.planes, ...(t.parameters && {parameters: t.parameters})} : null);
  const counts = Array.from({length: raw.counts.length}, (_, i) => raw.counts[i] ?? null);
  const components = raw.components.map(({h, v, stride: s, rows, quant}) => ({h, v, stride: s, rows, quant}));
  return raw.serialized = {packed: raw.packed, dc: raw.dc, at: raw.at, blockMeta, tables, fields, components, wide: raw.wide, counts, stride: raw.stride};
}
