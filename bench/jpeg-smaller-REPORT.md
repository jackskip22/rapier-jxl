# rapier-jxl/jpeg smaller(): audit on three meters

`smaller(jpeg)` keeps the smaller of two ways. A rewrite keeps the source's coefficients, so it shows the same pixels. Pixels coded afresh are steered by the Rapier meter alone (`photo-look.mjs` `lookWhole`, the encoder's whole reading): the lowest JPEG quality whose look is at least the target, 89.93 (quality 96 as encode's) unless given. When neither way is smaller than the source, smaller returns `bytes: null` and the source is kept. ColorVideoVDP and SSIMULACRA 2 only audit here.

Regenerate from `repo/` (mozjpeg's cjpeg from npm `mozjpeg@8.0.0`, jpegtran from Ubuntu `libjpeg-turbo-progs` 2.1.5, jpegli not installable here):

```
MOZJPEG=<path to mozjpeg cjpeg> OUT=<folder> node images/jxl/v7/bench/jpeg-smaller.mjs \
  images/jxl/v7/fixtures/small.jpg images/jxl/public/test/photo-corpus/grace-hopper.jpg \
  images/jxl/public/test/photo-corpus/cc0-0.jpg images/jxl/public/test/photo-corpus/cc0-64.jpg \
  images/jxl/public/test/photo-corpus/cc0-133.jpg images/jxl/public/test/fixtures/kodim01-q85-420.jpg \
  images/jxl/public/test/fixtures/kodim23-q88-rgb444.jpg images/jxl/v7/examples/desktop/fixtures/photo.jpg \
  images/jxl/public/test/fixtures/bands-progressive-profile.jpg images/jxl/public/test/fixtures/small-gray-progressive.jpg \
  images/jxl/v7/test/fixtures/cjxl-gray.jpg images/jxl/v7/test/fixtures/kodim24-tl-64x48-crossed.jpg \
  images/jxl/public/test/fixtures/foreign/exif.jpg
```

Every reading is taken against the source's pixels as rapier-jxl decodes them. ColorVideoVDP is `tools/cvvdp-still.mjs` (JOD, standard_fhd).

## Bytes

| Photo | Source | Our rewrite | jpegtran | smaller keeps |
|---|---|---|---|---|
| small.jpg | 1,256 | 897 | 1,140 | pixels 877 (−30.2%) |
| grace-hopper.jpg | 86,089 | 70,613 | 70,617 | pixels 56,837 (−34.0%) |
| cc0-0.jpg | 43,537 | 42,725 | 42,733 | rewrite (−1.9%) |
| cc0-64.jpg | 44,852 | 43,768 | 43,790 | rewrite (−2.4%) |
| cc0-133.jpg | 52,192 | 50,304 | 50,317 | rewrite (−3.6%) |
| kodim01-q85-420.jpg | 124,262 | 117,402 | 117,406 | pixels 113,150 (−8.9%) |
| kodim23-q88-rgb444.jpg | 178,920 | 170,372 | 170,193 | pixels 86,782 (−51.5%) |
| photo.jpg (4:4:4, q96) | 142,987 | 137,830 | 137,834 | pixels 121,760 (−14.8%) |
| bands-progressive-profile.jpg | 30,270 | 30,266 | 30,270 | pixels 24,886 (−17.8%) |
| small-gray-progressive.jpg | 733 | 621 | 733 | pixels 607 (−17.2%) |
| cjxl-gray.jpg | 1,400 | 1,238 | 1,327 | pixels 1,180 (−15.7%) |
| kodim24 crossed sampling | 764 | 752 | 1,003 | rewrite (−1.6%) |
| exif.jpg | 29,942 | 29,522 | 29,773 | pixels 29,419 (−1.7%) |
| camera-iphone16.jpg (12 MP, gain map) | 4,296,280 | 3,919,287 in 2.0 s | not run | pixels 3,222,486 in 12.1 s |

## Against mozjpeg, matched on each meter separately

Our pixel file is listed with its readings (Rapier look / ColorVideoVDP JOD / SSIMULACRA 2). Each mozjpeg column holds mozjpeg's lowest quality whose reading on that meter is at least ours, coded at our chroma and carrying the source's APP and COM segments. The percentage is what our file saves against it.

| Photo | Ours | mozjpeg on the Rapier meter | on ColorVideoVDP | on SSIMULACRA 2 |
|---|---|---|---|---|
| small.jpg | q82 4:2:0 877 (90.19 / 9.9245 / 92.66) | q87 1,002, −12.5% | q87 1,002, −12.5% | q83 886, −1.0% |
| grace-hopper.jpg | q77 4:2:0 56,837 (90.92 / 9.9342 / **86.60**) | q91 70,832, −19.8% | q87 61,238, −7.2% | q89 66,708, −14.8% |
| kodim01-q85-420.jpg | q82 4:2:0 113,150 (90.89 / 9.9533 / **88.22**) | q93 137,386, −17.6% | q92 132,347, −14.5% | q89 118,992, −4.9% |
| kodim23-q88-rgb444.jpg | q88 4:4:4 86,782 (90.70 / 9.9354 / 90.28) | q93 119,711, −27.5% | q93 119,711, −27.5% | q92 104,878, −17.3% |
| photo.jpg | q94 4:4:4 121,760 (91.13 / 9.9534 / 92.65) | q96 139,983, −13.0% | q96 139,983, −13.0% | q96 139,983, −13.0% |
| bands-progressive-profile.jpg | q67 4:2:0 24,886 (90.05 / 9.9145 / **84.62**) | q86 29,383, −15.3% | q78 25,244, −1.4% | q80 25,951, −4.1% |
| small-gray-progressive.jpg | q82 gray 607 (90.95 / 9.9414 / 95.41) | q87 613, −1.0% | q87 613, −1.0% | q87 613, −1.0% |
| cjxl-gray.jpg | q85 gray 1,180 (90.00 / 9.9313 / 93.21) | q95 1,384, −14.7% | q94 1,370, −13.9% | q96 1,489, −20.8% |
| exif.jpg | q91 4:2:0 29,419 (90.44 / 9.9393 / 93.64) | q93 29,510, −0.3% | q93 29,510, −0.3% | q93 29,510, −0.3% |

Our gain does not disappear on any photo under ColorVideoVDP or SSIMULACRA 2. It is thinnest under ColorVideoVDP on bands-progressive-profile (−1.4%) and under SSIMULACRA 2 on small.jpg (−1.0%). On small-gray-progressive and exif.jpg it is 1% or less on all three meters. The cc0 photos and the crossed-sampling crop keep the rewrite, because no pixel file is smaller at the look, by our coder or by mozjpeg.

## Meter finding for the 9.0 meter work

The Rapier meter reads JPEG pixel files more leniently than SSIMULACRA 2 and ColorVideoVDP. The look scale is fitted to SSIMULACRA 2 units, so look 90 should read near 90 there. Three photos land at the target look and read well under it:

| Photo | Our file | Rapier look | ColorVideoVDP | SSIMULACRA 2 |
|---|---|---|---|---|
| bands-progressive-profile.jpg | q67 4:2:0 | 90.05 | 9.9145 | 84.62 |
| grace-hopper.jpg | q77 4:2:0 | 90.92 | 9.9342 | 86.60 |
| kodim01-q85-420.jpg | q82 4:2:0 | 90.89 | 9.9533 | 88.22 |

The meter is lenient on mozjpeg's files of the same photos too. On grace-hopper, mozjpeg q89 reads 86.70 on SSIMULACRA 2 and 89.89 on the Rapier meter. So the leniency belongs to the photo (heavy grain, chroma at 4:2:0) more than to our coder. It is larger on our files, which use plain libjpeg tables without trellis. On ColorVideoVDP, six of the nine pixel files read under 9.94 at a look of at least 89.93. The lowest is bands-progressive-profile at 9.9145.

The files are about 2.8 MB, so they are not committed. The command above writes them to `OUT`: `<photo>-source.jpg`, `<photo>-rapier.jpg` and `<photo>-mozjpeg-<meter>-q<quality>.jpg`, one for each meter's match.
