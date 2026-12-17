// SPDX-License-Identifier: MIT

const VALTYPE = {i32: 0x7f, i64: 0x7e, f32: 0x7d, f64: 0x7c, v128: 0x7b};

const SIMPLE_OPS = {
  'unreachable': [0x00], 'nop': [0x01], 'return': [0x0f], 'drop': [0x1a], 'select': [0x1b],
  'i32.eqz': [0x45], 'i32.eq': [0x46], 'i32.ne': [0x47], 'i32.lt_s': [0x48], 'i32.lt_u': [0x49],
  'i32.gt_s': [0x4a], 'i32.gt_u': [0x4b], 'i32.le_s': [0x4c], 'i32.le_u': [0x4d], 'i32.ge_s': [0x4e], 'i32.ge_u': [0x4f],
  'f32.eq': [0x5b], 'f32.ne': [0x5c], 'f32.lt': [0x5d], 'f32.gt': [0x5e], 'f32.le': [0x5f], 'f32.ge': [0x60],
  'f64.eq': [0x61], 'f64.ne': [0x62], 'f64.lt': [0x63], 'f64.gt': [0x64], 'f64.le': [0x65], 'f64.ge': [0x66],
  'i32.clz': [0x67], 'i32.ctz': [0x68], 'i32.popcnt': [0x69],
  'i32.add': [0x6a], 'i32.sub': [0x6b], 'i32.mul': [0x6c], 'i32.div_s': [0x6d], 'i32.div_u': [0x6e],
  'i32.rem_s': [0x6f], 'i32.rem_u': [0x70], 'i32.and': [0x71], 'i32.or': [0x72], 'i32.xor': [0x73],
  'i32.shl': [0x74], 'i32.shr_s': [0x75], 'i32.shr_u': [0x76], 'i32.rotl': [0x77], 'i32.rotr': [0x78],
  'f32.abs': [0x8b], 'f32.neg': [0x8c], 'f32.ceil': [0x8d], 'f32.floor': [0x8e], 'f32.trunc': [0x8f],
  'f32.nearest': [0x90], 'f32.sqrt': [0x91], 'f32.add': [0x92], 'f32.sub': [0x93], 'f32.mul': [0x94],
  'f32.div': [0x95], 'f32.min': [0x96], 'f32.max': [0x97], 'f32.copysign': [0x98],
  'f64.abs': [0x99], 'f64.neg': [0x9a], 'f64.ceil': [0x9b], 'f64.floor': [0x9c], 'f64.trunc': [0x9d],
  'f64.nearest': [0x9e], 'f64.sqrt': [0x9f], 'f64.add': [0xa0], 'f64.sub': [0xa1], 'f64.mul': [0xa2],
  'f64.div': [0xa3], 'f64.min': [0xa4], 'f64.max': [0xa5], 'f64.copysign': [0xa6],
  'i32.wrap_i64': [0xa7], 'i32.trunc_f32_s': [0xa8], 'i32.trunc_f32_u': [0xa9],
  'i32.trunc_f64_s': [0xaa], 'i32.trunc_f64_u': [0xab],
  'f32.convert_i32_s': [0xb2], 'f32.convert_i32_u': [0xb3], 'f32.demote_f64': [0xb6],
  'f64.convert_i32_s': [0xb7], 'f64.convert_i32_u': [0xb8], 'f64.promote_f32': [0xbb],
  'i32.reinterpret_f32': [0xbc], 'f32.reinterpret_i32': [0xbe],
  'i32.trunc_sat_f32_s': [0xfc, 0x00], 'i32.trunc_sat_f32_u': [0xfc, 0x01],
  'i32.trunc_sat_f64_s': [0xfc, 0x02], 'i32.trunc_sat_f64_u': [0xfc, 0x03],
  'memory.copy': [0xfc, 0x0a, 0x00, 0x00], 'memory.fill': [0xfc, 0x0b, 0x00],
};

