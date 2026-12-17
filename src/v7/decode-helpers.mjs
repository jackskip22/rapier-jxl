// SPDX-License-Identifier: MIT
import {DECODE_BANDS, decodeBandSlice} from '../decode-parallel.mjs';
import {seedModules, suppliedWasm} from '../wasm-modules.mjs';
import {WORKER_PROTOCOL} from './protocol.mjs';
import {startWorker} from './worker-start.mjs';
import {failure} from './worker-runtime.mjs';

const IDLE = 60000;
const HELPER_BYTES = 32 << 20;
const nodeThreads = () => { try { return globalThis.process?.getBuiltinModule?.('node:worker_threads'); } catch { return undefined; } };
const nodeOs = () => { try { return globalThis.process?.getBuiltinModule?.('node:os'); } catch { return undefined; } };

export const settledAll = promises => Promise.allSettled(promises).then(results => {
  const failed = results.find(result => result.status === 'rejected');
  if (failed) throw failed.reason;
});

function startHost(file) {
  const threads = file.url && file.role && (typeof Worker !== 'function' || typeof document === 'undefined' && typeof WorkerGlobalScope === 'undefined') ? nodeThreads() : undefined;
  if (threads?.Worker) {
    const flags = Array.isArray(globalThis.process?.execArgv) ? globalThis.process.execArgv : [];
    let execArgv;
    if (flags.some(flag => flag.startsWith('--input-type'))) {
      execArgv = [];
      for (let i = 0; i < flags.length; i++) {
        const f = flags[i];
        if (f === '-e' || f === '--eval' || f === '-p' || f === '--print') { i++; continue; }
        if (f.startsWith('--input-type') || f.startsWith('--eval=') || f.startsWith('--print=') || f.startsWith('--max-old-space-size')) continue;
        execArgv.push(f);
      }
    }
    const worker = new threads.Worker(file.url(), {execArgv, workerData: file.role});
    return {post: (message, transfer) => worker.postMessage(message, transfer), end: () => worker.terminate(),
      hold: on => on ? worker.ref?.() : worker.unref?.(),
      listen: (receive, fail) => { worker.on('message', receive); worker.on('error', fail); worker.on('exit', fail); }};
  }
  if (typeof Worker === 'function') {
    const worker = startWorker(file);
    return {post: (message, transfer) => worker.postMessage(message, transfer), end: () => worker.terminate(), hold() {},
      listen: (receive, fail) => { worker.onmessage = event => receive(event.data); worker.onerror = event => { event?.preventDefault?.(); fail(); }; }};
  }
  return null;
}

export function activeHelperBudget({count = 0, memoryBytes = Infinity} = {}) {
  const byMem = Math.max(0, Math.min(count, Math.floor(memoryBytes / HELPER_BYTES)));
  if (byMem <= 1) return byMem;
  const cores = globalThis.navigator?.hardwareConcurrency || nodeOs()?.availableParallelism?.() || 4;
  return Math.min(byMem, Math.max(1, cores - 1));
}

