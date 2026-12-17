// SPDX-License-Identifier: MIT
import {carried, journaling, journalInputScope, stage, PASSED, encodeValue, decodeValue, unread}
  from './step-journal.mjs';
import {fault} from './fault.mjs';
import {BESPOKE_DISPLAY_25, planPyramid25, unifiedMeterBands} from './unified-meter.mjs';

const FORMAT = 'rapier.unified-meter.journal', VERSION = 1;
export const BANDED_COUNTER_ORDER = /* @__PURE__ */ Object.freeze(['a', 'n', 'placed', 'smA', 'masked', 'loaded', 'scored']);
const COUNTERS = 7;
const invalid = reason => fault('JXL_INTERNAL', 'unified meter journal: ' + reason);
const integer = (n, low, high) => Number.isSafeInteger(n) && n >= low && n <= high;
const record = value => value && typeof value === 'object' && !Array.isArray(value);

function plain(value, visiting = new Set()) {
  if (value === null || typeof value === 'boolean' || typeof value === 'string') return value;
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (!value || typeof value !== 'object' || visiting.has(value) ||
      !Array.isArray(value) && ![Object.prototype, null].includes(Object.getPrototypeOf(value)))
    throw invalid('plain context required');
  visiting.add(value);
  let out;
  if (Array.isArray(value)) {
    out = Array.from(value, item => plain(item, visiting));
  } else {
    out = Object.create(null);
    for (const key of Object.keys(value).sort()) out[key] = plain(value[key], visiting);
  }
  visiting.delete(value);
  return out;
}
const keyOf = value => Array.isArray(value) ? '[' + value.map(keyOf).join(',') + ']'
  : value !== null && typeof value === 'object' ? '{' + Object.keys(value).sort()
    .map(key => JSON.stringify(key) + ':' + keyOf(value[key])).join(',') + '}'
    : typeof value === 'number' && Object.is(value, -0) ? '-0' : JSON.stringify(value);
const frozen = value => {
  if (value !== null && typeof value === 'object') { for (const item of Object.values(value)) frozen(item); Object.freeze(value); }
  return value;
};
const ownValue = value => { const {meta, bytes} = encodeValue(value); return decodeValue(meta, bytes).value; };

function contextOf(binding, given) {
  if (!binding || typeof binding.id !== 'string' || !binding.id || typeof binding.open !== 'function' ||
      typeof binding.validateSnapshot !== 'function' || typeof binding.validateResult !== 'function')
    throw invalid('explicit backend binding required');
  const {width, height, inputKey, options = {}} = given ?? {};
  if (!integer(width, 1, 0x7fffffff) || !integer(height, 1, 0x7fffffff) || typeof inputKey !== 'string' || !inputKey ||
      !record(options)) throw invalid('context');
  const effective = plain({...options,
    bandRows: options.bandRows === undefined ? 64 : options.bandRows,
    keepMasks: options.keepMasks === undefined ? false : options.keepMasks});
  if (!integer(effective.bandRows, 1, 64) || effective.keepMasks !== false)
    throw invalid('cold options require bandRows <= 64 and keepMasks false');
  const value = frozen(plain({backend: binding.id, width, height, inputKey, options: effective}));
  return {value, key: keyOf(value), width, height, options: value.options};
}

function shapesOf(shapes) {
  if (!Array.isArray(shapes) || !shapes.length || shapes.some(shape => !Array.isArray(shape) || shape.length !== 2 ||
      shape.some(n => !integer(n, 1, 0x7fffffff)))) throw invalid('backend shapes');
  return frozen(shapes.map(shape => shape.slice()));
}

function arraysOf(snapshot) {
  if (!record(snapshot) || !(snapshot.arena instanceof Uint8Array) || !(snapshot.place instanceof Int32Array) ||
      snapshot.place.length < COUNTERS || snapshot.place.length % COUNTERS !== 0)
    throw invalid('snapshot arrays');
  return snapshot;
}

function describe(stream, c) {
  if (!stream || ['push', 'finish', 'save', 'restore', 'release'].some(name => typeof stream[name] !== 'function') ||
      stream.width !== c.width || stream.height !== c.height ||
      !integer(stream.first, 0, c.height) || !integer(stream.end, stream.first, c.height) || stream.rows !== stream.first)
    throw invalid('fresh stream');
  const initial = arraysOf(stream.save()), shapes = shapesOf(stream.shapes);
  if (!integer(stream.memoryBytes, initial.arena.byteLength, Number.MAX_SAFE_INTEGER)) throw invalid('backend memory size');
  return {first: stream.first, end: stream.end, shapes, shapesKey: keyOf(shapes),
    arenaBytes: initial.arena.byteLength, counterLevels: initial.place.length / COUNTERS, initial};
}

