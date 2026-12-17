#!/usr/bin/env node
// SPDX-License-Identifier: MIT
import {execFileSync} from 'node:child_process';
import {existsSync} from 'node:fs';
import {mkdtempSync, readFileSync, rmSync, statSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {basename, join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const cliFile = process.env.JXL_CLI ? resolve(process.env.JXL_CLI) : fileURLToPath(new URL('../cli.mjs', import.meta.url));
const toolsDir = process.env.LIBJXL_TOOLS ? resolve(process.env.LIBJXL_TOOLS) : null;
const cjxl = process.env.CJXL || (toolsDir ? join(toolsDir, 'cjxl') : 'cjxl');
const djxl = process.env.DJXL || (toolsDir ? join(toolsDir, 'djxl') : 'djxl');
const s2Bin = process.env.SSIMULACRA2 || (toolsDir ? join(toolsDir, 'ssimulacra2') : 'ssimulacra2');
const baBin = process.env.BUTTERAUGLI || (toolsDir ? join(toolsDir, 'butteraugli_main') : 'butteraugli_main');

function parseArgs(argv) {
  const photos = [];
  let mode = 'exact', qualities = [90, 92, 95, 98], jobs = 2, maxEffort = 10, cjxlEffort = 11;
  let alsoEffort = 0;
  let distances = [0.1, 0.15, 0.2, 0.28, 0.4, 0.55, 0.75, 1.0, 1.3, 1.7, 2.2, 3.0];
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--mode') mode = argv[++i];
    else if (a === '--qualities') qualities = argv[++i].split(',').map(Number);
    else if (a === '--jobs') jobs = Number(argv[++i]);
    else if (a === '--max-cjxl-effort') maxEffort = Number(argv[++i]);
    else if (a === '--cjxl-effort') cjxlEffort = Number(argv[++i]);
    else if (a === '--also-cjxl-effort') alsoEffort = Number(argv[++i]);
    else if (a === '--distances') distances = argv[++i].split(',').map(Number);
    else photos.push(resolve(a));
  }
  return {photos, mode, qualities, jobs, maxEffort, cjxlEffort, distances, alsoEffort};
}

const meterFile = [fileURLToPath(new URL('./cvvdp-still.mjs', import.meta.url)),
  fileURLToPath(new URL('../../../../tools/cvvdp-still.mjs', import.meta.url))].find(existsSync);

function cpuSeconds(command, args) {
  const out = execFileSync('bash', ['-c', '"$@" >/dev/null 2>&1 || exit 97; times', '_', command, ...args], {encoding: 'utf8'});
  const [user, system] = out.trim().split('\n').pop().trim().split(/\s+/).map(t => {
    const m = /^(\d+)m([\d.]+)s$/.exec(t);
    return Number(m[1]) * 60 + Number(m[2]);
  });
  return user + system;
}

function lookTwo(origPng, jxlPath, dir) {
  const decPng = join(dir, 'decoded.png');
  execFileSync(djxl, ['--bits_per_sample=8', jxlPath, decPng], {stdio: 'ignore'});
  const ssimulacra2 = Number(execFileSync(s2Bin, [origPng, decPng], {encoding: 'utf8'}).trim().split(/\s+/).pop());
  const colorVideoVdp = Number(execFileSync(process.execPath, [meterFile, origPng, decPng, '-d', 'standard_4k', '--digits', '6'],
    {encoding: 'utf8'}).trim());
  return {ssimulacra2, colorVideoVdp};
}

function matchLadder(ladder, metric, target) {
  const points = [...ladder].sort((a, b) => a.bytes - b.bytes);
  if (points[0][metric] >= target) return null;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], b = points[i];
    if (a[metric] < target && target <= b[metric]) {
      const f = (target - a[metric]) / (b[metric] - a[metric]);
      return {bytes: Math.exp(Math.log(a.bytes) + f * Math.log(b.bytes / a.bytes)),
        seconds: Math.exp(Math.log(a.seconds) + f * Math.log(b.seconds / a.seconds)),
        below: a[metric], above: b[metric], nearRung: b[metric] - target < 0.002};
    }
  }
  return null;
}

