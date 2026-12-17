// SPDX-License-Identifier: MIT
const stages = () => {
  if (!(typeof __RAPIER_JXL_STAGES__ !== 'undefined' && __RAPIER_JXL_STAGES__ === true)) return null;
  try { const t = globalThis.__RAPIER_JXL_STAGES; return t && typeof t === 'object' ? t : null; } catch { return null; }
};
export const tracing = () => (typeof __RAPIER_JXL_STAGES__ !== 'undefined' && __RAPIER_JXL_STAGES__ === true) && stages() !== null;
const cpuNow = () => {
  const fn = globalThis.process?.cpuUsage;
  if (typeof fn !== 'function') return 0;
  const u = fn();
  return (u.user + u.system) / 1000;
};
export const traced = !(typeof __RAPIER_JXL_STAGES__ !== 'undefined' && __RAPIER_JXL_STAGES__ === true) ? () => {} : function traced(name, ms, cpuMs = undefined) {
  const t = stages();
  if (!t) return;
  const e = t[name] ??= (t.__cpu ? {n: 0, ms: 0, cpuMs: 0} : {n: 0, ms: 0});
  e.n++; e.ms += ms;
  if (t.__cpu && cpuMs !== undefined) e.cpuMs = (e.cpuMs ?? 0) + cpuMs;
};
export const timed = !(typeof __RAPIER_JXL_STAGES__ !== 'undefined' && __RAPIER_JXL_STAGES__ === true) ? (_name, run) => run() : function timed(name, run) {
  const t = stages();
  if (!t) return run();
  const t0 = performance.now(), c0 = t.__cpu ? cpuNow() : 0;
  try { return run(); } finally { traced(name, performance.now() - t0, t.__cpu ? cpuNow() - c0 : undefined); }
};
export const timedSteps = !(typeof __RAPIER_JXL_STAGES__ !== 'undefined' && __RAPIER_JXL_STAGES__ === true) ? (_name, steps) => steps : function* timedSteps(name, steps) {
  const t = stages();
  if (!t) return yield* steps;
  const t0 = performance.now(), c0 = t.__cpu ? cpuNow() : 0;
  try { return yield* steps; } finally { traced(name, performance.now() - t0, t.__cpu ? cpuNow() - c0 : undefined); }
};
