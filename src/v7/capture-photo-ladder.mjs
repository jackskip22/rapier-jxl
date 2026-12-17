// SPDX-License-Identifier: MIT
import {captureExact, markCaptureExact, captureNoPhotoExact, markNoPhotoExact, holdCaptureMemory, CAPTURE_SMALL_FLOOR} from '../capture-codec.mjs';
import {journaled} from '../step-journal.mjs';
import {resultFacts, resultReference} from './result-reference.mjs';
import {LOW_INTENT_CALIBRATION} from './low-intent-quality.mjs';
import {regionPhotoLevel} from '../photo-quality-table.mjs';
import {exactCouldWin} from './exact-cap.mjs';
import {PHOTO_RAISES as RAISES} from '../photo-quality-search.mjs';
import {fault} from '../fault.mjs';
import {stillWholeLowLexer} from './still-whole-low.mjs';

const key = r => `${r.x},${r.y},${r.width},${r.height}`;
export function photoAdmission() {
  const records = new WeakMap();
  const accepts = bytes => captureExact(bytes) || records.get(bytes)?.passed === true;
  const measurements = bytes => captureExact(bytes) ? [] : records.get(bytes)?.measurements ?? [];
  const record = (bytes, passed, measured = []) => {
    if (measured.some(m => m.score !== undefined && !Number.isFinite(m.score))) throw fault('JXL_INPUT', 'score: finite number');
    records.set(bytes, {passed: passed === true, measurements: passed === true ? measured : [], scored: measured}); return bytes;
  };
  let notes = null;
  const parts = new WeakMap();
  const combine = (into, k, v) => {
    if (v.score !== undefined && !Number.isFinite(v.score)) throw fault('JXL_INPUT', 'score: finite number');
    const was = into.get(k), low = v.score !== undefined && !(was?.score <= v.score) ? v : was?.score !== undefined ? was : null;
    into.set(k, {pass: was?.pass !== false && v.pass, ...(low && {score: low.score, floor: low.floor})});
  };
  const note = (bytes, source, pass, m) => {
    if (!notes.has(bytes)) notes.set(bytes, new Map());
    combine(notes.get(bytes), key(source), {pass, ...(m && {score: m.score, floor: m.floor})});
  };
  const scoredOf = bytes => captureExact(bytes) ? [] : records.get(bytes)?.scored ?? [];
  return {record, accepts, measurements, scored: scoredOf,
    join: (bytes, pieces) => { parts.set(bytes, pieces); return record(bytes, pieces.every(accepts), pieces.flatMap(measurements)); },
    frame(sources, bytes) {
      if (!notes) return;
      const scored = scoredOf(bytes), least = scored.reduce((m, s) => s.score < m.score ? s : m, scored[0]);
      for (const s of sources) note(bytes, s, accepts(bytes), least);
    },
    crops(pairs, bytes) {
      if (!notes) return;
      const scored = scoredOf(bytes), whole = accepts(bytes);
      for (const {source, crops} of pairs) {
        const found = crops.map(c => scored.find(s => s.region && s.region.x === c.x && s.region.y === c.y && s.region.width === c.width && s.region.height === c.height));
        const pass = found.every(m => m ? m.score >= m.floor : whole);
        note(bytes, source, pass, found.filter(Boolean).reduce((m, s) => !m || s.score - s.floor < m.score - m.floor ? s : m, null));
      }
    },
    watch() { notes = new Map(); },
    verdicts(file) { const out = notesOf(file); notes = null; return out; },
    notesOf,
    restore(file, list) { if (notes && list?.length && !notes.has(file) && !parts.has(file)) notes.set(file, new Map(list)); }};
  function notesOf(file) {
    const out = new Map();
    if (!notes) return [];
    const visit = (bytes, depth) => {
      if (!bytes || depth > 16) return;
      for (const [k, v] of notes.get(bytes) ?? []) combine(out, k, v);
      for (const p of parts.get(bytes) ?? []) visit(p, depth + 1);
    };
    visit(file, 0);
    return [...out];
  }
}

