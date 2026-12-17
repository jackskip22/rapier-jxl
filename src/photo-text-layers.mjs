// SPDX-License-Identifier: MIT
import {BitWriter, FRAME_SIZE, complete, packSigned} from './bits.mjs';
import {photoCoefficientSteps} from './photo-dct.mjs';
import {coefficientAnsSteps} from './coefficient-ans.mjs';
import {lowCoefficientSteps} from './photo-low.mjs';
import {captureBand, encodeCaptureBytes, CAPTURE_BASE, CAPTURE_LEVEL, CAPTURE_PATCHES, CAPTURE_TOOLS, CAPTURE_TOOLS_LEAN, LEVELS} from './capture-codec.mjs';
import {writeHeaderFields, groupLayout} from './frame.mjs';
import {fault} from './fault.mjs';
import {fileHeader, boxHeader, CODESTREAM} from './container.mjs';
import {encodeLayersSteps} from './layers-core.mjs';
import {fillHoles, maskComponents} from './screen-photo-mask.mjs';
import {composed, partsOf} from './photo-shown.mjs';

const GAP = 24, SPARSE = 1.65, SLACK = 512, FRAMES = 8, MIN_PREPARED_FREE = 4096;
const textPatchesOn = () => !((typeof __RAPIER_JXL_TEACH__ === 'undefined' || __RAPIER_JXL_TEACH__ === true) && globalThis.__RAPIER_JXL_TEXT_PATCHES === false);

const union = (a, b) => {
  const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y);
  return {x, y, width: Math.max(a.x + a.width, b.x + b.width) - x, height: Math.max(a.y + a.height, b.y + b.height) - y};
};
const area = b => b.width * b.height;

export function maskBoxes(mask, w, h) {
  const boxes = maskComponents(mask, w, h);
  for (let merged = true; merged;) {
    merged = false;
    for (let i = 0; i < boxes.length && !merged; i++) for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i], b = boxes[j], u = union(a, b);
      if (u.x <= Math.max(a.x, b.x) + GAP && u.y <= Math.max(a.y, b.y) + GAP && area(u) <= (area(a) + area(b)) * SPARSE + SLACK) {
        boxes[i] = u; boxes.splice(j, 1); merged = true; break;
      }
    }
  }
  while (boxes.length > FRAMES) {
    let bi = 0, bj = 1, best = Infinity;
    for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
      const cost = area(union(boxes[i], boxes[j])) - area(boxes[i]) - area(boxes[j]);
      if (cost < best) { best = cost; bi = i; bj = j; }
    }
    boxes[bi] = union(boxes[bi], boxes[bj]); boxes.splice(bj, 1);
  }
  return boxes;
}

function readU32(file, s, dist) {
  const bit = i => file[i >> 3] >> (i & 7) & 1;
  const read = n => { let v = 0; for (let i = 0; i < n; i++) v |= bit(s[0] + i) << i; s[0] += n; return v; };
  const sel = read(2), [bits, off] = dist[sel];
  return off + (bits ? read(bits) : 0);
}
const TOC_DIST = [[10, 0], [14, 1024], [22, 17408], [30, 4211712]];