const SIMD_OPS = {
  'i8x16.splat': 15, 'i16x8.splat': 16, 'i32x4.splat': 17, 'i64x2.splat': 18, 'f32x4.splat': 19, 'f64x2.splat': 20,
  'i32x4.eq': 55, 'i32x4.ne': 56, 'i32x4.lt_s': 57, 'i32x4.lt_u': 58,
  'i32x4.gt_s': 59, 'i32x4.gt_u': 60, 'i32x4.le_s': 61, 'i32x4.le_u': 62, 'i32x4.ge_s': 63, 'i32x4.ge_u': 64,
  'f32x4.eq': 65, 'f32x4.ne': 66, 'f32x4.lt': 67, 'f32x4.gt': 68, 'f32x4.le': 69, 'f32x4.ge': 70,
  'v128.not': 77, 'v128.and': 78, 'v128.andnot': 79, 'v128.or': 80, 'v128.xor': 81, 'v128.bitselect': 82, 'v128.any_true': 83,
  'f32x4.demote_f64x2_zero': 94, 'f64x2.promote_low_f32x4': 95,
  'f32x4.ceil': 103, 'f32x4.floor': 104, 'f32x4.trunc': 105, 'f32x4.nearest': 106,
  'i16x8.extadd_pairwise_i8x16_s': 124, 'i16x8.extadd_pairwise_i8x16_u': 125,
  'i32x4.extadd_pairwise_i16x8_s': 126, 'i32x4.extadd_pairwise_i16x8_u': 127,
  'i16x8.narrow_i32x4_s': 133, 'i16x8.narrow_i32x4_u': 134,
  'i16x8.extend_low_i8x16_s': 135, 'i16x8.extend_high_i8x16_s': 136,
  'i16x8.extend_low_i8x16_u': 137, 'i16x8.extend_high_i8x16_u': 138,
  'i32x4.all_true': 163, 'i32x4.bitmask': 164,
  'i32x4.extend_low_i16x8_s': 167, 'i32x4.extend_high_i16x8_s': 168,
  'i32x4.extend_low_i16x8_u': 169, 'i32x4.extend_high_i16x8_u': 170,
  'i32x4.shl': 171, 'i32x4.shr_s': 172, 'i32x4.shr_u': 173, 'i32x4.add': 174,
  'i32x4.sub': 177, 'i32x4.mul': 181,
  'i32x4.min_s': 182, 'i32x4.min_u': 183, 'i32x4.max_s': 184, 'i32x4.max_u': 185,
  'f32x4.abs': 224, 'f32x4.neg': 225, 'f32x4.sqrt': 227,
  'f32x4.add': 228, 'f32x4.sub': 229, 'f32x4.mul': 230, 'f32x4.div': 231,
  'f32x4.min': 232, 'f32x4.max': 233, 'f32x4.pmin': 234, 'f32x4.pmax': 235,
  'f64x2.abs': 236, 'f64x2.neg': 237, 'f64x2.sqrt': 239,
  'f64x2.add': 240, 'f64x2.sub': 241, 'f64x2.mul': 242, 'f64x2.div': 243,
  'f64x2.min': 244, 'f64x2.max': 245,
  'i32x4.trunc_sat_f32x4_s': 248, 'i32x4.trunc_sat_f32x4_u': 249,
  'f32x4.convert_i32x4_s': 250, 'f32x4.convert_i32x4_u': 251,
};

const MEM_OPS = {
  'i32.load': [null, 0x28, 2], 'i64.load': [null, 0x29, 3], 'f32.load': [null, 0x2a, 2], 'f64.load': [null, 0x2b, 3],
  'i32.load8_s': [null, 0x2c, 0], 'i32.load8_u': [null, 0x2d, 0], 'i32.load16_s': [null, 0x2e, 1], 'i32.load16_u': [null, 0x2f, 1],
  'i32.store': [null, 0x36, 2], 'i64.store': [null, 0x37, 3], 'f32.store': [null, 0x38, 2], 'f64.store': [null, 0x39, 3],
  'i32.store8': [null, 0x3a, 0], 'i32.store16': [null, 0x3b, 1],
  'v128.load': [0xfd, 0, 4], 'v128.load8x8_s': [0xfd, 1, 3], 'v128.load8x8_u': [0xfd, 2, 3],
  'v128.load16x4_s': [0xfd, 3, 3], 'v128.load16x4_u': [0xfd, 4, 3],
  'v128.load32x2_s': [0xfd, 5, 3], 'v128.load32x2_u': [0xfd, 6, 3],
  'v128.load8_splat': [0xfd, 7, 0], 'v128.load16_splat': [0xfd, 8, 1],
  'v128.load32_splat': [0xfd, 9, 2], 'v128.load64_splat': [0xfd, 10, 3],
  'v128.store': [0xfd, 11, 4],
  'v128.load32_zero': [0xfd, 92, 2], 'v128.load64_zero': [0xfd, 93, 3],
};

