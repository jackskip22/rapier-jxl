// SPDX-License-Identifier: MIT
import {copyStripLayout, copyStripOptions, stripRanges, pictureStripRows, makeStripTask,
  runStripRows, stripReplyValid, orderedStripParts} from './unified-meter-strip-transport.mjs';

export function createStripCoordinator(reference, width, height, {layout, options = {}, backend = {}} = {}) {
  const plan = copyStripLayout(layout, width, height), configured = copyStripOptions(options);
  backend = Object.freeze(Object.fromEntries(['unifiedMeterBands', 'unifiedMeterJoin', 'whole'].map(name =>
    [name, typeof backend?.[name] === 'function' ? backend[name].bind(backend) : undefined])));
  const ranges = stripRanges(height);
  pictureStripRows(reference, reference, width, height, ranges[0].from, ranges[0].to, plan, configured);
  let ref = reference, closed = false, busy = false;
  const live = () => { if (closed) throw new Error('strip coordinator released'); };
  const steps = (picture, {helpers = 0} = {}) => (function* () {
    live();
    if (busy) throw new Error('strip coordinator is busy');
    if (!Number.isSafeInteger(helpers) || helpers < 0) throw new RangeError('helpers');
    busy = true;
    const source = ref;
    const whole = () => {
      live();
      const result = typeof backend.whole === 'function' ? backend.whole(source, picture, width, height, configured) : undefined;
      live();
      if (result?.then) throw new TypeError('whole CPU fallback must be synchronous');
      return result;
    };
    try {
      pictureStripRows(source, picture, width, height, ranges[0].from, ranges[0].to, plan, configured);
      if (plan.pyrHeight <= 3 || typeof backend.unifiedMeterBands !== 'function' ||
          typeof backend.unifiedMeterJoin !== 'function') return whole();
      const parts = [], window = helpers || 1;
      for (let start = 0; start < ranges.length; start += window) {
        live();
        const batch = ranges.slice(start, start + window);
        const tasks = helpers ? batch.map(({from, to}) => makeStripTask(
          pictureStripRows(source, picture, width, height, from, to, plan, configured))) : null;
        if (tasks) yield {offload: 'prefetch', tasks};
        for (let i = 0; i < batch.length; i++) {
          live();
          const {from, to} = batch[i];
          let part;
          if (tasks) {
            part = yield {offload: 'run', task: tasks[i]};
            live();
            if (!stripReplyValid(tasks[i], part)) part = undefined;
          }
          if (part === undefined) {
            part = runStripRows(pictureStripRows(source, picture, width, height, from, to, plan, configured), backend);
            live();
          }
          if (part === undefined) return whole();
          parts.push(part);
        }
      }
      const ordered = orderedStripParts(parts, width, height, plan);
      live();
      const result = backend.unifiedMeterJoin(ordered, width, height, configured);
      live();
      if (result?.then) throw new TypeError('unified meter join must be synchronous');
      return result === undefined ? whole() : result;
    } finally { busy = false; }
  })();
  return {
    scoreSteps: steps,
    score(picture) {
      const it = steps(picture);
      try {
        const result = it.next();
        if (!result.done) throw new Error('serial strip score unexpectedly yielded');
        return result.value;
      } finally { it.return(); }
    },
    release() { closed = true; ref = null; },
    get busy() { return busy; },
    get released() { return closed; },
  };
}
