import kernels from './kernels.wasm';
import {provideWasm} from './wasm-modules.mjs';
provideWasm({kernels});
export * from './capture-complete.precompiled.mjs';