const CEILING = LOW_INTENT_CALIBRATION.maximumLossy;
const ROUNDS = 5, AIM = 0.3, CLOSE = 0.75, STEP_DOWN = 1.2, STEP_UP = 0.6, DOWN = 32;
function nextQuality(s) {
  if (s.hi !== null && s.sHi !== undefined && s.sHi - s.floor < CLOSE) return null;
  const aim = s.floor + AIM;
  let q;
  if (s.hi !== null && s.lo !== null) {
    q = s.sHi !== undefined && s.sLo !== undefined && s.sHi > s.sLo ? s.lo + (aim - s.sLo) * (s.hi - s.lo) / (s.sHi - s.sLo) : (s.lo + s.hi) / 2;
    q = Math.min(s.hi - 0.1, Math.max(s.lo + 0.1, q));
    if (s.hi - s.lo < 0.25) return null;
  } else if (s.hi !== null) q = s.sHi !== undefined ? s.hi - (s.sHi - aim) / STEP_DOWN : Math.max(1, s.hi - DOWN / 2);
  else q = s.sLo !== undefined ? s.lo + (aim - s.sLo) / STEP_UP : (s.lo + CEILING) / 2;
  return Math.min(CEILING, Math.max(1, q));
}
const raise = (q, t) => typeof q === 'number' && q < CEILING ? q + (CEILING - q) * t : q;
function raised(coding, t) {
  const {regionQuality} = coding;
  return {...coding, quality: raise(coding.quality, t), ...(regionQuality && {regionQuality: (...a) => raise(regionQuality(...a), t)})};
}