function checkArrays(snapshot, c, d, nextGlobalRow, binding) {
  arraysOf(snapshot);
  if (snapshot.arena.byteLength !== d.arenaBytes || snapshot.place.length !== d.counterLevels * COUNTERS ||
      !integer(nextGlobalRow, d.first, d.end) ||
      nextGlobalRow !== d.end && (nextGlobalRow - d.first) % c.options.bandRows !== 0 ||
      snapshot.place[1] !== nextGlobalRow) throw invalid('snapshot position or shape');
  if (binding.validateSnapshot(snapshot, {context: c.value, first: d.first, end: d.end, nextGlobalRow,
    arenaBytes: d.arenaBytes, counterLevels: d.counterLevels, shapes: d.shapes}) !== true)
    throw invalid('backend snapshot validation');
}

function envelope(saved, c) {
  if (!record(saved) || saved.format !== FORMAT || saved.version !== VERSION || saved.context !== c.key ||
      saved.width !== c.width || saved.height !== c.height || saved.bandRows !== c.options.bandRows ||
      saved.keepMasks !== c.options.keepMasks || saved.counterOrder !== BANDED_COUNTER_ORDER.join(',') ||
      !integer(saved.first, 0, c.height) || !integer(saved.end, saved.first, c.height) ||
      !integer(saved.nextGlobalRow, saved.first, saved.end) ||
      saved.nextGlobalRow !== saved.end && (saved.nextGlobalRow - saved.first) % c.options.bandRows !== 0 ||
      !integer(saved.arenaBytes, 0, Number.MAX_SAFE_INTEGER) || !integer(saved.counterLevels, 1, 0x7fffffff))
    throw invalid('saved metadata');
  arraysOf(saved);
  if (saved.arena.byteLength !== saved.arenaBytes || saved.place.length !== saved.counterLevels * COUNTERS ||
      saved.place[1] !== saved.nextGlobalRow) throw invalid('saved array shape or input counter');
  shapesOf(saved.shapes);
  return saved;
}

function savedPlace(stream, c, d, binding) {
  const snapshot = arraysOf(stream.save()), nextGlobalRow = stream.rows;
  checkArrays(snapshot, c, d, nextGlobalRow, binding);
  return {format: FORMAT, version: VERSION, context: c.key, width: c.width, height: c.height,
    bandRows: c.options.bandRows, keepMasks: c.options.keepMasks,
    first: d.first, end: d.end, nextGlobalRow, shapes: d.shapes.map(shape => shape.slice()),
    arenaBytes: d.arenaBytes, counterLevels: d.counterLevels, counterOrder: BANDED_COUNTER_ORDER.join(','),
    arena: new Uint8Array(snapshot.arena), place: new Int32Array(snapshot.place)};
}

function restoredPlace(saved, c, d, binding) {
  envelope(saved, c);
  if (saved.first !== d.first || saved.end !== d.end || saved.arenaBytes !== d.arenaBytes ||
      saved.counterLevels !== d.counterLevels || keyOf(saved.shapes) !== d.shapesKey)
    throw invalid('saved/backend layout mismatch');
  const snapshot = {arena: new Uint8Array(saved.arena), place: new Int32Array(saved.place)};
  checkArrays(snapshot, c, d, saved.nextGlobalRow, binding);
  return snapshot;
}

function resultOf(value, c, binding) {
  if (!record(value) || value.complete !== true || value.format !== FORMAT || value.version !== VERSION ||
      value.context !== c.key || binding.validateResult(value.result, c.value) !== true)
    throw invalid('result');
  return value.result;
}

export function* bandedJournalScore(binding, context, readRows, {signal} = {}) {
  const c = contextOf(binding, context);
  if (typeof readRows !== 'function') throw invalid('row source');
  if (signal?.aborted) throw signal.reason;
  const result = yield* stage('unified-meter-read', () => streamSteps(binding, c, readRows, signal));
  if (signal?.aborted) throw signal.reason;
  return resultOf(result, c, binding);
}

