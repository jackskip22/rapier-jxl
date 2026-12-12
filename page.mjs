// One capture of #target by SnapDOM with the JPEG XL plug-in, measured against SnapDOM's own canvas of the same capture.
// The result lands on window.result for the driver to read. Query: arm (before or after the fix), case (plain, w300, wh or clip).
import { snapdom } from '@zumer/snapdom';
import { decode } from 'jpegxl/decode';

const query = new URLSearchParams(location.search), arm = query.get('arm') === 'after' ? 'after' : 'before', kind = query.get('case') || 'plain';
const { jxl } = await import(`/plugin.js?arm=${arm}`);
// The capture's options and the size asked for, in CSS pixels (null where the case asks for none).
const CASES = { plain: [{}, 400, 260], w300: [{ width: 300 }, 300, 300 * 260 / 400], wh: [{ width: 300, height: 300 }, 300, 300], clip: [{ clip: { x: 24, y: 24, width: 400, height: 260 } }, 400, 260] };
const [extra, askW, askH] = CASES[kind];
// The plug-in's own safari(), read from the file the page imports.
const answer = async () => new Function('navigator', `${/\nfunction safari\(\) \{\n[\s\S]*?\n\}\n/.exec(await (await fetch(`/plugin.js?arm=${arm}`)).text())[0]}\nreturn safari();`)(navigator);
const W = 400, H = 260;
const MARKERS = { topLeft: [230, 20, 20], topRight: [20, 200, 20], bottomLeft: [20, 40, 230], bottomRight: [220, 20, 220] };

// A photo the encoder can take at quality, as a JPEG file on the page.
async function photo() {
  const el = document.getElementById('photo');
  if (!el.complete || !el.naturalWidth) await new Promise((resolve, reject) => { el.onload = resolve; el.onerror = () => reject(new Error('photo.jpg did not load')); });
}

function pixels(source) {
  const c = document.createElement('canvas'); c.width = source.width; c.height = source.height;
  const g = c.getContext('2d', { willReadFrequently: true });
  if (source.data) g.putImageData(new ImageData(new Uint8ClampedArray(source.data.buffer, source.data.byteOffset, source.data.byteLength), source.width, source.height), 0, 0);
  else g.drawImage(source, 0, 0);
  return { canvas: c, data: g.getImageData(0, 0, c.width, c.height).data, width: c.width, height: c.height };
}

// An element's box in the target, in the capture's pixels.
function region(id, sx, sy, pad = 0) {
  const t = document.getElementById('target').getBoundingClientRect(), r = document.getElementById(id).getBoundingClientRect();
  return { x0: Math.max(0, Math.floor((r.left - t.left - pad) * sx)), y0: Math.max(0, Math.floor((r.top - t.top - pad) * sy)),
    x1: Math.ceil((r.right - t.left + pad) * sx), y1: Math.ceil((r.bottom - t.top + pad) * sy) };
}

// Pixels in a box that differ between the decoded file and SnapDOM's canvas, and the largest channel difference.
function differ(a, b, box) {
  let count = 0, max = 0, total = 0;
  for (let y = box.y0; y < Math.min(box.y1, a.height, b.height); y++) for (let x = box.x0; x < Math.min(box.x1, a.width, b.width); x++) {
    const i = (y * a.width + x) * 4, j = (y * b.width + x) * 4;
    let d = 0;
    for (let k = 0; k < 4; k++) d = Math.max(d, Math.abs(a.data[i + k] - b.data[j + k]));
    total++; if (d) count++; if (d > max) max = d;
  }
  return { count, max, total };
}

// How dark a box is against white (0 none, 255 black): the shadow under the card.
function shade(p, box) {
  let sum = 0, n = 0;
  for (let y = box.y0; y < Math.min(box.y1, p.height); y++) for (let x = box.x0; x < Math.min(box.x1, p.width); x++) {
    const i = (y * p.width + x) * 4; sum += 255 - (p.data[i] + p.data[i + 1] + p.data[i + 2]) / 3; n++;
  }
  return n ? Math.round(sum / n * 10) / 10 : null;
}