const OVERLAY_HEAD = 31, OVERLAY_PATCHED_HEAD = 35;
function overlayFrame(file, head, {x, y, width, height}, last, canvas) {
  const bit = i => file[i >> 3] >> (i & 7) & 1, read = (at, n) => { let v = 0; for (let i = 0; i < n; i++) v |= bit(at + i) << i; return v; };
  let atlasSlice = null, at = head * 8;
  if (read(at, 4) === 12) {
    const shift = read(at + 11, 2), s = [at + 14];
    const aw = readU32(file, s, FRAME_SIZE), ah = readU32(file, s, FRAME_SIZE);
    s[0] += 13;
    if (read(s[0], 1) !== 0) throw fault('JXL_INPUT', 'atlas: permuted TOC');
    s[0] = (s[0] + 1 + 7) & ~7;
    const dim = 128 << shift, lay = groupLayout(aw, ah, dim), gCount = lay.groupsX * lay.groupsY;
    const secCount = gCount === 1 ? 1 : 2 + lay.dcGroupsX * lay.dcGroupsY + gCount;
    let totalSecBytes = 0;
    for (let i = 0; i < secCount; i++) totalSecBytes += readU32(file, s, TOC_DIST);
    s[0] = (s[0] + 7) & ~7;
    const frame1Byte = (s[0] >> 3) + totalSecBytes;
    atlasSlice = file.subarray(head, frame1Byte);
    at = frame1Byte * 8;
  }
  const patched = atlasSlice !== null && read(at, 11) === 88;
  if (!patched) {
    if (read(at, 7) !== 8 || read(at + 7, 4) || read(at + 13, 3) || read(at + 16, 4) || read(at + 20, 1) !== 1 || read(at + 21, 11))
      throw fault('JXL_INPUT', 'layer: single frame required');
  } else {
    if (read(at + 11, 4) || read(at + 17, 7) || read(at + 24, 1) !== 1 || read(at + 25, 11))
      throw fault('JXL_INPUT', 'layer: patched frame required');
  }
  const shift = read(at + (patched ? 15 : 11), 2), w = new BitWriter(64);
  if (patched) { w.write(11, 88); w.write(4, 0); w.write(2, shift); }
  else w.write(13, 8 | shift << 11);
  const cropped = x || y || width !== canvas.width || height !== canvas.height;
  w.write(2, 0); w.write(1, cropped ? 1 : 0);
  if (cropped) { w.writeU32(FRAME_SIZE, packSigned(x)); w.writeU32(FRAME_SIZE, packSigned(y)); w.writeU32(FRAME_SIZE, width); w.writeU32(FRAME_SIZE, height); }
  w.write(7, 34); w.write(7, 34);
  w.write(1, last ? 1 : 0);
  if (!last) w.write(2, 1);
  w.write(10, 0); w.write(1, 0); w.zeroPadToByte();
  const headBits = patched ? OVERLAY_PATCHED_HEAD : OVERLAY_HEAD;
  const toc = Math.ceil((at + headBits + 1) / 8), headBytes = w.finish();
  const atlasLen = atlasSlice ? atlasSlice.length : 0;
  const out = new Uint8Array(atlasLen + headBytes.length + file.length - toc);
  if (atlasSlice) out.set(atlasSlice, 0);
  out.set(headBytes, atlasLen);
  out.set(file.subarray(toc), atlasLen + headBytes.length);
  return out;
}

function toOverlayFrame(bytes, box, last, canvas) {
  const head = new BitWriter(64);
  writeHeaderFields(head, box.width, box.height, 3, true, {colorSpace: 'srgb'});
  return overlayFrame(bytes, head.finish().length, box, last, canvas);
}

function cropBoxBytes(data, width, mask, box, levels, tools, memo = null, allowPatches = false) {
  const {x: bx, y: by, width: bw, height: bh} = box;
  const canPatch = allowPatches && textPatchesOn() && bw >= 16 && bh >= 16 && bw * bh >= 1024;
  const prefix = `${bx},${by},${bw},${bh}|${tools.top}|${canPatch ? 1 : 0}|`;
  let crop = null, hasClear = false, hasOpaque = false;
  const ensureCrop = () => {
    if (crop) return crop;
    crop = new Uint8Array(bw * bh * 4);
    for (let y = 0; y < bh; y++) for (let x = 0, i = (by + y) * width + bx, d = y * bw * 4; x < bw; x++, i++, d += 4) {
      if (!mask[i]) { hasClear = true; continue; }
      hasOpaque = true;
      crop[d] = data[i * 4]; crop[d + 1] = data[i * 4 + 1]; crop[d + 2] = data[i * 4 + 2]; crop[d + 3] = 255;
    }
    return crop;
  };
  let best = null;
  for (const level of levels) {
    const key = prefix + level;
    let bytes = memo?.get(key);
    if (!bytes) {
      const c = ensureCrop();
      bytes = captureBand(c, bw, bh, {y: 0, imageHeight: bh, imageWidth: bw, shape: {colour: 3, alpha: true},
        colorSpace: 'srgb', effort: level, [CAPTURE_TOOLS]: tools, [CAPTURE_BASE]: true, [CAPTURE_PATCHES]: false});
      if (level >= 6 && tools.top > 5 && hasClear && hasOpaque &&
          !(typeof __RAPIER_JXL_CAPTURE_LEAN__ !== 'undefined' && __RAPIER_JXL_CAPTURE_LEAN__ === true) &&
          !(typeof __RAPIER_JXL_UPLOAD__ !== 'undefined' && __RAPIER_JXL_UPLOAD__ === true)) {
        const opt = encodeCaptureBytes(c, bw, bh, {effort: Math.min(level, 7),
          [CAPTURE_LEVEL]: {...LEVELS[Math.min(level, 7)], optLz: true, routes: 'one', floor: false, ...(canPatch && {peelMinRepeats: 8})},
          colorSpace: 'srgb', maxError: 0, [CAPTURE_TOOLS]: tools, [CAPTURE_BASE]: true, [CAPTURE_PATCHES]: canPatch ? 'peel' : false});
        if (opt.length < bytes.length) bytes = opt;
      }
      memo?.set(key, bytes);
    }
    if (!best || bytes.length < best.length) best = bytes;
  }
  return best;
}

