---
name: rapier-jxl
description: Convert PNG, JPEG, GIF and other image files or folders to JPEG XL with npx jpegxl. Make a WordPress site's images smaller. JPEGs recompress losslessly and restore exactly. Node 22.3+.
---

# JPEG XL

The npm package and command are `jpegxl`. Use the smallest entry that does the job. Encoding modules run page calls in their own workers. Encoding operations return a result with `bytes`, `kept`, `meetsTarget` and `fidelity`.

| Entry | Use |
| --- | --- |
| `jpegxl/upload` | Fast still uploads: `encode`, `fit`, `variants` at efforts 1–3 (default 3: fast, not the smallest files). `capture` for page photos at 1–3. |
| `jpegxl/rapier` | Still `encode` at lossy efforts 6–9 (default 7) and exact efforts 2–9. HDR, 16-bit samples and WebGPU where faster. |
| `jpegxl/max` | Full still `encode` at efforts 1–10 (default 7), `fit` and `variants` at 1–9 (default 7), JPEG files, `progressive`, `{ssimulacra2}`, `firstRegion`, rows, GPU textures and resumable still steps. |
| `jpegxl/capture` | Exact or bounded-error 8-bit page screenshots, efforts 1–5 (default 3). `capture` with `fidelity: 'exact'` or `{maxError: 0..8}`. |
| `jpegxl/capture-complete` | `capture` at efforts 1–9 (default 3: fast, not the smallest file), including lossy photos with `exactRects` and `photoRects` to protect known text. |
| `jpegxl/animation` | `encode` animated GIFs, frame lists or browser-playable video to animated JPEG XL. Video frames stream through encoding windows. Outside a browser, supply decoded video frames. |
| `jpegxl/jpeg` | `recompress(jpeg)` saves the exact JPEG coefficients and reconstruction. `restore(jxl)` restores the original JPEG exactly. `smaller(jpeg)` writes a smaller JPEG that stays JPEG at the same look. Ultra HDR gain maps stay in `jhgm` by default (`{gainMap: false}` keeps them only in `jbrd`). |
| `jpegxl/decode` | `decode` a JPEG XL to pixels or frames, optionally with a `region`, `extraChannels: true`, `onFrame` or `partial: true`. |
| `jpegxl/verify` | `verify(original, result)` independently checks exact pixels, JPEG restoration or a declared lossy target. |
| `jpegxl/serve` | `serve` chooses JPEG XL, a restorable JPEG or a supplied `fallback` from the Accept header. `acceptsJxl` tests an Accept header. |
| `jpegxl/restore` | `restore(jxl)` as in `jpegxl/jpeg`. With `{partial: true}` it writes a JPEG with the exact coefficients from a file that has no reconstruction data. |
| `jpegxl/resumable` | `start`, `advance`, `finish` with a durable `Checkpoint` and `ResumableStore` for work split across requests (`encode`, `fit` and `variants` from `jpegxl/max` or `jpegxl/upload`, `capture`, `recompress`, `restore` and `verify`). `workerAdmission` checks measured memory admission. |
| `jpegxl/metadata` | `header`, `inspect`, `edit` without decoding pixels. `sourceMetadata` reads Exif and XMP from JPEG, PNG or WebP for upright pixels. `carry` adds a gain map, Exif, XMP, JUMBF and any other part of the original, and `carried` reads them all back. `placeholder` and `slice` extract lower-resolution JPEG XL files. |
| `jpegxl/hdr` | `read` OpenEXR or Radiance images before encoding their samples. |

