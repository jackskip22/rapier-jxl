// Every capture, in Playwright's WebKit at device pixel ratios 2 and 1: with the user agent a macOS WKWebView sends and with
// WebKit's own Safari user agent, before and after the fix, ordinary, sized to width 300, to width and height, and clipped.
//   BASE=http://127.0.0.1:8000 node drive.mjs <results dir>
import { webkit, chromium } from 'playwright';
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

const dir = process.argv[2], base = process.env.BASE || 'http://127.0.0.1:8000';
const engine = process.env.ENGINE === 'chromium' ? chromium : webkit;
const WKWEBVIEW = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko)';
mkdirSync(dir, { recursive: true });
const browser = await engine.launch();
for (const [name, userAgent] of [['wkwebview', WKWEBVIEW], ['safari', undefined]]) {
  for (const ratio of [2, 1]) {
    for (const arm of ['before', 'after']) {
      for (const kind of ['plain', 'w300', 'wh', 'clip']) {
        const id = `${name}-${arm}-ratio${ratio}-${kind}`, console_ = [];
        const context = await browser.newContext({ ...(userAgent && { userAgent }), deviceScaleFactor: ratio, viewport: { width: 800, height: 600 } });
        const page = await context.newPage();
        page.on('console', message => message.type() === 'error' && console_.push(message.text()));
        page.on('pageerror', error => console_.push(String(error)));
        let value;
        try {
          await page.goto(`${base}/page.html?arm=${arm}&case=${kind}`);
          await page.waitForFunction(() => window.result, null, { timeout: 120000 });
          value = await page.evaluate(() => window.result);
        } catch (error) { value = { error: `driver: ${error.message}` }; }
        value.id = id; value.console = console_.slice(0, 5);
        writeFileSync(join(dir, `${id}.json`), JSON.stringify(value));
        console.log(id, value.error ? `ERROR ${String(value.error).slice(0, 160)}` : `ok ${value.decoded}`);
        await context.close();
      }
    }
  }
}
await browser.close();
