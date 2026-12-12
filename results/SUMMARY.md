# SnapDOM 3.10 with the JPEG XL plug-in, a macOS WKWebView user agent in Playwright WebKit

before: 7 of 8 WKWebView rows pass. after: 8 of 8 WKWebView rows pass.

| row | plug-in says Safari | asked | canvas | decoded | corners | text pixels off | shadow file / Safari | bytes | verdict |
|---|---|---|---|---|---|---|---|---|---|
| safari-after-ratio1-clip | true | 400x260 | 400x260 | 400x260 | 4/4 | 0 | 48 / 48 | 15535 | reference |
| safari-after-ratio1-plain | true | 400x260 | 400x260 | 400x260 | 4/4 | 0 | 48 / 48 | 15535 | reference |
| safari-after-ratio1-w300 | true | 300x195 | 300x195 | 300x195 | 4/4 | 0 | 46.2 / 46.2 | 10730 | reference |
| safari-after-ratio1-wh | true | 300x300 | 300x300 | 300x300 | 4/4 | 0 | 42.9 / 42.9 | 22906 | reference |
| safari-after-ratio2-clip | true | 800x520 | 800x520 | 800x520 | 4/4 | 0 | 47.2 / 47.2 | 48946 | reference |
| safari-after-ratio2-plain | true | 800x520 | 800x520 | 800x520 | 4/4 | 0 | 47.2 / 47.2 | 48946 | reference |
| safari-after-ratio2-w300 | true | 600x390 | 600x390 | 600x390 | 4/4 | 0 | 47.2 / 47.2 | 37520 | reference |
| safari-after-ratio2-wh | true | 600x600 | 600x600 | 600x600 | 4/4 | 0 | 46.2 / 46.2 | 51980 | reference |
| safari-before-ratio1-clip | true | 400x260 | 400x260 | 400x260 | 4/4 | 0 | 48 / 48 | 15535 | reference |
| safari-before-ratio1-plain | true | 400x260 | 400x260 | 400x260 | 4/4 | 0 | 48 / 48 | 15535 | reference |
| safari-before-ratio1-w300 | true | 300x195 | 300x195 | 300x195 | 4/4 | 0 | 46.2 / 46.2 | 10730 | reference |
| safari-before-ratio1-wh | true | 300x300 | 300x300 | 300x300 | 4/4 | 0 | 42.9 / 42.9 | 22906 | reference |
| safari-before-ratio2-clip | true | 800x520 | 800x520 | 800x520 | 4/4 | 0 | 47.2 / 47.2 | 48946 | reference |
| safari-before-ratio2-plain | true | 800x520 | 800x520 | 800x520 | 4/4 | 0 | 47.2 / 47.2 | 48946 | reference |
| safari-before-ratio2-w300 | true | 600x390 | 600x390 | 600x390 | 4/4 | 0 | 47.2 / 47.2 | 37520 | reference |
| safari-before-ratio2-wh | true | 600x600 | 600x600 | 600x600 | 4/4 | 0 | 46.2 / 46.2 | 51980 | reference |
| wkwebview-after-ratio1-clip | true | 400x260 | 400x260 | 400x260 | 4/4 | 0 | 48 / 48 | 15535 | PASS |
| wkwebview-after-ratio1-plain | true | 400x260 | 400x260 | 400x260 | 4/4 | 0 | 48 / 48 | 15535 | PASS |
| wkwebview-after-ratio1-w300 | true | 300x195 | 300x195 | 300x195 | 4/4 | 0 | 46.2 / 46.2 | 10730 | PASS |
| wkwebview-after-ratio1-wh | true | 300x300 | 300x300 | 300x300 | 4/4 | 0 | 42.9 / 42.9 | 22906 | PASS |
| wkwebview-after-ratio2-clip | true | 800x520 | 800x520 | 800x520 | 4/4 | 0 | 47.2 / 47.2 | 48946 | PASS |
| wkwebview-after-ratio2-plain | true | 800x520 | 800x520 | 800x520 | 4/4 | 0 | 47.2 / 47.2 | 48946 | PASS |
| wkwebview-after-ratio2-w300 | true | 600x390 | 600x390 | 600x390 | 4/4 | 0 | 47.2 / 47.2 | 37520 | PASS |
| wkwebview-after-ratio2-wh | true | 600x600 | 600x600 | 600x600 | 4/4 | 0 | 46.2 / 46.2 | 51980 | PASS |
| wkwebview-before-ratio1-clip | false | 400x260 | 400x260 | 400x260 | 4/4 | 0 | 48 / 48 | 15535 | PASS |
| wkwebview-before-ratio1-plain | false | 400x260 | 400x260 | 400x260 | 4/4 | 0 | 48 / 48 | 15535 | PASS |
| wkwebview-before-ratio1-w300 | false | 300x195 | 300x195 | 300x195 | 4/4 | 0 | 46.2 / 46.2 | 10730 | PASS |
| wkwebview-before-ratio1-wh | false | 300x300 | 300x300 | 300x300 | 4/4 | 0 | 42.9 / 42.9 | 22973 | PASS |
| wkwebview-before-ratio2-clip | false | 800x520 | 800x520 | 800x520 | 4/4 | 0 | 47.2 / 47.2 | 48946 | PASS |
| wkwebview-before-ratio2-plain | false | 800x520 | 800x520 | 800x520 | 4/4 | 0 | 47.2 / 47.2 | 48946 | PASS |
| wkwebview-before-ratio2-w300 | false | 600x390 | 600x390 | 600x390 | 4/4 | 0 | 47.2 / 47.2 | 37520 | PASS |
| wkwebview-before-ratio2-wh | false | 600x600 | 600x600 | 600x600 | 4/4 | 7373 | 46.2 / 46.2 | 50731 | FAIL text |

- safari: Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15 (ratios 1, 2)
- wkwebview: Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) (ratios 1, 2)
