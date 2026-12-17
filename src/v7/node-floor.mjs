// SPDX-License-Identifier: MIT
export const FLOOR = 'Use Node 22.3 or later.';
export const belowFloor = version => {
  const [major, minor] = version.split('.').map(Number);
  return !(major > 22 || major === 22 && minor >= 3);
};
export const realNode = () => {
  if (typeof EdgeRuntime === 'string' || globalThis.Deno || typeof globalThis.WebSocketPair === 'function') return null;
  try {
    const host = globalThis.process, versions = host?.versions;
    if (!versions?.node || versions.bun || versions.deno) return null;
    return {host, node: String(versions.node)};
  } catch { return null; }
};
export const oldNode = () => {
  const found = realNode();
  return found && belowFloor(found.node) ? found.node : null;
};
