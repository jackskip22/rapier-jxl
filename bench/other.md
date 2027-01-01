# Other measurements

Method is in [README.md](README.md#method).

## Lossless effort 10 on eight larger crops

On 9.0.0: 1,448 × 1,448 center crops of the eight largest open-set photos (no paintings, charts or illustrations). Four threads per encoder.

cjxl `-d 0 -e 11`, three machines with four cores each: 17,048,868 bytes vs 17,307,131, 1.49% smaller. Per file from 3.0% smaller to 0.4% larger, and fields-zangla-zanskar-river-ladakh is the one larger file. Elapsed time: 278 s vs 4,986 s, about 17.9 times as long, from 11.6 to 22.4 times per folder. Every file decodes with djxl 0.13.0 to its source pixels.

## Module sizes

Each size covers one file, compressed with Brotli quality 11 in text mode. The inventory lists the default import, any separate host-specific files and the CLI entry. The precompiled entries use the separate WebAssembly files listed in the table.

## 9.0 against 8.5.0

| Task | 8.5.0 s | 9.0 s | 9.0 against 8.5.0 |
| --- | ---: | ---: | --- |
| 12.5 MP Pixel 9 photo, effort 7, quality 90 | 70.39 | 21.93 | 3.21 times faster |
| 12.2 MP iPhone 16 photo, effort 7, quality 90 | 29.07 | 25.51 | 1.14 times faster |
| Exact JPEG recompression, Pixel 9 | 1.79 | 1.58 | 1.13 times faster |
| Exact JPEG recompression, iPhone 16 | 2.51 | 2.04 | 1.23 times faster |
| Decoding a 12.5 MP lossy file | 1.06 | 0.64 | 1.66 times faster |

Times are elapsed seconds from process start to exit, on 9.0.0, the best of three. Each task ran one process at a time, the two versions alternating, through each version's CLI with its defaults (one thread for a single file). Processor time moves the same way, except exact JPEG recompression of the Pixel 9 JPEG, which used 1% more.

On the Pixel 9 photo the two versions aim at different looks at quality 90: 9.0 reads it on the Rapier Meter and writes 629,336 B at SSIMULACRA 2 84.90, where 8.5.0 wrote 481,157 B at 83.23. On the iPhone 16 photo 9.0 writes 1,231,777 B at 83.77 against 8.5.0's 1,257,495 B at 83.75. Exact JPEG files are 0.1% (Pixel 9) and 1.9% (iPhone 16) smaller in 9.0.

## Progressive

`jpegxl/max` at effort 7 and quality 90, with and without `progressive: true`, on 9.2.0. The two phone photos from the speed table, as pixels.

| Photo | Bytes | Progressive, bytes | Larger by |
| --- | ---: | ---: | ---: |
| Pixel 9, 12.5 MP | 834,083 | 865,416 | 3.8% |
| iPhone 16, 12.2 MP | 2,129,618 | 2,434,751 | 14.3% |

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

## Astro

The test builds one page of every picture at 600 and 1200 px, with Astro's default WebP and with `format="jxl"`, then compares each pair.

Measured on the 9.0.0 package at effort 3 with the integration's default quality 79, on the 24 Kodak PNGs and 10 phone JPEGs (Pixel 9 and iPhone 16), 68 pairs. The JPEG XL files total 22.9% fewer bytes than the WebP files (4,278,648 against 5,546,824). Their SSIMULACRA 2 averages 74.5 against 74.1 for the WebP files, the median pair is 0.6 higher, and 36 of 68 pairs score at least the WebP's. Quality 79 is the lowest quality whose average reaches the WebP files', found with `look-sweep.mjs`. and

## Vite

Each PNG at the plug-in's default, quality 90, against sharp's WebP and AVIF at the smallest quality that reaches the JPEG XL file's SSIMULACRA 2 (82.6 at the lowest).

Measured on the 9.0.0 package at effort 3, on the 24 Kodak PNGs. The JPEG XL files total 26.6% fewer bytes than WebP and 2.5% fewer than AVIF.

## Next.js

The test builds one Next.js 16 page of every picture with `next/image` at 640 and 1200 px, once with Next's default (WebP, quality 75) and once after `add next` (its postbuild at effort 3). It fetches each width from `/_next/image`, with `Accept: image/webp` from the first site and `Accept: image/jxl` from the second, and compares each pair. SSIMULACRA 2 is against the picture resized with sharp to that width. A picture narrower than the width is served at its own width, so the 768 px Kodak photos give 768 px pairs.

Measured on the 9.0.0 package with the integration's default quality 67, on the 24 Kodak PNGs and 10 phone JPEGs (68 pairs, Next 16, webpack build). The JPEG XL files total 18.7% fewer bytes than the WebP files (3,856,543 against 4,746,222). Their SSIMULACRA 2 averages 68.9 against 68.8 for WebP, the median pair is 0.8 higher, and 37 of 68 pairs (54%) score at least the WebP's. Quality 67 is the lowest quality whose average reaches the WebP files', found with `look-sweep.mjs`. and

## Exact JPEG recompression

What `npx jpegxl public/ --out public/` writes for each JPEG at effort 3. This is the JPEG measurement for Astro, Vite, Cloudflare Workers and Netlify.

Measured on the 9.0.0 package, on 10 phone JPEGs (8 Pixel 9, 2 iPhone 16). 30,879,056 bytes became 24,602,651, 20.3% smaller in total. The median is 20.1% smaller, the range 17.9% to 28.3%, and all 10 restore exactly.
