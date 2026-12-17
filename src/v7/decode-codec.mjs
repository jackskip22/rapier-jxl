// SPDX-License-Identifier: MIT
import {createBaseCodec as createClient} from './client-base.mjs';
import {DECODE_SPEC} from './queue-spec-decode.mjs';
import {bounded} from './primitives.mjs';

export function createDecodeCodec(config) {
  const client = createClient(config, DECODE_SPEC);
  return Object.freeze({decode: bounded(client, 'decode'), prepare: client.prepare, close: client.close, get stats() { return client.stats; }});
}