const MEM_LANE_OPS = {
  'v128.load8_lane': [84, 0], 'v128.load16_lane': [85, 1], 'v128.load32_lane': [86, 2], 'v128.load64_lane': [87, 3],
  'v128.store8_lane': [88, 0], 'v128.store16_lane': [89, 1], 'v128.store32_lane': [90, 2], 'v128.store64_lane': [91, 3],
};

const LANE_OPS = {
  'i8x16.extract_lane_s': 21, 'i8x16.extract_lane_u': 22, 'i8x16.replace_lane': 23,
  'i16x8.extract_lane_s': 24, 'i16x8.extract_lane_u': 25, 'i16x8.replace_lane': 26,
  'i32x4.extract_lane': 27, 'i32x4.replace_lane': 28,
  'i64x2.extract_lane': 29, 'i64x2.replace_lane': 30,
  'f32x4.extract_lane': 31, 'f32x4.replace_lane': 32,
  'f64x2.extract_lane': 33, 'f64x2.replace_lane': 34,
};

function pushUleb(out, val) {
  let v = val >>> 0;
  do {
    let b = v & 0x7f;
    v >>>= 7;
    if (v !== 0) b |= 0x80;
    out.push(b);
  } while (v !== 0);
}

function pushSleb(out, val) {
  let v = val | 0;
  let more = true;
  while (more) {
    let b = v & 0x7f;
    v >>= 7;
    if ((v === 0 && (b & 0x40) === 0) || (v === -1 && (b & 0x40) !== 0)) more = false;
    else b |= 0x80;
    out.push(b);
  }
}

function pushStr(out, s) {
  const bytes = Buffer.from(s, 'utf8');
  pushUleb(out, bytes.length);
  for (const b of bytes) out.push(b);
}

function parseIntLit(tok) {
  const s = tok.replace(/_/g, '');
  if (s.startsWith('-0x') || s.startsWith('-0X')) return -parseInt(s.slice(3), 16);
  if (s.startsWith('0x') || s.startsWith('0X') || s.startsWith('+0x')) return parseInt(s, 16);
  return parseInt(s, 10);
}

function tokenize(src) {
  const tokens = [];
  let i = 0;
  const n = src.length;
  while (i < n) {
    const c = src[i];
    if (c <= ' ') { i++; continue; }
    if (c === ';' && src[i + 1] === ';') {
      while (i < n && src[i] !== '\n') i++;
      continue;
    }
    if (c === '(' && src[i + 1] === ';') {
      i += 2;
      let depth = 1;
      while (i < n && depth > 0) {
        if (src[i] === '(' && src[i + 1] === ';') { depth++; i += 2; }
        else if (src[i] === ';' && src[i + 1] === ')') { depth--; i += 2; }
        else i++;
      }
      continue;
    }
    if (c === '(' || c === ')') { tokens.push(c); i++; continue; }
    if (c === '"') {
      let j = i + 1, s = '';
      while (j < n && src[j] !== '"') {
        if (src[j] === '\\') { s += src[j + 1]; j += 2; }
        else { s += src[j]; j++; }
      }
      tokens.push({str: s});
      i = j + 1;
      continue;
    }
    let j = i;
    while (j < n && src[j] > ' ' && src[j] !== '(' && src[j] !== ')') j++;
    tokens.push(src.slice(i, j));
    i = j;
  }
  return tokens;
}

function parseSexp(tokens) {
  let pos = 0;
  function next() {
    const t = tokens[pos++];
    if (t === '(') {
      const arr = [];
      while (pos < tokens.length && tokens[pos] !== ')') arr.push(next());
      if (tokens[pos] !== ')') throw new Error('Unclosed (');
      pos++;
      return arr;
    }
    if (t === ')') throw new Error('Unexpected )');
    return t;
  }
  const top = next();
  if (!Array.isArray(top) || top[0] !== 'module') throw new Error('Expected (module ...)');
  return top;
}

function parseBlockType(node, pos) {
  let bt = 0x40;
  if (pos < node.length && Array.isArray(node[pos]) && node[pos][0] === 'result') {
    bt = VALTYPE[node[pos][1]];
    pos++;
  }
  return [bt, pos];
}