// Each corner marker is where it belongs: the pixel 6 page pixels in from the corner has the marker's color.
function markers(p, sx, sy) {
  const at = { topLeft: [6, 6], topRight: [W - 6, 6], bottomLeft: [6, H - 6], bottomRight: [W - 6, H - 6] }, out = {};
  for (const [name, [x, y]] of Object.entries(at)) {
    const i = (Math.floor(y * sy) * p.width + Math.floor(x * sx)) * 4, want = MARKERS[name];
    const got = [p.data[i], p.data[i + 1], p.data[i + 2]];
    out[name] = { got, ok: got.every((v, k) => Math.abs(v - want[k]) <= 40) };
  }
  return out;
}

async function run() {
  await document.fonts.ready;
  await photo();
  // WebKit leaves an image out of the first drawing of a page (SnapDOM's Safari warm-up exists for it): one capture
  // first, thrown away, so both pictures measured here have the photo. jpegxl 8.5.0 encodes on the CPU here.
  const options = { plugins: [jxl()], ...extra };
  await (await snapdom(document.getElementById('target'), options)).toCanvas();
  const result = await snapdom(document.getElementById('target'), options);
  const drawn = pixels(await result.toCanvas());
  const blob = await result.toBlob({ format: 'jxl' });
  const file = pixels(await decode(blob, { format: 'uint8', colorSpace: 'srgb' }));
  const sx = drawn.width / W, sy = drawn.height / H;
  const dpr = devicePixelRatio, wantW = askW && Math.round(askW * dpr), wantH = askH && Math.round(askH * dpr);
  const card = region('card', sx, sy), under = { x0: card.x0, x1: card.x1, y0: card.y1, y1: card.y1 + Math.round(10 * sy) };
  return {
    userAgent: navigator.userAgent, devicePixelRatio: dpr, arm, case: kind, pluginSaysSafari: await answer(),
    want: askW ? [wantW, wantH] : null, canvas: [drawn.width, drawn.height], decoded: [file.width, file.height], bytes: blob.size,
    markers: { canvas: markers(drawn, sx, sy), decoded: markers(file, sx, sy) },
    text: { heading: differ(file, drawn, region('heading', sx, sy)), paragraph: differ(file, drawn, region('words', sx, sy)), card: differ(file, drawn, region('cardWords', sx, sy)) },
    shadow: { canvas: shade(drawn, under), decoded: shade(file, under), heading: differ(file, drawn, region('heading', sx, sy, 4)) },
    photo: { ...differ(file, drawn, region('photo', sx, sy)), shade: shade(file, region('photo', sx, sy)), canvasShade: shade(drawn, region('photo', sx, sy)) },
    pictures: { canvas: drawn.canvas.toDataURL('image/png'), decoded: file.canvas.toDataURL('image/png') },
  };
}

// One pixel read three ways: a plain new canvas, SnapDOM's canvas as it comes, and a copy made to be read.
async function probe() {
  const read = canvas => { try { canvas.getContext('2d').getImageData(0, 0, 1, 1); return 'read'; } catch (error) { return `${error.name}: ${error.message}`; } };
  const plain = document.createElement('canvas'); plain.width = 800; plain.height = 520;
  plain.getContext('2d').fillRect(0, 0, 10, 10);
  const out = { plainCanvas: read(plain) };
  try {
    const drawn = await (await snapdom(document.getElementById('target'), { plugins: [jxl()] })).toCanvas();
    out.snapdomCanvas = `${drawn.width}x${drawn.height} ${read(drawn)}`;
    out.readableCopy = pixels(drawn).data.length ? 'read' : 'empty';
  } catch (error) { out.snapdom = `${error.name}: ${error.message}`; }
  return out;
}

run().then(value => { window.result = value; }, async error => {
  const found = await probe().catch(e => ({ probe: String(e) }));
  window.result = { error: `${error?.name}: ${error?.message}${error?.cause ? ` (cause ${error.cause.name}: ${error.cause.message})` : ''} | probe ${JSON.stringify(found)} | ${error?.stack ?? ''}` };
});
