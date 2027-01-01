import {encode, configure, close} from 'jpegxl/upload';

const STILL = /^image\/(jpeg|png|webp|heic|heif)$/;

export function shrinker({helpers = true, maxPixels, ...preset} = {}) {
  let configured = false;
  const encoder = () => {
    if (!configured) { configure({...(helpers !== false && {helpers}), ...(maxPixels !== undefined && {maxPixels})}); configured = true; }
    return {encode};
  };
  async function shrink(file, options = {}) {
    const {fidelity = {quality: 85}, effort = 3, retainExif = false, signal, onProgress} = {...preset, ...options};
    try {
      if (!STILL.test(file.type)) return {file, result: null, code: 'type'};
      if (await animated(file)) return {file, result: null, code: 'animated'};
      const exact = file.type === 'image/jpeg' && (fidelity === 'exact' || fidelity?.quality === 100);
      const result = await encoder().encode(file, {fidelity, effort, signal, onProgress, ...(!retainExif && !exact && {metadata: false})});
      if (!result.bytes) return {file, result, code: result.reason?.code ?? 'larger'};
      const {bytes} = result;
      if (bytes.length >= file.size) return {file, result, code: 'larger'};
      const name = file.name.replace(/\.[^.]*$/, '') + '.jxl';
      return {file: new File([bytes], name, {type: 'image/jxl', lastModified: file.lastModified}), result, code: null};
    } catch (error) {
      return {file, result: null, code: error?.name === 'AbortError' ? 'AbortError' : error?.code ?? 'error'};
    }
  }
  return {shrink, close: () => { configured = false; return close(); }};
}

async function animated(file) {
  if (file.type !== 'image/png' && file.type !== 'image/webp') return false;
  const head = new Uint8Array(await file.slice(0, 65536).arrayBuffer());
  if (file.type === 'image/webp') return text(head, 12, 4) === 'VP8X' && (head[20] & 2) !== 0;
  for (let at = 8; at + 8 <= head.length;) {
    const type = text(head, at + 4, 4);
    if (type === 'acTL') return true;
    if (type === 'IDAT') return false;
    at += 12 + (head[at] << 24 >>> 0) + (head[at + 1] << 16) + (head[at + 2] << 8) + head[at + 3];
  }
  return false;
}

const text = (bytes, at, length) => String.fromCharCode(...bytes.subarray(at, at + length));
