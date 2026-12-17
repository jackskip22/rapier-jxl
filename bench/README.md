# Benchmarks

`jpegxl` vs `cjxl` (libjxl 0.13.0). Photos, CPU only. Sizes compared at the same metric score.

| | Photos | Size vs cjxl | Time vs cjxl |
| --- | ---: | --- | --- |
| Lossy, efforts 7 to 9 | 81 | 8.7% to 10.7% smaller (SSIMULACRA 2), 4.9% to 7.9% smaller (ColorVideoVDP), 0.7% to 2.0% smaller (Butteraugli 3-norm) | 2.4× to 4.9× the CPU time of cjxl's slowest encodes |
| Lossy, effort 10 | 81 | 9.5% smaller (SSIMULACRA 2), 12.6% smaller (ColorVideoVDP) | 27× CPU time, median |
| Lossless, effort 10 | 81 | 1.32% smaller than cjxl effort 11 | 1/15 to 1/30 the elapsed time |

Lossy: quality 90, 94 and 98. Default effort: 7.

## Method

- Encoders: `jpegxl` CLI (`jpegxl/max`) and `cjxl` 0.13.0, same 8-bit RGB input.
- Photos: 24 Kodak (768 × 512) and 57 held-out photographs from the open collection and open phones sets, never used for tuning, center-cropped to 1,024 × 1,024 at most. No charts, screenshots, illustrations, paintings, gradients or transparency.
- Scores: decoded with `djxl` 0.13.0 to 8-bit RGB, then SSIMULACRA 2 and ColorVideoVDP 0.5.7 (`standard_4k`). Efforts 7 to 9: also Butteraugli 3-norm (`butteraugli_main --pnorm 3`).
- Matching: cjxl at twelve distances from 0.1 to 3.0. Its size at the `jpegxl` score is interpolated on log size between the two bracketing files. Each metric is matched separately.
- Time: lossy is CPU time (user + system, whole process, Node startup included). Lossless is elapsed time.
- Setup: Node 22.3+, Python 3, Pillow, libjxl 0.13.0 tools, `jpegxl` in `node_modules`. Run from the repository root.

## Efforts 7 to 9 on 81 photos

cjxl efforts 1 to 10, `--num_threads=0`, one encode at a time, one 4-core machine per folder. Each `jpegxl` file is matched only against cjxl encodes that took no more CPU time, smallest across efforts. Every cjxl encode took less CPU time, so none is left out. Bytes and seconds, summed over the photos. [Data](cjxl-broad-sweep.tsv)

| Effort | Quality | `jpegxl` bytes | `jpegxl` s | cjxl at the same SSIMULACRA 2 | Difference | cjxl at the same ColorVideoVDP | Difference |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 7 | 90 | 8,235,793 | 364.93 | 9,224,149 | 10.7% smaller | 8,907,676 | 7.5% smaller |
| 7 | 94 | 10,799,214 | 358.20 | 11,857,109 | 8.9% smaller | 11,638,986 | 7.2% smaller |
| 7 | 98 | 16,266,984 | 372.53 | 17,810,629 | 8.7% smaller | 17,112,045 | 4.9% smaller |
| 8 | 90 | 8,147,588 | 654.28 | 9,106,023 | 10.5% smaller | 8,834,828 | 7.8% smaller |
| 8 | 94 | 10,709,116 | 647.75 | 11,771,772 | 9.0% smaller | 11,627,446 | 7.9% smaller |
| 8 | 98 | 16,158,875 | 675.37 | 17,696,474 | 8.7% smaller | 17,149,187 | 5.8% smaller |
| 9 | 90 | 8,142,261 | 694.84 | 9,100,723 | 10.5% smaller | 8,829,586 | 7.8% smaller |
| 9 | 94 | 10,706,550 | 693.83 | 11,765,196 | 9.0% smaller | 11,620,641 | 7.9% smaller |
| 9 | 98 | 16,158,873 | 715.55 | 17,696,474 | 8.7% smaller | 17,149,187 | 5.8% smaller |

CPU seconds per photo, mean: `jpegxl` 4.5 (effort 7), 8.1 (effort 8), 8.7 (effort 9). cjxl's slowest encode: 2.0 median, 2.8 max.

Effort 7 at quality 90, 94 and 98:

