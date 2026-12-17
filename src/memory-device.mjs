import {LIMITS} from './limits.mjs';
import {fault} from './fault.mjs';
export const WHOLE = 40000000;
export const BAND_PIXELS = 4194304;
export const COMPACT_WHOLE = 16777216;
export const largePhoto = (width, height) => Math.min(width, height) >= 2048 &&
  width * height > BAND_PIXELS && width * height <= WHOLE;
export const BANDED_LIMITS = LIMITS;
export const bandRows = width => Math.max(64, Math.floor(BAND_PIXELS / width / 64) * 64);

export const WHOLE_BYTES = 106;
export const RETAIN_CEILING = 1.75 * 2 ** 30;
export const wholeBudget = (...args) => Math.min(RETAIN_CEILING, hostBudget(...args));
function hostBudget({deviceMemory, mobile, processMemory, unknownNode = false} = device(), unknownPixels = COMPACT_WHOLE) {
  if (processMemory > 0) return processMemory / 2;
  if (unknownNode) return 0;
  if (deviceMemory >= 16 && mobile === false) return 4 * 2 ** 30;
  return (Number.isFinite(deviceMemory) && deviceMemory > 0 ? deviceMemory <= 4 ? BAND_PIXELS : COMPACT_WHOLE : unknownPixels) * WHOLE_BYTES;
}
export const RETAINED_BYTES = 200;
export const BANDED_BYTES = 26, ONE_PLANE_BYTES = 24, BAND_CACHE_BYTES = 32;
export const retainsWhole = (pixels, bytes) => wholeBudget(undefined, 0) >= pixels * (WHOLE_BYTES + bytes);
const PREDICT_FIXED_BYTES = 119_000_000, PREDICT_PIXEL_BYTES = 12, HELPER_RESIDENT_BYTES = 44 * 1048576;
export function uploadCacheBudget(pixels, helpers = 0, deviceInfo) {
  const budget = wholeBudget(deviceInfo, 0);
  if (!(budget > 0) || !(pixels > 0)) return 0;
  return Math.max(0, budget - (PREDICT_FIXED_BYTES + pixels * PREDICT_PIXEL_BYTES + helpers * HELPER_RESIDENT_BYTES));
}
export const keepsSplitTokens = (pixels, helpers = 0, fallbackPixels = 0) => pixels <= fallbackPixels;
const positive = value => Number.isFinite(value) && value > 0 ? value : 0;
const attempt = fn => { try { return positive(fn()); } catch { return 0; } };
const nodeHost = host => typeof EdgeRuntime === 'string' ? false : (() => { try { return Boolean(host?.versions?.node); } catch { return false; } })();
function smallNodeHeap(host) {
  const heap = attempt(() => host.getBuiltinModule?.('node:v8')?.getHeapStatistics?.()?.heap_size_limit);
  if (heap > 0 && heap <= 256 * 1048576) return heap;
  if (typeof __RAPIER_JXL_SMALL_HOST__ !== 'undefined' && __RAPIER_JXL_SMALL_HOST__ === false) return 0;
  const rl = attempt(() => host.getBuiltinModule?.('node:worker_threads')?.resourceLimits?.maxOldGenerationSizeMb);
  if (rl > 0 && rl <= 256) return rl * 1048576;
  let oldMb = 0;
  try {
    const args = [...(typeof host.env?.NODE_OPTIONS === 'string' ? host.env.NODE_OPTIONS.split(/\s+/) : []), ...(host.execArgv ?? [])];
    for (let i = 0; i < args.length; i++) {
      const a = args[i];
      if (/^-(e|p|-eval|-print)$/.test(a)) i++;
      else {
        const m = /^--max[-_]old[-_]space[-_]size(?:=(\d+))?$/.exec(a);
        if (m) oldMb = +(m[1] ?? (/^\d+$/.test(args[i + 1]) ? args[++i] : 0)) || oldMb;
      }
    }
  } catch {}
  return oldMb > 0 && oldMb <= 256 && (!heap || heap <= (oldMb + 256) * 1048576) ? oldMb * 1048576 : 0;
}
export function nodeMemoryBudget(host = globalThis.process) {
  if (!nodeHost(host) || smallNodeHeap(host) > 0) return 0;
  const heap = attempt(() => host.getBuiltinModule?.('node:v8')?.getHeapStatistics?.()?.heap_size_limit);
  const total = attempt(() => host.getBuiltinModule?.('node:os')?.totalmem?.()), limit = attempt(() => host.constrainedMemory?.());
  const cap = heap > 0 && heap < 2 ** 30 ? (limit ? Math.min(limit, heap) : heap) : limit;
  return cap && total ? Math.min(cap, total) : cap || total;
}
let small, room;
function hostLimit(realm) {
  let worker = false;
  try { worker = realm.navigator?.userAgent === 'Cloudflare-Workers'; } catch {}
  if (worker) return -1;
  const host = realm.process;
  return nodeHost(host) ? smallNodeHeap(host) : 0;
}
export function smallHost(realm = globalThis) {
  if (realm !== globalThis) return hostLimit(realm) !== 0;
  return small === undefined ? small = hostLimit(realm) !== 0 : small;
}
let cold = false;
export const coldRealm = () => { cold = true; };
export const warmRealm = () => !cold && !smallHost();
export const bandRetainCap = () => !((typeof __RAPIER_JXL_TEACH__ === 'undefined' || __RAPIER_JXL_TEACH__ === true) &&
  globalThis.__RAPIER_JXL_BAND_RETAIN_CAP === false);
