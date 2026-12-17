# Benchmarks behind the README

Each measured line in the README has its script here. Install the tools a script names beside `jpegxl`, and set
`JXL_DJXL` and `JXL_SSIMULACRA2` to libjxl's `djxl` and `ssimulacra2` (libjxl 0.13.0) for the look.

## Module sizes

Each size covers one file, compressed with Brotli quality 11 in text mode. The inventory lists the default import, any separate host-specific files and the CLI entry. The precompiled entries use the separate WebAssembly files listed in the table. [Module files and sizes](module-files.tsv)

## Still photos at a matched look

From the source or public repository, run this with Node 22.3+, Python 3, Pillow, the four Kodak PNGs and the libjxl 0.13.0 tools. It rebuilds all 404 measurements, the table below and its comparison.

```sh
python3 bench/cjxl-kodak.py node_modules/jpegxl pictures/kodak --tools /path/to/libjxl/tools
```

For another package on the same four inputs, add `--reference bench/cjxl-kodak.tsv` to reuse the 400 cjxl measurements. The four package files are always encoded, decoded and scored again.

Four Kodak photos, each 768 × 512 pixels, encoded at effort 7 and quality 90 with three helpers, through the CLI (`jpegxl/max`). Each cjxl 0.13.0 column estimates the smallest file that matches the same photo on that column's metric. All sizes are bytes.

| Kodak photo | `jpegxl` | cjxl at the same SSIMULACRA 2 | cjxl at the same Butteraugli 3-norm | cjxl at the same ColorVideoVDP |
| --- | ---: | ---: | ---: | ---: |
| 03 | 41,953 | 46,930 | 42,572 | 49,783 |
| 05 | 100,733 | 109,703 | 100,264 | 106,960 |
| 13 | 134,566 | 143,159 | 134,315 | 140,435 |
| 23 | 39,195 | 42,901 | 40,190 | 43,391 |
| Total | 316,447 | 342,693 | 317,341 | 340,569 |

On four Kodak photos at effort 7 and quality 90, total file size was 7.7% smaller than cjxl 0.13.0 at the same SSIMULACRA 2 score, 0.3% smaller at the same Butteraugli 3-norm and 7.1% smaller at the same ColorVideoVDP score.

Both encoders received the same 8-bit RGB pixels. For each photo, cjxl ran at efforts 1–10 and ten distances from 0.2 to 3.0. Each file was decoded with djxl 0.13.0 to 8-bit RGB. ColorVideoVDP 0.5.7 used the `standard_4k` display. Within each cjxl effort, interpolate log file size between the two readings that bracket the score, then take the smallest estimate across efforts. [Sizes and scores for all 404 files](cjxl-kodak.tsv)

## Efforts 1 to 9 in the same time

```sh
python3 bench/cjxl-kodak.py node_modules/jpegxl pictures/kodak --tools /path/to/libjxl/tools --sweep --reference bench/cjxl-kodak.tsv
```

The same four Kodak photos at efforts 1 to 9 and quality 90, 94 and 98, against cjxl 0.13.0 at efforts 1 to 10 and twelve distances from 0.1 to 3.0. `jpegxl` is the CLI, which encodes with `jpegxl/max` at every effort. Each encode ran alone, one process at a time, with the two encoders alternating. Processor time is user plus system time for the whole process, every thread included, so `jpegxl` times include starting Node. cjxl ran with `--num_threads=0`. For each `jpegxl` file, the cjxl estimate uses only cjxl encodes of that photo that took no longer, interpolated within each effort as above, and takes the smallest across efforts. Each row sums the four photos. Sizes are bytes, times are seconds. [Sizes, scores and times for every file](cjxl-kodak-sweep.tsv)

