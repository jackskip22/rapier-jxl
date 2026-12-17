# A smaller JPEG that stays JPEG: rapier-jxl/jpeg smaller() against mozjpeg

`smaller(jpeg)` writes a JPEG at the same look in fewer bytes. Its quality search is steered by the Rapier meter alone, to a look of at least 89.93. ColorVideoVDP and SSIMULACRA 2 only audit it. When no file is smaller at that look, the source is kept.

Each mozjpeg file below is mozjpeg's lowest quality that reads at least as well as ours on that one meter, at our chroma and with the source's metadata. The percentage is what our file saves against it. Every reading is taken against the source's pixels.

| Photo | Ours: quality, bytes, time | Look / JOD / SSIMULACRA 2 | mozjpeg matched on the Rapier meter | on ColorVideoVDP | on SSIMULACRA 2 |
|---|---|---|---|---|---|
| grace-hopper.jpg 512×600 | q77 4:2:0, 56,837 B, 406 ms | 90.92 / 9.9342 / 86.60 | q91 70,832 B, 56 ms, −19.8% | q87 61,238 B, 44 ms, −7.2% | q89 66,708 B, 55 ms, −14.8% |
| kodim01-q85-420.jpg 768×512 | q82 4:2:0, 113,150 B, 562 ms | 90.89 / 9.9533 / 88.22 | q93 137,386 B, 105 ms, −17.6% | q92 132,347 B, 107 ms, −14.5% | q89 118,992 B, 92 ms, −4.9% |
| kodim23-q88-rgb444.jpg 768×512 | q88 4:4:4, 86,782 B, 619 ms | 90.70 / 9.9354 / 90.28 | q93 119,711 B, 133 ms, −27.5% | q93 119,711 B, 102 ms, −27.5% | q92 104,878 B, 91 ms, −17.3% |
| photo.jpg 640×427 | q94 4:4:4, 121,760 B, 493 ms | 91.13 / 9.9534 / 92.65 | q96 139,983 B, 103 ms, −13.0% | q96 139,983 B, 121 ms, −13.0% | q96 139,983 B, 87 ms, −13.0% |
| bands-progressive-profile.jpg 600×290 | q67 4:2:0, 24,886 B, 283 ms | 90.05 / 9.9145 / 84.62 | q86 29,383 B, 31 ms, −15.3% | q78 25,244 B, 32 ms, −1.4% | q80 25,951 B, 26 ms, −4.1% |
| small.jpg 96×64 | q82 4:2:0, 877 B, 15 ms | 90.19 / 9.9245 / 92.66 | q87 1,002 B, 4 ms, −12.5% | q87 1,002 B, 4 ms, −12.5% | q83 886 B, 4 ms, −1.0% |
| cjxl-gray.jpg 64×48 | q85 gray, 1,180 B, 7 ms | 90.00 / 9.9313 / 93.21 | q95 1,384 B, 4 ms, −14.7% | q94 1,370 B, 5 ms, −13.9% | q96 1,489 B, 5 ms, −20.8% |
| small-gray-progressive.jpg 96×64 | q82 gray, 607 B, 13 ms | 90.95 / 9.9414 / 95.41 | q87 613 B, 4 ms, −1.0% | q87 613 B, 5 ms, −1.0% | q87 613 B, 4 ms, −1.0% |
| exif.jpg 64×64 | q91 4:2:0, 29,419 B, 10 ms | 90.44 / 9.9393 / 93.64 | q93 29,510 B, 5 ms, −0.3% | q93 29,510 B, 5 ms, −0.3% | q93 29,510 B, 5 ms, −0.3% |

Four more photos (cc0-0, cc0-64, cc0-133 and a 64×48 crop with crossed sampling) have no smaller pixel file at the look, from our coder or from mozjpeg. smaller() keeps a lossless rewrite of their coefficients there, 1.6% to 3.6% under the source, the same as jpegtran.

What it shows:

- Our file is smaller than mozjpeg's on every photo, on all three meters. The gain is largest on the Rapier meter, which steers our search, and thinnest under ColorVideoVDP on bands-progressive-profile (−1.4%) and under SSIMULACRA 2 on small.jpg (−1.0%).
- On exif.jpg and small-gray-progressive the gain is 1% or less. Those files are mostly metadata or very small.
- On SSIMULACRA 2, three of our files read under its 90 (84.62, 86.60 and 88.22). The Rapier meter reads JPEG files more leniently than SSIMULACRA 2 does, on mozjpeg's files of the same photos too. That finding is in `jpeg-smaller-REPORT.md`.
- Time: our figure is the whole smaller() call, its quality search and meter readings included. mozjpeg's is one cjpeg run at the quality that matched, without the search it took to find that quality. So ours takes 4 to 11 times as long on photos of 0.2 to 0.4 megapixels. A 12-megapixel iPhone photo takes 12.1 s.

Measured with Node 22.23.5 on a 4-core Intel Xeon at 2.3 GHz, each time the median of three runs. mozjpeg is npm `mozjpeg` 8.0.0, which ships mozjpeg 3.3.1's cjpeg. The command, the fixture list and the full readings are in `jpeg-smaller-REPORT.md` and `jpeg-smaller.mjs`.
