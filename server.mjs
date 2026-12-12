// Serves the capture page: SnapDOM, the jpegxl package and the plug-in file of one arm (before or after the fix).
//   SNAPDOM=<package dir> JPEGXL=<package dir> node server.mjs
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { join, extname, normalize } from 'node:path';

const here = new URL('.', import.meta.url).pathname;
const { SNAPDOM, JPEGXL } = process.env;
const types = { '.jpg': 'image/jpeg', '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.wasm': 'application/wasm', '.json': 'application/json' };
// The plug-in names the encoder's modules jpegxl/... or rapier-jxl/...: both name the same files.
const files = { 'page-rects': '/jpegxl/examples/page-rects.js', 'capture-complete': '/jpegxl/dist/capture-complete.browser.mjs', decode: '/jpegxl/dist/decode.browser.mjs' };
const imports = { '@zumer/snapdom': '/snapdom/dist/snapdom.mjs' };
for (const [name, file] of Object.entries(files)) for (const pkg of ['jpegxl', 'rapier-jxl']) imports[`${pkg}/${name}`] = file;
const within = (root, rest) => { const file = normalize(join(root, rest)); if (!file.startsWith(normalize(root))) throw new Error('outside'); return file; };

createServer(async (req, res) => {
  const url = new URL(req.url, 'http://host'), path = decodeURIComponent(url.pathname), headers = { 'cache-control': 'no-store' };
  try {
    let body, file;
    if (path === '/' || path === '/page.html') {
      body = (await readFile(join(here, 'page.html'), 'utf8')).replace('<!--IMPORTMAP-->', `<script type="importmap">${JSON.stringify({ imports })}</script>`);
      file = 'page.html';
    } else if (path === '/plugin.js') {
      const arm = url.searchParams.get('arm');
      if (arm !== 'before' && arm !== 'after') throw new Error('arm is before or after');
      file = join(here, 'plugin', `${arm}.js`);
    } else if (path === '/page.mjs' || path === '/photo.jpg') file = join(here, path.slice(1));
    else if (path.startsWith('/snapdom/')) file = within(SNAPDOM, path.slice(9));
    else if (path.startsWith('/jpegxl/')) file = within(JPEGXL, path.slice(8));
    else throw new Error('not here');
    body ??= await readFile(file);
    res.writeHead(200, { ...headers, 'content-type': types[extname(file)] || 'application/octet-stream' });
    res.end(body);
  } catch (error) {
    res.writeHead(404, headers); res.end(String(error.message));
  }
}).listen(+(process.env.PORT || 8000), '127.0.0.1');
