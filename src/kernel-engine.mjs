// SPDX-License-Identifier: MIT
import {wasmRequired} from './capture-wasm-error.mjs';
import {fault} from './fault.mjs';

const BLOCK = 524288, OUT = 3 * BLOCK, TMP = 4 * BLOCK, ROWS = 5 * BLOCK;
const BASES = ROWS + 4096, TABLES = BASES + 786432, CONSTANTS = TABLES + 81944, SRGB8 = CONSTANTS + 64;
export const KERNEL_ARENA = BASES + 1048576;

export function createKernelEngine(module, host = null) {
  let memory, base, exports;
  try {
    memory = host ? host.memory : new WebAssembly.Memory({initial: 64, maximum: 65536});
    base = host ? host.base : 0;
    exports = host?.exports || new WebAssembly.Instance(module(), {env: {memory}}).exports;
    exports.setBase(base);
  } catch (error) { throw error?.code === 'JXL_WASM' || error?.code === 'JXL_MEMORY' ? error : wasmRequired(error); }
  const outAt = base + OUT, tmpAt = base + TMP, rowsAt = base + ROWS;
  const tablesAt = base + TABLES, constAt = base + CONSTANTS, srgb8At = base + SRGB8, arenaAt = base + KERNEL_ARENA;
  const bases = new Map();
  let next = base + BASES;
  const engine = {...exports,
    memory, base, afv: base + 3540096, tmp: tmpAt, arena: arenaAt, args: arenaAt - 256,
    views() {
      const b = engine.buffer = memory.buffer;
      engine.u8 = new Uint8Array(b); engine.i8 = new Int8Array(b);
      engine.u32 = new Uint32Array(b); engine.i32 = new Int32Array(b); engine.f64 = new Float64Array(b);
      engine.constsF32 = new Float32Array(b, constAt, 15);
      engine.coefficients = [0, 1, 2].map(c => new Float64Array(b, base + c * BLOCK, 65536));
      engine.output = new Float64Array(b, outAt, 65536);
    },
    reserve(sizes, from) {
      host?.take?.();
      const err = msg => Object.assign(new RangeError(msg), {code: 'JXL_MEMORY'});
      let at = from === undefined ? (host ? Math.max(arenaAt, host.top()) : arenaAt) : from;
      if (!(Number.isSafeInteger(at) && at >= 0)) throw err('kernel memory: invalid start');
      const n = sizes.length, offsets = new Array(n);
      for (let i = 0; i < n; i++) {
        const s = sizes[i];
        if (!(Number.isSafeInteger(s) && s >= 0)) throw err('kernel memory: invalid size');
        offsets[i] = at;
        at += s + (-s & 15);
      }
      if (!(at <= 0x80000000)) throw err('kernel memory: over 2 GiB');
      if (at > memory.buffer.byteLength) {
        if (host) host.grow(at);
        else try { memory.grow(Math.ceil((at - memory.buffer.byteLength) / 65536)); }
        catch (cause) { throw Object.assign(err('kernel memory grow failed'), {cause}); }
        engine.views();
      }
      return offsets;
    },
    basis(n, values) {
      let at = bases.get(n);
      if (at === undefined) { bases.set(n, at = next); next += n * n * 8; engine.f64.set(values(), at / 8); }
      return at;
    },
    idct: (c, w, h, bx, by) => w === 8 && h === 8 ? exports.idct8(c, bx, outAt, tmpAt) : exports.idct(c, w, h, bx, by, outAt, tmpAt, rowsAt),
    store: (w, p, at, s, xs, ys) => exports.store(outAt, w, p.byteOffset + at * 4, s * 4, xs, ys),
    xyb(n, x, y, b, {root, bias, m}, rgba8 = null) {
      const c = engine.constsF32;
      c[0] = root[0]; c[1] = root[1]; c[2] = root[2];
      c[3] = bias[0]; c[4] = bias[1]; c[5] = bias[2];
      for (let i = 0; i < 9; i++) c[6 + i] = m[i];
      exports.xyb(n, x.byteOffset, y.byteOffset, b.byteOffset, constAt, rgba8 ? engine.srgb8Table() : 0, rgba8 ? rgba8.byteOffset : 0);
    },
    srgbTables() { if (!engine.tablesBuilt) { exports.srgbTables(tablesAt); engine.tablesBuilt = true; } return tablesAt; },
    srgb8Table() { if (!engine.srgb8Built) { if (exports.srgb8Build(srgb8At)) throw fault('JXL_INTERNAL', 'kernel-engine:srgb8'); engine.srgb8Built = true; } return srgb8At; },
    srgb: p => exports.srgb(p.length, p.byteOffset, engine.srgbTables()),
    srgb8: (n, r, g, b, out) => exports.srgb8(n, r.byteOffset, g.byteOffset, b.byteOffset, engine.srgb8Table(), out.byteOffset),
  };
  engine.views();
  return engine;
}
