import kernels from './kernels.wasm?module';
import jpeg from './jpeg.wasm?module';
import rebuild from './rebuild.wasm?module';
import general from './general.wasm?module';
import unified from './unified.wasm?module';
import {provideWasm} from './wasm-modules.mjs';
provideWasm({kernels,jpeg,rebuild,general,unified});
export * from './jpeg.precompiled.mjs';