| | Same SSIMULACRA 2 | Same ColorVideoVDP |
| --- | --- | --- |
| 57 held-out photos | 11.2%, 9.7%, 9.4% smaller | 7.3%, 7.7%, 5.3% smaller |
| 24 Kodak photos | 8.9%, 5.8%, 5.3% smaller | 8.5%, 5.3%, 3.3% smaller |
| Photos smaller, of 81 | 81, 81, 80 | 78, 75, 65 |

Butteraugli 3-norm, same matching:

| Effort | Quality | cjxl at the same Butteraugli 3-norm | Difference | Photos smaller |
| ---: | ---: | ---: | ---: | ---: |
| 7 | 90 | 8,365,526 | 1.6% smaller | 60 of 81 |
| 7 | 94 | 10,932,883 | 1.2% smaller | 55 of 81 |
| 7 | 98 | 16,407,272 | 0.9% smaller | 44 of 81 |
| 8 | 90 | 8,313,504 | 2.0% smaller | 64 of 81 |
| 8 | 94 | 10,831,775 | 1.1% smaller | 57 of 81 |
| 8 | 98 | 16,275,618 | 0.7% smaller | 45 of 81 |
| 9 | 90 | 8,308,465 | 2.0% smaller | 64 of 81 |
| 9 | 94 | 10,823,699 | 1.1% smaller | 57 of 81 |
| 9 | 98 | 16,275,618 | 0.7% smaller | 45 of 81 |

```sh
python3 bench/held-out-photos.py . photos-2026-11 pictures
python3 bench/cjxl-kodak.py node_modules/jpegxl pictures/h1 --tools /path/to/libjxl/tools --sweep --any --efforts 7-9 --out h1.tsv
python3 bench/broad-sweep.py *.tsv
```

`held-out-photos.py` unpacks `open-collection.tar` and `open-phones.tar` (photos-2026-11 release), checks each SHA-256 against `photos/manifest.json` and writes one folder per machine. Run the second command once per folder.

## Effort 10 on the same photos

Lossy vs cjxl effort 10, its lossy maximum. Lossless vs cjxl effort 11. Two photos per 4-core machine. [Lossy data](effort-ten-broad.jsonl), [lossless data](lossless-broad.jsonl)

| Lossy effort 10, 81 photos | Total | Quality 90 | Quality 94 | Quality 98 |
| --- | ---: | ---: | ---: | ---: |
| At the same SSIMULACRA 2 | 9.5% smaller | 10.9% smaller | 9.8% smaller | 8.5% smaller |
| At the same ColorVideoVDP | 12.6% smaller | 13.0% smaller | 13.5% smaller | 11.6% smaller |

- 57 held-out photos alone: 10.1% and 11.6% smaller. Kodak alone: 6.7% and 16.0%.
- Larger than cjxl: 5 of 240 SSIMULACRA 2 matches (by 0.1% to 4.4%) and 14 of 193 ColorVideoVDP matches (by 0.4% to 17.3%).
- ColorVideoVDP is near its ceiling of 10 on these files. Matches within 0.002 JOD of a cjxl reading or past cjxl's finest distance are left out.
- CPU time: 27× cjxl, median.

| Lossless effort 10, 81 photos | Total | Kodak | Held-out | Larger |
| --- | ---: | ---: | ---: | ---: |
| Against cjxl effort 11 | 1.32% smaller | 1.32% smaller | 1.33% smaller | 5 of 81, by 0.2% to 2.3% |

Elapsed time: 1/30 of cjxl's with one core per photo for each encoder (this run), 1/15 with two cores each (the 9.0.0 run, same bytes). Every file decodes to the exact pixels.

```sh
JXL_CLI=node_modules/jpegxl/dist/cli.mjs LIBJXL_TOOLS=/path/to/libjxl/tools node bench/effort-ten-frontier.mjs --mode ladder --jobs 4 --qualities 90,94,98 --also-cjxl-effort 10 pictures/h1/*.png > h1.jsonl
node bench/server-exact.mjs pictures/h1 --cli node_modules/jpegxl/dist/cli.mjs --jobs 4 --cjxl /path/to/libjxl/tools/cjxl --json > h1-lossless.jsonl
```

## Other measurements

[other.md](other.md): effort 10 on Kodak and eight 1,448 px crops, efforts 1 to 9 on four Kodak photos, module sizes, speed vs 8.5.0, progressive, SnapDOM, Astro, Vite, Next.js and exact JPEG recompression.
