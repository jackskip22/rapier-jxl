// SPDX-License-Identifier: MIT
import {readFile, writeFile, mkdtemp, mkdir, rm} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {tmpdir} from 'node:os';
import {join, basename} from 'node:path';
import {smaller} from '../jpeg.mjs';
import {decodeJpegPixels} from '../../jpeg-scaled-decode.mjs';
import {prepareLook, lookWhole} from '../../photo-look.mjs';
import {ssimulacra2} from '../../ssimulacra2.mjs';
import {scoreStill} from '../../../../tools/cvvdp-still.mjs';

const timed = async job => { const ms = []; let value; for (let i = 0; i < 3; i++) { const t = performance.now(); value = await job(); ms.push(performance.now() - t); } return {value, ms: Math.round(ms.sort((a, b) => a - b)[1])}; };
const run = (tool, args) => { try { return new Uint8Array(execFileSync(tool, args, {maxBuffer: 1 << 30})); } catch (error) { if (error.code === 'ENOENT') return null; throw error; } };
const ppm = ({data, width, height}) => {
  const head = Buffer.from(`P6\n${width} ${height}\n255\n`), out = Buffer.alloc(head.length + width * height * 3);
  head.copy(out);
  for (let i = 0, at = head.length; i < width * height; i++) for (let c = 0; c < 3; c++) out[at++] = data[i * 4 + c];
  return out;
};
function segments(bytes) {
  const out = [];
  for (let at = 2; bytes[at + 1] !== 0xDA;) {
    const next = at + 2 + (bytes[at + 2] << 8 | bytes[at + 3]);
    if (bytes[at + 1] >= 0xE0 && bytes[at + 1] <= 0xEF || bytes[at + 1] === 0xFE) out.push([at, next]);
    at = next;
  }
  return out;
}
const named = (s, marker, name) => s[1] === marker && String.fromCharCode(...s.subarray(4, 4 + name.length)) === name;
function withSourceMarkers(file, source) {
  const kept = segments(source).map(([a, b]) => source.subarray(a, b)), own = segments(file).map(([a, b]) => file.subarray(a, b));
  const jfif = kept.find(s => named(s, 0xE0, 'JFIF\0')) ?? own.find(s => named(s, 0xE0, 'JFIF\0'));
  const body = file.subarray(own.length ? segments(file).at(-1)[1] : 2);
  return new Uint8Array(Buffer.concat([file.subarray(0, 2), ...(jfif ? [jfif] : []), ...kept.filter(s => !named(s, 0xE0, 'JFIF\0') && !named(s, 0xEE, 'Adobe')), body]));
}
async function stored(bytes) {
  let picture;
  await decodeJpegPixels(bytes, {bands: ({width, height}) => {
    picture = {data: new Uint8Array(width * height * 4), width, height};
    return (y, rows, view) => picture.data.set(view, y * width * 4);
  }});
  return picture;
}
const METERS = ['look', 'cvvdp', 'ssimulacra2'];

const tmp = await mkdtemp(join(tmpdir(), 'jpeg-smaller-')), jpegtran = process.env.JPEGTRAN ?? 'jpegtran', mozjpeg = process.env.MOZJPEG, out = process.env.OUT;
await prepareLook();
try {
  for (const path of process.argv.slice(2)) {
    const source = new Uint8Array(await readFile(path)), reference = await decodeJpegPixels(source), {width, height} = reference;
    const storedFile = join(tmp, 'stored.ppm'), name = basename(path, '.jpg');
    await writeFile(storedFile, ppm(await stored(source)));
    const whole = lookWhole(reference.data, width, height);
    const read = async bytes => {
      const shown = await decodeJpegPixels(bytes), reading = whole.begin();
      reading.push(0, height, [shown.data]);
      return {bytes: bytes.length, look: +reading.finish()[0].toFixed(2), cvvdp: +scoreStill(reference, shown).jod.toFixed(4),
        ssimulacra2: +ssimulacra2({rgba: reference.data}, {rgba: shown.data}, width, height).score.toFixed(2)};
    };
    const save = (tag, bytes) => out && writeFile(join(out, `${name}-${tag}.jpg`), bytes);
    if (out) { await mkdir(out, {recursive: true}); await save('source', source); }
    const chosen = await smaller(source), rewrite = await smaller(source, {method: 'rewrite'});
    const {value: fresh, ms: pixelsMs} = await timed(() => smaller(source, {method: 'pixels'}));
    const row = {file: basename(path), width, height, source: source.length, target: chosen.target,
      smaller: chosen.bytes ? {method: chosen.method, bytes: chosen.bytes.length} : 'keep the source',
      rewrite: rewrite.bytes ? rewrite.bytes.length : 'not smaller',
      pixels: fresh.bytes ? {jpegQuality: fresh.jpegQuality, subsampling: fresh.subsampling, ms: pixelsMs, ...await read(fresh.bytes)} : 'not smaller at the look'};
    if (fresh.bytes) await save('rapier', fresh.bytes);
    const lossless = run(jpegtran, ['-optimize', '-progressive', '-copy', 'all', path]);
    row.jpegtran = lossless ? lossless.length : 'not installed';
    if (!mozjpeg) row.mozjpeg = 'MOZJPEG not set';
    else if (fresh.bytes) {
      const flags = fresh.subsampling === 'gray' ? ['-grayscale'] : fresh.subsampling === '4:4:4' ? ['-sample', '1x1'] : ['-sample', '2x2'];
      const tried = new Map();
      const at = async quality => {
        if (!tried.has(quality)) {
          const bytes = withSourceMarkers(run(mozjpeg, ['-quality', String(quality), ...flags, storedFile]), source);
          tried.set(quality, {quality, file: bytes, ...await read(bytes)});
        }
        return tried.get(quality);
      };
      row.mozjpeg = {};
      for (const meter of METERS) {
        const ours = row.pixels[meter];
        if ((await at(100))[meter] < ours) { row.mozjpeg[meter] = `under ours at quality 100 (${(await at(100))[meter]})`; continue; }
        let lo = 0, hi = 100;
        while (hi - lo > 1) { const mid = (lo + hi) >> 1; if ((await at(mid))[meter] >= ours) hi = mid; else lo = mid; }
        const {file, ...match} = await at(hi);
        match.ms = (await timed(() => run(mozjpeg, ['-quality', String(hi), ...flags, storedFile]))).ms;
        row.mozjpeg[meter] = {...match, saved: +(100 * (1 - fresh.bytes.length / match.bytes)).toFixed(1)};
        await save(`mozjpeg-${meter}-q${hi}`, file);
      }
    }
    whole.release();
    console.log(JSON.stringify(row));
  }
} finally { await rm(tmp, {recursive: true, force: true}); }