function* streamSteps(binding, c, readRows, signal) {
  let stream = null, description = null, pending = null, failed = false;
  const abort = () => { if (signal?.aborted) throw signal.reason; };
  const start = () => {
    abort();
    stream = binding.open(c.width, c.height, plain(c.options));
    description = describe(stream, c);
    checkArrays(description.initial, c, description, stream.rows, binding);
    delete description.initial;
    if (pending) {
      const snapshot = restoredPlace(pending, c, description, binding);
      stream.restore(snapshot);
      if (stream.rows !== pending.nextGlobalRow) throw invalid('restored next row');
    }
  };
  const step = (persist = true) => {
    if (!stream) start();
    abort();
    if (stream.rows < description.end) {
      const y = stream.rows, n = Math.min(c.options.bandRows, description.end - y);
      const rows = readRows(y, n);
      if (!record(rows) || !Object.hasOwn(rows, 'refRows') || !Object.hasOwn(rows, 'picRows')) throw invalid('input rows');
      abort();
      stream.push(y, n, rows.refRows, rows.picRows);
      if (stream.rows !== y + n) throw invalid('push did not commit exact rows');
      abort();
      return persist ? {complete: false, saved: savedPlace(stream, c, description, binding)} : {complete: false};
    }
    if (stream.rows !== description.end) throw invalid('finish position');
    const result = stream.finish();
    abort();
    if (binding.validateResult(result, c.value) !== true) throw invalid('backend result');
    return {complete: true, format: FORMAT, version: VERSION, context: c.key, result: ownValue(result)};
  };
  try {
    if (!journaling()) {
      for (;;) { const value = step(false); if (value.complete) return value; yield 0; }
    }
    for (;;) {
      const value = yield* carried('unified-meter-chunk', step);
      if (value === PASSED) continue;
      if (!record(value) || typeof value.complete !== 'boolean') throw invalid('carried value');
      if (value.complete) { resultOf(value, c, binding); return value; }
      const saved = envelope(value.saved, c);
      if (!stream) pending = saved;
    }
  } catch (error) {
    failed = true;
    throw error;
  } finally {
    try { stream?.release?.(); } catch (error) { if (!failed) throw error; }
  }
}

export function createUnifiedMeterJournalBinding() {
  let active = null;
  return Object.freeze({
    id: 'rapier.unified-meter.bands/1',
    open(width, height, options) {
      if (active) throw invalid('concurrent binding use');
      if (options.rows != null || options.top != null || (options.bottom ?? 0) !== 0)
        throw invalid('journal requires the whole-input banded stream');
      const stream = unifiedMeterBands(width, height, options);
      active = stream;
      const release = stream.release.bind(stream);
      stream.release = () => {
        if (active === stream) active = null;
        release();
      };
      return stream;
    },
    validateSnapshot(snapshot, meta) {
      if (!active || active.width !== meta.context.width || active.height !== meta.context.height ||
          active.first !== meta.first || active.end !== meta.end) return false;
      return active.validateSnapshot(snapshot) === true;
    },
    validateResult: unifiedMeterResultValid,
  });
}

export function unifiedMeterResultValid(result, context) {
  try {
    if (!record(result) || result.earlyExit !== false || result.rejected !== false || result.stoppedAfterBand !== 0)
      return false;
    for (const key of ['jod', 'baseJod', 'guardPenalty', 'guardedQ', 'maxTile', 'q', 'qTc'])
      if (!Number.isFinite(result[key])) return false;
    const options = context.options ?? {};
    const plan = planPyramid25(context.width, context.height,
      options.ppd ?? (options.display ?? BESPOKE_DISPLAY_25).ppd);
    const finite = (value, length) => value instanceof Float64Array && value.length === length &&
      value.every(Number.isFinite);
    if (!finite(result.qSc, 3) || !Array.isArray(result.qPerCh) || result.qPerCh.length !== 3 ||
        !result.qPerCh.every(values => finite(values, plan.numBands)) ||
        !Array.isArray(result.bandSums) || result.bandSums.length !== plan.numBands ||
        !result.bandSums.every(values => finite(values, 3))) return false;
    if (options.wantCells && plan.pyrHeight) {
      const cols = Math.ceil(context.width / 8), rows = Math.ceil(context.height / 8), count = cols * rows;
      if (result.cellW !== cols || result.cellH !== rows || !finite(result.cells, count) ||
          !Array.isArray(result.chCells) || result.chCells.length !== 3 ||
          !result.chCells.every(values => finite(values, count))) return false;
    } else if (result.cells !== undefined || result.chCells !== undefined ||
        result.cellW !== undefined || result.cellH !== undefined) return false;
    return true;
  } catch (error) {
    if (unread(error)) throw error;
    return false;
  }
}

export function* unifiedMeterJournalScore(context, readRows, controls) {
  return yield* bandedJournalScore(createUnifiedMeterJournalBinding(), context, readRows, controls);
}

const PAIR_FORMAT = 'rapier.unified-meter.journal-pair';
const PAIR_SIDES = ['package', 'native'];

