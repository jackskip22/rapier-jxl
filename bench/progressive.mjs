import {readFileSync} from 'node:fs';
const [dir, ...files] = process.argv.slice(2);
const {encode} = await import(dir + '/dist/max.mjs');
for (const f of files) {
  const png = readFileSync(f);
  const a = await encode(new Blob([png]), {effort: 7, fidelity: {quality: 90}});
  const b = await encode(new Blob([png]), {effort: 7, fidelity: {quality: 90}, progressive: true});
  console.log([f.split('/').pop(), a.bytes.length, b.bytes.length, ((b.bytes.length / a.bytes.length - 1) * 100).toFixed(2) + '%'].join('\t'));
}
process.exit(0);
