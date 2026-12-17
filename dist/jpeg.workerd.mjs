import kernels from './kernels.wasm';
import jpeg from './jpeg.wasm';
import general from './general.wasm';
import unified from './unified.wasm';
import {provideWasm} from './wasm-modules.mjs';
provideWasm({kernels,jpeg,general,unified});
export * from './jpeg.precompiled.mjs';
