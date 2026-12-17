import {execFileSync, spawn} from 'node:child_process';
import {cp, mkdir, mkdtemp, readdir, readFile, rm, symlink, writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createRequire} from 'node:module';
import {packageDir, score} from './package.mjs';

const [modules, pictures, out] = process.argv.slice(2), effort = Number(process.env.EFFORT ?? 3);
const widths = [640, 1200], port = Number(process.env.PORT ?? 3917);
const sharp = createRequire(join(modules, 'x.js'))('sharp'); sharp.cache(false);
const scratch = await mkdtemp(join(tmpdir(), 'next-bench-'));
const files = (await readdir(pictures)).filter(name => /\.(jpe?g|png)$/i.test(name)).sort();
const page = `import Image from 'next/image';
const files = ${JSON.stringify(files)};
export default function Page() {
  return <>{files.flatMap(file => ${JSON.stringify(widths)}.map(w => <Image key={file + w} src={'/' + file} width={w} height={w} alt="" />))}</>;
}
`;
const run = (cwd, args, env = {}) => execFileSync(process.execPath, args, {cwd, env: {...process.env, ...env}, stdio: 'pipe', maxBuffer: 1 << 28});
async function site(label, jxl) {
  const root = join(out, label);
  await rm(root, {recursive: true, force: true});
  await mkdir(join(root, 'app'), {recursive: true}); await mkdir(join(root, 'public'));
  await symlink(modules, join(root, 'node_modules'));
  for (const file of files) await cp(join(pictures, file), join(root, 'public', file));
  await writeFile(join(root, 'package.json'), JSON.stringify({name: label, private: true, scripts: {build: 'next build --webpack'}}));
  await writeFile(join(root, 'next.config.mjs'), 'export default {};\n');
  await writeFile(join(root, 'app/layout.jsx'), 'export default function Layout({children}) { return <html><body>{children}</body></html>; }\n');
  await writeFile(join(root, 'app/page.jsx'), page);
  if (jxl) run(root, [join(packageDir(modules), 'dist/cli.mjs'), 'add', 'next']);
  run(root, [join(modules, 'next/dist/bin/next'), 'build', '--webpack']);
  if (jxl) run(root, ['rapier-jxl-next.mjs', '--effort', String(effort)]);
  return root;
}
async function fetchAll(root, accept) {
  const server = spawn(process.execPath, [join(modules, 'next/dist/bin/next'), 'start', '-p', String(port)], {cwd: root, stdio: 'ignore'});
  try {
    for (let i = 0; i < 120; i++) { if (await fetch(`http://127.0.0.1:${port}/`).then(r => r.ok, () => false)) break; await new Promise(r => setTimeout(r, 500)); }
    const got = new Map();
    for (const file of files) for (const w of widths) {
      const response = await fetch(`http://127.0.0.1:${port}/_next/image?url=${encodeURIComponent('/' + file)}&w=${w}&q=75`, {headers: {accept}});
      got.set(`${file}@${w}`, {type: response.headers.get('content-type'), bytes: Buffer.from(await response.arrayBuffer())});
    }
    return got;
  } finally { server.kill(); await new Promise(r => server.once('exit', r)); }
}
const webp = await fetchAll(await site('webp', false), 'image/webp');
const jxl = await fetchAll(await site('jxl', true), 'image/jxl,image/webp');
const totals = {photos: {files: 0, jxlBytes: 0, webpBytes: 0, jxlLook: 0, webpLook: 0, lowerLook: 0}, exact: {files: 0, jxlBytes: 0, webpBytes: 0}};
let answered = 0;
for (const [key, mine] of jxl) {
  const [file, w] = [key.split('@')[0], Number(key.split('@')[1])], other = webp.get(key);
  if (mine.type !== 'image/jxl') { console.log(JSON.stringify({source: file, width: w, notJxl: mine.type})); continue; }
  answered++;
  const source = join(pictures, file), meta = await sharp(source, {failOn: 'none'}).rotate().toBuffer({resolveWithObject: true});
  const width = Math.min(w, meta.info.width);
  const {data, info} = await sharp(meta.data, {failOn: 'none'}).resize({width, withoutEnlargement: true}).ensureAlpha().raw().toBuffer({resolveWithObject: true});
  const reference = join(scratch, 'reference.png');
  await sharp(data, {raw: {width: info.width, height: info.height, channels: 4}}).png().toFile(reference);
  await writeFile(join(scratch, 'one.jxl'), mine.bytes); await writeFile(join(scratch, 'one.webp'), other.bytes);
  execFileSync(process.env.JXL_DJXL, [join(scratch, 'one.jxl'), join(scratch, 'decoded.pam')], {stdio: 'ignore'});
  const pam = await readFile(join(scratch, 'decoded.pam')), samples = pam.subarray(pam.indexOf('ENDHDR\n') + 7);
  const depth = Number(/DEPTH (\d+)/.exec(pam.subarray(0, 200).toString())[1]);
  let exact = samples.length === info.width * info.height * depth;
  for (let p = 0; exact && p < info.width * info.height; p++) for (let c = 0; c < 3; c++) if (samples[p * depth + c] !== data[p * 4 + c]) { exact = false; break; }
  await sharp(other.bytes).png().toFile(join(scratch, 'webp.png'));
  const seen = await sharp(other.bytes).metadata();
  if (seen.width !== info.width || seen.height !== info.height) { console.log(JSON.stringify({source: file, width: w, sizeMismatch: [seen.width, seen.height, info.width, info.height], type: other.type})); continue; }
  const row = {source: file, width: info.width, height: info.height, exact, jxl: {bytes: mine.bytes.length, score: score(reference, join(scratch, 'one.jxl'), scratch)},
    webp: {bytes: other.bytes.length, score: score(reference, join(scratch, 'webp.png'), scratch)}};
  console.log(JSON.stringify(row));
  const t = exact ? totals.exact : totals.photos;
  t.files++; t.jxlBytes += row.jxl.bytes; t.webpBytes += row.webp.bytes;
  if (!exact) { t.jxlLook += row.jxl.score; t.webpLook += row.webp.score; if (row.jxl.score < row.webp.score) t.lowerLook++; }
}
const {photos, exact} = totals;
console.log(JSON.stringify({effort, pairs: jxl.size, answeredJxl: answered, photos: {files: photos.files, jxlBytes: photos.jxlBytes, webpBytes: photos.webpBytes,
  smallerThanWebp: +(1 - photos.jxlBytes / photos.webpBytes).toFixed(3), meanLook: +(photos.jxlLook / photos.files).toFixed(1),
  webpMeanLook: +(photos.webpLook / photos.files).toFixed(1), lowerLook: photos.lowerLook, atLeastWebpLook: +(1 - photos.lowerLook / photos.files).toFixed(3)},
  exact: {files: exact.files, jxlBytes: exact.jxlBytes, webpBytes: exact.webpBytes, ofWebpBytes: exact.webpBytes ? +(exact.jxlBytes / exact.webpBytes).toFixed(3) : null}}));
