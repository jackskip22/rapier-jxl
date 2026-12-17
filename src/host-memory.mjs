// SPDX-License-Identifier: MIT
export function hostMemory() {
  let gigabytes;
  try { gigabytes = globalThis.navigator?.deviceMemory; } catch {}
  if (gigabytes > 0) return gigabytes * 2 ** 29;
  if (typeof EdgeRuntime === 'string') return Infinity;
  try {
    const constrained = globalThis.process?.constrainedMemory?.();
    if (constrained > 0 && constrained < Number.MAX_SAFE_INTEGER) return constrained;
    const os = globalThis.process?.getBuiltinModule?.('node:os');
    return os ? os.totalmem() : Infinity;
  } catch { return Infinity; }
}
