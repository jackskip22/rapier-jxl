#!/usr/bin/env bash
set -euo pipefail
part=${1:?part}
pkg=$(cd "${2:?package dir}" && pwd)
tools=$(cd "${3:?libjxl tools dir}" && pwd)
root=$(cd "${4:?repo root}" && pwd)
out=${5:-$PWD}
v7="$root/repo/images/jxl/v7"
kodak=${KODAK:-} open=${OPEN:-} photos=${PHOTOS:-}
need() { [ -d "$1" ] || { echo "set $2 to its input folder" >&2; exit 2; }; }
[ "$(sha256sum "$tools/djxl" | cut -c1-8)" = 4e5b44ce ] || { echo "djxl is not libjxl 0.13.0's" >&2; exit 1; }
mkdir -p "$out"

ladder() {
  JXL_CLI="$pkg/dist/cli.mjs" LIBJXL_TOOLS="$tools" node "$v7/bench/effort-ten-frontier.mjs" --mode ladder --jobs 4 \
    --qualities 90,94,98 --also-cjxl-effort 10 "$@"
}

case "$part" in
  sweep)
    need "$kodak" KODAK; cd "$v7"
    python3 bench/cjxl-kodak.py "$pkg" "$kodak" --tools "$tools" --reference bench/cjxl-kodak.tsv
    python3 bench/cjxl-kodak.py "$pkg" "$kodak" --tools "$tools" --reference bench/cjxl-kodak.tsv --sweep
    ;;
  ladder-k1)
    need "$kodak" KODAK
    ladder "$kodak"/kodim0{1,2,3,4,5,6,7,8,9}.png "$kodak"/kodim1{0,1,2}.png > "$out/effort-ten-k1.jsonl"
    ;;
  ladder-k2)
    need "$kodak" KODAK
    ladder "$kodak"/kodim1{3,4,5,6,7,8,9}.png "$kodak"/kodim2{0,1,2,3,4}.png > "$out/effort-ten-k2.jsonl"
    ;;
  ladder-crops)
    need "$open" OPEN; crops="$out/crops"
    mkdir -p "$crops"
    python3 -I - "$open" "$crops" <<'EOF'
import hashlib, sys
from pathlib import Path
from PIL import Image, ImageOps
source, target = Path(sys.argv[1]), Path(sys.argv[2])
CROPS = {
    "phone/munchner-str-53-55-dachau-1-ef7b857a.jpg": "417185710a2c6d569f1a033836416b263ec57b6e88a34c4c4ac99c5ced843c1c",
    "landscape-sky/fields-zangla-zanskar-river-ladakh-jun24-a7cr-00981-c7e928db.jpg": "4b59eb9d3f498aca96a94f1aac87de6559ef267a4ae1d26f0ff8f8990de1d86f",
    "architecture-texture/stadthalle-mulheim-panorama-blaue-stunde-02-2014-alternative-015125dd.jpg": "86f57e754b042c28068325cb29faa2c905b3d887e2f4f1294a53785a3bd9289f",
    "food-color/cognac-glass-776dabf5.jpg": "e86c84ce82bfb330c10062d62a49226be946c4228a7c13752d8a417de14cc577",
    "phone/ispolkomskaya-street-spb-img2-8ef48ac9.jpg": "ba18c2b931ba0d5991b603ca8575e1cd1715dde7001b1dbf5a6adc370c4ce8b9",
    "food-color/ilish-bhaat-0a54aff4.jpg": "54c1a9b1e01269c82d936875bef2f2da6407cb1275c47fa44aca429c617d276a",
    "phone/forest-hill-link-shared-path-between-bakers-lane-and-elizabe-f6ce8620.jpg": "be7a394e3084ce6765cf933f4fc8400fe3ec495d7072c6412f2e406d1dafbcb5",
    "film-scan/colorado-river-near-holzwarth-historic-district-2024-0004450-909ce0d8.jpg": "a7bb4f78b01070b5e8318cd86b8c242da92671ec96129117e5645c004b99f2dd",
}
for name, digest in CROPS.items():
    im = ImageOps.exif_transpose(Image.open(source / name)).convert("RGB")
    w, h = im.size
    x, y = (w - 1448) // 2, (h - 1448) // 2
    crop = im.crop((x, y, x + 1448, y + 1448))
    if hashlib.sha256(crop.tobytes()).hexdigest() != digest:
        sys.exit(f"Unexpected pixels for {name}")
    crop.save(target / (Path(name).stem[:40] + ".png"))
EOF
    ladder "$crops"/*.png > "$out/effort-ten-crops.jsonl"
    ;;
  speed)
    work="$out/speed"
    mkdir -p "$work/old"
    [ -f "$work/old/package/package.json" ] || (cd "$work/old" && npm pack jpegxl@8.5.0 --silent >/dev/null && tar xzf jpegxl-8.5.0.tgz)
    need "$photos" PHOTOS; need "$kodak" KODAK
    cp "$photos/phone01-pixel9.jpg" "$photos/phone09-iphone16.jpg" "$kodak/kodim01.png" "$kodak/kodim23.png" "$work/"
    cd "$work"
    python3 -I -c "
from PIL import Image, ImageOps
for name in ('phone01-pixel9', 'phone09-iphone16'):
    ImageOps.exif_transpose(Image.open(name + '.jpg')).convert('RGB').save(name + '-pixels.png')"
    rm -f big.jxl ll.jxl
    node "$pkg/dist/cli.mjs" phone01-pixel9-pixels.png -e 7 -q 90 -o big.jxl >/dev/null
    node "$pkg/dist/cli.mjs" kodim01.png --exact -e 7 -o ll.jxl >/dev/null
    RELEASE_OLD="$work/old/package" RELEASE_NEW="$pkg" python3 "$v7/bench/release-speed.py" | tee "$out/release-speed.txt"
    ;;
  *) echo "Unknown part $part" >&2; exit 2 ;;
esac
echo "$part done"
