// SPDX-License-Identifier: MIT
export const e9EarnsOn = () => !((typeof __RAPIER_JXL_TEACH__ === 'undefined' || __RAPIER_JXL_TEACH__ === true) &&
  globalThis.__RAPIER_JXL_E9_EARNS === false);

export const E9_MIN_PIXELS = 1000000;

export const E9_SHAPE_IDS = /* @__PURE__ */ Object.freeze([4, 5, 6, 7, 3, 12, 13, 10, 11]);

export const E9_BORROW_INTENT = 0.9;
export function e9SkipSmallHighQ(width, height, readingIntent) {
  return readingIntent >= E9_BORROW_INTENT || readingIntent > 0.85 && width * height < E9_MIN_PIXELS;
}
