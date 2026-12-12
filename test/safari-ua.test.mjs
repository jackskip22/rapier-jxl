// The SnapDOM plug-in's safari() answers as SnapDOM's isSafari does: a macOS WKWebView (Tauri and other native shells) sends
// AppleWebKit with no Safari, Chrome, Chromium, CriOS, Edg or Android token, and SnapDOM draws its captures the Safari way.
// The function is read from the example's source, so the test runs on the file apps copy.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const file = process.env.SNAPDOM_PLUGIN || new URL('../plugin/after.js', import.meta.url);
const source = readFileSync(file, 'utf8');
const body = source.match(/\nfunction safari\(\) \{\n[\s\S]*?\n\}\n/)?.[0];
assert.ok(body, 'the plug-in carries safari()');
const answer = userAgent => new Function('navigator', `${body}\nreturn safari();`)({userAgent});

const mac = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko)';
const cases = [
  ['macOS WKWebView', mac, true],
  ['macOS Safari', `${mac} Version/18.1 Safari/605.1.15`, true],
  ['Chrome on macOS', 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36', false],
  ['Edge', 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.2903.51', false],
  ['Android WebView', 'Mozilla/5.0 (Linux; Android 14; Pixel 8 Build/UP1A.231105.001; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.0.0 Mobile Safari/537.36', false],
  ['Firefox', 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:133.0) Gecko/20100101 Firefox/133.0', false],
];
for (const [name, userAgent, expected] of cases) test(`safari() is ${expected} for ${name}`, () => assert.equal(answer(userAgent), expected));