export function decodeBandHelpers(file) {
  const pools = new Map(), ending = new Map();
  let serial = 0;

  const poolFor = (owner, reservation) => {
    let pool = pools.get(owner);
    if (!pool) {
      pool = {members: [], size: activeHelperBudget(reservation), timer: 0, retiring: []};
      pools.set(owner, pool);
    }
    return pool;
  };

  const drop = (pool, member) => {
    if (member.dead) return;
    member.dead = true;
    const retired = (async () => {
      let timer;
      try {
        if (member.up === undefined) await Promise.race([member.announced, new Promise(done => { timer = setTimeout(done, 2000); })]);
      } finally { clearTimeout(timer); }
      return member.host.end();
    })();
    retired.then(() => { const at = pool.retiring.indexOf(retired); if (at >= 0) pool.retiring.splice(at, 1); }, () => {});
    pool.retiring.push(retired);
    const idx = pool.members.indexOf(member);
    if (idx >= 0) pool.members.splice(idx, 1);
    member.ready(false);
    const task = member.task;
    member.task = null;
    if (task) task.lost();
  };

  const end = owner => {
    const pool = pools.get(owner);
    if (!pool) return;
    pools.delete(owner); clearTimeout(pool.timer);
    for (const member of [...pool.members]) drop(pool, member);
    const all = settledAll([ending.get(owner), ...pool.retiring]);
    all.catch(() => {});
    ending.set(owner, all);
  };

  async function release(owner, final = false) {
    end(owner);
    const all = ending.get(owner);
    if (final) ending.delete(owner);
    try { await all; }
    catch (cause) { throw Object.assign(new Error('worker stop failed: close() and retry', {cause}), {code: 'JXL_WORKER'}); }
  }

  const idle = (owner, pool) => {
    if (pools.get(owner) === pool && !pool.members.some(m => m.task)) {
      pool.timer = setTimeout(() => end(owner), IDLE);
      pool.timer.unref?.();
    }
  };

  const spawn = pool => {
    let host;
    try { host = startHost(file); } catch { host = null; }
    if (!host) return null;
    const member = {host, task: null, up: undefined};
    member.started = new Promise(done => { member.ready = done; });
    member.announced = new Promise(done => { member.announce = done; });
    pool.members.push(member);
    try {
      host.listen(data => {
        if (data?.ready) {
          if (data.module === file.module && data.protocol === file.protocol) {
            try { host.post({bandsInit: true, wasmModules: file.wasm?.(false)}); return; } catch {}
          }
          host.hold(false); member.announce(); member.ready(false); drop(pool, member); return;
        }
        if (data?.configured || data?.refused) {
          host.hold(false); member.announce(); member.ready(!!data.configured);
          if (data.refused) drop(pool, member); else member.up = true;
          return;
        }
        const task = member.task;
        if (!task || data?.ticket !== task.id) return;
        member.task = null; host.hold(false);
        if (data.error) task.fail(Object.assign(new Error(data.error.message || 'decode helper failed'), {code: data.error.code || 'JXL_DECODE'}));
        else task.done(data.value);
      }, () => { member.announce(); drop(pool, member); });
    } catch { member.announce(); drop(pool, member); return null; }
    return member;
  };

  async function warm(owner, reservation) {
    const pool = poolFor(owner, reservation);
    clearTimeout(pool.timer);
    while (pool.members.length < pool.size && spawn(pool));
    try { return (await Promise.all(pool.members.map(m => m.started))).some(Boolean); }
    finally { idle(owner, pool); }
  }

  async function ensure(owner, reservation, wanted, signal) {
    const pool = poolFor(owner, reservation);
    clearTimeout(pool.timer);
    if (signal?.aborted || pool.size < 1 || wanted < 1) { idle(owner, pool); return 0; }
    const limit = Math.min(pool.size, wanted);
    while (pool.members.length < limit && spawn(pool));
    const ready = Promise.all(pool.members.slice(0, limit).map(m => m.started));
    await (signal ? new Promise(resolve => {
      const done = () => { signal.removeEventListener('abort', done); resolve(); };
      if (signal.aborted) { resolve(); return; }
      signal.addEventListener('abort', done, {once: true});
      ready.then(done, done);
    }) : ready);
    if (signal?.aborted) { idle(owner, pool); return 0; }
    return Math.min(wanted, pool.members.filter(m => m.up && !m.dead && !m.task).length);
  }

  async function runSlices(owner, reservation, buildTasks, signal) {
    const pool = poolFor(owner, reservation);
    clearTimeout(pool.timer);
    const free = pool.members.filter(m => m.up && !m.dead && !m.task);
    if (!free.length || signal?.aborted) { idle(owner, pool); return null; }
    const tasks = buildTasks(free.length);
    if (!tasks?.length) { idle(owner, pool); return null; }
    const chosen = free.slice(0, tasks.length);
    let active = chosen.length, settled = false, resolveAll, rejectAll;
    const out = new Array(chosen.length);
    const donePromise = new Promise((res, rej) => { resolveAll = res; rejectAll = rej; });
    const abort = () => {
      if (settled) return;
      settled = true;
      for (const m of chosen) if (m.task && !m.dead) { m.task = null; drop(pool, m); }
      resolveAll(null);
    };
    signal?.addEventListener('abort', abort, {once: true});
    try {
      for (let i = 0; i < chosen.length; i++) {
        const member = chosen[i], id = ++serial, [slice, transfer] = tasks[i];
        member.task = {
          id,
          done(value) { out[i] = value; if (--active === 0 && !settled) { settled = true; resolveAll(out); } },
          fail(err) { if (!settled) { settled = true; rejectAll(err); } },
          lost() { if (!settled) { settled = true; resolveAll(null); } },
        };
        member.host.hold(true);
        try { member.host.post({slice: {...slice, ticket: id}}, transfer); }
        catch { drop(pool, member); }
      }
      return await donePromise;
    } finally {
      signal?.removeEventListener?.('abort', abort);
      for (const m of chosen) if (m.task && !m.dead) { m.task = null; drop(pool, m); }
      idle(owner, pool);
    }
  }

  return {warm, ensure, runSlices, release};
}

