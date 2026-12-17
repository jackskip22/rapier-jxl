import kernels from './kernels.wasm?module';
import jpeg from './jpeg.wasm?module';
import general from './general.wasm?module';
import unified from './unified.wasm?module';
import {provideWasm} from './wasm-modules.mjs';
provideWasm({kernels,jpeg,general,unified});
export * from './jpeg.precompiled.mjs';