export function runLadder(pngPath, qualities, jobs, cjxlEffort, distances, alsoEffort = 0) {
  const dir = mkdtempSync(join(tmpdir(), 'jxl10-ladder-'));
  try {
    const ladder = [], ours = [];
    const theirs = distances.map(d => ({d}));
    const order = [];
    for (let i = 0; i < Math.max(theirs.length, qualities.length); i++) {
      if (i < theirs.length) order.push(['cjxl', theirs[i].d]);
      if (i < qualities.length) order.push(['jpegxl', qualities[i]]);
    }
    for (const [encoder, setting] of order) {
      const out = join(dir, `${encoder}-${setting}.jxl`);
      if (encoder === 'cjxl') {
        const seconds = cpuSeconds(cjxl, ['--allow_expert_options', `--num_threads=${jobs}`, pngPath, out, '-d', String(setting),
          '-e', String(cjxlEffort)]);
        const reading = {distance: setting, bytes: statSync(out).size, seconds, ...lookTwo(pngPath, out, dir)};
        if (alsoEffort) {
          const other = join(dir, `cjxl-${setting}-e${alsoEffort}.jxl`);
          const otherSeconds = cpuSeconds(cjxl, ['--allow_expert_options', `--num_threads=${jobs}`, pngPath, other, '-d', String(setting),
            '-e', String(alsoEffort)]);
          const same = Buffer.compare(readFileSync(out), readFileSync(other)) === 0;
          reading.also = {effort: alsoEffort, bytes: statSync(other).size, seconds: otherSeconds, identical: same,
            ...(same ? {} : lookTwo(pngPath, other, dir))};
        }
        ladder.push(reading);
      } else {
        const seconds = cpuSeconds(process.execPath, ['--max-old-space-size=1024', cliFile, pngPath, '--out', out,
          '--effort', '10', '--quality', String(setting), '--jobs', String(jobs), '--json']);
        ours.push({quality: setting, bytes: statSync(out).size, seconds, ...lookTwo(pngPath, out, dir)});
      }
    }
    return ours.map(o => ({photo: basename(pngPath), quality: o.quality, jpegxl10: o, cjxlEffort,
      sameColorVideoVdp: matchLadder(ladder, 'colorVideoVdp', o.colorVideoVdp),
      sameSsimulacra2: matchLadder(ladder, 'ssimulacra2', o.ssimulacra2), ladder}));
  } finally {
    rmSync(dir, {recursive: true, force: true});
  }
}

function measureLook(origPng, jxlPath, dir) {
  const decPng = join(dir, 'decoded.png');
  execFileSync(djxl, [jxlPath, decPng], {stdio: 'ignore'});
  const s2Out = execFileSync(s2Bin, [origPng, decPng], {encoding: 'utf8'}).trim().split(/\s+/).pop();
  const baOut = execFileSync(baBin, [origPng, decPng], {encoding: 'utf8'}).trim();
  const baLines = baOut.split(/\r?\n/).map(s => s.trim()).filter(Boolean);
  const baMax = Number(baLines[0]);
  const p3Match = /3-norm:\s*([0-9.]+)/i.exec(baOut);
  return {
    ssimulacra2: Number(s2Out),
    butteraugli3Norm: p3Match ? Number(p3Match[1]) : NaN,
    butteraugliMax: baMax,
  };
}

export function runExactFrontier(pngPath, jobs, maxEffort) {
  const dir = mkdtempSync(join(tmpdir(), 'jxl10-exact-'));
  try {
    const out10 = join(dir, 'ours-e10.jxl');
    const t0 = performance.now();
    execFileSync(process.execPath, [
      '--max-old-space-size=1024', cliFile, pngPath, '--out', out10,
      '--effort', '10', '--exact', '--jobs', String(jobs), '--verify', '--json',
    ], {stdio: 'ignore'});
    const ourMs = Math.round(performance.now() - t0);
    const ourBytes = statSync(out10).size;
    const decPng = join(dir, 'ours-dec.png');
    execFileSync(djxl, [out10, decPng], {stdio: 'ignore'});
    const s2Exact = Number(execFileSync(s2Bin, [pngPath, decPng], {encoding: 'utf8'}).trim().split(/\s+/).pop());

    const cjxlFrontier = [];
    for (let e = 1; e <= maxEffort; e++) {
      const cOut = join(dir, `cjxl-e${e}.jxl`);
      const c0 = performance.now();
      execFileSync(cjxl, [pngPath, cOut, '-d', '0', '-e', String(e), `--num_threads=${jobs}`], {stdio: 'ignore'});
      const cMs = Math.round(performance.now() - c0);
      const cBytes = statSync(cOut).size;
      cjxlFrontier.push({
        effort: e,
        bytes: cBytes,
        ms: cMs,
        ourDeltaPct: Number((((ourBytes - cBytes) / cBytes) * 100).toFixed(2)),
      });
    }
    return {
      photo: basename(pngPath),
      inputBytes: statSync(pngPath).size,
      jpegxl10: {bytes: ourBytes, ms: ourMs, djxlSsimulacra2: s2Exact},
      cjxlExactFrontier: cjxlFrontier,
    };
  } finally {
    rmSync(dir, {recursive: true, force: true});
  }
}