export function withDecodeBands(runtime, file, ready) {
  const pool = decodeBandHelpers({...file, module: 'rapier-jxl/decode', protocol: WORKER_PROTOCOL, wasm: suppliedWasm});
  const closed = new WeakSet();
  return Object.freeze({...runtime,
    run(operation, input, options, hooks = {}) {
      const budget = operation === 'decode' && hooks.helpers?.count && !hooks.lane ? activeHelperBudget(hooks.helpers) : 0;
      if (!budget) return runtime.run(operation, input, options, hooks);
      const owner = hooks.owner ?? hooks.helpers;
      const helper = {
        max: budget,
        async execute(wanted, buildTasks, signal) {
          if (closed.has(owner) || signal?.aborted) return null;
          const waiting = ready?.(signal);
          if (waiting) await waiting;
          if (closed.has(owner) || signal?.aborted) return null;
          const live = await pool.ensure(owner, hooks.helpers, wanted, signal);
          if (live < 1 || closed.has(owner) || signal?.aborted) return null;
          return pool.runSlices(owner, hooks.helpers, count => buildTasks(Math.min(live, count)), signal);
        },
      };
      return runtime.run(operation, input, {...options, [DECODE_BANDS]: helper}, hooks);
    },
    async prepare(operation, settings = {}) {
      const prepared = await runtime.prepare(operation, settings);
      const waiting = ready?.();
      if (waiting) await waiting;
      if (settings.owner && settings.helpers?.count && !closed.has(settings.owner)) await pool.warm(settings.owner, settings.helpers);
      return prepared;
    },
    async release(owner, final) {
      if (final) closed.add(owner);
      await settledAll([pool.release(owner, final), runtime.release(owner, final)]);
    },
  });
}

export function serveDecodeHelper(compileKernels) {
  const port = (() => { try { return nodeThreads()?.parentPort; } catch { return undefined; } })() ?? globalThis;
  const post = (message, transfer = []) => port.postMessage(message, transfer);
  let ready = null;
  const serve = data => {
    if (data?.bandsInit) {
      ready = (async () => {
        if (data.wasmModules) seedModules(data.wasmModules);
        if (!await compileKernels()) throw new Error('The decode kernels did not compile in this helper.');
      })();
      ready.then(() => post({configured: true}), () => post({refused: true}));
      return;
    }
    const job = data?.slice;
    if (!job || !ready) return;
    ready.then(() => {
      try {
        const {value, transfer} = decodeBandSlice(job);
        post({ticket: job.ticket, value}, transfer);
      } catch (error) {
        post({ticket: job.ticket, error: failure(error)});
      }
    }, () => {});
  };
  if (port.on) port.on('message', serve); else port.onmessage = event => serve(event.data);
  post({ready: true, module: 'rapier-jxl/decode', protocol: WORKER_PROTOCOL});
}
