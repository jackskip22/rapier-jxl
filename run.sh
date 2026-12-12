#!/bin/bash
# Every capture in WebKit, then the table. SNAPDOM and JPEGXL name the unpacked packages.
set -u
cd "$(dirname "$0")"
mkdir -p results
node server.mjs > results/server.log 2>&1 &
server=$!
sleep 2
node drive.mjs results
kill "$server" 2>/dev/null
node summarize.mjs results > results/SUMMARY.md
cat results/SUMMARY.md
