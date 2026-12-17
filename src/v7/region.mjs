import {fail, snapshotOptions} from './primitives.mjs';

const SIDES = ['x', 'y', 'width', 'height'];
const refuse = () => fail('JXL_OPTIONS', 'region: {x, y, width, height} in picture');
export function admitRegion(region) {
  if (!region || typeof region !== 'object') throw refuse();
  const own = snapshotOptions(region, 'region', SIDES, true);
  if (Object.keys(own).some(key => !SIDES.includes(key))) throw refuse();
  for (const key of SIDES) { const value = own[key]; if (!Number.isSafeInteger(value) || value < (key === 'x' || key === 'y' ? 0 : 1)) throw refuse(); }
  return own;
}
