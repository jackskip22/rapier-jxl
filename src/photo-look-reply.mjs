// SPDX-License-Identifier: MIT
const TYPES = {Float32Array, Float64Array, Uint8Array, Int32Array, Int16Array, Int8Array};
const typed = v => ArrayBuffer.isView(v) && !(v instanceof DataView);
export const sharedReply = bytes => new SharedArrayBuffer(Math.max(64, Math.ceil(bytes / 8) * 8));

export function writeReply(buffer, value) {
  const state = new Int32Array(buffer, 0, 2), arrays = [];
  let at = 0;
  const walk = v => {
    if (typed(v)) { const out = {$t: v.constructor.name, n: v.length, at}; arrays.push([v, at]); at += Math.ceil(v.byteLength / 8) * 8; return out; }
    if (Array.isArray(v)) return v.map(walk);
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x)]));
    return v;
  };
  let ok = value !== undefined;
  if (ok) {
    const header = new TextEncoder().encode(JSON.stringify(walk(value))), base = Math.ceil((8 + header.length) / 8) * 8;
    ok = base + at <= buffer.byteLength;
    if (ok) {
      new Uint8Array(buffer, 8, header.length).set(header);
      state[1] = header.length;
      for (const [v, off] of arrays) new Uint8Array(buffer, base + off, v.byteLength).set(new Uint8Array(v.buffer, v.byteOffset, v.byteLength));
    }
  }
  Atomics.store(state, 0, ok ? 1 : 2);
  Atomics.notify(state, 0);
}

export function readReply(buffer) {
  const state = new Int32Array(buffer, 0, 2), s = Atomics.load(state, 0);
  if (s !== 1) return s === 0 ? 0 : undefined;
  const header = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 8, state[1]).slice()));
  const base = Math.ceil((8 + state[1]) / 8) * 8;
  const back = v => {
    if (v && typeof v === 'object' && typeof v.$t === 'string') { const T = TYPES[v.$t], out = new T(v.n); out.set(new T(buffer, base + v.at, v.n)); return out; }
    if (Array.isArray(v)) return v.map(back);
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, back(x)]));
    return v;
  };
  return back(header);
}
