// SPDX-License-Identifier: MIT
import {admitSize, fault} from '../admit.mjs';
import {inspectICC} from '../color-info.mjs';
import {exifOrientation} from '../exif-orientation.mjs';
import {outOfMemory, hostWords} from '../fault.mjs';
import {hostMemory} from '../host-memory.mjs';
import {PNG_CHANNELS, crc32, pngColourStatement, inflate, inflateRows} from '../png-chunks.mjs';
import {orientSamples} from '../sample-transforms.mjs';
import {unfilterRow, pngRowKernels, pngRows, pngPassRows} from '../source.mjs';
import {PIXELS} from './primitives.mjs';

const PNG_SIG = [137, 80, 78, 71, 13, 10, 26, 10];
const MAX_CANVAS_BYTES = 2 ** 30;
const refuse = message => { throw fault('JXL_INPUT', message); };
const view = bytes => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

async function apngColour(chunks, colourType) {
  const statement = pngColourStatement(chunks, colourType);
  if (!statement.packed) return statement;
  const space = colourType === 0 || colourType === 4 ? 'gray' : 'rgb';
  const icc = await inflate([statement.packed]), channels = inspectICC(icc, undefined, space);
  if (channels !== (space === 'gray' ? 1 : 3)) refuse('PNG: ICC channel mismatch');
  return {icc};
}

async function decodeFramePixels(parts, frameLayout, wide) {
  const {width, height, depth, channels} = frameLayout;
  const passes = pngPassRows(frameLayout), bytesPerPixel = Math.max(1, (channels * depth) >> 3);
  let expected = 0;
  for (const pass of passes) expected += pass[5] * (1 + pass[6]);
  let result = null, write = null;
  let pi = 0, y = 0, [startX, startY, dx, dy, w, h, rowBytes] = passes[0] ?? [0, 0, 1, 1, 0, 0, 0];
  let previous = new Uint8Array(rowBytes), row = new Uint8Array(rowBytes), line = new Uint8Array(1 + rowBytes), fill = 0;
  await inflateRows(parts, expected, chunk => {
    if (!result) {
      result = wide ? new Uint16Array(width * height * 4) : new Uint8Array(width * height * 4);
      write = pngRows(frameLayout, result);
    }
    let at = 0;
    while (at < chunk.length) {
      const need = 1 + rowBytes - fill, take = Math.min(need, chunk.length - at);
      if (fill === 0 && take === 1 + rowBytes) {
        const filter = chunk[at];
        if (filter > 4) refuse('PNG row filter: invalid (expected 0-4)');
        unfilterRow(filter, chunk, at + 1, row, previous, rowBytes, bytesPerPixel);
      } else {
        line.set(chunk.subarray(at, at + take), fill);
        if (fill + take < 1 + rowBytes) { fill += take; break; }
        const filter = line[0];
        if (filter > 4) refuse('PNG row filter: invalid (expected 0-4)');
        unfilterRow(filter, line, 1, row, previous, rowBytes, bytesPerPixel);
        fill = 0;
      }
      at += take;
      write(row, w, startX, startY, dx, dy, y);
      [previous, row] = [row, previous];
      if (++y === h && ++pi < passes.length) {
        [startX, startY, dx, dy, w, h, rowBytes] = passes[pi];
        y = 0; previous = new Uint8Array(rowBytes); row = new Uint8Array(rowBytes); line = new Uint8Array(1 + rowBytes);
      }
    }
  });
  return result;
}

function compositeFrame(canvas, width, framePixels, {fx, fy, fw, fh, blendOp}, full) {
  for (let sy = 0; sy < fh; sy++) {
    const srcRow = sy * fw * 4, dstRow = ((fy + sy) * width + fx) * 4;
    if (blendOp === 0) {
      canvas.set(framePixels.subarray(srcRow, srcRow + fw * 4), dstRow);
      continue;
    }
    for (let sx = 0; sx < fw; sx++) {
      const s = srcRow + sx * 4, d = dstRow + sx * 4;
      const sa = framePixels[s + 3];
      if (sa === 0) continue;
      const da = canvas[d + 3];
      if (sa === full || da === 0) {
        canvas[d] = framePixels[s]; canvas[d + 1] = framePixels[s + 1];
        canvas[d + 2] = framePixels[s + 2]; canvas[d + 3] = sa;
        continue;
      }
      const aSrc = sa / full, aDst = da / full, aInv = aDst * (1 - aSrc), aOut = aSrc + aInv;
      canvas[d] = Math.round((framePixels[s] * aSrc + canvas[d] * aInv) / aOut);
      canvas[d + 1] = Math.round((framePixels[s + 1] * aSrc + canvas[d + 1] * aInv) / aOut);
      canvas[d + 2] = Math.round((framePixels[s + 2] * aSrc + canvas[d + 2] * aInv) / aOut);
      canvas[d + 3] = Math.round(aOut * full);
    }
  }
}

