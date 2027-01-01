// SPDX-License-Identifier: MIT
export default function jxlLoader({src, width, quality = 75}) {
  const clean = String(src ?? '').split(/[?#]/)[0];
  if (!/^\/(?!\/)[^\\]*\.(?:jpe?g|png)$/i.test(clean) || clean.split('/').some(s => s === '.' || s === '..') || !Number.isInteger(width) || width < 1 || !Number.isInteger(quality) || quality < 1 || quality > 100)
    return src;
  return `/_jxl/w${width}/q${quality}${clean}.jxl`;
}
