// Reads results/*.json, writes each capture's two pictures as PNGs, and prints a table with one verdict per WKWebView row.
// A row passes when the file decodes at the size asked for and SnapDOM's canvas size, with all four corner markers, text exactly
// as SnapDOM drew it, and the card's shadow as WebKit's own Safari user agent draws it (the Safari row of the same arm, ratio and case).
//   node summarize.mjs results > results/SUMMARY.md
import { readdirSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

const dir = process.argv[2];
mkdirSync(join(dir, 'pictures'), { recursive: true });
const rows = readdirSync(dir).filter(name => name.endsWith('.json')).sort().map(name => {
  const value = JSON.parse(readFileSync(join(dir, name), 'utf8')), id = name.replace(/\.json$/, '');
  for (const [kind, url] of Object.entries(value.pictures ?? {})) writeFileSync(join(dir, 'pictures', `${id}-${kind}.png`), Buffer.from(url.split(',')[1], 'base64'));
  delete value.pictures;
  writeFileSync(join(dir, name), JSON.stringify(value, null, 2) + '\n');
  const [ua, arm, ratio, kind] = id.split('-');
  return { ...value, id, ua, arm, ratio, kind };
});

const key = row => `${row.arm}|${row.ratio}|${row.kind}`;
const reference = new Map(rows.filter(row => row.ua === 'safari' && !row.error).map(row => [key(row), row]));
const corners = row => Object.values(row.markers.decoded).filter(m => m.ok).length;
const textOff = row => Object.values(row.text).reduce((sum, part) => sum + part.count, 0);
const same = (a, b) => a && b && a[0] === b[0] && a[1] === b[1];
const lines = ['| row | plug-in says Safari | asked | canvas | decoded | corners | text pixels off | shadow file / Safari | bytes | verdict |', '|---|---|---|---|---|---|---|---|---|---|'];
let passed = 0, failed = 0;
const failures = [];
for (const row of rows) {
  const wk = row.ua === 'wkwebview';
  if (row.error) { lines.push(`| ${row.id} | | | | | | | | | error: ${String(row.error).split('\n')[0].slice(0, 200)} |`); if (wk) { failed++; failures.push(row.id); } continue; }
  const ref = reference.get(key(row));
  const checks = {
    size: (row.want ? same(row.decoded, row.want) : true) && same(row.decoded, row.canvas),
    corners: corners(row) === 4,
    text: textOff(row) === 0,
    shadow: ref ? Math.abs(row.shadow.decoded - ref.shadow.decoded) <= 4 : false,
    like_safari: ref ? same(row.decoded, ref.decoded) : false,
  };
  const bad = Object.entries(checks).filter(([, ok]) => !ok).map(([name]) => name);
  const verdict = !wk ? (bad.length ? `reference, off: ${bad.join(', ')}` : 'reference') : bad.length ? `FAIL ${bad.join(', ')}` : 'PASS';
  if (wk) { bad.length ? (failed++, failures.push(row.id)) : passed++; }
  lines.push(`| ${row.id} | ${row.pluginSaysSafari} | ${row.want ? row.want.join('x') : '-'} | ${row.canvas.join('x')} | ${row.decoded.join('x')} | ${corners(row)}/4 | ${textOff(row)} | ${row.shadow.decoded} / ${ref?.shadow.decoded ?? '-'} | ${row.bytes} | ${verdict} |`);
}
const agents = [...new Set(rows.filter(row => row.userAgent).map(row => `- ${row.ua}: ${row.userAgent} (ratios ${[...new Set(rows.filter(r => r.ua === row.ua).map(r => r.devicePixelRatio))].join(', ')})`))];
const byArm = arm => { const mine = rows.filter(r => r.ua === 'wkwebview' && r.arm === arm); const ok = mine.filter(r => !failures.includes(r.id)).length; return `${arm}: ${ok} of ${mine.length} WKWebView rows pass`; };
console.log(`# SnapDOM 3.10 with the JPEG XL plug-in, a macOS WKWebView user agent in Playwright WebKit\n\n${byArm('before')}. ${byArm('after')}.\n\n${lines.join('\n')}\n\n${agents.join('\n')}`);
