# SnapDOM and the JPEG XL plug-in under a macOS WKWebView user agent

A WKWebView app on a Mac (Tauri and other native shells) sends a user agent with AppleWebKit and no Safari token. SnapDOM 3.10 treats it as Safari (zumerlab/snapdom 542f2b6). The plug-in's own `safari()` lacked that clause, so it took the other path while SnapDOM drew the Safari way. `plugin/before.js` is the plug-in as it was and `plugin/after.js` has the one added clause.

Each push runs on a macOS runner:

- `test/safari-ua.test.mjs` asks both files `safari()` for six user agents (WKWebView, Safari, Chrome, Edge, Android WebView, Firefox).
- `page.html` and `page.mjs` capture a 400 by 260 box with a marker in each corner, a photo, text and shadows, with SnapDOM 3.10 as on its main branch (it has the WKWebView fix, the npm 3.10.0 package does not) and the JPEG XL plug-in. Four cases: ordinary, `width: 300`, `width` and `height` both 300, and `clip`. The decoded file is compared with SnapDOM's own canvas.
- `drive.mjs` runs every case in Playwright's WebKit at device pixel ratios 2 and 1, once with the WKWebView user agent and once with WebKit's own Safari user agent as the reference, with each file.
- `tests.sh` runs SnapDOM's own plug-in tests (`__tests__/plugin.jxl*`) in WebKit with the plug-in as SnapDOM ships it and with each file, under both user agents.

The encoder is jpegxl 8.5.0 as published, the same in every row. Only the plug-in file changes. A row passes when the file decodes at the size asked for, with all four corner markers, text exactly as SnapDOM drew it, and the card's shadow as the Safari row draws it. The table and pictures land on `ci/snapdom-wkwebview-results`.