For stills, `fidelity: {quality: 85}` is the default, steered by the Rapier Meter (measured from effort 6 up, and at effort 5 on all but photographs, while efforts 1 to 4 map it straight to quantization). `100` or `'exact'` is lossless. `encode` takes lossy efforts 6 to 9 and exact efforts 2 to 9 in `jpegxl/rapier` (default 7) and efforts 1 to 10 in `jpegxl/max` (default 7), where effort 8 keeps effort 7's file on photographs when it saves under 1%. Higher effort spends more time searching for a smaller file at the same quality. `fit` and `variants` live in `jpegxl/max` (efforts 1–9, default 7) and `jpegxl/upload` (efforts 1–3, default 3). To impose a byte budget, use `fit(input, {maxBytes: 100000})` from `jpegxl/max` or `jpegxl/upload` (highest quality the search finds within the byte budget). An unmet fit has `meetsTarget: false`, `bytes: null` and `reason.code: 'JXL_TARGET'`. `variants` makes independently sized outputs with per-output `maxBytes`. An output only enlarges the source when it sets `upscale: true`. In `jpegxl/max` and `jpegxl/upload`, an exact input JPEG keeps its reconstruction unless `jpeg: 'pixels'` is chosen (`jpegxl/rapier` refuses JPEG files with `JXL_UNSUPPORTED`). In Node, Deno, Bun and Workers a JPEG Blob at a quality needs `configureDecoder(decode, null, recompress)` first, with `decode` from `jpegxl/decode` and `recompress` from `jpegxl/jpeg`. `recompress` itself takes JPEG bytes and needs nothing.

For a lossy VarDCT still in `jpegxl/max` or `jpegxl/upload`, `encode(input, {progressive: true})` adds 1:8, 1:4, 1:2 and full detail. `placeholder(bytes)` cuts the 1:8 image. `slice(bytes, {scale: 2})` cuts 1:2 when present. These calls do not decode pixels and refuse unsupported files. `serve` can choose a pass with `width`, `maxBytes` or `responsive: true`. `responsive` reads viewport width and DPR.

An animation's `unproved` lists frames that needed its final quality repair and whether it raised quality or returned an exact file.

## Mistakes

| Wrong | Right |
| --- | --- |
| `encode(x, {quality: 85})` | `encode(x, {fidelity: {quality: 85}})` |
| `encode(x, {lossless: true})` | `encode(x, {fidelity: 'exact'})` |
| `encode(await readFile('a.png'))` or `{data: pngBytes}` | `encode(new Blob([await readFile('a.png')]))` |
| `fit`, `variants`, JPEG files, `progressive` or lossy efforts 1–5 on `jpegxl/rapier` | `jpegxl/max` (efforts 1–10, `fit` and `variants` 1–9) or `jpegxl/upload` (efforts 1–3) |
| SnapDOM's `jxl()` or `capture` at the default effort 3 for a file people keep | a higher effort such as `jxl({effort: 7})`: effort 3 is fast but does not make the smallest files, and effort 7 often makes a page with photos significantly smaller |
| `effort: 10` on `jpegxl/rapier` or by habit | the default: 7 in `jpegxl/rapier` and `jpegxl/max`, 3 in `jpegxl/upload`. Effort 10 lives in `jpegxl/max` and is a much longer search. |
| `jpegxl/rapier` or `jpegxl/max` at effort 7 in a Cloudflare Worker | `jpegxl/upload` or `recompress` from `jpegxl/jpeg`, checked with `workerAdmission`: effort 7 needs more than the 128 MB isolate |
| `--quality 85` on a JPEG for the default | no `--quality`: a JPEG stays exact. With it, the smaller of exact and that quality at efforts 6–10. |
| `void serve(stored, req, res)` | `serve(stored, req, res).catch(console.error)`: a refusal rejects after answering 500 |

## CLI

```sh
npx jpegxl photo.png --json
npx jpegxl photos/ --out out/ --jobs 4 --json
npx jpegxl public/ --keep-extension --json
npx jpegxl site dist/ --json
npx jpegxl hero.png --max-bytes 100KB --json
npx jpegxl original.jpg --json
npx jpegxl photo.jxl --out photo.jpg --json
npx jpegxl verify photos/ out/ --json
npx jpegxl add --json
npx jpegxl add payload --json
npx jpegxl add vite --json
npx jpegxl add void --json
npx jpegxl remove emdash --json
```

