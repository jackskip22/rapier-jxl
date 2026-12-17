let sending = Promise.resolve(), worker, ready = false, animationBrowserMod;
const tell = message => { sending = sending.then(() => fetch('msg', {method: 'POST', body: JSON.stringify(message)})).catch(() => {}); };
const fail = (code, message) => {
  if (!ready) { if (globalThis.rapierSettled) return; globalThis.rapierSettled = true; }
  tell({type: 'error', id: null, code, message});
};
try {
  worker = new Worker(new URL('./encoder.mjs', location.href), {type: 'module'});
  worker.onmessage = ({data}) => { if (data?.type === 'ready') globalThis.rapierReady = ready = true; tell(data); };
  worker.onerror = event => {
    event.preventDefault();
    fail(ready ? 'JXL_WORKER' : 'JXL_BRIDGE',
      ready ? (event.message || 'The encoder worker stopped.') : `encoder.mjs could not load${event.message ? `: ${event.message}` : '.'}`);
    worker.terminate();
  };
  worker.onmessageerror = () => { fail('JXL_WORKER', 'The encoder reply could not be read.'); worker.terminate(); };
} catch (error) {
  fail('JXL_BRIDGE', `encoder.mjs could not load: ${error?.message || error}`);
}

const running = new Map(), clips = new Map();
const refusal = (code, message) => Object.assign(new Error(message), {code});
const loadAnimationBrowser = () => (animationBrowserMod ??= import('./jpegxl/animation.browser.mjs').catch(error => {
  animationBrowserMod = null;
  throw refusal('JXL_BRIDGE', `jpegxl/animation.browser.mjs could not load${error?.message ? `: ${error.message}` : '.'}`);
}));
async function frames({id, part, width, height, times}) {
  const response = await fetch(`in/${id}.${part}`);
  if (!response.ok) throw refusal('JXL_BRIDGE', 'Dart did not send the frames.');
  const buffer = await response.arrayBuffer(), size = width * height * 4;
  if (buffer.byteLength !== size * times.length) throw refusal('JXL_BRIDGE', 'Dart sent part of a frame.');
  if (!clips.has(id)) clips.set(id, {width, height, frames: []});
  const clip = clips.get(id);
  times.forEach((time, i) => clip.frames.push({data: new Uint8ClampedArray(buffer, i * size, size), time}));
}
function clipOf(id, end) {
  const clip = clips.get(id);
  clips.delete(id);
  if (!clip?.frames.length) throw refusal('JXL_INPUT', 'Video has no frames.');
  const {width, height, frames} = clip;
  return {width, height, loops: 0, frames: frames.map(({data, time}, i) => ({data, duration: ((frames[i + 1]?.time ?? end) - time) * 1000}))};
}
async function animate({id, mime, quality, effort, end}) {
  const controller = new AbortController(), {signal} = controller;
  running.set(id, controller);
  try {
    let input;
    if (mime === 'video/frames') input = clipOf(id, end);
    else {
      const response = await fetch(`in/${id}`);
      if (!response.ok) throw refusal('JXL_BRIDGE', 'Dart did not send the input.');
      input = new Blob([await response.arrayBuffer()], {type: mime});
    }
    tell({type: 'started', id});
    const {encode} = await loadAnimationBrowser();
    let shown = -1;
    const result = await encode(input, {effort, fidelity: {quality}, signal, ...(!(input instanceof Blob) && {transfer: true}), onProgress: fraction => {
      const step = Math.floor(fraction * 100);
      if (step > shown) { shown = step; tell({type: 'progress', id, fraction}); }
    }});
    if (!result.bytes) throw refusal(result.reason.code, result.reason.message);
    const stored = await fetch(`out/${id}/result`, {method: 'POST', body: result.bytes});
    if (!stored.ok) throw refusal('JXL_BRIDGE', 'Dart did not take the result.');
    tell({type: 'done', id});
  } catch (error) {
    const code = error?.name === 'AbortError' ? 'JXL_CANCELED' : /^JXL_[A-Z0-9_]+$/.test(error?.code) ? error.code : 'JXL_MESSAGE';
    tell({type: 'error', id, code, message: (error?.message || String(error)) + (error?.cause?.message ? ` (${error.cause.message})` : '')});
  } finally { running.delete(id); }
}
globalThis.rapier = {
  run: job => job.op === 'animate' ? animate(job) : worker.postMessage(job),
  frames,
  drop: id => clips.delete(id),
  cancel: id => running.has(id) ? running.get(id).abort() : worker.postMessage({type: 'cancel', id})
};
