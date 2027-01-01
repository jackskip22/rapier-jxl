# JPEG XL images for Vite

A plug-in for Vite 6, 7, 8, and Vite+. An image import becomes a JPEG XL file at build. The original stays for browsers
that do not show JPEG XL.

JPEGs without resizing or a custom reader are recompressed losslessly and restore the original JPEG exactly. rapier-jxl is the encoder inside rapier.website, the free Markdown editor
and painting app.

```sh
npm install --save-dev jpegxl
npx jpegxl add vite
```

`add vite` copies `rapier-jxl-vite.mjs` into the project and adds `jxl()` to `plugins` in the Vite config. It recognizes
projects that list only `vite-plus`. By hand:

```js
// vite.config.js
import {defineConfig} from 'vite';
import {jxl} from './rapier-jxl-vite.mjs';

export default defineConfig({plugins: [jxl()]});
```

In a Vite+ project, import `defineConfig` from `vite-plus`.

```js
import hero, {original} from './hero.jpg?jxl';

element.innerHTML = `<picture>
  <source srcset="${hero}" type="image/jxl">
  <img src="${original}" alt="">
</picture>`;
```

The browser takes the first `<source>` whose type it shows and falls back to the `<img>`. `hero` is the JPEG XL
file's URL and `original` the original's, both as Vite writes asset URLs (with `base`).

## Widths

`?w=480;960;1440&jxl` writes one JPEG XL file per width and gives a srcset list, `?w=640&jxl` one file and its URL.

```js
import hero, {original} from './hero.jpg?w=480;960;1440&jxl';

element.innerHTML = `<picture>
  <source srcset="${hero}" sizes="100vw" type="image/jxl">
  <img src="${original}" alt="">
</picture>`;
```

A width past the picture's own gives the picture at its own size. A JPEG at a width is decoded by rapier-jxl, so it
is encoded at `fidelity` like a PNG. A JPEG with no width stays exact.

## What each file becomes

- **JPEG without a width or `read`**: kept exactly. The JPEG XL file restores the original JPEG exactly,
  and needs no decoder at build time.
- **PNG**: encoded at `fidelity` (default `{quality: 85}`), or `'exact'` for screenshots and diagrams.
- **JPEG with a width or `read`**: encoded at `fidelity`. A width uses rapier-jxl's decoder. `read` supplies your own.

The default is High, quality 85. Set `fidelity: {quality: 75}` (Medium) for smaller files, `{quality: 90}` (Very high) for more, or `'exact'` for every pixel.

## Options

| Option | Default | Meaning |
| --- | --- | --- |
| `fidelity` | `{quality: 85}` | As rapier-jxl's `encode`: `'exact'` or `{quality}` from 1 to 100. JPEGs stay exact unless a width or `read` is set. |
| `effort` | `3` | 1 to 9. Higher efforts spend more time searching for smaller files. |
| `folder` | none | Folders whose JPEG and PNG files each get a `.jxl` beside them, named as Vite names the original (`hero-B2x.jpg` gets `hero-B2x.jxl`). The public folder too. |
| `read` | none | `(bytes, file) => ({width, height, data})`: decodes any source. JPEGs are then encoded at `fidelity`. The date, camera and place do not come along. |
| `cache` | `true` | Keeps each file in Vite's cache folder, keyed by the source, these options and the rapier-jxl version. |

`folder` suits a server that picks the file by the browser's `Accept: image/jxl` header, or a `<picture>` whose
source is the original's URL with `.jxl`. Use either `folder` or `?jxl` for a given file. Both write a copy each.

In dev, `?jxl` and `folder` files are written on first request and served as `image/jxl`.

## TypeScript

`add vite` writes `rapier-jxl-vite.d.mts` beside the plug-in and `src/rapier-jxl-images.d.ts`, which types `?jxl`
imports. By hand, copy `index.d.ts` as `rapier-jxl-vite.d.mts` and `client.d.ts` into a folder the app's tsconfig
includes.

## Errors

A `?jxl` file the encoder refuses stops the build with the file's name, the code and the fix, such as `JXL_MEMORY`
for a picture past the host's memory. A `folder` file that fails is left as it is, with a warning. Its
original still serves.

## Rolldown, tsdown and Rollup

The same plug-in works without Vite, in `plugins` of a Rolldown, tsdown (`vp pack`) or Rollup config. The imports
give the files' URLs as the bundler writes them, and the original is written beside its JPEG XL files.

## Encoding in the browser

rapier-jxl's workers start in Vite 6, 7 and 8 as installed, in dev and in build, with no Vite setting.
