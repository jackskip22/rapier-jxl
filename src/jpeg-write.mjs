// SPDX-License-Identifier: MIT
import {ZIGZAG} from './jpeg-tables.mjs';

class Out {
  constructor() { this.data = new Uint8Array(1 << 16); this.n = 0; this.acc = 0; this.bits = 0; }
  byte(b) {
    if (this.n === this.data.length) { const grown = new Uint8Array(this.n * 2); grown.set(this.data); this.data = grown; }
    this.data[this.n++] = b;
  }
  raw(bytes) { for (const b of bytes) this.byte(b); }
  segment(marker, payload) { this.raw([0xFF, marker, (payload.length + 2) >> 8, (payload.length + 2) & 255]); this.raw(payload); }
  put(value, length) {
    this.acc = (this.acc << length) | (value & ((1 << length) - 1)); this.bits += length;
    while (this.bits >= 8) { this.bits -= 8; const b = (this.acc >> this.bits) & 255; this.byte(b); if (b === 255) this.byte(0); }
    this.acc &= (1 << this.bits) - 1;
  }
  flush() { if (this.bits) this.put(0x7F, 8 - this.bits); }
}

const size = v => 32 - Math.clz32(v < 0 ? -v : v);

function huffman(counts) {
  const freq = Float64Array.from(counts), codesize = new Int32Array(257), others = new Int32Array(257).fill(-1);
  freq[256] = 1;
  for (;;) {
    let c1 = -1, c2 = -1;
    for (let i = 0; i < 257; i++) if (freq[i] && (c1 < 0 || freq[i] <= freq[c1])) c1 = i;
    for (let i = 0; i < 257; i++) if (freq[i] && i !== c1 && (c2 < 0 || freq[i] <= freq[c2])) c2 = i;
    if (c2 < 0) break;
    freq[c1] += freq[c2]; freq[c2] = 0;
    codesize[c1]++; while (others[c1] >= 0) { c1 = others[c1]; codesize[c1]++; }
    others[c1] = c2;
    codesize[c2]++; while (others[c2] >= 0) { c2 = others[c2]; codesize[c2]++; }
  }
  const bits = new Int32Array(33);
  for (let i = 0; i < 257; i++) if (codesize[i]) bits[codesize[i]]++;
  for (let i = 32; i > 16; i--) while (bits[i] > 0) {
    let j = i - 2;
    while (!bits[j]) j--;
    bits[i] -= 2; bits[i - 1]++; bits[j + 1] += 2; bits[j]--;
  }
  let longest = 16;
  while (!bits[longest]) longest--;
  bits[longest]--;
  const symbols = [];
  for (let length = 1; length <= 32; length++) for (let s = 0; s < 256; s++) if (codesize[s] === length) symbols.push(s);
  const code = new Int32Array(256), length = new Int32Array(256);
  for (let len = 1, k = 0, next = 0; len <= 16; len++, next <<= 1) for (let i = 0; i < bits[len]; i++, k++) { code[symbols[k]] = next++; length[symbols[k]] = len; }
  return {payload: [...bits.subarray(1, 17), ...symbols], code, length};
}

function codeScan(scan, frame, symbol, put) {
  const {comps, ss, se, ah, al} = scan, preds = new Int32Array(comps.length);
  const slot = c => (c === frame.components[0] ? 0 : 1);
  let eobrun = 0, pending = [];
  const endRun = table => {
    if (!eobrun) return;
    const n = size(eobrun) - 1;
    symbol(table, n << 4); if (n) put(eobrun, n);
    eobrun = 0;
    for (const bit of pending) put(bit, 1);
    pending = [];
  };
  const block = (c, i, at) => {
    const co = c.coeffs;
    if (ss === 0) {
      if (ah) { put(co[at] >> al, 1); return; }
      const value = co[at] >> al, diff = value - preds[i], n = size(diff);
      preds[i] = value;
      symbol(slot(c), n); if (n) put(diff < 0 ? diff - 1 : diff, n);
      if (frame.progressive) return;
    }
    const table = 2 + slot(c), first = frame.progressive ? ss : 1, last = frame.progressive ? se : 63;
    let run = 0;
    if (!ah) {
      for (let k = first; k <= last; k++) {
        const v = co[at + ZIGZAG[k]], a = (v < 0 ? -v : v) >> al;
        if (!a) { run++; continue; }
        endRun(table);
        for (; run > 15; run -= 16) symbol(table, 0xF0);
        const n = size(a);
        symbol(table, (run << 4) | n); put(v < 0 ? ~a : a, n);
        run = 0;
      }
      if (run) {
        if (!frame.progressive) symbol(table, 0);
        else if (++eobrun === 0x7FFF) endRun(table);
      }
      return;
    }
    let lastNew = 0, held = [];
    for (let k = first; k <= last; k++) { const v = co[at + ZIGZAG[k]]; if (((v < 0 ? -v : v) >> al) === 1) lastNew = k; }
    for (let k = first; k <= last; k++) {
      const v = co[at + ZIGZAG[k]], a = (v < 0 ? -v : v) >> al;
      if (!a) { run++; continue; }
      for (; run > 15 && k <= lastNew; run -= 16) {
        endRun(table); symbol(table, 0xF0);
        for (const bit of held) put(bit, 1);
        held = [];
      }
      if (a > 1) { held.push(a & 1); continue; }
      endRun(table);
      symbol(table, (run << 4) | 1); put(v < 0 ? 0 : 1, 1);
      for (const bit of held) put(bit, 1);
      held = []; run = 0;
    }
    if (run || held.length) {
      pending.push(...held);
      if (++eobrun === 0x7FFF || pending.length > 937) endRun(table);
    }
  };
  if (comps.length === 1) {
    const c = comps[0];
    for (let by = 0; by < c.blocksH; by++) for (let bx = 0; bx < c.blocksW; bx++) block(c, 0, (by * c.stride + bx) * 64);
  } else {
    for (let my = 0; my < frame.mcusY; my++) for (let mx = 0; mx < frame.mcusX; mx++) comps.forEach((c, i) => {
      for (let v = 0; v < c.v; v++) for (let h = 0; h < c.h; h++) block(c, i, ((my * c.v + v) * c.stride + mx * c.h + h) * 64);
    });
  }
  endRun(2 + slot(comps[0]));
}

