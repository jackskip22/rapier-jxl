// SPDX-License-Identifier: MIT
import {object, check, fail, pixelLimit, PIXELS, snapshotOptions, admitSignal, abortable} from './primitives.mjs';

export function simpleRuntime(module, name) {
  const checkOp = op => { if (!Object.hasOwn(module, op) || typeof module[op] !== 'function') throw fail('JXL_OPTIONS', `unknown operation: ${op}`); };
  return Object.freeze({
    module: name,
    async run(operation, input, options = {}, hooks = {}) {
      object(options); check(hooks.signal);
      checkOp(operation);
      const maxPixels = Math.min(options.maxPixels === undefined ? Infinity : pixelLimit(options.maxPixels), hooks.maxPixels ?? PIXELS);
      const call = {...options, maxPixels, signal: hooks.signal, onProgress: hooks.onProgress, ...(hooks.onFrame && {onFrame: hooks.onFrame})};
      return await module[operation](input, call);
    },
    async prepare(operation) {
      checkOp(operation);
      const takes = module.prepare?.operations;
      return module.prepare?.(takes ? (takes.includes(operation) ? operation : takes[0]) : undefined);
    },
    async release() {},
  });
}

const QUEUED = /* @__PURE__ */ new Set(['workerFactory', 'workerStartupTimeout', 'maxPendingBytes', 'maxPendingJobs']);
const queued = (key, value) => {
  if (key === 'workerFactory' ? typeof value !== 'function' : !(Number.isSafeInteger(value) && value > 0 && (key !== 'workerStartupTimeout' || value <= 2147483647)))
    throw fail('JXL_OPTIONS', `Invalid ${key}; ${key === 'workerFactory' ? 'pass a function' : 'use a positive whole number'}.`);
};

export function inPlaceSimple(name, raw, {helpers: parseHelpers, runtime: ownRuntime, prepareOp = 'decode'} = {}) {
  const helps = typeof parseHelpers === 'function' && !(typeof __RAPIER_JXL_JPEG__ !== 'undefined' && __RAPIER_JXL_JPEG__ === true);
  const keys = helps ? ['maxPixels', 'helpers'] : ['maxPixels'];
  let settings = null, reservation, owner = {}, running = 0, runtime = null, closing = null, retirement = null, maxJobs = Infinity, pending = 0;
  const ready = helps ? signal => retirement && abortable(retirement.promise, signal) : undefined;
  const live = () => runtime ??= helps && ownRuntime ? ownRuntime(ready) : simpleRuntime(raw, name);
  const retire = () => {
    if (!helps || retirement) return;
    let settle;
    const held = retirement = {promise: new Promise(resolve => { settle = resolve; })};
    held.promise.then(() => { if (retirement === held) retirement = null; }, () => {});
    settle(Promise.resolve().then(() => runtime.release(owner, false)));
  };
  const shut = () => fail('JXL_CLOSED', 'closing');
  const configure = given => {
    const config = snapshotOptions(given, 'options');
    for (const key of Object.keys(config)) {
      if (QUEUED.has(key)) { if (config[key] !== undefined) queued(key, config[key]); continue; }
      if (!keys.includes(key)) throw fail('JXL_OPTIONS', `unknown option: ${key} (allowed: ${keys.join(', ')})`);
    }
    if (closing) throw fail('JXL_OPTIONS', 'closing: wait for close()');
    if (running || pending) throw fail('JXL_OPTIONS', 'configure: call active');
    const jobs = config.maxPendingJobs ?? Infinity;
    for (const key of QUEUED) delete config[key];
    pixelLimit(config.maxPixels);
    const nextHelpers = helps && config.helpers !== undefined ? parseHelpers(config.helpers) : undefined;
    const changed = helps && reservation && (nextHelpers?.count !== reservation.count || nextHelpers?.memoryBytes !== reservation.memoryBytes);
    settings = Object.keys(config).length ? config : null;
    reservation = nextHelpers;
    maxJobs = jobs;
    if (helps && runtime && changed) retire();
  };
  const close = () => {
    if (closing) return closing;
    if (!helps) return closing = Promise.resolve().finally(() => { closing = null; });
    const ending = owner, held = retirement;
    owner = {};
    return closing = (async () => {
      const results = await Promise.allSettled([held?.promise, runtime && runtime.release(ending, true)]);
      const failed = results.find(r => r.status === 'rejected');
      if (failed) throw failed.reason;
      if (retirement === held) retirement = null;
    })().finally(() => { closing = null; });
  };
  const wrap = op => {
    const fn = raw[op];
    const run = function (input, options) {
      const configured = !!settings, config = settings ?? {}, helpers = reservation, heldOwner = owner;
      const ending = helps ? retirement?.promise : undefined;
      running++;
      return (async () => {
        try {
          options = snapshotOptions(options, 'Options', ['signal', 'onProgress', 'onEncoded', 'onFrame']);
          admitSignal(options.signal); check(options.signal);
          if (!configured) {
            const res = await fn.call(this, input, options);
            if (ending) await abortable(ending, options.signal);
            check(options.signal);
            return res;
          }
          const hooks = {signal: options.signal, onProgress: options.onProgress, onEncoded: options.onEncoded,
            maxPixels: config.maxPixels, helpers, owner: heldOwner, owned: false};
          const result = await (op !== 'prepare' ? live().run(op, input, options, hooks)
            : helps && helpers ? live().prepare(input ?? prepareOp, {owner: heldOwner, helpers}) : fn.call(this, input));
          if (ending) await abortable(ending, options.signal);
          check(options.signal);
          return result;
        } finally { running--; }
      })();
    };
    const call = function (input, options) {
      if (closing) return Promise.reject(shut());
      const useRun = !!(settings || (helps && retirement));
      if (maxJobs !== Infinity) {
        if (pending >= maxJobs) return Promise.reject(fail('JXL_MEMORY', 'Calls at maxPendingJobs; wait or raise it.'));
        pending++;
        let result;
        try { result = useRun ? run.apply(this, arguments) : fn.apply(this, arguments); }
        catch (reason) { pending--; throw reason; }
        return Promise.resolve(result).finally(() => { pending--; });
      }
      if (!useRun) return fn.apply(this, arguments);
      return run.apply(this, arguments);
    };
    return Object.defineProperties(call, Object.getOwnPropertyDescriptors(fn));
  };
  return {configure, close, wrap};
}
