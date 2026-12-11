// Reads results/*.json, writes each capture's two pictures as PNGs, and prints a table with one verdict per WKWebView row.
// A row passes when the decoded file has the size asked for and SnapDOM's canvas size, all four corner markers, the photo, text
// exactly as SnapDOM drew it, and the card's shadow as Safari draws it (Safari's row for the same SnapDOM and case).
//   node summarize.mjs results > results/SUMMARY.md
import { readdirSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

const dir = process.argv[2];
mkdirSync(join(dir, 'pictures'), { recursive: true });
const rows = readdirSync(dir).filter(name => name.endsWith('.json')).sort().map(name => {
  const value = JSON.parse(readFileSync(join(dir, name), 'utf8')), id = name.replace(/\.json$/, '');
  for (const [kind, url] of Object.entries(value.pictures ?? {}))
    writeFileSync(join(dir, 'pictures', `${id}-${kind}.png`), Buffer.from(url.split(',')[1], 'base64'));
  delete value.pictures;
  writeFileSync(join(dir, name), JSON.stringify(value, null, 2) + '\n');
  return { id, browser: id.split('-')[0], ...value };
});

const key = row => `${row.snapdom}|${row.case}`;
// The reference for a row is Safari's row for the same SnapDOM and case, with the photo.
const safari = new Map(rows.filter(row => row.browser === 'safari' && !row.error && row.photo.shade !== 'none').map(row => [key(row), row]));
const corners = row => Object.values(row.markers.decoded).filter(m => m.ok).length;
const textOff = row => Object.values(row.text).reduce((sum, part) => sum + part.count, 0);
const same = (a, b) => a && b && a[0] === b[0] && a[1] === b[1];
const lines = ['| run | UA has Safari | ratio | asked | canvas | decoded | corners | photo shade canvas / file | text pixels off | shadow canvas / file / Safari | bytes | verdict |', '|---|---|---|---|---|---|---|---|---|---|---|---|'];
let passed = 0, failed = 0;
for (const row of rows) {
  if (row.error) { lines.push(`| ${row.id} | | | | | | | | | | | error: ${row.error.split('\n')[0]} |`); if (row.browser !== 'safari') failed++; continue; }
  const reference = safari.get(key(row));
  const shadowLike = reference ? Math.abs(row.shadow.decoded - reference.shadow.decoded) <= 4 : false;
  const checks = { size: same(row.decoded, row.want) && same(row.decoded, row.canvas), corners: corners(row) === 4, photo: row.photo.shade === 'none' || row.photo.shade > 20, text: textOff(row) === 0, shadow: shadowLike };
  const verdict = row.browser === 'safari' ? 'reference' : Object.entries(checks).every(([, ok]) => ok) ? 'PASS' : 'FAIL ' + Object.entries(checks).filter(([, ok]) => !ok).map(([name]) => name).join(', ');
  if (row.browser !== 'safari') verdict === 'PASS' ? passed++ : failed++;
  lines.push(`| ${row.id} | ${/safari/i.test(row.userAgent) ? 'yes' : 'no'} | ${row.devicePixelRatio} | ${row.want.join('x')} | ${row.canvas.join('x')} | ${row.decoded.join('x')} | ${corners(row)}/4 | ${row.photo.canvasShade} / ${row.photo.shade} | ${textOff(row)} | ${row.shadow.canvas} / ${row.shadow.decoded} / ${reference?.shadow.decoded ?? '-'} | ${row.bytes} | ${verdict} |`);
}
const agents = [...new Set(rows.filter(row => row.userAgent).map(row => `- ${row.browser}: ${row.userAgent}`))];
console.log(`# SnapDOM with the JPEG XL plug-in in a WKWebView app on a Mac\n\n${passed} WKWebView rows pass, ${failed} fail.\n\n${lines.join('\n')}\n\n${agents.join('\n')}`);
