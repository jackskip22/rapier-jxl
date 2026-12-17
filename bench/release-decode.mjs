import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
const [dir, file] = process.argv.slice(2);
const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'));
const {decode} = await import(pathToFileURL(join(dir, pkg.exports['./decode'].node)).href);
const r = await decode(new Uint8Array(readFileSync(file)));
console.log(r.width, r.height);
process.exit(0);
