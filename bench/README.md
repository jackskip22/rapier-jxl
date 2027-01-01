# Benchmarks

`jpegxl` vs `cjxl` (libjxl 0.13.0). Photos, CPU only. Sizes compared at the same metric score.

| | Photos | Size vs cjxl | Time vs cjxl |
| --- | ---: | --- | --- |
| Lossy, efforts 7 and 8 at quality 85 to 94 | 57 | 14.2% to 16.9% smaller (SSIMULACRA 2), 15.6% to 18.0% smaller (ColorVideoVDP), 4.3% to 9.2% smaller (Butteraugli 3-norm) | Effort 7 at quality 90: 0.92× the CPU time of cjxl effort 10 (11 photos) |
| Lossy, efforts 7 and 8 at quality 98 | 57 | 11.4% to 11.9% smaller (SSIMULACRA 2), 6.0% to 6.1% smaller (ColorVideoVDP), 3.1% to 3.2% smaller (Butteraugli 3-norm) | |
| Lossless, effort 10 | 57 | 1.57% smaller than cjxl effort 11 | About 16 times faster (8 photos) |

Lossy: quality 85, 90, 94 and 98. Defaults: effort 7, quality 85.

## Method

- Encoders: `jpegxl` CLI (`jpegxl/max`) and `cjxl` 0.13.0, same 8-bit RGB input.
- Photos: 57 held-out photographs from the open collection and open phones sets, never used for tuning, center-cropped to 1,024 × 1,024 at most. No charts, screenshots, illustrations, paintings, gradients or transparency.
- Scores: decoded with `djxl` 0.13.0 to 8-bit RGB, then SSIMULACRA 2 and ColorVideoVDP 0.5.7 (`standard_4k`). Also Butteraugli 3-norm (`butteraugli_main --pnorm 3`).
- Matching: cjxl at twelve distances from 0.1 to 3.0. Its size at the `jpegxl` score is interpolated on log size between the two bracketing files. Each metric is matched separately.
- Time: lossy is CPU time (user + system, whole process, Node startup included). Lossless is elapsed time. Three rounds for lossy, one for lossless, alternating, on one machine with four cores.
- Setup: Node 22.3+, Python 3, Pillow, libjxl 0.13.0 tools, `jpegxl` in `node_modules`.

## Efforts 7 to 9 on 57 photos

cjxl efforts 1 to 10, `--num_threads=0`. Each `jpegxl` file is matched against cjxl's smallest file at any effort. Bytes, summed over the photos.

| Effort | Quality | `jpegxl` bytes | cjxl at the same SSIMULACRA 2 | Difference | cjxl at the same ColorVideoVDP | Difference |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 7 | 85 | 6,339,686 | 7,595,660 | 16.5% smaller | 7,712,059 | 17.8% smaller |
| 7 | 90 | 8,780,668 | 10,424,705 | 15.8% smaller | 10,632,253 | 17.4% smaller |
| 7 | 94 | 12,669,884 | 14,767,156 | 14.2% smaller | 15,011,443 | 15.6% smaller |
| 7 | 98 | 22,633,533 | 25,543,119 | 11.4% smaller | 24,106,210 | 6.1% smaller |
| 8 | 85 | 6,309,840 | 7,592,936 | 16.9% smaller | 7,696,075 | 18.0% smaller |
| 8 | 90 | 8,737,869 | 10,411,676 | 16.1% smaller | 10,607,591 | 17.6% smaller |
| 8 | 94 | 12,628,718 | 14,771,412 | 14.5% smaller | 14,988,403 | 15.7% smaller |
| 8 | 98 | 22,506,851 | 25,559,684 | 11.9% smaller | 23,931,467 | 6.0% smaller |

CPU seconds per photo at quality 90, mean of 11 photos: `jpegxl` 2.2 (effort 7), 2.6 (effort 8). cjxl effort 10 at distance 1: 2.4.

Effort 7 at quality 85, 90, 94 and 98:

| | Same SSIMULACRA 2 | Same ColorVideoVDP |
| --- | --- | --- |
| 57 held-out photos | 16.5%, 15.8%, 14.2%, 11.4% smaller | 17.8%, 17.4%, 15.6%, 6.1% smaller |
| Photos smaller, of 57 | 57, 57, 56, 56 | 57, 57, 57, 39 |

Butteraugli 3-norm, same matching:

| Effort | Quality | cjxl at the same Butteraugli 3-norm | Difference | Photos smaller |
| ---: | ---: | ---: | ---: | ---: |
| 7 | 85 | 6,964,938 | 9.0% smaller | 57 of 57 |
| 7 | 90 | 9,431,497 | 6.9% smaller | 56 of 57 |
| 7 | 94 | 13,240,064 | 4.3% smaller | 50 of 57 |
| 7 | 98 | 23,380,533 | 3.2% smaller | 48 of 57 |
| 8 | 85 | 6,952,090 | 9.2% smaller | 57 of 57 |
| 8 | 90 | 9,412,929 | 7.2% smaller | 56 of 57 |
| 8 | 94 | 13,217,086 | 4.5% smaller | 49 of 57 |
| 8 | 98 | 23,219,727 | 3.1% smaller | 47 of 57 |

## Effort 10 on the same photos

Lossless vs cjxl effort 11.

| Lossless effort 10, 57 photos | Total | Larger |
| --- | ---: | ---: |
| Against cjxl effort 11 | 1.57% smaller | 3 of 57, by at most 0.9% |

Every file decodes to the exact pixels.

## Other measurements

[other.md](other.md): lossless effort 10 on eight 1,448 px crops, module sizes, speed vs 8.5.0, progressive, SnapDOM, Astro, Vite, Next.js and exact JPEG recompression.