export const smallHostCountsOn = () => !((typeof __RAPIER_JXL_TEACH__ === 'undefined' || __RAPIER_JXL_TEACH__ === true) &&
  globalThis.__RAPIER_JXL_SMALL_HOST_COUNTS === false);
export const smallHostCounts = () => smallHostCountsOn() && smallHost();
const WORKERS_PIXELS = [0, 15e6, 15e6, 15e6, 7967232, 245760, 245760, 121856, 61440, 0, 0];
const NODE_PIXELS = [0, 15e6, 15e6, 15e6, 15e6, 15e6, 15e6, 15e6, 3977344, 496128, 496128];
const MEASURED_HEAP = 128 * 1048576;
export function smallHostRoom(realm = globalThis) {
  if (realm !== globalThis) return roomOf(realm);
  return room === undefined ? room = roomOf(realm) : room;
}
export const admitSmallHost = (typeof __RAPIER_JXL_SMALL_HOST__ !== 'undefined' && __RAPIER_JXL_SMALL_HOST__ === false) ? null : function admitSmallHost(width, height, effort, before) {
  const r = smallHostRoom();
  if (!r) return;
  before?.();
  if (!(width * height > r.pixels(effort))) return;
  const mp = n => (n / 1e6).toFixed(n < 1e6 ? 2 : 1), mib = Math.round(r.limit / 1048576);
  let lower = 0;
  for (let e = effort - 1; e >= 1 && !lower; e--) if (width * height <= r.pixels(e)) lower = e;
  const most = r.pixels(effort);
  const instead = [lower && `effort ${lower}`, most > 0 && `a picture of at most ${mp(most)} MP at effort ${effort}`].filter(Boolean);
  throw fault('JXL_MEMORY', `effort ${effort}: a ${mp(width * height)} MP picture needs more memory than this host's ${mib} MiB` +
    (instead.length ? `. Try ${instead.join(', or ')}.` : `. Use a picture of at most ${mp(r.pixels(1))} MP.`));
};
function roomOf(realm) {
  const limit = hostLimit(realm);
  if (!limit) return null;
  if (limit < 0) return {limit: MEASURED_HEAP, pixels: effort => WORKERS_PIXELS[effort] ?? 0};
  const scale = Math.min(1, limit / MEASURED_HEAP);
  return {limit, pixels: effort => Math.floor((NODE_PIXELS[effort] ?? 0) * scale)};
}
function device() {
  let nav;
  try { nav = globalThis.navigator; } catch {}
  if (Number.isFinite(nav?.deviceMemory)) return {deviceMemory: nav.deviceMemory, mobile: nav.userAgentData?.mobile};
  const host = globalThis.process;
  return nodeHost(host) ? {processMemory: nodeMemoryBudget(host), unknownNode: true} : {};
}