| Effort | Quality | `jpegxl` bytes | `jpegxl` s | cjxl at the same SSIMULACRA 2 | Difference | cjxl at the same ColorVideoVDP | Difference |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 1 | 90 | 338,736 | 2.09 | 354,409 | 4.4% smaller | 344,228 | 1.6% smaller |
| 1 | 94 | 436,819 | 2.35 | 448,864 | 2.7% smaller | 445,875 | 2.0% smaller |
| 1 | 98 | 632,526 | 2.43 | 645,753 | 2.0% smaller | 657,911 | 3.9% smaller |
| 2 | 90 | 338,736 | 2.13 | 354,409 | 4.4% smaller | 344,228 | 1.6% smaller |
| 2 | 94 | 436,819 | 2.42 | 448,864 | 2.7% smaller | 445,875 | 2.0% smaller |
| 2 | 98 | 632,526 | 2.46 | 645,753 | 2.0% smaller | 657,911 | 3.9% smaller |
| 3 | 90 | 338,736 | 2.08 | 354,409 | 4.4% smaller | 344,228 | 1.6% smaller |
| 3 | 94 | 436,819 | 2.39 | 449,338 | 2.8% smaller | 445,875 | 2.0% smaller |
| 3 | 98 | 632,526 | 2.41 | 645,753 | 2.0% smaller | 657,911 | 3.9% smaller |
| 4 | 90 | 334,318 | 2.88 | 354,601 | 5.7% smaller | 344,007 | 2.8% smaller |
| 4 | 94 | 433,353 | 2.85 | 448,866 | 3.5% smaller | 445,360 | 2.7% smaller |
| 4 | 98 | 628,617 | 2.96 | 647,673 | 2.9% smaller | 661,141 | 4.9% smaller |
| 5 | 90 | 324,809 | 6.48 | 349,868 | 7.2% smaller | 342,406 | 5.1% smaller |
| 5 | 94 | 418,106 | 6.33 | 444,099 | 5.9% smaller | 434,824 | 3.8% smaller |
| 5 | 98 | 584,397 | 6.93 | 632,952 | 7.7% smaller | 614,017 | 4.8% smaller |
| 6 | 90 | 324,047 | 7.89 | 350,205 | 7.5% smaller | 342,063 | 5.3% smaller |
| 6 | 94 | 415,305 | 8.03 | 442,209 | 6.1% smaller | 436,295 | 4.8% smaller |
| 6 | 98 | 577,785 | 8.10 | 634,809 | 9.0% smaller | 618,215 | 6.5% smaller |
| 7 | 90 | 316,447 | 9.52 | 342,693 | 7.7% smaller | 340,569 | 7.1% smaller |
| 7 | 94 | 396,051 | 9.94 | 418,558 | 5.4% smaller | 407,371 | 2.8% smaller |
| 7 | 98 | 560,341 | 9.22 | 595,263 | 5.9% smaller | 564,041 | 0.7% smaller |
| 8 | 90 | 311,034 | 17.48 | 338,129 | 8.0% smaller | 332,988 | 6.6% smaller |
| 8 | 94 | 393,053 | 15.14 | 415,956 | 5.5% smaller | 407,520 | 3.6% smaller |
| 8 | 98 | 558,269 | 18.04 | 596,570 | 6.4% smaller | 592,086 | 5.7% smaller |
| 9 | 90 | 311,034 | 16.95 | 338,129 | 8.0% smaller | 332,988 | 6.6% smaller |
| 9 | 94 | 393,053 | 15.14 | 415,956 | 5.5% smaller | 407,520 | 3.6% smaller |
| 9 | 98 | 558,269 | 17.66 | 596,570 | 6.4% smaller | 592,086 | 5.7% smaller |

At the same look and in no more processor time, `jpegxl` wrote smaller totals than cjxl 0.13.0 in every row, on SSIMULACRA 2 and ColorVideoVDP.

## Effort 10 against libjxl's maximum, lossy

```sh
JXL_CLI=node_modules/jpegxl/dist/cli.mjs LIBJXL_TOOLS=/path/to/libjxl/tools node bench/effort-ten-frontier.mjs --mode ladder --jobs 4 --qualities 90,94,98 --also-cjxl-effort 10 photos/*.png
```

