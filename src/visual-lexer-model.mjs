// SPDX-License-Identifier: MIT
import {withVisualLexerRgbaWasm, evalVisualLexerWasm, extractVisualLexemes8Wasm, decodeVisualLexerRecipe, readVisualLexerVote} from './visual-lexer-core.mjs';
import {TRANSFORMS} from './vardct-bases.mjs';

function evalVisualLexerPlan(rgba, width, height, readingIntent, wide, fallbackQuality, pkt, onlyWherePays, memo, decode) {
  const qInt = Math.max(0, Math.min(8192, Math.round((readingIntent ?? (fallbackQuality / 100)) * 8192))) | 0;
  const bw = Math.ceil(width / 8), bh = Math.ceil(height / 8), n8 = bw * bh;
  const isV2 = typeof __RAPIER_JXL_VERSION__ === 'undefined' && pkt[2] === 2;
  const finishRaw = rawOut => {
    if (onlyWherePays && !isV2 && !readVisualLexerVote(rawOut, n8, false).pays) return null;
    return decode(rawOut, width, height, readingIntent, wide, fallbackQuality, typeof __RAPIER_JXL_VERSION__ === 'undefined' && (isV2 || pkt[3] > 32), isV2);
  };
  let plan;
  if (memo && n8 <= 16384) {
    if (memo.rgba !== rgba || memo.width !== width || memo.height !== height)
      Object.assign(memo, {rgba, width, height, feat: extractVisualLexemes8Wasm(rgba, width, height, bw, bh, qInt)});
    const feat = memo.feat;
    for (let at = 11; at < feat.length; at += 12) feat[at] = qInt;
    plan = finishRaw(evalVisualLexerWasm(pkt, feat, bw, bh, qInt, wide ? 1 : 0));
  } else {
    plan = withVisualLexerRgbaWasm(pkt, rgba, width, height, qInt, wide ? 1 : 0, finishRaw);
  }
  if (!plan) return null;
  if (onlyWherePays && isV2) {
    let varCells = 0;
    for (const b of plan.layout) if (b.id) varCells += (TRANSFORMS[b.id].width >> 3) * (TRANSFORMS[b.id].height >> 3);
    if (varCells / Math.max(1, n8) < 0.2435) return null;
  }
  return plan;
}

export function evalVisualLexerRecipe(rgba, width, height, readingIntent, wide, fallbackQuality, pkt, onlyWherePays = false, memo = null) {
  return evalVisualLexerPlan(rgba, width, height, readingIntent, wide, fallbackQuality, pkt, onlyWherePays, memo, decodeVisualLexerRecipe);
}
