import {execFileSync} from 'node:child_process';
import {mkdtemp, readFile, writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createRequire} from 'node:module';
import {entry, score} from './package.mjs';

const [framework, modules, pictures, pairsFile, ...qualities] = process.argv.slice(2), effort = Number(process.env.EFFORT ?? 3);
const sharp = createRequire(join(modules, 'x.js'))('sharp'); sharp.cache(false);
const {encode, variants, configureDecoder} = await entry(modules, 'max');
const scratch = await mkdtemp(join(tmpdir(), 'look-sweep-'));
const pairs = (await readFile(pairsFile, 'utf8')).trim().split('\n').map(line => JSON.parse(line)).filter(row => row.webp);
if (framework === 'next') {
  const [{decode}, jpeg] = await Promise.all([entry(modules, 'decode'), entry(modules, 'jpeg')]);
  configureDecoder(decode, jpeg.restore, jpeg.recompress);
}
const rasters = [];
for (const row of pairs) {
  const file = framework === 'astro' ? row.source.slice(5) : row.source, path = join(pictures, file);
  if (framework === 'astro') {
    const data = await sharp(path, {failOn: 'none'}).rotate().resize({width: row.width, height: row.height, withoutEnlargement: true}).ensureAlpha().raw().toBuffer();
    const meta = await sharp(path, {failOn: 'none'}).metadata();
    const icc = meta.icc && !['b-w', 'grey16', 'cmyk'].includes(meta.space) && !(meta.channels < 3) ? new Uint8Array(meta.icc) : undefined;
    rasters.push({path, file, data, width: row.width, height: row.height, own: row.width, icc});
  } else {
    const turned = await sharp(path, {failOn: 'none'}).rotate().toBuffer({resolveWithObject: true});
    const data = await sharp(turned.data, {failOn: 'none'}).resize({width: row.width, withoutEnlargement: true}).ensureAlpha().raw().toBuffer();
    rasters.push({path, file, data, width: row.width, height: row.height, own: turned.info.width});
  }
  await sharp(rasters.at(-1).data, {raw: {width: row.width, height: row.height, channels: 4}}).png().toFile(join(scratch, `ref-${rasters.length - 1}.png`));
}
for (const quality of qualities.map(Number)) {
  const diffs = [], jxl = [], webp = [];
  let jxlBytes = 0, webpBytes = 0;
  for (const [i, row] of pairs.entries()) {
    const r = rasters[i];
    let result;
    if (framework === 'astro') result = await encode({data: new Uint8Array(r.data), width: r.width, height: r.height, ...(r.icc && {icc: r.icc})}, {effort, fidelity: {quality}});
    else {
      const blob = new Blob([await readFile(r.path)]);
      result = row.width < r.own ? (await variants(blob, {outputs: [{width: row.width, effort, fidelity: {quality}}]}))[0]
        : await encode(blob, {effort, fidelity: {quality}});
    }
    await writeFile(join(scratch, 'one.jxl'), result.bytes);
    const look = score(join(scratch, `ref-${i}.png`), join(scratch, 'one.jxl'), scratch);
    jxl.push(look); webp.push(row.webp.score); diffs.push(look - row.webp.score);
    jxlBytes += result.bytes.length; webpBytes += row.webp.bytes;
  }
  const mean = list => list.reduce((a, b) => a + b, 0) / list.length, sorted = [...diffs].sort((a, b) => a - b), mid = sorted.length >> 1;
  const median = sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
  console.log(JSON.stringify({framework, quality, effort, pairs: pairs.length, meanLook: +mean(jxl).toFixed(2), webpMeanLook: +mean(webp).toFixed(2),
    medianDifference: +median.toFixed(2), atLeast: diffs.filter(d => d >= 0).length, jxlBytes, webpBytes, smaller: +(1 - jxlBytes / webpBytes).toFixed(3)}));
}