function scansOf(frame) {
  const all = frame.components, [y, cb, cr] = all, s = (comps, ss, se, ah, al) => ({comps, ss, se, ah, al});
  const together = all.length > 1 && all.reduce((n, c) => n + c.h * c.v, 0) <= 10;
  const dc = (ah, al) => together ? [s(all, 0, 0, ah, al)] : all.map(c => s([c], 0, 0, ah, al));
  if (!frame.progressive) return together ? [s(all, 0, 63, 0, 0)] : all.map(c => s([c], 0, 63, 0, 0));
  if (all.length === 1) return [...dc(0, 1), s([y], 1, 5, 0, 2), s([y], 6, 63, 0, 2), s([y], 1, 63, 2, 1), ...dc(1, 0), s([y], 1, 63, 1, 0)];
  return [...dc(0, 1), s([y], 1, 5, 0, 2), s([cr], 1, 63, 0, 1), s([cb], 1, 63, 0, 1), s([y], 6, 63, 0, 2), s([y], 1, 63, 2, 1),
    ...dc(1, 0), s([cr], 1, 63, 1, 0), s([cb], 1, 63, 1, 0), s([y], 1, 63, 1, 0)];
}

export function writeJPEG({width, height, components, markers = [], progressive = false}) {
  const hmax = Math.max(...components.map(c => c.h)), vmax = Math.max(...components.map(c => c.v));
  const frame = {components, progressive, mcusX: Math.ceil(width / (8 * hmax)), mcusY: Math.ceil(height / (8 * vmax))};
  const out = new Out();
  out.raw([0xFF, 0xD8]);
  for (const segment of markers) out.raw(segment);
  const tables = [], slots = components.map(c => {
    const at = tables.findIndex(t => t.every((q, k) => q === c.quant[k]));
    return at >= 0 ? at : tables.push(c.quant) - 1;
  });
  const wide = tables.some(t => t.some(q => q > 255));
  tables.forEach((t, i) => out.segment(0xDB, [(wide ? 16 : 0) | i, ...ZIGZAG.flatMap(k => wide ? [t[k] >> 8, t[k] & 255] : [t[k]])]));
  out.segment(progressive ? 0xC2 : wide ? 0xC1 : 0xC0, [8, height >> 8, height & 255, width >> 8, width & 255, components.length,
    ...components.flatMap((c, i) => [c.id, (c.h << 4) | c.v, slots[i]])]);
  for (const scan of scansOf(frame)) {
    const counts = Array.from({length: 4}, () => new Float64Array(257));
    codeScan(scan, frame, (table, s) => { counts[table][s]++; }, () => {});
    const codes = counts.map(c => c.some(Boolean) ? huffman(c) : null);
    const dht = codes.flatMap((t, i) => t ? [((i >> 1) << 4) | (i & 1), ...t.payload] : []);
    if (dht.length) out.segment(0xC4, dht);
    out.segment(0xDA, [scan.comps.length, ...scan.comps.flatMap(c => { const s = c === components[0] ? 0 : 1; return [c.id, (s << 4) | s]; }),
      scan.ss, scan.se, (scan.ah << 4) | scan.al]);
    codeScan(scan, frame, (table, s) => out.put(codes[table].code[s], codes[table].length[s]), (value, n) => out.put(value, n));
    out.flush();
  }
  out.raw([0xFF, 0xD9]);
  return out.data.slice(0, out.n);
}