export function runLossyFrontier(pngPath, qualities, jobs) {
  const dir = mkdtempSync(join(tmpdir(), 'jxl10-lossy-'));
  try {
    const rows = [];
    for (const q of qualities) {
      const out = join(dir, `ours-q${q}.jxl`);
      const t0 = performance.now();
      execFileSync(process.execPath, [
        '--max-old-space-size=1024', cliFile, pngPath, '--out', out,
        '--effort', '10', '--quality', String(q), '--jobs', String(jobs), '--verify', '--json',
      ], {stdio: 'ignore'});
      const ourMs = Math.round(performance.now() - t0);
      const ourBytes = statSync(out).size;
      const ourLook = measureLook(pngPath, out, dir);

      let lo = 0.05, hi = 3.0;
      for (let iter = 0; iter < 9; iter++) {
        const mid = Number(((lo + hi) / 2).toFixed(4));
        const cOut = join(dir, `probe-${iter}.jxl`);
        execFileSync(cjxl, [pngPath, cOut, '-d', String(mid), '-e', '10', `--num_threads=${jobs}`], {stdio: 'ignore'});
        const look = measureLook(pngPath, cOut, dir);
        if (look.ssimulacra2 >= ourLook.ssimulacra2 && look.butteraugli3Norm <= ourLook.butteraugli3Norm) lo = mid;
        else hi = mid;
      }
      const matchedOut = join(dir, `matched-q${q}.jxl`);
      const c0 = performance.now();
      execFileSync(cjxl, [pngPath, matchedOut, '-d', String(lo), '-e', '10', `--num_threads=${jobs}`], {stdio: 'ignore'});
      const cMs = Math.round(performance.now() - c0);
      const cBytes = statSync(matchedOut).size;
      const cLook = measureLook(pngPath, matchedOut, dir);
      rows.push({
        quality: q,
        jpegxl10: {bytes: ourBytes, ms: ourMs, ...ourLook},
        cjxlMatchedS2AndBa3: {effort: 10, distance: lo, bytes: cBytes, ms: cMs, ...cLook},
        colorVideoVdp: 'unavailable_offline',
      });
    }
    return {photo: basename(pngPath), lossy: rows};
  } finally {
    rmSync(dir, {recursive: true, force: true});
  }
}

if (import.meta.url === 'file://' + resolve(process.argv[1] || '')) {
  const {photos, mode, qualities, jobs, maxEffort, cjxlEffort, distances, alsoEffort} = parseArgs(process.argv);
  if (mode === 'ladder') {
    const rows = [];
    for (const p of photos) for (const row of runLadder(p, qualities, jobs, cjxlEffort, distances, alsoEffort)) {
      rows.push(row);
      process.stdout.write(JSON.stringify(row) + '\n');
    }
    const sum = (f) => rows.reduce((t, r) => t + f(r), 0);
    const totals = {type: 'totals', files: rows.length, cjxlEffort, jpegxlBytes: sum(r => r.jpegxl10.bytes),
      jpegxlSeconds: sum(r => r.jpegxl10.seconds)};
    for (const key of ['sameColorVideoVdp', 'sameSsimulacra2']) {
      const matched = rows.filter(r => r[key]);
      const bytes = matched.reduce((t, r) => t + r[key].bytes, 0), ourBytes = matched.reduce((t, r) => t + r.jpegxl10.bytes, 0);
      const seconds = matched.reduce((t, r) => t + r[key].seconds, 0), ourSeconds = matched.reduce((t, r) => t + r.jpegxl10.seconds, 0);
      totals[key] = {files: matched.length, cjxlBytes: Math.round(bytes), jpegxlBytes: ourBytes,
        smaller: +(1 - ourBytes / bytes).toFixed(4), timeRatio: +(ourSeconds / seconds).toFixed(2)};
    }
    const median = v => { const s = [...v].sort((a, b) => a - b); return s.length % 2 ? s[s.length >> 1] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2; };
    totals.byQuality = {};
    for (const q of qualities) for (const key of ['sameColorVideoVdp', 'sameSsimulacra2']) {
      const at = rows.filter(r => r.quality === q);
      const summary = (list) => {
        if (!list.length) return {files: 0};
        const changes = list.map(r => r.jpegxl10.bytes / r[key].bytes - 1);
        const ours = list.reduce((t, r) => t + r.jpegxl10.bytes, 0), theirs = list.reduce((t, r) => t + r[key].bytes, 0);
        return {files: list.length, smaller: +(1 - ours / theirs).toFixed(4), medianPhoto: +(-median(changes)).toFixed(4),
          worstPhoto: +(-Math.max(...changes)).toFixed(4), worst: list[changes.indexOf(Math.max(...changes))].photo,
          timeRatio: +(list.reduce((t, r) => t + r.jpegxl10.seconds, 0) / list.reduce((t, r) => t + r[key].seconds, 0)).toFixed(1)};
      };
      const matched = at.filter(r => r[key]), steady = matched.filter(r => !r[key].nearRung);
      totals.byQuality[`${q} ${key}`] = {...summary(matched), unmatched: at.length - matched.length,
        nearRung: matched.length - steady.length, withoutFlagged: summary(steady),
        jod: key === 'sameColorVideoVdp' ? at.map(r => r.jpegxl10.colorVideoVdp) : undefined};
    }
    if (alsoEffort) {
      const readings = rows.filter((r, i) => rows.findIndex(o => o.photo === r.photo) === i).flatMap(r => r.ladder);
      totals.alsoEffort = {effort: alsoEffort, settings: readings.length, identical: readings.filter(x => x.also.identical).length};
    }
    process.stdout.write(JSON.stringify(totals) + '\n');
    process.exit(0);
  }
  const out = [];
  for (const p of photos) {
    if (mode === 'exact' || mode === 'both') out.push(runExactFrontier(p, jobs, maxEffort));
    if (mode === 'lossy' || mode === 'both') out.push(runLossyFrontier(p, qualities, jobs));
  }
  process.stdout.write(JSON.stringify(out, null, 2) + '\n');
}
