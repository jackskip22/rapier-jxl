#!/usr/bin/env node
// SPDX-License-Identifier: MIT
import {spawn} from 'node:child_process';
import {mkdtemp, mkdir, readdir, rm, stat} from 'node:fs/promises';
import {availableParallelism, cpus, tmpdir} from 'node:os';
import {basename, dirname, extname, join, relative, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const IMAGE_EXTENSIONS = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp', '.avif', '.hdr', '.exr']);
const HERE = dirname(fileURLToPath(import.meta.url));

const USAGE = `Usage: node server-exact.mjs <folder> [options]

Run a folder of images through rapier-jxl (--effort 10 --exact --verify) and libjxl (cjxl -d 0 -e 11).
Prints bytes and time per file and in total.

Options:
  -j, --jobs <count>       Worker / CPU count for both encoders (default: all cores)
      --cjxl <path>        Path to libjxl cjxl binary (default: JXL_CJXL, ./libjxl-0.13.0/tools/cjxl, or cjxl)
      --cli <path>         Path to rapier-jxl cli.mjs (default: ../dist/cli.mjs or ../cli.mjs)
      --cjxl-effort <1-11> Effort passed to cjxl -d 0 (default: 11, uses --allow_expert_options at 11)
      --jpeg-pixels        Decode JPEG inputs to pixels in both encoders (--jpeg-pixels and --lossless_jpeg=0)
      --timeout-ms <ms>    Optional per-file timeout in milliseconds for cjxl (default: 0, no limit)
      --json               Emit JSON lines (one per file, then type: "totals")
  -h, --help               Show this help
`;

function parseArgs(argv) {
  const opts = {
    folder: null,
    jobs: Math.max(1, availableParallelism?.() || cpus().length || 1),
    cjxl: process.env.JXL_CJXL || null,
    cli: process.env.JXL_CLI || null,
    cjxlEffort: 11,
    jpegPixels: false,
    timeoutMs: 0,
    json: false,
    help: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = String(argv[i]);
    const eq = arg.indexOf('=');
    const flag = eq >= 0 ? arg.slice(0, eq) : arg;
    const inline = eq >= 0 ? arg.slice(eq + 1) : undefined;
    const take = () => {
      if (inline !== undefined) return inline;
      if (i + 1 >= argv.length) throw new Error(`Missing value for ${flag}`);
      return String(argv[++i]);
    };
    if (flag === '-h' || flag === '--help') opts.help = true;
    else if (flag === '--json') opts.json = true;
    else if (flag === '--jpeg-pixels') opts.jpegPixels = true;
    else if (flag === '-j' || flag === '--jobs') {
      const n = Number(take());
      if (!Number.isInteger(n) || n < 1) throw new Error(`Invalid --jobs: ${n}`);
      opts.jobs = n;
    } else if (flag === '--cjxl') opts.cjxl = take();
    else if (flag === '--cli') opts.cli = take();
    else if (flag === '--cjxl-effort') {
      const n = Number(take());
      if (!Number.isInteger(n) || n < 1 || n > 11) throw new Error(`Invalid --cjxl-effort: ${n}`);
      opts.cjxlEffort = n;
    } else if (flag === '--timeout-ms') {
      const n = Number(take());
      if (!Number.isFinite(n) || n < 0) throw new Error(`Invalid --timeout-ms: ${n}`);
      opts.timeoutMs = Math.round(n);
    } else if (flag.startsWith('-')) throw new Error(`Unknown option: ${flag}`);
    else if (opts.folder === null) opts.folder = arg;
    else throw new Error(`Unexpected argument: ${arg}`);
  }
  return opts;
}

async function fileExists(p) {
  try { return (await stat(p)).isFile(); } catch { return false; }
}

async function resolveCliPath(explicit) {
  if (explicit) return resolve(explicit);
  for (const candidate of [join(HERE, '../dist/cli.mjs'), join(HERE, '../cli.mjs')]) {
    if (await fileExists(candidate)) return candidate;
  }
  throw new Error('Could not locate cli.mjs. Pass --cli <path>.');
}

async function resolveCjxlPath(explicit) {
  if (explicit) return resolve(explicit);
  const local = resolve('libjxl-0.13.0/tools/cjxl');
  if (await fileExists(local)) return local;
  return 'cjxl';
}

async function collectImages(rootDir, currentDir = rootDir, out = []) {
  const entries = (await readdir(currentDir, {withFileTypes: true})).sort((a, b) => a.name.localeCompare(b.name));
  for (const entry of entries) {
    if (entry.name.startsWith('.')) continue;
    const full = join(currentDir, entry.name);
    const isFile = entry.isSymbolicLink() ? (await stat(full).catch(() => null))?.isFile() : entry.isFile();
    if (entry.isDirectory()) await collectImages(rootDir, full, out);
    else if (isFile && IMAGE_EXTENSIONS.has(extname(entry.name).toLowerCase())) {
      const info = await stat(full);
      out.push({inputPath: full, relPath: relative(rootDir, full), inputBytes: info.size});
    }
  }
  return out;
}

function spawnCommand(cmd, args, {timeoutMs = 0} = {}) {
  return new Promise((resolveRun, rejectRun) => {
    const started = performance.now();
    const child = spawn(cmd, args, {stdio: ['ignore', 'pipe', 'pipe']});
    const stdoutChunks = [], stderrChunks = [];
    let timedOut = false, timer = null;
    if (timeoutMs > 0) {
      timer = setTimeout(() => {
        timedOut = true;
        child.kill('SIGKILL');
      }, timeoutMs);
    }
    child.stdout.on('data', chunk => stdoutChunks.push(chunk));
    child.stderr.on('data', chunk => stderrChunks.push(chunk));
    child.on('error', err => {
      if (timer) clearTimeout(timer);
      rejectRun(err);
    });
    child.on('close', (code, signal) => {
      if (timer) clearTimeout(timer);
      resolveRun({
        code: code ?? -1,
        signal,
        timedOut,
        ms: Math.round(performance.now() - started),
        stdout: Buffer.concat(stdoutChunks).toString('utf8'),
        stderr: Buffer.concat(stderrChunks).toString('utf8'),
      });
    });
  });
}

function formatBytes(n) {
  if (n == null) return '-';
  return n.toLocaleString('en-US') + ' B';
}

function formatSeconds(ms) {
  if (ms == null) return '-';
  return (ms / 1000).toFixed(2) + ' s';
}

function formatPct(rapierBytes, cjxlBytes) {
  if (!(rapierBytes > 0) || !(cjxlBytes > 0)) return '-';
  const pct = ((rapierBytes - cjxlBytes) / cjxlBytes) * 100;
  return `${pct >= 0 ? '+' : ''}${pct.toFixed(2)}%`;
}

function formatSpeedup(rapierMs, cjxlMs) {
  if (!(rapierMs > 0) || !(cjxlMs > 0)) return '-';
  return `${(cjxlMs / rapierMs).toFixed(2)}x`;
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    process.stdout.write(USAGE);
    return 0;
  }
  if (!opts.folder) {
    process.stderr.write(USAGE);
    return 1;
  }
  const folder = resolve(opts.folder);
  const folderInfo = await stat(folder).catch(() => null);
  if (!folderInfo?.isDirectory()) throw new Error(`Not a folder: ${opts.folder}`);

  const images = await collectImages(folder);
  if (!images.length) throw new Error(`No supported images in ${opts.folder}`);

  const cliPath = await resolveCliPath(opts.cli);
  const cjxlPath = await resolveCjxlPath(opts.cjxl);
  const scratch = await mkdtemp(join(tmpdir(), 'rapier-jxl-server-bench-'));
  const rapierOut = join(scratch, 'rapier');
  const cjxlOut = join(scratch, 'cjxl');

  try {
    await mkdir(rapierOut, {recursive: true});
    await mkdir(cjxlOut, {recursive: true});

    const rapierArgs = [
      cliPath, folder, '--out', rapierOut,
      '--effort', '10', '--exact', '--jobs', String(opts.jobs), '--verify', '--json',
      ...(opts.jpegPixels ? ['--jpeg-pixels'] : []),
    ];
    const rapierRun = await spawnCommand(process.execPath, rapierArgs);
    if (rapierRun.code !== 0) {
      throw new Error(`rapier-jxl exited with ${rapierRun.code}: ${rapierRun.stderr || rapierRun.stdout}`);
    }
    const rapierLines = rapierRun.stdout.trim().split('\n').filter(Boolean).map(line => JSON.parse(line));
    const rapierSummary = rapierLines.find(row => row.type === 'summary');
    const rapierByRel = new Map();
    for (const row of rapierLines) {
      if (row.type !== 'file') continue;
      const absIn = resolve(row.input);
      const rel = relative(folder, absIn);
      rapierByRel.set(rel, row);
    }

    const orderedCjxl = [...images].sort((a, b) => (opts.jobs > 1 ? b.inputBytes - a.inputBytes : 0) || a.relPath.localeCompare(b.relPath));
    const cjxlWorkers = Math.min(orderedCjxl.length, opts.jobs);
    const extraThreads = Math.floor(opts.jobs / cjxlWorkers);
    const threadsPerCjxl = extraThreads <= 1 ? 0 : extraThreads;
    const cjxlByRel = new Map();
    let nextIdx = 0;
    const cjxlWallStart = performance.now();
    await Promise.all(Array.from({length: cjxlWorkers}, async () => {
      while (nextIdx < orderedCjxl.length) {
        const item = orderedCjxl[nextIdx++];
        const outPath = join(cjxlOut, item.relPath + '.jxl');
        await mkdir(dirname(outPath), {recursive: true});
        const isJpeg = /\.jpe?g$/i.test(item.relPath);
        const args = [
          item.inputPath, outPath,
          ...(opts.cjxlEffort === 11 ? ['--allow_expert_options'] : []),
          '-d', '0', '-e', String(opts.cjxlEffort),
          `--num_threads=${threadsPerCjxl}`,
          ...(isJpeg ? [`--lossless_jpeg=${opts.jpegPixels ? 0 : 1}`] : []),
          '--quiet',
        ];
        const res = await spawnCommand(cjxlPath, args, {timeoutMs: opts.timeoutMs});
        if (res.timedOut) {
          cjxlByRel.set(item.relPath, {bytes: null, ms: res.ms, timedOut: true});
          continue;
        }
        if (res.code !== 0) {
          throw new Error(`cjxl failed on ${item.relPath} (exit ${res.code}): ${res.stderr.trim()}`);
        }
        const outStat = await stat(outPath);
        cjxlByRel.set(item.relPath, {bytes: outStat.size, ms: res.ms, timedOut: false});
      }
    }));
    const cjxlWallMs = Math.round(performance.now() - cjxlWallStart);

    const rows = [];
    let totalIn = 0, totalRapierBytes = 0, totalRapierTaskMs = 0;
    let pairedCount = 0, pairedIn = 0, pairedRapierBytes = 0, pairedCjxlBytes = 0, totalCjxlTaskMs = 0, timedOutCount = 0;

    for (const item of images) {
      const r = rapierByRel.get(item.relPath);
      const c = cjxlByRel.get(item.relPath);
      if (!r || r.error) throw new Error(`Missing rapier-jxl output for ${item.relPath}`);
      totalIn += item.inputBytes;
      totalRapierBytes += r.outputBytes;
      totalRapierTaskMs += r.ms;
      if (c && !c.timedOut && c.bytes != null) {
        pairedCount++;
        pairedIn += item.inputBytes;
        pairedRapierBytes += r.outputBytes;
        pairedCjxlBytes += c.bytes;
        totalCjxlTaskMs += c.ms;
      } else if (c?.timedOut) {
        timedOutCount++;
      }
      const row = {
        type: 'file',
        file: item.relPath,
        inputBytes: item.inputBytes,
        rapier: {bytes: r.outputBytes, ms: r.ms, verified: Boolean(r.verification?.verified)},
        cjxl: c?.timedOut
          ? {bytes: null, ms: c.ms, effort: opts.cjxlEffort, timedOut: true}
          : {bytes: c.bytes, ms: c.ms, effort: opts.cjxlEffort},
        deltaBytes: c?.bytes != null ? r.outputBytes - c.bytes : null,
        deltaPct: c?.bytes != null ? +(((r.outputBytes - c.bytes) / c.bytes) * 100).toFixed(3) : null,
        taskSpeedup: c?.bytes != null && r.ms > 0 ? +(c.ms / r.ms).toFixed(2) : null,
      };
      rows.push(row);
      if (opts.json) process.stdout.write(JSON.stringify(row) + '\n');
    }

    const rapierWallMs = rapierSummary?.ms ?? rapierRun.ms;
    const totals = {
      type: 'totals',
      folder: basename(folder) || folder,
      jobs: opts.jobs,
      files: images.length,
      pairedFiles: pairedCount,
      timedOutFiles: timedOutCount,
      inputBytes: totalIn,
      rapier: {
        bytes: totalRapierBytes,
        wallMs: rapierWallMs,
        taskMsSum: totalRapierTaskMs,
      },
      cjxl: {
        effort: opts.cjxlEffort,
        bytes: timedOutCount === 0 ? pairedCjxlBytes : null,
        pairedBytes: pairedCjxlBytes,
        wallMs: cjxlWallMs,
        taskMsSum: totalCjxlTaskMs,
      },
      deltaBytes: pairedCount > 0 ? pairedRapierBytes - pairedCjxlBytes : null,
      deltaPct: pairedCount > 0 && pairedCjxlBytes > 0
        ? +(((pairedRapierBytes - pairedCjxlBytes) / pairedCjxlBytes) * 100).toFixed(3) : null,
      wallSpeedup: timedOutCount === 0 && rapierWallMs > 0 ? +(cjxlWallMs / rapierWallMs).toFixed(2) : null,
    };

    if (opts.json) {
      process.stdout.write(JSON.stringify(totals) + '\n');
    } else {
      const header = [
        'File'.padEnd(28),
        'Input'.padStart(13),
        'rapier e10'.padStart(13),
        'rapier time'.padStart(12),
        `cjxl -e ${opts.cjxlEffort}`.padStart(13),
        'cjxl time'.padStart(12),
        'Size vs cjxl'.padStart(13),
        'Speedup'.padStart(9),
      ].join('  ');
      process.stdout.write(header + '\n');
      for (const row of rows) {
        const line = [
          row.file.slice(0, 28).padEnd(28),
          formatBytes(row.inputBytes).padStart(13),
          formatBytes(row.rapier.bytes).padStart(13),
          formatSeconds(row.rapier.ms).padStart(12),
          (row.cjxl.timedOut ? 'TIMEOUT' : formatBytes(row.cjxl.bytes)).padStart(13),
          formatSeconds(row.cjxl.ms).padStart(12),
          formatPct(row.rapier.bytes, row.cjxl.bytes).padStart(13),
          (row.cjxl.timedOut ? '-' : formatSpeedup(row.rapier.ms, row.cjxl.ms)).padStart(9),
        ].join('  ');
        process.stdout.write(line + '\n');
      }
      const totalLine = [
        `TOTAL (${images.length} files, jobs=${opts.jobs})`.slice(0, 28).padEnd(28),
        formatBytes(totalIn).padStart(13),
        formatBytes(totalRapierBytes).padStart(13),
        formatSeconds(rapierWallMs).padStart(12),
        (timedOutCount ? `${pairedCount}/${images.length} done` : formatBytes(pairedCjxlBytes)).padStart(13),
        formatSeconds(cjxlWallMs).padStart(12),
        (timedOutCount ? formatPct(pairedRapierBytes, pairedCjxlBytes) : formatPct(totalRapierBytes, pairedCjxlBytes)).padStart(13),
        (timedOutCount ? '-' : formatSpeedup(rapierWallMs, cjxlWallMs)).padStart(9),
      ].join('  ');
      process.stdout.write(totalLine + '\n');
    }
    return 0;
  } finally {
    await rm(scratch, {recursive: true, force: true});
  }
}

main().then(
  code => { if (code !== 0) process.exitCode = code; },
  err => {
    process.stderr.write(`server-exact: ${err?.message || err}\n`);
    process.exitCode = 1;
  },
);
