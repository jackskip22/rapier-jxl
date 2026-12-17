import {mkdtemp, readdir, readFile, writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createRequire} from 'node:module';
import {entry, score} from './package.mjs';

const [modules, pictures] = process.argv.slice(2);
const effort = Number(process.env.EFFORT ?? 3), quality = Number(process.env.QUALITY ?? 90);
const sharp = createRequire(join(modules, 'x.js'))('sharp'), {capture, close} = await entry(modules, 'capture-complete');
const scratch = await mkdtemp(join(tmpdir(), 'snapdom-bench-'));
const look = async (reference, bytes, ext) => {
  const file = join(scratch, 'out' + ext);
  if (ext === '.jxl') await writeFile(file, bytes); else await sharp(bytes).png().toFile(file);
  return score(reference, file, scratch);
};
async function smallest(reference, target) {
  let lo = 1, hi = 100, best = null;
  while (lo <= hi) {
    const q = (lo + hi) >> 1, bytes = await sharp(reference).webp({quality: q}).toBuffer();
    if (await look(reference, bytes, '.png') >= target) { best = {quality: q, bytes: bytes.length}; hi = q - 1; } else lo = q + 1;
  }
  if (best) return best;
  const bytes = await sharp(reference).webp({lossless: true, effort: 6}).toBuffer();
  return {lossless: true, bytes: bytes.length};
}
const sum = {jxl: 0, webp: 0, files: 0, smaller: 0};
for (const file of (await readdir(pictures)).filter(name => /\.png$/i.test(name)).sort()) {
  const reference = join(scratch, 'reference.png');
  const {data, info} = await sharp(await readFile(join(pictures, file))).flatten({background: '#ffffff'}).ensureAlpha().raw()
    .toBuffer({resolveWithObject: true});
  await sharp(data, {raw: {width: info.width, height: info.height, channels: 4}}).png().toFile(reference);
  const result = await capture({data: new Uint8ClampedArray(data), width: info.width, height: info.height}, {effort, fidelity: {quality}});
  const target = await look(reference, result.bytes, '.jxl'), webp = await smallest(reference, target);
  const row = {file, jxl: {bytes: result.bytes.length, score: target}, webp};
  console.log(JSON.stringify(row));
  if (!webp) continue;
  sum.files++; sum.jxl += row.jxl.bytes; sum.webp += webp.bytes; if (row.jxl.bytes < webp.bytes) sum.smaller++;
}
console.log(JSON.stringify({effort, quality, files: sum.files, smallerFiles: sum.smaller, smallerThanWebp: +(1 - sum.jxl / sum.webp).toFixed(3)}));
await close?.();
