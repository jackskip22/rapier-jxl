type StorageDescriptor = {entrypoint: string; config?: object};
export interface HostLimits {cpuLimitMs?: number; memoryLimitBytes?: number}
export function jxl<Config extends {storage: StorageDescriptor; plugins?: readonly unknown[]}, Integration>(
  emdash: (config: Config) => Integration, config: Config, limits?: HostLimits): [Integration, {name: 'rapier-jxl'; hooks: object}];
