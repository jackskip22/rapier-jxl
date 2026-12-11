# SnapDOM in a WKWebView app on a Mac

A WKWebView app on a Mac (Tauri and other native shells) sends a user agent with AppleWebKit and no Safari token. SnapDOM's main branch now draws those captures the way it draws Safari's (zumerlab/snapdom 542f2b6). This branch checks whether the JPEG XL plug-in for SnapDOM (`examples/snapdom/jxl.js`) needs the same change.

Each push runs on a macOS runner:

- `host/main.swift` is a small WKWebView app. It opens the capture page at a device pixel ratio of 2 or 1 and writes the result to a file.
- `page.html` and `page.mjs` capture a 400 by 260 box with four corner markers, a photo, text and shadows, ordinary and sized to width 300. The decoded JPEG XL file is compared with SnapDOM's own canvas.
- Safari runs the same page through safaridriver as the reference.
- Every case runs with SnapDOM 3.10.0 and SnapDOM main (`snapdom-main.txt`), and with the plug-in from jpegxl 8.5.0 as published and with `safari-fix.js` in place of its `safari()`.

A WKWebView row passes when the decoded file has the size asked for, all four corner markers, text exactly as SnapDOM drew it, and the card's shadow as Safari draws it. The table and pictures land on `ci/wkwebview-results`.