Measured on the 9.0.0 package with `bench/final-tip-rerun.sh`, in three parts on three machines: Kodak 01 to 12, Kodak 13 to 24, and the crops. Two sets. All 24 Kodak PNGs at 768 × 512. The 1,448 × 1,448 center crops of the eight largest photos in the open set (paintings, charts and illustrations left out): munchner-str-53-55-dachau, fields-zangla-zanskar-river-ladakh, stadthalle-mulheim-panorama, cognac-glass, ispolkomskaya-street-spb, ilish-bhaat, forest-hill-link and colorado-river-near-holzwarth. Each crop is `ImageOps.exif_transpose(im).convert('RGB').crop((x, y, x + 1448, y + 1448))` with x and y centering it, and the script checks each crop's pixels.

`jpegxl` is the CLI (`jpegxl/max`) at effort 10 and quality 90, 94 and 98. cjxl 0.13.0 ran at effort 11 and effort 10 at twelve distances from 0.1 to 3.0 on each photo. Effort 11 wrote the same lossy file as effort 10 at all 384 settings, so libjxl's lossy maximum is effort 10. Both encoders used four threads. Each meter is matched on its own, interpolating log file size between the two cjxl readings that bracket the score. Times are processor time, user plus system for the whole process, each part on its own machine.

ColorVideoVDP reads these files close to its ceiling of 10, so each table also counts the matches whose score lies within 0.002 JOD of the cjxl reading above it, and gives the total without them. forest-hill-link reads higher on ColorVideoVDP at every quality than cjxl's finest distance, so it has no ColorVideoVDP match (3 unmatched). Every other match fell inside the ladder.

| 24 Kodak photos | Quality | Meter | Total | Median photo | Worst photo | Matches within 0.002 of the rung above | Total without them |
| --- | ---: | --- | ---: | ---: | --- | ---: | ---: |
| | 90 | SSIMULACRA 2 | 8.3% smaller | 9.3% smaller | 0.9% smaller (kodim21) | 0 of 24 | 8.3% smaller |
| | 90 | ColorVideoVDP | 17.3% smaller | 17.4% smaller | 11.3% smaller (kodim23) | 5 of 24 | 17.5% smaller |
| | 94 | SSIMULACRA 2 | 5.5% smaller | 5.4% smaller | 4.6% larger (kodim21) | 0 of 24 | 5.5% smaller |
| | 94 | ColorVideoVDP | 17.1% smaller | 16.3% smaller | 8.8% smaller (kodim23) | 5 of 24 | 17.6% smaller |
| | 98 | SSIMULACRA 2 | 6.7% smaller | 5.9% smaller | 0.1% smaller (kodim08) | 0 of 24 | 6.7% smaller |
| | 98 | ColorVideoVDP | 14.1% smaller | 13.9% smaller | 4.9% smaller (kodim13) | 5 of 24 | 14.2% smaller |

| Eight 1,448 px photos | Quality | Meter | Total | Median photo | Worst photo | Matches within 0.002 of the rung above | Total without them |
| --- | ---: | --- | ---: | ---: | --- | ---: | ---: |
| | 90 | SSIMULACRA 2 | 11.1% smaller | 16.4% smaller | 1.7% larger (colorado-river-near-holz) | 0 of 8 | 11.1% smaller |
| | 90 | ColorVideoVDP | 17.2% smaller | 12.5% smaller | 2.8% smaller (cognac-glass-776dabf5) | 1 of 7, 1 unmatched | 18.1% smaller |
| | 94 | SSIMULACRA 2 | 10.6% smaller | 13.6% smaller | 0.0% smaller (colorado-river-near-holz) | 0 of 8 | 10.6% smaller |
| | 94 | ColorVideoVDP | 17.6% smaller | 13.7% smaller | 2.9% larger (cognac-glass-776dabf5) | 0 of 7, 1 unmatched | 17.6% smaller |
| | 98 | SSIMULACRA 2 | 13.9% smaller | 12.0% smaller | 0.8% larger (colorado-river-near-holz) | 0 of 8 | 13.9% smaller |
| | 98 | ColorVideoVDP | 27.2% smaller | 6.8% smaller | 2.1% larger (colorado-river-near-holz) | 2 of 7, 1 unmatched | 10.5% smaller |

