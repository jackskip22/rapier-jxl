#!/bin/bash
# Every capture on a Mac: a WKWebView app at ratios 2 and 1 and Safari, with SnapDOM's release and its main branch,
# the plug-in as written (fix0) and with safari-fix.js (fix1), an ordinary capture and one sized to width 300, each twice.
#   SNAPDOM_RELEASE=... SNAPDOM_MAIN=... JPEGXL=... bash run.sh <wkhost binary>
set -u
cd "$(dirname "$0")"
host=$1
mkdir -p results
node server.mjs > results/server.log 2>&1 &
server=$!
/usr/bin/safaridriver -p 4444 > results/driver.log 2>&1 &
driver=$!
sleep 3
page=http://127.0.0.1:8000/page.html
# only.txt holding "safari" runs Safari's rows alone, with the photo and without it.
only=$(cat only.txt 2>/dev/null || true)
for sd in release main; do
  for c in plain w300; do
    node safari.mjs "$page?sd=$sd&fix=0&case=$c" "results/safari-$sd-fix0-$c.json"
    node safari.mjs "$page?sd=$sd&fix=0&case=$c&photo=0" "results/safari-$sd-fix0-$c-nophoto.json"
    [ "$only" = safari ] && continue
    for fix in 0 1; do
      for ratio in 2 1; do
        for take in 1 2; do
          out="results/wkwebview-$sd-fix$fix-ratio$ratio-$c-take$take.json"
          "$host" "$page?sd=$sd&fix=$fix&case=$c" "$out" "$ratio" || [ -s "$out" ] || echo "{\"error\":\"the host stopped with no result\"}" > "$out"
        done
      done
    done
  done
done
kill "$server" "$driver" 2>/dev/null
node summarize.mjs results > results/SUMMARY.md
cat results/SUMMARY.md
