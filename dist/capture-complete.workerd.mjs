import kernels from './kernels.wasm';
import jpeg from './jpeg.wasm';
import rebuild from './rebuild.wasm';
import unified from './unified.wasm';
import {provideWasm} from './wasm-modules.mjs';
provideWasm({kernels,jpeg,rebuild,unified});
export * from './capture-complete.precompiled.mjs';