Over both sets, 96 files, effort 10 wrote files 10.1% smaller than cjxl at the same SSIMULACRA 2 score. On ColorVideoVDP, over the 75 files whose match is inside the ladder and not near a rung, it wrote them 15.4% smaller. Kodak alone: 6.7% and 16.0%. The crops alone: 12.3% and 15.0%. Effort 10 took 36 times cjxl's processor time on Kodak 01 to 12, 39 times on Kodak 13 to 24 and 18 times on the crops. Larger files at the same SSIMULACRA 2: kodim21 at q94 (4.6%), kodim23 at q94 (1.2%) and colorado-river at q90, q94 and q98 (1.7%, 0.0% and 0.8%). At the same ColorVideoVDP: cognac-glass at q94 (2.9%) and colorado-river at q98 (2.1%). [Kodak readings](effort-ten-kodak.jsonl) and [crop readings](effort-ten-crops.jsonl)

## 9.0 against 8.5.0

```sh
python3 bench/release-speed.py
```

Run in a folder holding the inputs: `phone01-pixel9.jpg` and `phone09-iphone16.jpg` (a Pixel 9 photo and an iPhone 16 photo), their pixels as PNG after Exif orientation (3,072 × 4,080 and 3,024 × 4,032), Kodak 01 and 23, and two files 9.0 wrote for decoding. Each task runs three times in one process at a time, the two versions alternating, through each version's CLI with its defaults (one thread for a single file). The table shows the best of three.

| Task | 8.5.0 s | 9.0 s | 9.0 against 8.5.0 |
| --- | ---: | ---: | --- |
| 12.5 MP Pixel 9 photo, effort 7, quality 90 | 70.39 | 21.93 | 3.21 times faster |
| 12.2 MP iPhone 16 photo, effort 7, quality 90 | 29.07 | 25.51 | 1.14 times faster |
| Lossless Kodak 01, effort 7 | 2.06 | 1.81 | 1.14 times faster, same file |
| Lossless Kodak 23, effort 7 | 1.96 | 1.73 | 1.13 times faster, same file |
| Exact JPEG recompression, Pixel 9 | 1.79 | 1.58 | 1.13 times faster |
| Exact JPEG recompression, iPhone 16 | 2.51 | 2.04 | 1.23 times faster |
| Decoding a 12.5 MP lossy file | 1.06 | 0.64 | 1.66 times faster |
| Decoding lossless Kodak 01 | 0.26 | 0.18 | 1.42 times faster |

Times are elapsed seconds from process start to exit, on 9.0.0. Processor time moves the same way, except exact JPEG recompression of the Pixel 9 JPEG, which used 1% more. On the Pixel 9 photo the two versions aim at different looks at quality 90: 9.0 reads it on the Rapier Meter and writes 629,336 B at SSIMULACRA 2 84.90, where 8.5.0 wrote 481,157 B at 83.23. On the iPhone 16 photo 9.0 writes 1,231,777 B at 83.77 against 8.5.0's 1,257,495 B at 83.75. Exact JPEG files are 0.1% (Pixel 9) and 1.9% (iPhone 16) smaller in 9.0.

## Progressive

```sh
node bench/progressive.mjs node_modules/jpegxl photos/*.png
```

`jpegxl/max` at effort 7 and quality 90, with and without `progressive: true`, on 9.0.0. Seven Kodak photos and the two phone photos from the speed table, as pixels.

