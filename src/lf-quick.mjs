// SPDX-License-Identifier: MIT
import {BitWriter, complete} from './bits.mjs';
import {onCallEnd} from './call-scope.mjs';

const KEPT_BYTES = 8 << 20;
const planesHash = planes => {
  let h = 2166136261;
  for (const {w, h: ph, data} of planes) { h = Math.imul(h ^ w, 16777619); h = Math.imul(h ^ ph, 16777619); for (let i = 0; i < data.length; i++) h = Math.imul(h ^ data[i], 16777619); }
  return h >>> 0;
};
const samePlanes = (a, b) => a.length === b.length && a.every((p, i) => {
  const q = b[i];
  if (p.w !== q.w || p.h !== q.h || p.data.constructor !== q.data.constructor || p.data.length !== q.data.length) return false;
  for (let j = 0; j < p.data.length; j++) if (p.data[j] !== q.data[j]) return false;
  return true;
});
export function createQuickOrFixedLfCoder(quick, fixedDcSteps, stepped, own) {
  const kept = [];
  let hooked = false;
  const quickOrFixedLfCoder = /* @__PURE__ */ Object.freeze({
    *dcSteps(w, planes, plain, kernels) {
      const keep = !stepped(planes), hash = keep && planesHash(planes), hit = keep && kept.find(k => k.hash === hash && k.kernels === kernels && samePlanes(k.planes, planes));
      if (hit) { w.append(hit.bits); return; }
      const learnt = new BitWriter(256), fixed = new BitWriter(256);
      yield* own(planes, quick.dcSteps(learnt, planes, plain, kernels)); yield* own(planes, fixedDcSteps(fixed, planes, plain, kernels));
      const bits = learnt.bitLength <= fixed.bitLength ? learnt : fixed;
      w.append(bits);
      if (!keep) return;
      const copy = planes.map(({w, h, data}) => ({w, h, data: data.slice()}));
      if (!hooked) { hooked = true; onCallEnd(() => {}, () => { kept.length = 0; }); }
      kept.push({hash, kernels, planes: copy, bits, bytes: copy.reduce((s, p) => s + p.data.byteLength, 0)});
      for (let total = kept.reduce((s, k) => s + k.bytes, 0); total > KEPT_BYTES; ) total -= kept.shift().bytes;
    },
    dc: (w, planes, plain, kernels) => complete(quickOrFixedLfCoder.dcSteps(w, planes, plain, kernels)),
    metadata: quick.metadata,
    metadataSteps: quick.metadataSteps,
  });
  return quickOrFixedLfCoder;
}
