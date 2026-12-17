// SPDX-License-Identifier: MIT
export function strategyTeachingOptions(options, image) {
  if (!(typeof __RAPIER_JXL_TEACH__ === 'undefined' || __RAPIER_JXL_TEACH__ === true)) return options;
  return {...options,
    teachPruneStrategies: (options.teachPruneStrategies ?? globalThis.__RAPIER_JXL_PRUNE_STRATEGIES) === true,
    teachMergedQuantField: (options.teachMergedQuantField ?? image?.teachMergedQuantField ?? globalThis.__RAPIER_JXL_MERGED_QUANT_FIELD) === true};
}
