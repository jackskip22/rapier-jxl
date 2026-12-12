#!/bin/bash
# SnapDOM's own JPEG XL plug-in tests (__tests__/plugin.jxl*) in WebKit: with SnapDOM's plug-in file as released, with the file
# from before the fix and with the file after it, each under Playwright's Safari user agent and under a macOS WKWebView's.
#   bash tests.sh <SnapDOM checkout> <jpegxl package dir> <results dir>
# The package goes into node_modules/jpegxl as a real folder (a symlink breaks the encoder's module workers).
set -u
snapdom=$(cd "$1" && pwd); package=$(cd "$2" && pwd); out=$3; here=$(cd "$(dirname "$0")" && pwd)
mkdir -p "$out"
cd "$snapdom"
rm -rf node_modules/jpegxl node_modules/.vite node_modules/.vite-temp && cp -R "$package" node_modules/jpegxl
cp packages/plugins/jxl.js "$out/released-jxl.js"
cat > vitest.wkwebview.config.js <<'CONFIG'
// SnapDOM's own config with the page opened under the user agent a macOS WKWebView sends.
import base from './vitest.config.js';
import { playwright } from '@vitest/browser-playwright';
export default { ...base, test: { ...base.test, browser: { ...base.test.browser, provider: playwright({ contextOptions: { userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko)' } }) } } };
CONFIG
files=$(ls __tests__/plugin.jxl*.test.js)
echo "$files" > "$out/test-files.txt"
for arm in released before after; do
  case $arm in
    released) cp "$out/released-jxl.js" packages/plugins/jxl.js ;;
    *) sed 's#rapier-jxl/#jpegxl/#g' "$here/plugin/$arm.js" > packages/plugins/jxl.js ;;
  esac
  for ua in safari wkwebview; do
    config=vitest.config.js; [ $ua = wkwebview ] && config=vitest.wkwebview.config.js
    log="$out/plugin-tests-$arm-$ua.log"
    BROWSER=webkit timeout 1200 npx vitest run $files --config "$config" --browser.headless --reporter=verbose > "$log" 2>&1
    echo "exit $?" >> "$log"
    summary=$(sed 's/\x1b\[[0-9;]*m//g' "$log" | grep -E "^ *(Test Files|Tests) " | tr -s ' ' | tr '\n' ' ')
    echo "$arm / $ua: $summary"
  done
done
git checkout -q packages/plugins/jxl.js
