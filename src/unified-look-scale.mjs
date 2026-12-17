// SPDX-License-Identifier: MIT
import {LOOK_SCALE} from './look-scale-data.mjs';
export const UNVALIDATED_UNIFIED_LOOK = /* @__PURE__ */ Object.freeze({
  id: 'unvalidated-historical-anchors', status: 'unvalidated',
  knots: /* @__PURE__ */ Object.freeze(/* @__PURE__ */ [
    [9.72, 84.132846075], [9.81, 85.82950024499999], [9.88, 87.88],
    [9.91, 88.9], [9.94, 89.93], [9.97, 91.98], [10, 100],
  ].map(row => Object.freeze(row))),
});

export function createUnifiedLookScale(config) {
  if (!config || !Array.isArray(config.knots) || config.knots.length < 2 ||
      typeof config.id !== 'string' || !config.id || !['unvalidated', 'calibrated'].includes(config.status))
    throw new TypeError('unified look: id, status and knots required');
  const knots = config.knots.map(row => {
    if (!Array.isArray(row) || row.length !== 2 || !row.every(Number.isFinite))
      throw new TypeError('unified look: finite [JOD, look] knots required');
    return Object.freeze([...row]);
  });
  for (let i = 1; i < knots.length; i++)
    if (!(knots[i][0] > knots[i - 1][0] && knots[i][1] > knots[i - 1][1]))
      throw new TypeError('unified look: both axes must increase strictly');
  if (knots.at(-1)[0] !== 10 || knots.at(-1)[1] !== 100)
    throw new TypeError('unified look: exact endpoint must be [10, 100]');
  const interpolate = (x, from, to) => {
    if (!Number.isFinite(x)) throw new TypeError('unified look: finite input required');
    let hi = 1;
    while (hi < knots.length - 1 && x > knots[hi][from]) hi++;
    const a = knots[hi - 1], b = knots[hi];
    if (x === a[from]) return a[to];
    if (x === b[from]) return b[to];
    const y = a[to] + (x - a[from]) * (b[to] - a[to]) / (b[from] - a[from]);
    return x > a[from] && x < b[from] ? Math.max(a[to], Math.min(b[to], y)) : y;
  };
  return Object.freeze({id: config.id, status: config.status, knots: Object.freeze(knots),
    toLook: jod => interpolate(jod, 0, 1), toJod: look => interpolate(look, 1, 0)});
}

export function fittedUnifiedLookScale(table = LOOK_SCALE) {
  const source = table?.source, digest = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
  if (table?.status !== 'fitted' || !digest(source?.scale) || !digest(source?.residuals) ||
      !Array.isArray(source.empty) || source.empty.length ||
      !['rebuild', 'floor', 'vuln', 'large', 'hard', 'region', 'wide', 'mosaic', 'slope'].every(group => {
        const pair = table.residuals?.[group];
        return Array.isArray(pair) && pair.length === 2 && pair.every(value => Number.isFinite(value) && value >= 0);
      })) throw new TypeError('unified look: complete fitted scale and residuals required');
  return createUnifiedLookScale({id: 'fitted:' + source.scale, status: 'calibrated', knots: table.knots});
}

let configured;
export function configuredUnifiedLookScale() {
  if (configured) return configured;
  const override = typeof __RAPIER_JXL_UNIFIED_LOOK__ !== 'undefined' && __RAPIER_JXL_UNIFIED_LOOK__;
  if (override && (typeof __RAPIER_JXL_S2_LOOK__ === 'undefined' || __RAPIER_JXL_S2_LOOK__ === false))
    throw new TypeError('unified look: research override cannot replace the low-effort fitted scale');
  return configured = override ? createUnifiedLookScale(override) : fittedUnifiedLookScale();
}