| Photo | Bytes | Progressive, bytes | Larger by |
| --- | ---: | ---: | ---: |
| Kodak 01 | 102,975 | 105,667 | 2.6% |
| Kodak 03 | 41,955 | 44,522 | 6.1% |
| Kodak 05 | 100,735 | 104,018 | 3.3% |
| Kodak 08 | 105,855 | 108,364 | 2.4% |
| Kodak 13 | 134,568 | 138,318 | 2.8% |
| Kodak 19 | 70,578 | 73,797 | 4.6% |
| Kodak 23 | 39,197 | 42,316 | 8.0% |
| Pixel 9, 12.5 MP | 629,336 | 646,266 | 2.7% |
| iPhone 16, 12.2 MP | 1,231,777 | 1,386,624 | 12.6% |

## SnapDOM

```sh
node bench/snapdom-webp.mjs node_modules screenshots/
```

Seven page captures, flattened on white, through `jpegxl/capture-complete` at the plugin's default, effort 3 and quality 90, against sharp 0.34.5's WebP (libwebp 1.6.0) at the smallest quality whose SSIMULACRA 2 reaches the JPEG XL file's. Six captures came out exact, and on the seventh (mozillawiki) no lossy WebP reached its look, so each was matched with lossless WebP.

| Capture | `jpegxl` effort 3, bytes | SSIMULACRA 2 | WebP at the same look, bytes |
| --- | ---: | ---: | ---: |
| hyphen-vs-minus-sign | 59,755 | exact | 63,092 lossless |
| mozillawiki | 117,704 | 93.39 | 193,032 lossless |
| typography-refresh | 69,015 | exact | 76,620 lossless |
| wikidata | 8,666 | exact | 8,968 lossless |
| wikipedia-app | 68,716 | exact | 83,804 lossless |
| wikipedia-interface | 76,674 | exact | 86,480 lossless |
| zoom-video-screenshot | 63,340 | exact | 65,360 lossless |
| Total | 463,870 | | 577,356 |

Every capture was smaller than WebP at the same look, 19.7% smaller in total.

## Astro

```sh
node bench/astro.mjs node_modules pictures/ out/astro
node bench/jpeg-exact.mjs node_modules pictures/
```

`astro.mjs` builds one page of every picture at 600 and 1200 px, with Astro's default WebP and with `format="jxl"`,
then compares each pair. Photos are the files that are not exact. It prints each pair and the totals.

Measured on the 9.0.0 package, on 34 inputs: the 24 Kodak PNGs and 10 phone JPEGs (Pixel 9 and iPhone 16), 68 pairs at 600 and 1200 px, effort 3, with the integration's default quality 79. The original framework input sets are not in the repository, so these are the sets the lines were re-measured on. The 68 JPEG XL files total 22.9% fewer bytes than the WebP files (4,278,648 against 5,546,824). None answered exact, because every file was resized. Their SSIMULACRA 2 averages 74.5 against 74.1 for the WebP files, the median pair is 0.6 higher, and 36 of 68 pairs score at least the WebP's, so the saving is at the same look. Quality 79 is the lowest quality that reaches it, found with `look-sweep.mjs`. Lines: [astro-9.0.jsonl](astro-9.0.jsonl), [look-sweep-9.0.jsonl](look-sweep-9.0.jsonl).

The JPEG line is `jpeg-exact.mjs` on the 10 phone JPEGs, effort 3: 30,879,056 bytes became 24,602,651, 20.3% smaller in total and 20% at the median, and all 10 restore exactly. Lines: [jpeg-exact-9.0.jsonl](jpeg-exact-9.0.jsonl).

## Vite

```sh
node bench/vite.mjs node_modules pictures/
node bench/jpeg-exact.mjs node_modules jpegs/
```

Each PNG at the plug-in's default, quality 90, against sharp's WebP and AVIF at the smallest quality with the same
SSIMULACRA 2. It prints each picture and the totals.

Measured on the 9.0.0 package, on the 24 Kodak PNGs, effort 3. The original input set is not in the repository. The JPEG XL files total 26.6% fewer bytes than WebP and 2.5% fewer than AVIF, each at the smallest quality that reaches the JPEG XL file's SSIMULACRA 2 (82.6 at the lowest). Measured on the 9.0.0 package. The camera JPEG line is `jpeg-exact.mjs` on the 10 phone JPEGs: 20% smaller, lossless ([jpeg-exact-9.0.jsonl](jpeg-exact-9.0.jsonl)). Lines: [vite-9.0.jsonl](vite-9.0.jsonl).