export async function keepSmaller({input, options, hooks, coding, photo, runCaptureUsing, finished, wholePhotoRoute}, candidates, exact = null) {
  const admission = exact && photoAdmission(), n = candidates.length + (admission ? ROUNDS + 2 * RAISES.length + 1 + 3 : 0), span = 1 / n;
  let best = null, record = null, picture = null;
  const exactFloor = hooks.journal ? undefined : {};
  let slot = 0;
  if (hooks.journal) resultReference(options, input);
  const run = async (candidate, coder = photo, ownOptions = options) => {
    const from = slot++ * span;
    const made = await journaled(hooks.journal, 'candidate', async () => {
      let got = null, evaluatedLexer = null;
      const asked = new Map(), read = candidate.regionQuality;
      if (admission && coder === photo) admission.watch();
      const onEval = id => { if (typeof id === 'string' && id) evaluatedLexer = id; };
      const candidateRoute = candidate.wholePhotoRoute ? {...candidate.wholePhotoRoute, onLexerEvaluated: onEval} : undefined;
      const activeCandidate = candidateRoute ? {...candidate, wholePhotoRoute: candidateRoute} : candidate;
      const bytes = await runCaptureUsing(input, {...ownOptions, [CAPTURE_SMALL_FLOOR]: exactFloor}, {
        ...hooks,
        onProgress: hooks.onProgress && (f => { if (f < 1) hooks.onProgress(from + f * span); }),
        onEncoded: r => { got = evaluatedLexer ? {...r, lexer: evaluatedLexer} : r; },
        onPicture: p => { picture ??= p; },
      }, read ? {...activeCandidate, regionQuality: Object.assign((...a) => { const q = read(...a); if (a[2]) asked.set(key(a[2]), q); return q; },
        {seen: (r, q) => asked.set(key(r), q)})} : activeCandidate, coder);
      return {bytes, got, exact: captureExact(bytes), noPhotoExact: captureNoPhotoExact(bytes), passed: admission ? admission.accepts(bytes) : null, measured: admission ? admission.measurements(bytes) : null,
        asked: [...asked], frames: admission && coder === photo ? admission.verdicts(bytes) : [], route: candidate.pageRoute?.smaller ?? null, wholeComplete: !!(candidateRoute?.complete || candidate.regionMemo?.wholePhotoRoute?.complete)};
    });
    const {bytes, got} = made;
    if (made.wholeComplete && wholePhotoRoute) wholePhotoRoute.complete = true;
    if (candidate.pageRoute && candidate.pageRoute.smaller === undefined && made.route) candidate.pageRoute.smaller = made.route;
    if (made.exact && !captureExact(bytes)) markCaptureExact(bytes);
    if (made.noPhotoExact && !captureNoPhotoExact(bytes)) markNoPhotoExact(bytes);
    if (admission && made.passed !== admission.accepts(bytes)) admission.record(bytes, made.passed, made.measured);
    if ((!admission || admission.accepts(bytes)) && (!best || bytes.length < best.length)) { best = bytes; record = got; }
    return made;
  };
  const searchRegions = async (floor, read) => {
    const state = new Map(), learn = (made, start) => {
      const seen = new Map(made.frames);
      for (const [k, q] of made.asked) {
        const v = seen.get(k);
        if (!v) continue;
        if (start) state.set(k, {hi: null, lo: null, floor: v.floor ?? NaN});
        const s = state.get(k);
        if (!s) continue;
        if (v.floor !== undefined) s.floor = v.floor;
        if (v.pass) { s.hi = q; s.sHi = v.score; } else { s.lo = q; s.sLo = v.score; }
      }
    };
    learn(floor, true);
    for (const s of state.values()) if (Number.isNaN(s.floor)) { s.sHi = s.sLo = undefined; s.floor = -Infinity; }
    if (!state.size) return null;
    const table = pick => (...a) => a[2] && state.has(key(a[2])) ? pick(key(a[2]), state.get(key(a[2]))) : read(...a);
    const settled = (_k, s) => s.hi ?? CEILING;
    const written = new Map();
    const write = async pick => {
      const sig = [...state].map(([k, s]) => `${k}=${pick(k, s)}`).join(';');
      if (!written.has(sig)) written.set(sig, await run({...coding, ...candidates[0], photoAdmission: admission, regionQuality: table(pick)}));
      return written.get(sig);
    };
    let last = null;
    for (let round = 0; round < ROUNDS; round++) {
      const next = new Map([...state].map(([k, s]) => [k, nextQuality(s)]));
      if (![...next.values()].some(q => q !== null)) break;
      last = await write((k, s) => next.get(k) ?? settled(k, s));
      learn(last, false);
    }
    for (const t of RAISES) {
      if (![...state.values()].some(s => s.hi === null && s.lo !== null)) break;
      last = await write((k, s) => s.hi === null && s.lo !== null ? raise(s.lo, t) : settled(k, s));
      const seen = new Map(last.frames);
      for (const [k, q] of last.asked) { const s = state.get(k), v = seen.get(k); if (s?.hi === null && v?.pass) { s.hi = q; s.sHi = v.score; } }
    }
    const searched = ((typeof __RAPIER_JXL_TEACH__ === 'undefined' || __RAPIER_JXL_TEACH__ === true) && regionLexer()) ? Object.assign(table(settled), {
      tight: state.size > 0 && [...state.values()].every(s => s.hi !== null && Number.isFinite(s.sHi) && s.sHi - s.floor < 0.65),
    }) : table(settled);
    const held = last && new Map(last.asked), lexed = ((typeof __RAPIER_JXL_TEACH__ === 'undefined' || __RAPIER_JXL_TEACH__ === true) && regionLexer()) && candidates[0]?.lexedBlocks;
    if (!held || [...state].some(([k, s]) => held.get(k) !== settled(k, s))) await write(settled);
    if (lexed) await run({...coding, ...candidates[0], photoBlocks: lexed, photoAdmission: admission, regionQuality: searched});
    return searched;
  };
  const runExact = opts => run({maxError: 0}, exact, opts);
  let searched = null, noPhotoExact = false;
  for (let i = 0; i < candidates.length; i++) {
    const made = await run({...coding, ...candidates[i], ...(admission && {photoAdmission: admission}), ...(searched && {regionQuality: searched})});
    if (admission && i === 0 && made.noPhotoExact && made.frames.length === 0 && made.asked.length === 0) { noPhotoExact = true; break; }
    if (admission && i === 0 && coding.regionQuality && !wholePhotoRoute?.complete) searched = await searchRegions(made, coding.regionQuality);
    if (admission && i === 0) for (const t of RAISES) if (!best) await run(raised({...coding, ...candidates[0], photoAdmission: admission}, t));
    if (admission && i === 0 && !best) await runExact({...options, effort: photo.effortCap});
    if (wholePhotoRoute?.complete) break;
    if (i === 0 && made.passed && wholePhotoRoute && !hooks.journal && !made.frames.length && !made.asked.length && !(Array.isArray(options.exactRects) && options.exactRects.length)) break;
  }
  if (admission && best && !noPhotoExact && coding.lowerRegionQuality && !wholePhotoRoute?.complete && !(((typeof __RAPIER_JXL_TEACH__ === 'undefined' || __RAPIER_JXL_TEACH__ === true) && regionLexer()) && candidates.length === 1 && candidates[0]?.lexedBlocks && searched?.tight)) await run({...coding, ...candidates[0], ...(((typeof __RAPIER_JXL_TEACH__ === 'undefined' || __RAPIER_JXL_TEACH__ === true) && regionLexer()) && candidates[0]?.lexedBlocks && {photoBlocks: candidates[0].lexedBlocks}), photoAdmission: admission, regionQuality: coding.lowerRegionQuality});
  if (admission && !best) await runExact({...options, effort: photo.effortCap});
  if (admission && best && (!noPhotoExact || (options.effort ?? 3) >= 9) && (((captureExact(best) || record?.noPhotoLossy) && (options.effort ?? 3) > photo.effortCap) || exactCouldWin(best, picture ?? input, options.effort ?? 3))) await runExact(options);
  const measurements = admission?.measurements(best);
  const lexer = record?.lexer;
  if (measurements || lexer) resultFacts(options, {...(measurements && {measurements}), ...(lexer && {lexer})});
  return finished(best, hooks, {bands: record?.bands ?? 1, ...(measurements && {measurements}), ...(lexer && {lexer})});
}

