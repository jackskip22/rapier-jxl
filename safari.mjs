// The same page in Safari through safaridriver on port 4444: waits for window.result and writes it to a file.
//   node safari.mjs <url> <out.json>
import { writeFileSync } from 'node:fs';

const [address, output] = process.argv.slice(2), driver = 'http://127.0.0.1:4444';
const call = async (method, path, body) => {
  const response = await fetch(driver + path, { method, headers: { 'content-type': 'application/json' }, ...(body && { body: JSON.stringify(body) }) });
  const json = await response.json();
  if (!response.ok) throw new Error(JSON.stringify(json.value ?? json));
  return json.value;
};
let id;
try {
  ({ sessionId: id } = await call('POST', '/session', { capabilities: { alwaysMatch: { browserName: 'safari' } } }));
  await call('POST', `/session/${id}/url`, { url: address });
  const until = Date.now() + 240000;
  let text = null;
  while (!text && Date.now() < until) {
    text = await call('POST', `/session/${id}/execute/sync`, { script: 'return window.result ? JSON.stringify(window.result) : null', args: [] });
    if (!text) await new Promise(resolve => setTimeout(resolve, 500));
  }
  writeFileSync(output, text ?? JSON.stringify({ error: 'no result in 240 seconds' }));
} catch (error) {
  writeFileSync(output, JSON.stringify({ error: String(error.message) }));
} finally {
  if (id) await call('DELETE', `/session/${id}`).catch(() => {});
}
