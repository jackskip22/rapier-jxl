// Serves the capture page: SnapDOM (the release or the main branch), the jpegxl package and its SnapDOM plug-in,
// as written or with safari-fix.js in place of its safari().
//   SNAPDOM_RELEASE=<package dir> SNAPDOM_MAIN=<source dir> JPEGXL=<package dir> node server.mjs
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join, extname, normalize } from 'node:path';

const here = new URL('.', import.meta.url).pathname;
const { SNAPDOM_RELEASE, SNAPDOM_MAIN, JPEGXL } = process.env;
const types = { '.jpg': 'image/jpeg', '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.wasm': 'application/wasm', '.json': 'application/json' };
const snapdom = { release: '/snapdom-release/dist/snapdom.mjs', main: '/snapdom-main/src/index.js' };
const imports = sd => ({
  '@zumer/snapdom': snapdom[sd],
  'jpegxl/page-rects': '/jpegxl/examples/page-rects.js',
  'jpegxl/capture-complete': '/jpegxl/dist/capture-complete.browser.mjs',
  'jpegxl/decode': '/jpegxl/dist/decode.browser.mjs',
  'jpegxl/max': '/jpegxl/dist/max.browser.mjs',
});
const fix = await readFile(join(here, 'safari-fix.js'), 'utf8');
const SAFARI = /\n\/\/ Safari as SnapDOM tells it[^\n]*\nfunction safari\(\) \{\n[\s\S]*?\n\}\n/;
const within = (root, rest) => { const file = normalize(join(root, rest)); if (!file.startsWith(normalize(root))) throw new Error('outside'); return file; };

createServer(async (req, res) => {
  const url = new URL(req.url, 'http://host'), path = decodeURIComponent(url.pathname);
  const headers = { 'cache-control': 'no-store' };
  try {
    let body, file;
    if (path === '/' || path === '/page.html') {
      const sd = url.searchParams.get('sd') === 'main' ? 'main' : 'release';
      body = (await readFile(join(here, 'page.html'), 'utf8')).replace('<!--IMPORTMAP-->', `<script type="importmap">${JSON.stringify({ imports: imports(sd) })}</script>`);
      file = 'page.html';
    } else if (path === '/plugin.js') {
      const fixed = url.searchParams.get('fix') === '1';
      body = await readFile(join(JPEGXL, 'examples/snapdom/jxl.js'), 'utf8');
      if (!SAFARI.test(body)) throw new Error('the plug-in has no safari()');
      if (fixed) body = body.replace(SAFARI, fix);
      file = 'plugin.js';
    } else if (path === '/page.mjs' || path === '/photo.jpg') file = join(here, path.slice(1));
    else if (path.startsWith('/snapdom-release/')) file = within(SNAPDOM_RELEASE, path.slice(17));
    else if (path.startsWith('/snapdom-main/')) file = within(SNAPDOM_MAIN, path.slice(14));
    else if (path.startsWith('/jpegxl/')) file = within(JPEGXL, path.slice(8));
    else throw new Error('not here');
    // SnapDOM's source names modules without .js, and a folder for its index.js.
    if (!extname(file) && !body) {
      if (existsSync(file + '.js')) file += '.js';
      else if (existsSync(join(file, 'index.js'))) { res.writeHead(302, { ...headers, location: path + '/index.js' }); return res.end(); }
    }
    body ??= await readFile(file);
    res.writeHead(200, { ...headers, 'content-type': types[extname(file)] || 'application/octet-stream' });
    res.end(body);
  } catch (error) {
    res.writeHead(404, headers); res.end(String(error.message));
  }
}).listen(+(process.env.PORT || 8000), '127.0.0.1');
