import {CAPTURE_TABLE, CAPTURE_RECTS_TABLE, admitTable} from './options-table.mjs';
import {CAPTURE_DEFAULTS} from './defaults.mjs';
import {shownEntry} from './entry-name.mjs';
import {fail, unknownOption, webgpuSetting} from './primitives.mjs';
import {captureFidelity} from './fidelity.mjs';
import {GPU_FROM} from './capture-levels.mjs';
import {refuseDescription} from './describe.mjs';

export function admitCapture(options = {}, carried = null) {
  refuseDescription(options);
  if (options.webgpu !== undefined && !(carried?.gpu ?? true)) throw fail('JXL_OPTIONS', `${shownEntry(carried.module)} runs without the GPU: remove webgpu`);
  for (const key of Object.keys(options)) if (!Object.hasOwn(CAPTURE_TABLE, key) && key !== 'exactRects' && key !== 'photoRects' && !(key === 'webgpu' && (carried?.gpu ?? true))) throw unknownOption(key, options);
  admitTable(options, CAPTURE_TABLE, null);
  if (carried && options.effort > carried.top) throw fail('JXL_UNSUPPORTED', `${shownEntry(carried.module)} effort: 1-${carried.top}, or use ${carried.next}`);
  webgpuSetting(options.webgpu);
  if (options.webgpu === 'required' && (options.effort ?? CAPTURE_DEFAULTS.effort) < GPU_FROM)
    throw fail('JXL_WEBGPU', `capture efforts ${GPU_FROM}-9, or omit webgpu`);
  if (options.features !== undefined && (!options.features || typeof options.features !== 'object' || Array.isArray(options.features) || Object.keys(options.features).some(key => key !== 'firstRegion')))
    throw fail('JXL_OPTIONS', 'features: {firstRegion}');
  const maxError = captureFidelity(options.fidelity);
  admitTable(options, CAPTURE_RECTS_TABLE, null);
  return maxError;
}
