# rapier-jxl

[![npm](https://img.shields.io/npm/v/jpegxl)](https://www.npmjs.com/package/jpegxl)
[![downloads](https://img.shields.io/npm/dw/jpegxl)](https://www.npmjs.com/package/jpegxl)
[![license](https://img.shields.io/npm/l/jpegxl)](https://github.com/jackskip22/rapier-jxl/blob/main/LICENSE)
[![types](https://img.shields.io/npm/types/jpegxl)](https://www.npmjs.com/package/jpegxl)

Small, fast JPEG XL for websites, servers and apps

- **Screenshots:** text is automatically kept exact from quality 90, while surrounding images are still compressed. Use the [SnapDOM](https://snapdom.dev/plugins/jxl/) Official JPEG XL Plugin for fast screenshots with the rapier-jxl Complete Capture module.
- **JPEGs:** about 18% smaller, lossless, and the original JPEG can be restored from the .JXL file.
- **GIFs & Videos:** turned into animated JPEG XL files with much better quality and much smaller file sizes than GIF.
- **Photos:** 38–42% smaller than JPEG for the same quality, 33–40% smaller than WebP and 18–24% smaller than AVIF.
- **Compared to the reference encoder:** 14–17% smaller than libjxl's best lossy encoding at the same SSIMULACRA 2 score, in less processor time.
- **Lossless:** 1.5% smaller than libjxl's maximum (Effort 11) and about 16 times faster.

It runs in browsers, Node, Deno, Bun and Workers, and in Android, iOS and desktop apps with no native code. No dependencies, MIT.

[Try it in your browser](https://rapier.website/jxl) · [Measurements](https://github.com/jackskip22/rapier-jxl/blob/main/bench/README.md)

## Start

```sh
npx jpegxl photo.png        # photo.jxl beside it
npx jpegxl photos/ --out dist/
npm install jpegxl
```

```ts
import {writeFile} from 'node:fs/promises';
import {encode} from 'jpegxl/rapier';

const picture = {data: new Uint8Array([240, 120, 40, 255]), width: 1, height: 1};
const {bytes} = await encode(picture, {fidelity: {quality: 90}});
await writeFile('picture.jxl', bytes);
```

`encode` takes pixels, `ImageData`, a canvas, an `ImageBitmap`, a `VideoFrame` or a `Blob`, in 8 or 16 bits or HDR floats.

## Add it to your project

```sh
npx jpegxl add <place>
```

| Place | What it does |
| --- | --- |
| [`emdash`](https://github.com/jackskip22/rapier-jxl/tree/main/examples/emdash) | Checked JPEG XL copies of your library, with settings in **Plugins** |
| [`wordpress`](https://github.com/jackskip22/rapier-jxl/tree/main/examples/wordpress) | Converts each upload in your browser, nothing to install on the server |
| [`payload`](https://github.com/jackskip22/rapier-jxl/tree/main/examples/payload) | A JPEG XL beside every upload and size |
| [`astro`](https://github.com/jackskip22/rapier-jxl/tree/main/examples/astro) | `<Picture formats={['jxl', 'webp']} />` |
| [`next`](https://github.com/jackskip22/rapier-jxl/tree/main/examples/next) | `<Image>` serves JPEG XL, no component changes |
| [`vite`](https://github.com/jackskip22/rapier-jxl/tree/main/examples/vite), [`webpack`](https://github.com/jackskip22/rapier-jxl/tree/main/examples/webpack), [`void`](https://github.com/jackskip22/rapier-jxl/tree/main/examples/void) | `import hero from './hero.jpg?jxl'` |
| [`netlify`](https://github.com/jackskip22/rapier-jxl/tree/main/examples/netlify) | A JPEG XL copy of every JPEG and PNG after each build |
| [`workers`](https://github.com/jackskip22/rapier-jxl/tree/main/examples/workers) | A Cloudflare Worker in front of your site |
| [`r2`](https://github.com/jackskip22/rapier-jxl/tree/main/examples/r2) | A JPEG XL beside every picture put in a bucket |
| [`agents`](https://github.com/jackskip22/rapier-jxl/tree/main/examples/agents) | Five JPEG XL tools for a Cloudflare Agents project |
| `apache`, `nginx`, `caddy` | `.jxl` files served beside the originals |
| [`android`](https://github.com/jackskip22/rapier-jxl/tree/main/examples/android), [`ios`](https://github.com/jackskip22/rapier-jxl/tree/main/examples/ios), [`flutter`](https://github.com/jackskip22/rapier-jxl/tree/main/examples/flutter), [`expo`](https://github.com/jackskip22/rapier-jxl/tree/main/examples/react-native), [`capacitor`](https://github.com/jackskip22/rapier-jxl/tree/main/examples/capacitor) | The encoder inside your app, offline |
| [`electron`](https://github.com/jackskip22/rapier-jxl/tree/main/examples/electron), [`tauri`](https://github.com/jackskip22/rapier-jxl/tree/main/examples/tauri) | The browser files in your app's window |

JPEG XL is served to compatible browsers and others get the original instead. `--dry-run` shows what would change, and `npx jpegxl remove <place>` undoes it.

<details>
<summary>iOS and macOS</summary>

```swift
import RapierJXL

let codec = JXLCodec()
let jxl = try await codec.encode(photo, quality: 80, effort: 3)   // Data (or UIImage on iOS) in, JPEG XL out
let small = try await codec.recompress(jpeg: jpegData)            // the same JPEG back with restore
let clip = try await codec.animate(video: movieURL)               // every frame, each with its time
```

</details>

<details>
<summary>Android</summary>

```js
// assets/encoder.mjs, the WebView's worker
import {encode} from './jpegxl/upload.mjs';
import {recompress, restore} from './jpegxl/jpeg.mjs';

onmessage = async ({data: {bytes, mime, jpegBytes}}) => { // from Kotlin's message port
  const photo = await encode(new Blob([bytes], {type: mime}), {fidelity: {quality: 80}});
  const smaller = await recompress(jpegBytes);
  const original = (await restore(smaller.bytes)).bytes; // the exact same JPEG
};
```

Android 8.0 or newer, WebView 116 or newer. No NDK and no Internet permission.

</details>

<details>
<summary>Flutter</summary>

```dart
import 'package:rapier_jxl/rapier_jxl.dart';

final codec = JXLCodec();
final jxl = await codec.encode(photoBytes, quality: 80, effort: 3);
final clip = await codec.animateVideo(mp4Bytes, type: 'video/mp4');
```

Android 8.0, iOS 16.4 and macOS 13.3 or newer.

</details>

<details>
<summary>React Native and Expo</summary>

```tsx
const App = () => <JXLProvider><Screen /></JXLProvider>;
const jxl = useJXL(); // in Screen
const out = await jxl.encode(photo, {quality: 80, effort: 3});
```

Works in Expo managed apps and Expo Go.

</details>

<details>
<summary>Static sites</summary>

```sh
npx jpegxl site dist/
```

Converts the folder's images and writes `<picture>` into each HTML file. `--dry-run` lists what it would change.

</details>

<details>
<summary>Apache, nginx and Caddy</summary>

```sh
npx jpegxl public/ --keep-extension
npx jpegxl add apache public/
```

Or `nginx` or `caddy`. Add `--url https://example.com` to check whether a CDN in front of the site honors `Vary: Accept`.

</details>

<details>
<summary>Cloudflare Workers and R2</summary>

```sh
npx jpegxl public/ --keep-extension
npx jpegxl add workers --route example.com/*
npx jpegxl add r2 --bucket photos
```

On Workers Paid, `--paid` converts in the Worker. `--space-saver` keeps JPEGs only as JPEG XL and gives the original JPEG to browsers that need it.

</details>

## Quality

| `quality` | |
| --- | --- |
| 75 | Medium |
| 85 (default) | High |
| 90 | Very high |
| `'exact'` | Every pixel |

The Rapier Meter measures how close a picture looks to its original. It combines the most useful parts of Butteraugli, SSIMULACRA 2 and ColorVideoVDP. Quality 90 is generally defined by the JPEG XL reference encoder as "visually lossless" and is often overkill - Quality 85 and below usually look just as good, even when compared side-by-side.

## Effort

| `effort` | Use |
| --- | --- |
| 1–3 | Uploads and live previews in the browser |
| 4–6 | Quick batch jobs |
| 7 (default) | Photos and screenshots |
| 8–9 | Smaller files from a build step or server |
| 10 | The smallest lossless files |

Effort numbers differ between encoders. Compare them by the time each takes to reach the file size you need.

## Modules

Import only what you need.

| Module | For | Brotli |
| --- | --- | --- |
| `jpegxl/rapier` | Photos and screenshots, efforts 6–9 (exact 2–9) | 512 KB |
| `jpegxl/max` | Every still image feature, efforts 1–10 | 793 KB |
| `jpegxl/upload` | Fast uploads in the browser, efforts 1–3 | 433 KB |
| `jpegxl/capture-complete` | Screenshots with photos and exact text | 405 KB |
| `jpegxl/capture` | Exact screenshots | 68 KB |
| `jpegxl/jpeg` | JPEGs made smaller and restored exactly | 259 KB |
| `jpegxl/restore` | Only the way back to the JPEG | 74 KB |
| `jpegxl/animation` | Videos, GIFs and frames | 805 KB |
| `jpegxl/format` | Every codestream feature | 790 KB |
| `jpegxl/decode` | Pixels, frames, regions and extra channels | 142 KB |
| `jpegxl/polyfill` | JPEG XL in any browser, animated too | 25 KB |
| `jpegxl/serve` | The right file for each browser | 74 KB |
| `jpegxl/metadata` | Headers, Exif, XMP and smaller sizes | 95 KB |
| `jpegxl/resumable` | Encodes across short edge requests | 78 KB |
| `jpegxl/verify` | A file checked against its source | 144 KB |
| `jpegxl/hdr` | OpenEXR and Radiance files | 13 KB |

## Uploads

```ts
import {encode, fit} from 'jpegxl/upload';

async function compress(file: File): Promise<Blob> {
  const result = await encode(file, {fidelity: {quality: 82}});
  if (!result.meetsTarget) throw new Error(result.reason.message);
  return new Blob([result.bytes], {type: 'image/jxl'});
}
const small = (file: File) => fit(file, {maxBytes: 100_000}); // `meetsTarget` says whether it fit
```

`variants` makes multiple sizes from one image.

## Screenshots

```ts
import {capture} from 'jpegxl/capture';
import {capture as capturePage} from 'jpegxl/capture-complete';
import {pageRects} from 'jpegxl/page-rects';

const lossless = (canvas: HTMLCanvasElement) => capture(canvas);
// Every 8-bit sample stays within two levels of the input.
const bounded = (canvas: HTMLCanvasElement) => capture(canvas, {fidelity: {maxError: 2}});
// Lossy photos, exact text. `element` is what a library drew to the canvas.
const screenshot = (element: HTMLElement, canvas: HTMLCanvasElement) =>
  capturePage(canvas, {...pageRects(element, canvas), fidelity: {quality: 92}});
```

`pageRects` finds the text and photos in an element. Text stays exact at every effort from quality 90.

With [SnapDOM's official JPEG XL plugin](https://snapdom.dev/plugins/jxl/):

```js
import {snapdom} from '@zumer/snapdom';
import {jxl} from '@zumer/snapdom-plugins/jxl';

const result = await snapdom(document.querySelector('#card'), {plugins: [jxl()]});
await result.download({format: 'jxl', filename: 'card'});
```

Effort 3 is the fast default. Effort 7 usually makes significantly smaller files.

## JPEG and decoding

```ts
import {recompress, restore} from 'jpegxl/jpeg';
import {decode} from 'jpegxl/decode';
import {header} from 'jpegxl/metadata';

async function roundTrip(jpeg: Uint8Array) {
  const packed = await recompress(jpeg);
  if (!packed.meetsTarget) throw new Error(packed.reason.message);
  return (await restore(packed.bytes)).bytes; // the original JPEG
}
const pixels = async (file: Uint8Array) => (await decode(file)).data; // RGBA
const size = (file: Uint8Array) => header(file); // synchronous
```

- `decode(file, {region})` reads only the part you show.
- `decode(file, {onFrame})` plays an animation of any length with flat memory.
- `smaller(jpeg)` from `jpegxl/jpeg` writes a smaller JPEG that stays a JPEG.
- HDR phone photos keep their glow and come back exactly. `{gainMap: false}` makes their files smaller.
- `slice` and `placeholder` from `jpegxl/metadata` cut a smaller size from a progressive file in milliseconds.

## Animation

```js
import {encode} from 'jpegxl/animation';

const gif = await (await fetch('cat.gif')).blob();
const {bytes} = await encode(gif);
```

It plays in every browser with `jpegxl/polyfill`.

## Serving

```ts
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {serve} from 'jpegxl/serve';

const stored = await readFile('photo.jxl'); // made once: npx jpegxl photo.jpg
createServer((req, res) => serve(stored, req, res).catch(console.error)).listen(3000);
```

`serve` picks JPEG XL, the original JPEG or your fallback by `Accept`. Workers, Deno and Bun: `return serve(stored, request)`.

## Without a bundler

```html
<script type="module">
  import {encode} from 'https://cdn.jsdelivr.net/npm/jpegxl@9.2.0/dist/rapier.browser.mjs';
  const canvas = document.querySelector('canvas');
  if (canvas) await encode(canvas);
</script>
```

## Options

- `fidelity`: `{quality: 1–100}` or `'exact'`.
- `effort`: 1–10 in `jpegxl/max`.
- `progressive: true`: the whole picture shows from the first bytes and sharpens, for which the cost is files growing 4 to 20% larger.
- `metadata: false` keeps only the color profile. `location: false` removes the location.
- `original` takes the file your pixels came from and keeps its metadata.
- `webgpu`: lossless effort 10 uses it where it can. `'required'` also runs lossy efforts 7 to 10 on it, and `false` turns it off.
- `onProgress` and `signal` on every encoding call.

Command line: `--quality`, `--effort`, `--max-bytes`, `--out`, `--keep-extension`, `--exact`, `--jpeg-pixels`, `--no-metadata`, `--no-location`, `--jobs`, `--verify`, `--restore`, `--json`.

<details>
<summary>Resumable encoding for edge isolates</summary>

An encode continues across requests and writes the same file as one call.

```ts
import {start, advance, finish, type ResumableStore} from 'jpegxl/resumable';
import {encode} from 'jpegxl/upload';

// A Map and store. In production: R2, KV or a database.
const memoryStore = (original: Uint8Array): ResumableStore => {
  const parts = new Map<string, Uint8Array>();
  return {
    readSource: (offset, length) => original.subarray(offset, offset + length),
    read: ref => parts.get(ref.hash)!,
    write: (ref, bytes) => void parts.set(ref.hash, bytes),
  };
};

async function run(original: Uint8Array, sha256: string) {
  const input = {generation: '1', sha256, byteLength: original.length, kind: 'file' as const};
  const job = {operation: encode, store: memoryStore(original), input};
  let state = await advance(await start({...job, options: {fidelity: {quality: 82}}}), job);
  while (!state.done) state = await advance(state.checkpoint, job); // one request each: save the checkpoint
  return finish(state.checkpoint, job);
}
```

`workerAdmission({operation: encode, width, height})` says whether a job fits a Workers isolate.

</details>

<details>
<summary>Workers and queues</summary>

```ts
import {encode, configure, close} from 'jpegxl/upload';

configure({helpers: {count: 3, memoryBytes: 1 << 30}});
try {
  const photo = {data: new Uint8Array(1200 * 900 * 4).fill(200), width: 1200, height: 900};
  const {bytes} = await encode(photo);
} finally {
  await close();
}
```

In browsers each module runs in its own worker. Node, Deno and Bun use helper threads for large pictures, and `configure({helpers: {count: 0}})` turns those off.

</details>

<details>
<summary>Browser requirements</summary>

- WebAssembly with SIMD.
- The Content Security Policy needs `'wasm-unsafe-eval'`, and from a CDN `blob:` in `worker-src`.
- With esbuild, Rollup or Angular, copy the module's file beside the bundle. Apps that serve `.wasm` files separately can use `jpegxl/precompiled/<module>` with `jpegxl/wasm-modules`.
- Node 22.3 or newer. From CommonJS: `await import('jpegxl/rapier')`.

</details>

<details>
<summary>Error codes</summary>

| Code | Meaning |
| --- | --- |
| `JXL_OPTIONS` | An option is unknown or not allowed. |
| `JXL_INPUT` | The input is missing, empty, wrong for the call, or changed while read. |
| `JXL_DIMENSIONS` | The picture is larger than the format or the host allows. |
| `JXL_JPEG`, `JXL_DECODE` | Not a JPEG, or not a valid JPEG XL file. |
| `JXL_RECONSTRUCTION` | No JPEG reconstruction data in the file. |
| `JXL_TARGET` | The fidelity asked for cannot be reached. |
| `JXL_PLATFORM` | This host cannot decode the input or lacks an API. |
| `JXL_MEMORY`, `JXL_LIMIT` | Not enough memory, or a byte or queue bound you set. |
| `JXL_WASM`, `JXL_WEBGPU` | No WebAssembly with SIMD, or `webgpu: 'required'` with no device. |
| `JXL_WORKER`, `JXL_IO` | A worker would not start, or a Blob or image could not be read. |
| `JXL_CLOSED` | The codec is closed. |
| `JXL_SETUP` | `npx jpegxl add` or `remove` cannot recognize or safely change the project. Nothing was changed. |
| `JXL_UNSUPPORTED` | A valid request this version does not do. |
| `JXL_INTERNAL` | A fault in rapier-jxl. |

</details>

## Agents

`npx jpegxl photos/ --out out/ --json` prints one JSON object for each file. The package carries `skills/rapier-jxl/SKILL.md`. In a chat, [Rapier's MCP server](https://rapier.website/agents) converts pictures to JPEG XL or SVG.

## Used by

- [Rapier](https://rapier.website), the open source Markdown editor, drawing and painting app, also for [Android](https://play.google.com/store/apps/details?id=app.rapier&referrer=utm_source%3Djxl-readme)
- [SnapDOM](https://snapdom.dev/plugins/jxl/) Official JPEG XL Plugin
- [EmDash](https://plugins.emdashcms.com/plugins/@rapier.website/jxl) Image Optimizer
- JPEG XL for [Obsidian](https://obsidian.md/plugins?id=jpeg-xl) and [VS Code](https://marketplace.visualstudio.com/items?itemName=rapier.jxl)
- [JPEG XL Converter for Windows](https://apps.microsoft.com/detail/9N1WNXSD3Z1H)

## Contributing

Anybody is welcome to contribute to rapier-jxl, which is intended to be as universal as possible. For feedback, requests or questions, [join the discussion](https://github.com/jackskip22/rapier-jxl/discussions).

The goal is to make rapier-jxl as easy, fast, small, powerful and reliable as possible for every use case, while keeping the architecture simple and general. For very common use cases, we can add examples and plugins. The codec is only WebAssembly text (WAT) and JavaScript, with some WGSL where GPU can help.