function clearRect(canvas, width, {fx, fy, fw, fh}) {
  for (let sy = 0; sy < fh; sy++) {
    const start = ((fy + sy) * width + fx) * 4;
    canvas.fill(0, start, start + fw * 4);
  }
}

async function decodeApng(bytes, maxPixels) {
  if (bytes.length < 8 || !PNG_SIG.every((value, i) => bytes[i] === value)) refuse('not PNG');
  const data = view(bytes), chunks = new Map(), frameSpecs = [];
  let offset = 8, seen = 0, ended = false, actl = null, idatFrame = null, currentFrame = null, nextSeq = 0;
  let width = 0, height = 0, depth = 0, colourType = 0, channels = 0, interlace = 0;

  while (offset + 12 <= bytes.length) {
    const length = data.getUint32(offset), end = offset + 12 + length;
    if (length > 0x7fffffff || end > bytes.length) refuse('PNG chunk: incomplete');
    const nameBytes = bytes.subarray(offset + 4, offset + 8), name = String.fromCharCode(...nameBytes);
    if (!/^[A-Za-z]{4}$/.test(name) || (nameBytes[2] & 32)) refuse('PNG chunk name: four letters');
    if (crc32(bytes.subarray(offset + 4, end - 4)) !== data.getUint32(end - 4)) refuse('PNG chunk: checksum mismatch');
    const part = bytes.subarray(offset + 8, end - 4);
    if (offset === 8 && name !== 'IHDR') refuse('PNG: IHDR first');
    if (seen === 1 && name !== 'IDAT') seen = 2;

    if (name === 'IHDR') {
      if (chunks.has(name) || length !== 13) refuse('IHDR: exactly one complete');
      const v = view(part);
      width = v.getUint32(0); height = v.getUint32(4); depth = part[8]; colourType = part[9]; interlace = part[12];
      admitSize(width, height, maxPixels);
      channels = PNG_CHANNELS[colourType];
      const depthOK = depth === 16 ? channels && colourType !== 3 : depth === 8 ? channels : (depth === 1 || depth === 2 || depth === 4) && (colourType === 0 || colourType === 3);
      if (!depthOK || part[10] || part[11] || interlace > 1) refuse('depth: gray 1|2|4|8|16, RGB(A) 8|16, palette <=8');
      chunks.set(name, part);
    } else if (name === 'acTL') {
      if (seen || actl || length !== 8) refuse('acTL: single 8-byte chunk before IDAT');
      const v = view(part), numFrames = v.getUint32(0), numPlays = v.getUint32(4);
      if (numFrames < 1) refuse('acTL: frame count >= 1');
      actl = {numFrames, numPlays};
    } else if (name === 'fcTL') {
      if (!actl || length !== 26) refuse('fcTL: 26-byte chunk after acTL');
      const v = view(part), seq = v.getUint32(0);
      if (seq !== nextSeq++) refuse('APNG sequence: out of order');
      const fw = v.getUint32(4), fh = v.getUint32(8), fx = v.getUint32(12), fy = v.getUint32(16);
      if (!fw || !fh || fx > width || fw > width - fx || fy > height || fh > height - fy) refuse('fcTL: frame out of bounds');
      const delayNum = v.getUint16(20), delayDen = v.getUint16(22), disposeOp = part[24], blendOp = part[25];
      if (disposeOp > 2 || blendOp > 1) refuse('fcTL: invalid dispose or blend op');
      const frame = {fw, fh, fx, fy, duration: delayNum ? delayNum * 1000 / (delayDen || 100) : 0, disposeOp, blendOp, parts: []};
      if (!seen) {
        if (idatFrame) refuse('fcTL: duplicate before IDAT');
        if (fx !== 0 || fy !== 0 || fw !== width || fh !== height) refuse('fcTL: default frame must match IHDR');
        idatFrame = frame; currentFrame = frame; frameSpecs.push(frame);
      } else {
        if (currentFrame && !currentFrame.parts.length) refuse('APNG frame: missing data');
        currentFrame = frame; frameSpecs.push(frame);
      }
    } else if (name === 'IDAT') {
      if (seen === 2) refuse('IDAT: consecutive');
      seen = 1;
      if (idatFrame) idatFrame.parts.push(part);
    } else if (name === 'fdAT') {
      if (!seen || length < 4) refuse('fdAT: incomplete or before IDAT');
      const seq = view(part).getUint32(0);
      if (seq !== nextSeq++) refuse('APNG sequence: out of order');
      if (!currentFrame || currentFrame === idatFrame) refuse('fdAT: missing fcTL');
      currentFrame.parts.push(part.subarray(4));
    } else if (name === 'IEND') {
      if (length || !seen || end !== bytes.length) refuse('IEND: final empty after IDAT');
      ended = true;
      break;
    } else if (name === 'eXIf') {
      if (!seen && !chunks.has(name)) chunks.set(name, part);
    } else if (['cICP', 'sRGB', 'iCCP', 'gAMA', 'cHRM', 'tRNS', 'PLTE', 'mDCV', 'cLLI'].includes(name)) {
      if (seen || chunks.has(name)) refuse('PNG color/transparency: once before IDAT');
      const sizes = {cICP: 4, sRGB: 1, gAMA: 4, cHRM: 32, mDCV: 24, cLLI: 8};
      if (sizes[name] !== undefined && length !== sizes[name]) refuse('PNG color chunk: invalid length');
      if (name === 'sRGB' && part[0] > 3) refuse('sRGB intent: 0-3');
      if (name === 'tRNS' && !((colourType === 0 && length === 2) || (colourType === 2 && length === 6) ||
          (colourType === 3 && length >= 1 && length <= (chunks.get('PLTE')?.length ?? 0) / 3)))
        refuse('tRNS: channel/palette mismatch');
      if (name === 'PLTE' && (colourType === 0 || colourType === 4 || !length || length > 768 || length % 3 || (colourType === 3 && length / 3 > 1 << depth)))
        refuse('PLTE: invalid for channel layout');
      chunks.set(name, part);
    } else if (!(nameBytes[0] & 32)) {
      refuse('PNG critical chunk: unknown');
    }
    offset = end;
  }

  if (!ended) refuse('PNG: truncated');
  if (!actl) refuse('APNG: missing acTL');
  if (frameSpecs.length !== actl.numFrames) refuse('APNG: frame count mismatch');
  if (frameSpecs.some(frame => !frame.parts.length)) refuse('APNG frame: missing data');
  const palette = chunks.get('PLTE') ?? null;
  if (colourType === 3 && !palette) refuse('palette PNG: missing PLTE');

  const colour = await apngColour(chunks, colourType);
  const key = chunks.get('tRNS');
  const transparent = key && colourType !== 3 ? Array.from({length: key.length / 2}, (_, i) => view(key).getUint16(i * 2)) : null;
  const paletteAlpha = colourType === 3 ? key ?? null : null;
  const exif = chunks.get('eXIf'), orientation = exif ? exifOrientation(exif, 0, exif.length) : null;

  const wide = depth === 16, full = wide ? 65535 : 255;
  const frameBytes = width * height * 4 * (wide ? 2 : 1), limit = hostMemory();
  if (frameBytes > MAX_CANVAS_BYTES || frameBytes * 4 > limit || frameBytes * (frameSpecs.length + 2) > limit)
    throw fault('JXL_MEMORY', `${width} x ${height} APNG (${frameSpecs.length} frames) exceeds memory`);

  await pngRowKernels();
  const canvas = wide ? new Uint16Array(width * height * 4) : new Uint8Array(width * height * 4);
  const frames = [];
  for (let k = 0; k < frameSpecs.length; k++) {
    const spec = frameSpecs[k];
    const framePixels = await decodeFramePixels(spec.parts, {
      width: spec.fw, height: spec.fh, depth, colourType, channels, interlace, palette, paletteAlpha, transparent,
    }, wide);
    const disposeOp = k === 0 && spec.disposeOp === 2 ? 1 : spec.disposeOp;
    const prev = disposeOp === 2 ? canvas.slice() : null;
    compositeFrame(canvas, width, framePixels, spec, full);
    frames.push({data: canvas.slice(), duration: spec.duration});
    if (disposeOp === 1) clearRect(canvas, width, spec);
    else if (disposeOp === 2 && prev) canvas.set(prev);
  }

  const baseDesc = {bitDepth: wide ? 16 : 8, sampleFormat: 'uint', ...colour, alphaPremultiplied: false};
  if (frames.length === 1) {
    let picture = {data: frames[0].data, width, height, ...baseDesc, ...(orientation > 1 && {orientation})};
    if (orientation > 1) {
      const {orientation: _o, ...upright} = await orientSamples(picture, {maxPixels});
      picture = upright;
    }
    return {kind: 'still', picture};
  }
  let outW = width, outH = height, outFrames = frames;
  if (orientation > 1) {
    outFrames = [];
    for (const frame of frames) {
      const oriented = await orientSamples({data: frame.data, width, height, ...baseDesc, orientation}, {maxPixels});
      outW = oriented.width; outH = oriented.height;
      outFrames.push({data: oriented.data, duration: frame.duration});
    }
  }
  return {kind: 'animation', animation: {width: outW, height: outH, loops: actl.numPlays, frames: outFrames, ...baseDesc}};
}

export async function readApngBytes(input, maxPixels = PIXELS) {
  try {
    if (!(input instanceof Uint8Array) || input.byteLength === 0) refuse('input: nonempty Uint8Array');
    return await decodeApng(input, maxPixels);
  } catch (error) {
    if (outOfMemory(error)) throw Object.assign(fault('JXL_MEMORY', `out of memory${hostWords(error)}`), {cause: error});
    throw error;
  }
}