function concatParts(parts, big) {
  const bodyLen = parts.reduce((s, p) => s + p.length, 0);
  const seq = big ? [fileHeader(10), boxHeader(CODESTREAM, bodyLen), ...parts] : parts;
  const out = new Uint8Array(seq.reduce((s, p) => s + p.length, 0));
  for (let i = 0, at = 0; i < seq.length; at += seq[i++].length) out.set(seq[i], at);
  return out;
}

function unionLevels(effort, top, area = 0) {
  const cap = Math.min(effort, top, area > 262144 ? 7 : top);
  return cap <= 1 ? [1] : [1, cap];
}

function splitBoxLevels(effort, top, count = 1, area = 0) {
  const cap = Math.min(effort, top, count >= 4 || area > 262144 ? 7 : top);
  return effort <= 5 || cap <= 1 ? [1] : [1, cap];
}

export function* photoTextLayersSteps(data, width, height, mask, quality, effort = 3, tools = CAPTURE_TOOLS_LEAN, base = null, prepared = null) {
  const held = {};
  const bytes = yield* partsOf(layeredSteps(held, data, width, height, mask, quality, effort, tools, base, prepared));
  return bytes && held.image ? composed(bytes, {base: held.image, exact: mask}) : bytes;
}
function* layeredSteps(held, data, width, height, mask, quality, effort, tools, base, prepared) {
  const n = width * height;
  let masked = 0;
  for (let i = 0; i < n; i++) {
    if (data[i * 4 + 3] !== 255) return null;
    masked += mask[i];
  }
  if (!masked || (prepared ? n - masked < MIN_PREPARED_FREE : masked * 4 >= n * 3)) return null;
  let filled = prepared?.filled ?? null;
  if (!filled) {
    filled = Uint8Array.from(data.subarray(0, n * 4));
    fillHoles(filled, width, height, mask);
    for (let i = 3; i < filled.length; i += 4) filled[i] = 255;
  }
  const own = base ? yield* base(filled) : null;
  if (base && !own) return null;
  const direct = (typeof __RAPIER_JXL_CAPTURE_PHOTO__ !== 'undefined' && __RAPIER_JXL_CAPTURE_PHOTO__ === true) || (typeof __RAPIER_JXL_CAPTURE_PHOTO__ === 'undefined' && (!base || base.direct === true));
  const image = own ? null : prepared?.image ? {...prepared.image} : complete(photoCoefficientSteps(filled, width, height, quality, 'srgb', false, true));
  if (image) {
    held.image = image;
    image.alpha = filled;
    if (prepared?.smooth) image.adaptiveLFSmoothing = true;
    if (direct) image.placement = {isLastFrame: false, saveAsReference: 1};
  }
  const codeBase = e => {
    const key = `${quality}|${e}|${direct ? 1 : 0}`;
    let bytes = prepared?.bases?.get(key);
    if (!bytes) {
      bytes = complete(e <= 5 ? lowCoefficientSteps(image, e) : coefficientAnsSteps(image, e));
      prepared?.bases?.set(key, bytes);
    }
    return bytes;
  };
  let baseBytes = own;
  if (!baseBytes) {
    baseBytes = codeBase(effort);
    if (prepared?.monotonic && effort > 1) {
      const earlier = effort <= 4 ? Array.from({length: effort - 1}, (_, i) => i + 1)
        : effort === 5 ? [1, 2, 3]
        : [3, 5, ...(effort >= 7 ? [6] : [])];
      for (const e of earlier) {
        const alt = codeBase(e);
        if (alt.length < baseBytes.length) baseBytes = alt;
      }
    }
  }
  const boxes = maskBoxes(mask, width, height);
  const canvas = {width, height};
  if (!prepared) {
    const levels = [effort <= 5 ? 1 : Math.min(effort, tools.top), ...((base && effort > 5 && tools.top > 5) ? [5] : [])];
    const memo = new Map();
    const baseRef1 = !direct && textPatchesOn() && effort >= 6 && tools.top > 5
      ? encodeLayersSteps.referencePrefix?.(baseBytes, width, height) : null;
    const useDirect = direct || Boolean(baseRef1);
    const refBase = direct ? baseBytes : baseRef1;
    const parts = [useDirect ? refBase : baseBytes];
    for (let k = 0; k < boxes.length; k++) {
      const box = boxes[k], bytes = cropBoxBytes(data, width, mask, box, levels, tools, memo, useDirect);
      if (!useDirect) parts.push({bytes, x: box.x, y: box.y, blend: 'blend', source: 1, ...(k + 1 < boxes.length && {saveAs: 1})});
      else parts.push(toOverlayFrame(bytes, box, k + 1 === boxes.length, canvas));
    }
    if (!useDirect) return complete(encodeLayersSteps({width, height, layers: [{bytes: parts[0], saveAs: 1}, ...parts.slice(1)]}));
    const splitArea = boxes.reduce((s, b) => s + b.width * b.height, 0);
    let out = concatParts(parts, splitArea + n > 268435456);
    if (boxes.length > 1 && textPatchesOn() && effort >= 6 && tools.top > 5) {
      const whole = boxes.reduce(union), wholeArea = whole.width * whole.height;
      if (wholeArea <= 1048576 && (wholeArea <= splitArea * 2.4 || (boxes.length >= 4 && splitArea <= 32768 && wholeArea <= 262144)) && wholeArea + n <= 268435456) {
        const uOut = concatParts([refBase, toOverlayFrame(cropBoxBytes(data, width, mask, whole, [levels[0]], tools, memo, true), whole, true, canvas)], false);
        if (uOut.length < out.length) out = uOut;
      }
    }
    return out;
  }
  if (boxes.length === 1) {
    const box = boxes[0], uLevels = unionLevels(effort, tools.top, box.width * box.height);
    const baseRef1 = !direct && textPatchesOn() && effort >= 6 && tools.top > 5
      ? encodeLayersSteps.referencePrefix?.(baseBytes, width, height) : null;
    const useDirect = direct || Boolean(baseRef1);
    const bytes = cropBoxBytes(data, width, mask, box, uLevels, tools, prepared.overlays, useDirect);
    if (!useDirect) return complete(encodeLayersSteps({width, height, layers: [{bytes: baseBytes, saveAs: 1}, {bytes, x: box.x, y: box.y, blend: 'blend', source: 1}]}));
    return concatParts([direct ? baseBytes : baseRef1, toOverlayFrame(bytes, box, true, canvas)], box.width * box.height + n > 268435456);
  }
  const splitL1 = boxes.map((box, k) => toOverlayFrame(cropBoxBytes(data, width, mask, box, [1], tools, prepared.overlays, direct), box, k + 1 === boxes.length, canvas));
  const splitL1Total = splitL1.reduce((s, f) => s + f.length, 0);
  const splitRaw = boxes.map(box => cropBoxBytes(data, width, mask, box, splitBoxLevels(effort, tools.top, boxes.length, box.width * box.height), tools, prepared.overlays, direct));
  const splitFrames = splitRaw.map((bytes, k) => toOverlayFrame(bytes, boxes[k], k + 1 === boxes.length, canvas));
  const splitTotal = splitFrames.reduce((s, f) => s + f.length, 0);
  let chosenBoxes = boxes;
  let chosenDirect = splitFrames;
  let chosenIndirect = splitRaw.map((bytes, k) => ({bytes, x: boxes[k].x, y: boxes[k].y, blend: 'blend', source: 1, ...(k + 1 < boxes.length && {saveAs: 1})}));
  const whole = boxes.reduce(union);
  if (whole.width * whole.height + n <= 268435456) {
    const oneL1 = toOverlayFrame(cropBoxBytes(data, width, mask, whole, [1], tools, prepared.overlays, direct), whole, true, canvas);
    const tryWholeLevels = oneL1.length <= splitL1Total * 1.15 ? unionLevels(effort, tools.top, whole.width * whole.height) : [1];
    const oneBytes = cropBoxBytes(data, width, mask, whole, tryWholeLevels, tools, prepared.overlays, direct);
    const oneFrame = toOverlayFrame(oneBytes, whole, true, canvas);
    if (oneFrame.length <= splitTotal) {
      chosenBoxes = [whole];
      chosenDirect = [oneFrame];
      chosenIndirect = [{bytes: oneBytes, x: whole.x, y: whole.y, blend: 'blend', source: 1}];
    }
  }
  if (!direct) return complete(encodeLayersSteps({width, height, layers: [{bytes: baseBytes, saveAs: 1}, ...chosenIndirect]}));
  return concatParts([baseBytes, ...chosenDirect], chosenBoxes.reduce((s, b) => s + b.width * b.height, n) > 268435456);
}

export const photoTextLayers = (...args) => complete(photoTextLayersSteps(...args));