## Next.js

```sh
node bench/next.mjs node_modules pictures/ out/next
```

`next.mjs` builds one Next.js 16 page of every picture with `next/image` at 640 and 1200 px, once with Next's default (WebP, quality 75) and once after `add next` (its postbuild at effort 3). It fetches each width from `/_next/image`, with `Accept: image/webp` from the first site and `Accept: image/jxl` from the second, and compares each pair. SSIMULACRA 2 is against the picture resized with sharp to that width. A picture narrower than the width is served at its own width, so the 768 px Kodak photos give 768 px pairs.

Measured on the 9.0.0 package, on 34 inputs: the 24 Kodak PNGs and 10 phone JPEGs (68 pairs, Next 16, webpack build), with the integration's default quality 67. The original input set is not in the repository. None answered exact, because every file was resized. The JPEG XL files total 18.7% fewer bytes than the WebP files (3,856,543 against 4,746,222). Their SSIMULACRA 2 averages 68.9 against 68.8 for WebP, the median pair is 0.8 higher, and the JPEG XL file scores at least the WebP's in 37 of 68 pairs (54%), so the saving is at the same look. Quality 67 is the lowest quality that reaches it, found with `look-sweep.mjs`. Lines: [next-9.0.jsonl](next-9.0.jsonl), [look-sweep-9.0.jsonl](look-sweep-9.0.jsonl).

## Cloudflare Workers

```sh
node bench/jpeg-exact.mjs node_modules phone-jpegs/
```

What `npx jpegxl public/ --out public/` writes for each JPEG, at effort 3. It prints each JPEG, whether it restores
exactly, and the median.

Measured on the 9.0.0 package, on the 10 phone JPEGs (8 Pixel 9, 2 iPhone 16), effort 3. The original input set is not in the repository. The median is 20% smaller (20.1%), the total 20.3% smaller, the range 17.9% to 28.3%, and all 10 restore exactly. Lines: [jpeg-exact-9.0.jsonl](jpeg-exact-9.0.jsonl).

## Netlify

```sh
node bench/jpeg-exact.mjs node_modules phone-jpegs/
```

The same measurement as Cloudflare Workers: exact JPEG recompression at effort 3 of the 10 phone JPEGs, measured on the 9.0.0 package. The total is 20.3% smaller (30,879,056 bytes to 24,602,651) and the median 20% smaller, so "about a fifth" holds. Lines: [jpeg-exact-9.0.jsonl](jpeg-exact-9.0.jsonl).

## Lossless server photos (effort 10)

```sh
node bench/server-exact.mjs photos/ --cli node_modules/jpegxl/dist/cli.mjs --jobs 4 --cjxl /path/to/cjxl --json
```

This compares lossless files with cjxl 0.13.0 at effort 11, its maximum. Add `--cjxl-effort 10` to compare effort 10. The command prints bytes and times per file and in total.

The set is the lossy section's: all 24 Kodak PNGs and the eight 1,448 × 1,448 crops, forest-hill-link included. It ran in five parts on five machines, each folder on four cores: `jpegxl` with `--effort 10 --exact --jobs 4` over the folder, then cjxl with `-d 0 -e 11` over the same folder on the same four cores. Each input's sha256 matched the repo's files and the crops above. Every `jpegxl` file decoded with djxl 0.13.0 to the same RGBA8 pixels as its source. [Parts and djxl checks](lossless/)

