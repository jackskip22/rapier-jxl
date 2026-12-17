// SPDX-License-Identifier: MIT
import {checkField, admitUnknown, HELPER_TABLE, NONNEG_INT_RULE, POS_INT_RULE} from './options-table.mjs';
import {HELPER_DEFAULTS} from './defaults.mjs';
import {fail as error, snapshotOptions} from './primitives.mjs';

export function deviceHelpers(nav = globalThis.navigator) {
  const reported = nav?.deviceMemory > 0, each = 2 ** 28;
  let os = null;
  if (!reported && typeof EdgeRuntime !== 'string') try { os = globalThis.process?.getBuiltinModule?.('node:os'); } catch {}
  const budget = reported
    ? (nav.deviceMemory <= 4 ? nav.deviceMemory * 2 ** 27 : Math.min(2 * 2 ** 30, nav.deviceMemory * 2 ** 28))
    : os?.freemem ? os.freemem() / 4 : 2 * each;
  const count = Math.min((nav?.hardwareConcurrency || os?.availableParallelism?.() || 1) - 1, budget / each | 0);
  return count > 0 ? Object.freeze({count, memoryBytes: count * each}) : undefined;
}

export function helperReservation(value = HELPER_DEFAULTS) {
  if (value === true) return deviceHelpers();
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw error('JXL_OPTIONS', 'helpers: true or {count, memoryBytes}');
  const snap = snapshotOptions(value, 'helpers', [], true);
  admitUnknown(snap, HELPER_TABLE, key => error('JXL_OPTIONS', `unknown helpers field: ${key}`));
  const {count, memoryBytes} = snap;
  checkField('count', count ?? null, NONNEG_INT_RULE, 'helpers.');
  checkField('memoryBytes', count ? memoryBytes ?? null : memoryBytes, count ? POS_INT_RULE : NONNEG_INT_RULE, 'helpers.');
  return count ? Object.freeze({count, memoryBytes}) : undefined;
}