export function* unifiedMeterJournalPairScore(context, readRows, {signal} = {}) {
  const bindings = PAIR_SIDES.map(() => createUnifiedMeterJournalBinding());
  if (!record(context) || typeof context.inputKey !== 'string' || !context.inputKey)
    throw invalid('paired context');
  if (journaling()) {
    const scope = journalInputScope();
    if (typeof scope !== 'string' || !scope || context.inputKey !== scope)
      throw invalid('paired read requires the current authenticated journal input scope');
  }
  const contexts = PAIR_SIDES.map((side, i) => contextOf(bindings[i], {...context,
    inputKey: keyOf([context.inputKey, side])}));
  const key = keyOf(contexts.map(c => c.value));
  if (typeof readRows !== 'function') throw invalid('paired row source');
  const abort = () => { if (signal?.aborted) throw signal.reason; };
  const resultOfPair = value => {
    if (!record(value) || value.complete !== true || value.format !== PAIR_FORMAT || value.version !== VERSION ||
        value.context !== key || !record(value.result) ||
        !PAIR_SIDES.every((side, i) => bindings[i].validateResult(value.result[side], contexts[i].value)))
      throw invalid('paired result');
    return value.result;
  };
  const savedOfPair = value => {
    if (!record(value) || value.complete !== false || value.format !== PAIR_FORMAT ||
        value.version !== VERSION || value.context !== key) throw invalid('paired checkpoint');
    const saved = PAIR_SIDES.map((side, i) => envelope(value[side], contexts[i]));
    if (saved[0].first !== saved[1].first || saved[0].end !== saved[1].end ||
        saved[0].nextGlobalRow !== saved[1].nextGlobalRow) throw invalid('paired progress');
    return saved;
  };
  function* pairedSteps() {
    let streams = null, descriptions = null, pending = null, failed = false;
    const start = () => {
      abort();
      streams = [];
      descriptions = [];
      for (let i = 0; i < 2; i++) {
        const stream = bindings[i].open(contexts[i].width, contexts[i].height, plain(contexts[i].options));
        streams.push(stream);
        const description = describe(stream, contexts[i]);
        descriptions.push(description);
        checkArrays(description.initial, contexts[i], description, stream.rows, bindings[i]);
        delete description.initial;
      }
      if (descriptions[0].first !== descriptions[1].first || descriptions[0].end !== descriptions[1].end)
        throw invalid('paired backend range');
      if (pending) {
        const snapshots = pending.map((saved, i) => restoredPlace(saved, contexts[i], descriptions[i], bindings[i]));
        snapshots.forEach((snapshot, i) => streams[i].restore(snapshot));
        if (streams.some((stream, i) => stream.rows !== pending[i].nextGlobalRow))
          throw invalid('paired restored next row');
      }
    };
    const step = (persist = true) => {
      if (!streams) start();
      abort();
      const y = streams[0].rows, end = descriptions[0].end;
      if (streams[1].rows !== y) throw invalid('paired live progress');
      if (y < end) {
        const n = Math.min(contexts[0].options.bandRows, end - y), rows = readRows(y, n);
        if (!record(rows) || !['refRows', 'packageRows', 'nativeRows'].every(name => Object.hasOwn(rows, name)))
          throw invalid('paired input rows');
        abort();
        streams[0].push(y, n, rows.refRows, rows.packageRows);
        streams[1].push(y, n, rows.refRows, rows.nativeRows);
        if (streams.some(stream => stream.rows !== y + n)) throw invalid('paired push did not commit exact rows');
        abort();
        if (!persist) return {complete: false};
        const saved = streams.map((stream, i) => savedPlace(stream, contexts[i], descriptions[i], bindings[i]));
        return {complete: false, format: PAIR_FORMAT, version: VERSION, context: key,
          package: saved[0], native: saved[1]};
      }
      if (y !== end) throw invalid('paired finish position');
      const results = streams.map((stream, i) => {
        const result = stream.finish();
        if (bindings[i].validateResult(result, contexts[i].value) !== true) throw invalid('paired backend result');
        return result;
      });
      abort();
      return {complete: true, format: PAIR_FORMAT, version: VERSION, context: key,
        result: ownValue({package: results[0], native: results[1]})};
    };
    try {
      if (!journaling()) {
        for (;;) { const value = step(false); if (value.complete) return value; yield 0; }
      }
      for (;;) {
        const value = yield* carried('unified-meter-pair-chunk', step);
        if (value === PASSED) continue;
        if (value?.complete === true) { resultOfPair(value); return value; }
        const saved = savedOfPair(value);
        if (!streams) pending = saved;
      }
    } catch (error) {
      failed = true;
      throw error;
    } finally {
      let cleanupFailed = false, cleanupError;
      for (const stream of streams ?? []) {
        try { stream.release(); }
        catch (error) { if (!cleanupFailed) { cleanupFailed = true; cleanupError = error; } }
      }
      if (!failed && cleanupFailed) throw cleanupError;
    }
  }
  abort();
  const value = yield* stage('unified-meter-pair-read', pairedSteps);
  abort();
  return resultOfPair(value);
}