| Photo | `jpegxl` effort 10, bytes | cjxl effort 11, bytes | Difference | `jpegxl` s | cjxl s |
| --- | ---: | ---: | ---: | ---: | ---: |
| kodim01 | 445,045 | 451,081 | 1.3% smaller | 23.5 | 442.9 |
| kodim02 | 382,280 | 391,911 | 2.5% smaller | 20.9 | 406.3 |
| kodim03 | 309,253 | 317,633 | 2.6% smaller | 20.5 | 406.0 |
| kodim04 | 395,702 | 402,178 | 1.6% smaller | 20.1 | 415.4 |
| kodim05 | 478,296 | 481,227 | 0.6% smaller | 27.1 | 517.2 |
| kodim06 | 411,223 | 414,292 | 0.7% smaller | 20.3 | 405.5 |
| kodim07 | 342,255 | 348,479 | 1.8% smaller | 35.7 | 398.9 |
| kodim08 | 485,258 | 492,724 | 1.5% smaller | 24.6 | 493.7 |
| kodim09 | 363,187 | 372,063 | 2.4% smaller | 18.5 | 388.6 |
| kodim10 | 374,812 | 379,798 | 1.3% smaller | 32.4 | 396.0 |
| kodim11 | 392,616 | 399,943 | 1.8% smaller | 21.7 | 404.2 |
| kodim12 | 337,637 | 344,144 | 1.9% smaller | 21.0 | 395.6 |
| kodim13 | 534,960 | 538,862 | 0.7% smaller | 32.5 | 472.4 |
| kodim14 | 443,817 | 449,212 | 1.2% smaller | 21.4 | 411.2 |
| kodim15 | 366,346 | 371,920 | 1.5% smaller | 19.7 | 362.2 |
| kodim16 | 355,780 | 357,541 | 0.5% smaller | 18.0 | 333.2 |
| kodim17 | 370,258 | 375,584 | 1.4% smaller | 18.4 | 351.7 |
| kodim18 | 500,613 | 505,937 | 1.1% smaller | 30.5 | 411.1 |
| kodim19 | 424,608 | 427,564 | 0.7% smaller | 18.7 | 381.0 |
| kodim20 | 312,749 | 314,354 | 0.5% smaller | 15.2 | 293.5 |
| kodim21 | 425,407 | 433,411 | 1.8% smaller | 19.0 | 380.8 |
| kodim22 | 460,293 | 464,322 | 0.9% smaller | 19.9 | 415.0 |
| kodim23 | 363,006 | 366,088 | 0.8% smaller | 30.1 | 410.1 |
| kodim24 | 419,119 | 423,882 | 1.1% smaller | 19.8 | 421.3 |
| fields-zangla-zanskar-river-ladakh | 2,825,438 | 2,812,894 | 0.4% larger | 96.7 | 2010.8 |
| munchner-str-53-55-dachau | 658,677 | 668,068 | 1.4% smaller | 75.8 | 1679.5 |
| stadthalle-mulheim-panorama | 2,375,364 | 2,413,156 | 1.6% smaller | 89.5 | 1926.2 |
| cognac-glass | 2,057,569 | 2,120,045 | 2.9% smaller | 81.4 | 1723.6 |
| ilish-bhaat | 1,777,045 | 1,801,578 | 1.4% smaller | 76.4 | 1824.5 |
| ispolkomskaya-street-spb | 1,825,617 | 1,877,840 | 2.8% smaller | 80.4 | 1777.0 |
| colorado-river-near-holzwarth | 3,791,475 | 3,821,986 | 0.8% smaller | 99.5 | 1091.3 |
| forest-hill-link | 1,737,683 | 1,791,564 | 3.0% smaller | 90.8 | 1150.8 |
| Total | 26,743,388 | 27,131,281 | 1.43% smaller | | |

Over the 32 files, effort 10 wrote 1.43% fewer bytes than cjxl effort 11. Per file it ranged from 3.0% smaller to 0.4% larger, and fields-zangla-zanskar-river-ladakh is the one file that came out larger. The times are elapsed seconds per file while each folder ran on four cores. Summed over the five folders, `jpegxl` took 429 s of elapsed time and cjxl 7,518 s, about 17.5 times as long, from 11.6 to 22.4 times per folder.