function parseMemArg(node, pos, defaultAlign) {
  let offset = 0, align = defaultAlign;
  while (pos < node.length && typeof node[pos] === 'string') {
    if (node[pos].startsWith('offset=')) { offset = parseIntLit(node[pos].slice(7)); pos++; }
    else if (node[pos].startsWith('align=')) { align = Math.log2(parseIntLit(node[pos].slice(6))) | 0; pos++; }
    else break;
  }
  return [align, offset, pos];
}

export function compileWat(watSource) {
  const mod = parseSexp(tokenize(watSource));
  const imports = [];
  const funcs = [];
  const exports = [];

  for (let i = 1; i < mod.length; i++) {
    const item = mod[i];
    if (!Array.isArray(item)) continue;
    if (item[0] === 'import') {
      const modName = item[1].str;
      const fieldName = item[2].str;
      const desc = item[3];
      if (desc[0] === 'memory') {
        const minPages = parseIntLit(desc[desc.length - 1]);
        imports.push({modName, fieldName, kind: 0x02, minPages});
      } else {
        throw new Error(`Unsupported import kind: ${desc[0]}`);
      }
    } else if (item[0] === 'func') {
      let idx = 1;
      let name = null;
      if (typeof item[idx] === 'string' && item[idx].startsWith('$')) name = item[idx++];
      while (idx < item.length && Array.isArray(item[idx]) && item[idx][0] === 'export') {
        exports.push({name: item[idx][1].str, kind: 0x00, index: funcs.length});
        idx++;
      }
      const params = [];
      const results = [];
      const locals = [];
      const localMap = new Map();
      while (idx < item.length && Array.isArray(item[idx])) {
        const head = item[idx][0];
        if (head === 'param') {
          if (typeof item[idx][1] === 'string' && item[idx][1].startsWith('$')) {
            localMap.set(item[idx][1], params.length);
            params.push(VALTYPE[item[idx][2]]);
          } else {
            for (let k = 1; k < item[idx].length; k++) params.push(VALTYPE[item[idx][k]]);
          }
          idx++;
        } else if (head === 'result') {
          for (let k = 1; k < item[idx].length; k++) results.push(VALTYPE[item[idx][k]]);
          idx++;
        } else if (head === 'local') {
          if (typeof item[idx][1] === 'string' && item[idx][1].startsWith('$')) {
            localMap.set(item[idx][1], params.length + locals.length);
            locals.push(VALTYPE[item[idx][2]]);
          } else {
            for (let k = 1; k < item[idx].length; k++) locals.push(VALTYPE[item[idx][k]]);
          }
          idx++;
        } else break;
      }
      funcs.push({name, params, results, locals, localMap, body: item.slice(idx)});
    } else if (item[0] === 'export') {
      const expName = item[1].str;
      const desc = item[2];
      if (desc[0] === 'func') exports.push({name: expName, kind: 0x00, ref: desc[1]});
    }
  }

  const funcMap = new Map();
  funcs.forEach((f, i) => { if (f.name) funcMap.set(f.name, i); });
  for (const e of exports) {
    if (e.ref !== undefined) e.index = typeof e.ref === 'string' && e.ref.startsWith('$') ? funcMap.get(e.ref) : parseIntLit(e.ref);
  }

  const types = [];
  const typeKeyMap = new Map();
  const funcTypeIdx = funcs.map(f => {
    const key = `${f.params.join(',')}:${f.results.join(',')}`;
    if (typeKeyMap.has(key)) return typeKeyMap.get(key);
    const id = types.length;
    types.push({params: f.params, results: f.results});
    typeKeyMap.set(key, id);
    return id;
  });

  const f32Buf = new ArrayBuffer(16);
  const dv = new DataView(f32Buf);

  function resolveLocal(f, tok) {
    if (typeof tok === 'string' && tok.startsWith('$')) {
      const idx = f.localMap.get(tok);
      if (idx === undefined) throw new Error(`Unknown local ${tok} in ${f.name}`);
      return idx;
    }
    return parseIntLit(tok);
  }

  function resolveLabel(labels, tok) {
    if (typeof tok === 'string' && tok.startsWith('$')) {
      for (let i = labels.length - 1; i >= 0; i--) {
        if (labels[i] === tok) return labels.length - 1 - i;
      }
      throw new Error(`Unknown label ${tok}`);
    }
    return parseIntLit(tok);
  }

  function emitExpr(f, expr, out, labels) {
    if (!Array.isArray(expr)) throw new Error(`Unexpected bare token in body: ${expr}`);
    const op = expr[0];

    if (op === 'block' || op === 'loop') {
      let p = 1;
      let lbl = null;
      if (typeof expr[p] === 'string' && expr[p].startsWith('$')) lbl = expr[p++];
      const [bt, p2] = parseBlockType(expr, p);
      out.push(op === 'block' ? 0x02 : 0x03, bt);
      labels.push(lbl);
      for (let i = p2; i < expr.length; i++) emitExpr(f, expr[i], out, labels);
      labels.pop();
      out.push(0x0b);
      return;
    }

    if (op === 'if') {
      let p = 1;
      let lbl = null;
      if (typeof expr[p] === 'string' && expr[p].startsWith('$')) lbl = expr[p++];
      const [bt, p2] = parseBlockType(expr, p);
      let thenIdx = p2;
      while (thenIdx < expr.length && !(Array.isArray(expr[thenIdx]) && expr[thenIdx][0] === 'then')) {
        emitExpr(f, expr[thenIdx], out, labels);
        thenIdx++;
      }
      out.push(0x04, bt);
      labels.push(lbl);
      const thenNode = expr[thenIdx];
      for (let i = 1; i < thenNode.length; i++) emitExpr(f, thenNode[i], out, labels);
      if (thenIdx + 1 < expr.length && Array.isArray(expr[thenIdx + 1]) && expr[thenIdx + 1][0] === 'else') {
        out.push(0x05);
        const elseNode = expr[thenIdx + 1];
        for (let i = 1; i < elseNode.length; i++) emitExpr(f, elseNode[i], out, labels);
      }
      labels.pop();
      out.push(0x0b);
      return;
    }

    if (op === 'br' || op === 'br_if') {
      const lblTok = expr[1];
      for (let i = 2; i < expr.length; i++) emitExpr(f, expr[i], out, labels);
      out.push(op === 'br' ? 0x0c : 0x0d);
      pushUleb(out, resolveLabel(labels, lblTok));
      return;
    }

    if (op === 'call') {
      const fnTok = expr[1];
      for (let i = 2; i < expr.length; i++) emitExpr(f, expr[i], out, labels);
      out.push(0x10);
      const fnIdx = typeof fnTok === 'string' && fnTok.startsWith('$') ? funcMap.get(fnTok) : parseIntLit(fnTok);
      if (fnIdx === undefined) throw new Error(`Unknown function ${fnTok}`);
      pushUleb(out, fnIdx);
      return;
    }

    if (op === 'local.get' || op === 'local.set' || op === 'local.tee') {
      for (let i = 2; i < expr.length; i++) emitExpr(f, expr[i], out, labels);
      out.push(op === 'local.get' ? 0x20 : op === 'local.set' ? 0x21 : 0x22);
      pushUleb(out, resolveLocal(f, expr[1]));
      return;
    }

    if (op === 'i32.const') {
      out.push(0x41);
      pushSleb(out, parseIntLit(expr[1]));
      return;
    }
    if (op === 'f32.const') {
      out.push(0x43);
      dv.setFloat32(0, Number(expr[1]), true);
      for (let b = 0; b < 4; b++) out.push(dv.getUint8(b));
      return;
    }
    if (op === 'f64.const') {
      out.push(0x44);
      dv.setFloat64(0, Number(expr[1]), true);
      for (let b = 0; b < 8; b++) out.push(dv.getUint8(b));
      return;
    }
    if (op === 'v128.const') {
      const shape = expr[1];
      out.push(0xfd);
      pushUleb(out, 12);
      if (shape === 'i32x4') {
        for (let k = 0; k < 4; k++) dv.setInt32(k * 4, parseIntLit(expr[2 + k]), true);
      } else if (shape === 'f32x4') {
        for (let k = 0; k < 4; k++) dv.setFloat32(k * 4, Number(expr[2 + k]), true);
      } else if (shape === 'f64x2') {
        for (let k = 0; k < 2; k++) dv.setFloat64(k * 8, Number(expr[2 + k]), true);
      } else if (shape === 'i16x8') {
        for (let k = 0; k < 8; k++) dv.setInt16(k * 2, parseIntLit(expr[2 + k]), true);
      } else if (shape === 'i8x16') {
        for (let k = 0; k < 16; k++) dv.setInt8(k, parseIntLit(expr[2 + k]));
      } else {
        throw new Error(`Unsupported v128.const shape ${shape}`);
      }
      for (let b = 0; b < 16; b++) out.push(dv.getUint8(b));
      return;
    }

    if (op === 'i8x16.shuffle') {
      for (let i = 17; i < expr.length; i++) emitExpr(f, expr[i], out, labels);
      out.push(0xfd);
      pushUleb(out, 13);
      for (let k = 0; k < 16; k++) out.push(parseIntLit(expr[1 + k]) & 0xff);
      return;
    }

    if (op in MEM_OPS) {
      const [prefix, code, defAlign] = MEM_OPS[op];
      const [align, offset, argPos] = parseMemArg(expr, 1, defAlign);
      for (let i = argPos; i < expr.length; i++) emitExpr(f, expr[i], out, labels);
      if (prefix !== null) { out.push(prefix); pushUleb(out, code); }
      else out.push(code);
      pushUleb(out, align);
      pushUleb(out, offset);
      return;
    }

    if (op in MEM_LANE_OPS) {
      const [code, defAlign] = MEM_LANE_OPS[op];
      const [align, offset, pAfterMem] = parseMemArg(expr, 1, defAlign);
      const lane = parseIntLit(expr[pAfterMem]);
      for (let i = pAfterMem + 1; i < expr.length; i++) emitExpr(f, expr[i], out, labels);
      out.push(0xfd);
      pushUleb(out, code);
      pushUleb(out, align);
      pushUleb(out, offset);
      out.push(lane & 0xff);
      return;
    }

    if (op in LANE_OPS) {
      const lane = parseIntLit(expr[1]);
      for (let i = 2; i < expr.length; i++) emitExpr(f, expr[i], out, labels);
      out.push(0xfd);
      pushUleb(out, LANE_OPS[op]);
      out.push(lane & 0xff);
      return;
    }

    if (op in SIMPLE_OPS) {
      for (let i = 1; i < expr.length; i++) emitExpr(f, expr[i], out, labels);
      for (const b of SIMPLE_OPS[op]) out.push(b);
      return;
    }

    if (op in SIMD_OPS) {
      for (let i = 1; i < expr.length; i++) emitExpr(f, expr[i], out, labels);
      out.push(0xfd);
      pushUleb(out, SIMD_OPS[op]);
      return;
    }

    throw new Error(`Unsupported WAT instruction: ${op}`);
  }

  function makeSection(id, body) {
    const out = [id];
    pushUleb(out, body.length);
    for (const b of body) out.push(b);
    return out;
  }

  const wasm = [0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00];

  const typeSec = [];
  pushUleb(typeSec, types.length);
  for (const t of types) {
    typeSec.push(0x60);
    pushUleb(typeSec, t.params.length);
    for (const p of t.params) typeSec.push(p);
    pushUleb(typeSec, t.results.length);
    for (const r of t.results) typeSec.push(r);
  }
  wasm.push(...makeSection(1, typeSec));

  if (imports.length) {
    const impSec = [];
    pushUleb(impSec, imports.length);
    for (const im of imports) {
      pushStr(impSec, im.modName);
      pushStr(impSec, im.fieldName);
      impSec.push(im.kind, 0x00);
      pushUleb(impSec, im.minPages);
    }
    wasm.push(...makeSection(2, impSec));
  }

  const fnSec = [];
  pushUleb(fnSec, funcs.length);
  for (const tid of funcTypeIdx) pushUleb(fnSec, tid);
  wasm.push(...makeSection(3, fnSec));

  if (exports.length) {
    const expSec = [];
    pushUleb(expSec, exports.length);
    for (const ex of exports) {
      pushStr(expSec, ex.name);
      expSec.push(ex.kind);
      pushUleb(expSec, ex.index);
    }
    wasm.push(...makeSection(7, expSec));
  }

  const codeSec = [];
  pushUleb(codeSec, funcs.length);
  for (const f of funcs) {
    const body = [];
    const runs = [];
    for (const lt of f.locals) {
      if (runs.length && runs[runs.length - 1][1] === lt) runs[runs.length - 1][0]++;
      else runs.push([1, lt]);
    }
    pushUleb(body, runs.length);
    for (const [cnt, lt] of runs) { pushUleb(body, cnt); body.push(lt); }
    const labels = [];
    for (const expr of f.body) emitExpr(f, expr, body, labels);
    body.push(0x0b);
    pushUleb(codeSec, body.length);
    for (const b of body) codeSec.push(b);
  }
  wasm.push(...makeSection(10, codeSec));

  return new Uint8Array(wasm);
}
