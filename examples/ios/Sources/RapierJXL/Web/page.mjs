const tell = message => webkit.messageHandlers.rapier.postMessage(JSON.stringify(message));
let worker, ready = false;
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

const refusal = (code, message) => Object.assign(new Error(message), {code});
async function frames({id, part, width, height, times}) {
  const response = await fetch(`/in/${id}.${part}`);
  if (!response.ok) throw refusal('JXL_BRIDGE', 'Swift did not send the frames.');
  const buffer = await response.arrayBuffer(), size = width * height * 4;
  if (buffer.byteLength !== size * times.length) throw refusal('JXL_BRIDGE', 'Swift sent part of a frame.');
  worker.postMessage({type: 'frames', id, width, height, times, buffer}, [buffer]);
}
globalThis.rapier = {
  run: job => worker.postMessage(job),
  frames,
  drop: id => worker.postMessage({type: 'drop', id}),
  cancel: id => worker.postMessage({type: 'cancel', id})
};