`add` lists 22 places: `emdash`, `wordpress`, `payload`, `astro`, `vite`, `webpack`, `next`, `netlify`, `workers`, `r2`, `agents`, `apache`, `nginx`, `caddy`, `void`, `android`, `ios`, `flutter`, `expo`, `capacitor`, `electron`, `tauri`. Run it inside the project folder. `add vite` recognizes `vite` and `vite-plus`. `add void` installs browser upload and Worker storage helpers. `remove <place>` supports every listed place and preserves files you edited. For normal conversion, options are `--quality 1-100` (default 85, JPEG default exact), `--effort 1-10` (default 7, higher takes longer for smaller files, exact JPEG recompression runs up to effort 10 and effort 10 cannot use `--max-bytes`), `--exact`, `--jpeg-pixels`, `--max-bytes`, `--out`, `--keep-extension`, `--jobs` (worker count, folder default all cores bounded by free memory, single file 0), `--verify`, `--json`. `selftest` is also available.

To make a WordPress site's images smaller, run `npx jpegxl add wordpress` in the folder with `wp-config.php`, or pass `--path <dir>`. Then activate **JPEG XL Image Optimizer** in **Plugins**.

To add JPEG XL uploads and `<Picture>` serving to a Payload CMS project, run `npx jpegxl add payload` in the folder with `payload.config.ts` or `src/payload.config.ts`.

After pulling PNG or JPEG assets from a design tool or MCP server (such as Figma MCP `download_assets`) into a folder, run `npx jpegxl <assets-dir>/ --out <out-dir>/ --keep-extension --json` (add `--verify` to check every file). Downloaded JPEGs recompress losslessly and restore exactly, while PNGs and UI exports encode with exact text. In a web or CMS repo (Next.js, Payload, Astro, Vite, Workers, or similar), follow with `npx jpegxl add <place> --json` to wire serving and `<picture>` fallback.

For automatic JPEG XL output names, `--keep-extension` keeps the source extension: `photo.jpg.jxl` and `photo.png.jxl`. Use it when preparing files for Apache, nginx, Caddy or the Workers example. For static hosts with no server config (GitHub Pages, S3), `npx jpegxl site <folder>` converts images with `--keep-extension` and rewrites HTML `<img>` tags to `<picture>` with `<source type="image/jxl">` wherever every candidate has its `.jxl` (`--dry-run` previews changes). An explicit output filename stays as given.

## `--json`

With `--json`, conversions emit one record per input, then `type: 'summary'`. A normal record has `type: 'file'`. A folder image this host cannot decode has `type: 'unread'`, its input path and a reason, and increments the summary's `unread` count without failing the batch. Naming that image directly is a failure. Setup and verify commands emit their own JSON records. No other words go to stdout. File records include `kept` (`jpeg-bytes`, `pixels` or `lossy`), `skipped`, or `error` with `code`, `message` and `hint`. Originals are never changed. Automatic names never overwrite. Reruns skip finished files. One failed file does not stop a batch. Any failure makes exit status 1.

## Refusals

Catch the error's `JXL_*` `code` to identify the kind. Read its short `message` for the field and accepted value. In CLI JSON, read `error.hint` for the remedy. `JXL_OPTIONS` means an invalid option. `JXL_INPUT` an invalid source. `JXL_RECONSTRUCTION` means no restorable JPEG. `JXL_TARGET` means a target was not met. `JXL_PLATFORM` means a required host feature or decoder is missing. `JXL_UNSUPPORTED` means a valid request belongs to another entry (such as `jpegxl/max`). `JXL_SETUP` means a setup folder could not be recognized or prepared. Do not infer success from file size alone: check `meetsTarget` and use `verify` when proof is needed.