const regionLexer = () => (typeof __RAPIER_JXL_TEACH__ === 'undefined' || __RAPIER_JXL_TEACH__ === true) &&
  globalThis.__RAPIER_JXL_REGION_LEXER === true;

const SMALL_REGION = 128;
const smallRegionsOnly = ({photoRects}, input) => Array.isArray(photoRects) && photoRects.length > 0 &&
  Number.isFinite(input?.width) && Number.isFinite(input?.height) &&
  photoRects.every(r => Math.max(r.width, r.height) < SMALL_REGION && r.width * r.height < input.width * input.height);
export async function runPhotoLadder(call) {
  const {policy, input, options, exact} = call, asked = options.effort ?? 3;
  const looks = policy.qualityLooks(input), release = holdCaptureMemory();
  let failed = false;
  try {
    let ladderLexer = null;
    const wholeLexer = asked === 6 && policy.lexer ? stillWholeLowLexer(asked, policy.lexer, id => { ladderLexer?.(id); }) : null;
    const wholePhotoRoute = {effort: asked, complete: false, ...(wholeLexer && !wholeLexer.seed && {lexer: wholeLexer})};
    const lexer = ((typeof __RAPIER_JXL_TEACH__ === 'undefined' || __RAPIER_JXL_TEACH__ === true) && regionLexer()) && asked <= 6 && policy.lexer ? stillWholeLowLexer(asked, policy.lexer, id => { ladderLexer?.(id); }) : null;
    const lexedBlocks = lexer && Object.assign((rows, width, height, opts) => {
      ladderLexer = opts.wholePhotoRoute?.onLexerEvaluated ?? null;
      return policy.regionPhotoFrameSteps(rows, width, height, {...opts, lexer});
    }, {lexed: true});
    const regionMemo = Object.assign(new Map(), {stillRegionSteps: policy.stillRegionSteps, letteredRegionSteps: policy.letteredRegionSteps, wholePhotoRoute, photoSearch: policy.photoSearch, onLexerEvaluated: call.coding?.onLexerEvaluated});
    const engine = {photoBlocks: policy.regionPhotoFrameSteps, ...(lexedBlocks && {lexedBlocks}), photoSearch: policy.photoSearch, photoScoreMemo: looks.scoreMemo, baseMemo: new Map(), regionMemo, wholePhotoRoute, pageRoute: {}};
    const level = regionPhotoLevel(asked === 7 && smallRegionsOnly(options, input) ? 6 : asked), candidates = [{...engine, photoBlockEffort: 4}];
    if (level >= 6) {
      if (level >= 9) candidates.push({look: looks.fine, ...engine, photoBlockEffort: 7});
      candidates.push({look: looks.fine, ...engine, photoBlockEffort: level === 8 ? 7 : level});
    }
    return await keepSmaller({...call, wholePhotoRoute}, candidates, exact);
  } catch (error) { failed = true; throw error; }
  finally { release(); try { looks.destroy(); } catch (error) { if (!failed) throw error; } }
}
