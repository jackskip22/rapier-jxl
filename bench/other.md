# Other measurements

Method is in [README.md](README.md#method). Install the tools a script names beside `jpegxl`, and set `JXL_DJXL` and `JXL_SSIMULACRA2` to `djxl` and `ssimulacra2` from libjxl 0.13.0.

## Effort 10 on Kodak and eight larger crops

A second effort 10 run, on 9.0.0: the 24 Kodak photos and 1,448 × 1,448 center crops of the eight largest open-set photos (no paintings, charts or illustrations). `bench/final-tip-rerun.sh` lists the photos, makes the crops and checks their pixels. Three machines (Kodak 01 to 12, Kodak 13 to 24, crops), four threads per encoder. cjxl effort 11 wrote the same lossy file as effort 10 at all 384 settings.

| Set | Quality | Metric | Total | Median photo | Worst photo | Matches within 0.002 JOD of the cjxl reading above | Total without them |
| --- | ---: | --- | ---: | ---: | --- | ---: | ---: |
| Kodak | 90 | SSIMULACRA 2 | 8.3% smaller | 9.3% smaller | 0.9% smaller (kodim21) | 0 of 24 | 8.3% smaller |
| Kodak | 90 | ColorVideoVDP | 17.3% smaller | 17.4% smaller | 11.3% smaller (kodim23) | 5 of 24 | 17.5% smaller |
| Kodak | 94 | SSIMULACRA 2 | 5.5% smaller | 5.4% smaller | 4.6% larger (kodim21) | 0 of 24 | 5.5% smaller |
| Kodak | 94 | ColorVideoVDP | 17.1% smaller | 16.3% smaller | 8.8% smaller (kodim23) | 5 of 24 | 17.6% smaller |
| Kodak | 98 | SSIMULACRA 2 | 6.7% smaller | 5.9% smaller | 0.1% smaller (kodim08) | 0 of 24 | 6.7% smaller |
| Kodak | 98 | ColorVideoVDP | 14.1% smaller | 13.9% smaller | 4.9% smaller (kodim13) | 5 of 24 | 14.2% smaller |
| Crops | 90 | SSIMULACRA 2 | 11.1% smaller | 16.4% smaller | 1.7% larger (colorado-river) | 0 of 8 | 11.1% smaller |
| Crops | 90 | ColorVideoVDP | 17.2% smaller | 12.5% smaller | 2.8% smaller (cognac-glass) | 1 of 7, 1 unmatched | 18.1% smaller |
| Crops | 94 | SSIMULACRA 2 | 10.6% smaller | 13.6% smaller | 0.0% smaller (colorado-river) | 0 of 8 | 10.6% smaller |
| Crops | 94 | ColorVideoVDP | 17.6% smaller | 13.7% smaller | 2.9% larger (cognac-glass) | 0 of 7, 1 unmatched | 17.6% smaller |
| Crops | 98 | SSIMULACRA 2 | 13.9% smaller | 12.0% smaller | 0.8% larger (colorado-river) | 0 of 8 | 13.9% smaller |
| Crops | 98 | ColorVideoVDP | 27.2% smaller | 6.8% smaller | 2.1% larger (colorado-river) | 2 of 7, 1 unmatched | 10.5% smaller |

- forest-hill-link scores above cjxl's finest distance on ColorVideoVDP at every quality, so it has no ColorVideoVDP match. Every other match is inside the ladder.
- Both sets, 96 files: 10.1% smaller at the same SSIMULACRA 2. ColorVideoVDP, over the 75 files matched inside the ladder and not near a cjxl reading: 15.4% smaller. Kodak alone: 6.7% and 16.0%. Crops alone: 12.3% and 15.0%.
- CPU time vs cjxl: 36× on Kodak 01 to 12, 39× on Kodak 13 to 24, 18× on the crops.
- Larger at the same SSIMULACRA 2: kodim21 at quality 94 (4.6%), kodim23 at quality 94 (1.2%) and colorado-river at quality 90, 94 and 98 (1.7%, 0.0% and 0.8%). Larger at the same ColorVideoVDP: cognac-glass at quality 94 (2.9%) and colorado-river at quality 98 (2.1%). [Kodak data](effort-ten-kodak.jsonl), [crop data](effort-ten-crops.jsonl)
- Lossless on the same 32 files, cjxl `-d 0 -e 11`, five machines with four cores each: 26,743,388 bytes vs 27,131,281, 1.43% smaller. Per file from 3.0% smaller to 0.4% larger, and fields-zangla-zanskar-river-ladakh is the one larger file. Elapsed time: 429 s vs 7,518 s, about 17.5 times as long, from 11.6 to 22.4 times per folder. Every file decodes with djxl 0.13.0 to its source pixels. [Per-file data and djxl checks](lossless/)

```sh
JXL_CLI=node_modules/jpegxl/dist/cli.mjs LIBJXL_TOOLS=/path/to/libjxl/tools node bench/effort-ten-frontier.mjs --mode ladder --jobs 4 --qualities 90,94,98 --also-cjxl-effort 10 photos/*.png
node bench/server-exact.mjs photos/ --cli node_modules/jpegxl/dist/cli.mjs --jobs 4 --cjxl /path/to/cjxl --json
```

## Efforts 1 to 9 on four Kodak photos

Kodak 03, 05, 13 and 23, timed and matched as in the [81-photo table](README.md#efforts-7-to-9-on-81-photos). Sums over the four photos, bytes and seconds. [Data](cjxl-kodak-sweep.tsv)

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

Effort 7 and quality 90 with three helpers, Butteraugli 3-norm added, no limit on cjxl's time. cjxl efforts 1 to 10 at ten distances from 0.2 to 3.0. Bytes. [Data](cjxl-kodak.tsv)

| Kodak photo | `jpegxl` | cjxl at the same SSIMULACRA 2 | cjxl at the same Butteraugli 3-norm | cjxl at the same ColorVideoVDP |
| --- | ---: | ---: | ---: | ---: |
| 03 | 41,953 | 46,930 | 42,572 | 49,783 |
| 05 | 100,733 | 109,703 | 100,264 | 106,960 |
| 13 | 134,566 | 143,159 | 134,315 | 140,435 |
| 23 | 39,195 | 42,901 | 40,190 | 43,391 |
| Total | 316,447 | 342,693 | 317,341 | 340,569 |

On four Kodak photos at effort 7 and quality 90, total file size was 7.7% smaller than cjxl 0.13.0 at the same SSIMULACRA 2 score, 0.3% smaller at the same Butteraugli 3-norm and 7.1% smaller at the same ColorVideoVDP score.

```sh
python3 bench/cjxl-kodak.py node_modules/jpegxl photos/kodak --tools /path/to/libjxl/tools
python3 bench/cjxl-kodak.py node_modules/jpegxl photos/kodak --tools /path/to/libjxl/tools --sweep --reference bench/cjxl-kodak.tsv
```

The first command rebuilds the 404 measurements and the quality 90 table. Add `--reference bench/cjxl-kodak.tsv` to reuse its 400 cjxl measurements. The second rebuilds the table of efforts 1 to 9.

## Module sizes

Each size covers one file, compressed with Brotli quality 11 in text mode. The inventory lists the default import, any separate host-specific files and the CLI entry. The precompiled entries use the separate WebAssembly files listed in the table. [Module files and sizes](module-files.tsv)

## 9.0 against 8.5.0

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

Times are elapsed seconds from process start to exit, on 9.0.0, the best of three. Each task ran one process at a time, the two versions alternating, through each version's CLI with its defaults (one thread for a single file). Processor time moves the same way, except exact JPEG recompression of the Pixel 9 JPEG, which used 1% more.

On the Pixel 9 photo the two versions aim at different looks at quality 90: 9.0 reads it on the Rapier Meter and writes 629,336 B at SSIMULACRA 2 84.90, where 8.5.0 wrote 481,157 B at 83.23. On the iPhone 16 photo 9.0 writes 1,231,777 B at 83.77 against 8.5.0's 1,257,495 B at 83.75. Exact JPEG files are 0.1% (Pixel 9) and 1.9% (iPhone 16) smaller in 9.0.

```sh
python3 bench/release-speed.py
```

Run it in a folder holding the inputs: `phone01-pixel9.jpg` and `phone09-iphone16.jpg` (a Pixel 9 photo and an iPhone 16 photo), their pixels as PNG after Exif orientation (3,072 × 4,080 and 3,024 × 4,032), Kodak 01 and 23, and two files 9.0 wrote for decoding.

## Progressive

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

```sh
node bench/progressive.mjs node_modules/jpegxl photos/*.png
```

## SnapDOM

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

```sh
node bench/snapdom-webp.mjs node_modules screenshots/
```

## Astro

`astro.mjs` builds one page of every picture at 600 and 1200 px, with Astro's default WebP and with `format="jxl"`, then compares each pair.

Measured on the 9.0.0 package at effort 3 with the integration's default quality 79, on the 24 Kodak PNGs and 10 phone JPEGs (Pixel 9 and iPhone 16), 68 pairs. The JPEG XL files total 22.9% fewer bytes than the WebP files (4,278,648 against 5,546,824). Their SSIMULACRA 2 averages 74.5 against 74.1 for the WebP files, the median pair is 0.6 higher, and 36 of 68 pairs score at least the WebP's. Quality 79 is the lowest quality whose average reaches the WebP files', found with `look-sweep.mjs`. [Pairs](astro-9.0.jsonl) and [quality sweep](look-sweep-9.0.jsonl)

```sh
node bench/astro.mjs node_modules pictures/ out/astro
```

## Vite

Each PNG at the plug-in's default, quality 90, against sharp's WebP and AVIF at the smallest quality that reaches the JPEG XL file's SSIMULACRA 2 (82.6 at the lowest).

Measured on the 9.0.0 package at effort 3, on the 24 Kodak PNGs. The JPEG XL files total 26.6% fewer bytes than WebP and 2.5% fewer than AVIF. [Rows](vite-9.0.jsonl)

```sh
node bench/vite.mjs node_modules pictures/
```

## Next.js

`next.mjs` builds one Next.js 16 page of every picture with `next/image` at 640 and 1200 px, once with Next's default (WebP, quality 75) and once after `add next` (its postbuild at effort 3). It fetches each width from `/_next/image`, with `Accept: image/webp` from the first site and `Accept: image/jxl` from the second, and compares each pair. SSIMULACRA 2 is against the picture resized with sharp to that width. A picture narrower than the width is served at its own width, so the 768 px Kodak photos give 768 px pairs.

Measured on the 9.0.0 package with the integration's default quality 67, on the 24 Kodak PNGs and 10 phone JPEGs (68 pairs, Next 16, webpack build). The JPEG XL files total 18.7% fewer bytes than the WebP files (3,856,543 against 4,746,222). Their SSIMULACRA 2 averages 68.9 against 68.8 for WebP, the median pair is 0.8 higher, and 37 of 68 pairs (54%) score at least the WebP's. Quality 67 is the lowest quality whose average reaches the WebP files', found with `look-sweep.mjs`. [Pairs](next-9.0.jsonl) and [quality sweep](look-sweep-9.0.jsonl)

```sh
node bench/next.mjs node_modules pictures/ out/next
```

## Exact JPEG recompression

What `npx jpegxl public/ --out public/` writes for each JPEG at effort 3. This is the JPEG measurement for Astro, Vite, Cloudflare Workers and Netlify.

Measured on the 9.0.0 package, on 10 phone JPEGs (8 Pixel 9, 2 iPhone 16). 30,879,056 bytes became 24,602,651, 20.3% smaller in total. The median is 20.1% smaller, the range 17.9% to 28.3%, and all 10 restore exactly. [Rows](jpeg-exact-9.0.jsonl)

```sh
node bench/jpeg-exact.mjs node_modules phone-jpegs/
```
