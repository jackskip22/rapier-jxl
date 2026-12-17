import {BUILD_VERSION} from './build-version.mjs';
import {INTERFACES} from './wasm-interfaces.mjs';
import {interfaceOf} from './wasm-text.mjs';
const supplied = new Map(), used = new Map();
let configured = false;
const error = message => Object.assign(new Error(message), {code: 'JXL_WASM'});

const MODULES = Symbol.for('rapier-jxl/' + BUILD_VERSION + ' wasm ' + Object.entries(INTERFACES).map(([name, word]) => name + ':' + word).join(';'));

export function provideWasm(modules) {
  if (!modules || typeof modules !== 'object' || Array.isArray(modules)) throw error('modules: {name: WebAssembly.Module}');
  const proto = Object.getPrototypeOf(modules);
  if (proto !== Object.prototype && proto !== null) throw error('modules: {name: WebAssembly.Module}');
  for (const sym of Object.getOwnPropertySymbols(modules))
    if (Object.prototype.propertyIsEnumerable.call(modules, sym)) throw error(`unknown module: ${String(sym)}`);
  const clean = {};
  for (const key of Object.keys(modules)) {
    if (!Object.hasOwn(INTERFACES, key)) throw error(`unknown module: ${key}`);
    const value = modules[key];
    if (value === undefined) continue;
    if (!(value instanceof WebAssembly.Module)) throw error(`${key}: WebAssembly.Module`);
    clean[key] = value;
  }
  if (Object.keys(clean).length) globalThis[MODULES] = Object.freeze({...clean, ...globalThis[MODULES]});
}
let taken = null;
const take = () => {
  const given = globalThis[MODULES];
  if (!given || given === taken) return;
  taken = given;
  const fresh = Object.entries(given).filter(([name]) => !supplied.has(name));
  if (fresh.length) configureModules(Object.fromEntries(fresh));
};

export function configureModules(modules) {
  if (!modules || typeof modules !== 'object' || Array.isArray(modules) || !Object.keys(modules).length)
    throw error('modules: {name: WebAssembly.Module}');
  const entries = Object.entries(modules);
  for (const [name, module] of entries) {
    if (!Object.hasOwn(INTERFACES, name)) throw error(`unknown module: ${name}`);
    let imports, exports;
    try { imports = WebAssembly.Module.imports(module); exports = WebAssembly.Module.exports(module); }
    catch { throw error(`${name}: WebAssembly.Module`); }
    if (interfaceOf(exports) !== INTERFACES[name] ||
        imports.length !== 1 || imports[0].module !== 'env' || imports[0].name !== 'memory' || imports[0].kind !== 'memory')
      throw error(`${name}: interface mismatch`);
    if (supplied.has(name) && supplied.get(name) !== module || used.has(name) && used.get(name) !== module)
      throw error(`${name}: already configured`);
  }
  for (const [name, module] of entries) supplied.set(name, module);
  configured = true;
}

export function seedModules(modules) {
  if (!modules || typeof modules !== 'object' || Array.isArray(modules)) return;
  for (const [name, module] of Object.entries(modules)) {
    if (!Object.hasOwn(INTERFACES, name) || supplied.has(name) || used.has(name)) continue;
    try {
      const imports = WebAssembly.Module.imports(module), exports = WebAssembly.Module.exports(module);
      if (interfaceOf(exports) === INTERFACES[name] &&
          imports.length === 1 && imports[0].module === 'env' && imports[0].name === 'memory' && imports[0].kind === 'memory')
        supplied.set(name, module);
    } catch {}
  }
}

export function suppliedWasm(onlyConfigured = true) {
  take();
  if (onlyConfigured) return configured ? Object.freeze(Object.fromEntries(supplied)) : undefined;
  const all = {};
  let any = false;
  for (const [name, module] of supplied) if (module && Object.hasOwn(INTERFACES, name)) { all[name] = module; any = true; }
  for (const [name, module] of used) if (module && !all[name] && Object.hasOwn(INTERFACES, name)) { all[name] = module; any = true; }
  return any ? Object.freeze(all) : undefined;
}
export const hasWasmModule = name => (take(), supplied.has(name));
const compiling = new Map(), failures = new Map();
let evalCheck = null;
const ensureWasmEval = () => (evalCheck ??= WebAssembly.instantiate(Uint8Array.of(0, 97, 115, 109, 1, 0, 0, 0)).catch(e => { evalCheck = null; throw e; }));
export const UNPROVIDED = Symbol.for('rapier-jxl wasm unprovided');
const unprovided = name => Object.assign(error(`${name} module not provided: a precompiled entry takes its modules from provideWasm, or import its workerd or edge-light entry`), {[UNPROVIDED]: true});
const bytesOf = (name, bytes) => { const b = bytes(); if (!b?.length) throw unprovided(name); return b; };
export const wasmFailure = name => name === undefined ? failures.values().next().value : failures.get(name);
export async function compileWasm(name, bytes) {
  take();
  if (used.get(name) || supplied.has(name)) { failures.delete(name); return true; }
  if (!compiling.has(name)) {
    if (!used.has(name)) used.set(name, null);
    compiling.set(name, (async () => {
      const [module] = await Promise.all([WebAssembly.compile(bytesOf(name, bytes)), ensureWasmEval()]);
      if (!used.get(name)) used.set(name, module);
      failures.delete(name);
      return true;
    })().catch(cause => { compiling.delete(name); failures.set(name, cause); if (cause?.[UNPROVIDED] && used.get(name) === null) used.delete(name); return false; }));
  }
  return compiling.get(name);
}
export function wasmModule(name, bytes) {
  take();
  if (used.get(name)) return used.get(name);
  used.set(name, null);
  const module = supplied.get(name);
  if (module) { used.set(name, module); failures.delete(name); return module; }
  let compiled;
  try { compiled = new WebAssembly.Module(bytesOf(name, bytes)); } catch (cause) { if (cause?.[UNPROVIDED]) { used.delete(name); throw cause; } if (configured) throw error(`${name}: missing`); throw cause; }
  used.set(name, compiled);
  return compiled;
}
