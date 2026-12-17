// SPDX-License-Identifier: MIT
import {DECODER_SNAPSHOT} from '../decoder-setting.mjs';
import {runCaptureUsing, finished} from './run-capture.mjs';
import {resultFacts} from './result-reference.mjs';
import {capturePhotoRunner} from './capture-photo-runner.mjs';
export {prepareCapturePhoto} from './capture-photo-runner.mjs';
import {CAPTURE_TOOLS_LEAN, encodeCaptureSteps, CAPTURE_BASE, CAPTURE_LEVEL, CAPTURE_TOOLS, LEVELS, markCaptureExact} from '../capture-codec.mjs';
import {inspectPixels} from '../lossless.mjs';
import {screenLike} from '../screen-samples.mjs';
import {transformRanking} from '../capture-trees.mjs';
import {setRegionFrameHook} from '../capture-photo.mjs';
import {qualityLooks} from '../photo-region-search.mjs';
import {regionPhotoFrameSteps, regionLexerFrameBytes} from '../photo-rgb.mjs';
import {seedLexer} from '../visual-lexer-plan.mjs';
import {fileStage} from '../capture-file-stage.mjs';
import {SHARED_PHOTO_SEARCH as search} from '../photo-plane-measured.mjs';
import {runPhotoLadder} from './capture-photo-ladder.mjs';
import {wholePhotoOutputSteps} from './whole-photo.mjs';
import {encodeStillRegionSteps, encodeWholeStillSteps} from './capture-region-still.mjs';
import {pagePicture, letteredFound} from './page-route.mjs';
import {landedLetteredSteps} from './lettered-landed.mjs';
import {rebuiltPhotoOutputMeasure} from './rebuilt-photo-output-measure.mjs';
import {MEASURED_EFFORT} from '../effort-level.mjs';
import {measuredLook} from '../photo-quality-table.mjs';
import {stillWholeLowCaptureSteps, prepareStillWholeLow} from './still-whole-low.mjs';


const floorFrame = options => !!options.floorImage;
if ((typeof __RAPIER_JXL_TEACH__ === 'undefined' || __RAPIER_JXL_TEACH__ === true)) setRegionFrameHook(regionLexerFrameBytes);
function* letteredRegionSteps(data, width, height, {effort, readingIntent, colorSpace = 'srgb', signal}) {
  if (colorSpace !== 'srgb' || !(readingIntent > 0 && readingIntent < 1) || effort < MEASURED_EFFORT) return null;
  const codec = {effort, quality: readingIntent * 100, colorSpace};
  if (pagePicture(data, width, height, codec)) return null;
  const found = letteredFound({data, width, height, colorSpace}, codec);
  if (!found) return null;
  return yield* landedLetteredSteps({data, width, height}, found, codec, readingIntent, signal, {directBase: true});
}

const BROAD_PREDS = /* @__PURE__ */ Object.freeze([5, 3, 6, 1, 2, 4, 13, 0]);
const PRECISE_PREDS = /* @__PURE__ */ Object.freeze([5, 3, 6, 1, 2, 4, 7, 8, 9, 10, 11, 12, 13, 0]);
const SMALL_LEARN = /* @__PURE__ */ Object.freeze({charge: 0, predictors: PRECISE_PREDS, bins: 255, nodes: 255, clustered: false});
function losslessExactLevel(effort, ranked, estimate, pixels) {
  const [first, second] = ranked;
  const set = (rcts, learn) => ({rcts: [...new Set(rcts)], learn: {...learn, leaf: true, small: SMALL_LEARN, retainWeighted: true}});
  const five = {samples: 32768, nodes: 127}, six = {samples: 65536, nodes: 169};
  const seven = {samples: 196608, nodes: 1023, bins: 64, charge: 8, predictors: BROAD_PREDS};
  const steered = {clustered: true, histBase: 38, histSym: 4.2, samples: 262144, nodes: 1407, predictors: PRECISE_PREDS, bins: 96, charge: 5, leafBits: 20, clusters: 82};
  const eight = {samples: 131072, nodes: 575, predictors: PRECISE_PREDS, bins: 128, charge: 8, clustered: true, clusters: 80, histBase: 38, histSym: 4.2};
  const nine = {...eight, samples: 393216, nodes: 1919, bins: 192, charge: 4, leafBits: 18, clusters: 84};
  const learnSets = effort >= 9 ? [set([first], nine), set([first], {...seven, samples: 262144}), set([first, second], eight), set([first], seven)]
    : effort === 8 ? (pixels > 196608 && !(estimate * 8 >= 16 * pixels)
      ? [set([first], steered), ...(second !== first ? [set([second], steered)] : []), set([first], seven)]
      : [set([first], {...seven, samples: 262144}), set([first, second], eight), set([first], seven)])
    : effort === 7 ? [set([first], seven), set([first], six)]
    : [set([first], six), set([first], five)];
  return {...LEVELS[3], lane: false, channelsToo: false, ans: true, trees: 'learned', references: true, noRuns: true,
    fixedFallback: true, needs: ['trees', 'ans'], floor: false, patches: false, patchesAbove: false, routes: 'one',
    fineTiles: false, compareTiles: false, finerTiles: false, estimate, treeContexts: effort >= 7, gate: 2, learnSets};
}

function makeExactSteps(tools) {
  return function* exactSteps(data, width, height, options = {}) {
    const base = yield* encodeCaptureSteps(data, width, height, options);
    const effort = options.effort ?? 3;
    if ((options.maxError ?? 0) !== 0 || effort < MEASURED_EFFORT || (options.colorSpace ?? 'srgb') !== 'srgb' ||
        options[CAPTURE_BASE] || options[CAPTURE_LEVEL] ||
        !(data instanceof Uint8Array || data instanceof Uint8ClampedArray)) return base;
    if (screenLike(data, width, height)) return base;
    const shape = inspectPixels(data, width, height);
    if (shape.palette || shape.colour !== 3) return base;
    const ranked = transformRanking(data, width, height);
    const pixels = width * height, estimate = ranked.bits * pixels / 8;
    const level = losslessExactLevel(effort, ranked, estimate, pixels);
    const alt = yield* encodeCaptureSteps(data, width, height, {
      colorSpace: 'srgb', effort: 3, maxError: 0, signal: options.signal,
      [CAPTURE_TOOLS]: tools, [CAPTURE_LEVEL]: level,
    });
    return alt && alt.length < base.length ? markCaptureExact(alt) : base;
  };
}

const policy = {qualityLooks, lexer: seedLexer, stillRegionSteps: encodeStillRegionSteps, letteredRegionSteps, regionPhotoFrameSteps: (rows, width, height, options) =>
  fileStage('photo-frame', () => regionPhotoFrameSteps(rows, width, height, {...options, photoSearch: search}), bytes => bytes,
    options.photoAdmission, floorFrame(options)), photoSearch: search};
const wholePhoto = Object.assign(function* (data, width, height, options) {
  if (!options.photoCrops?.length && (options.colorSpace ?? 'srgb') === 'srgb' &&
      options.effort >= MEASURED_EFFORT && options.readingIntent > 0 && options.readingIntent <= 0.98 + 1e-12) {
    const out = yield* encodeWholeStillSteps(data, width, height, options);
    if (out) return out;
  }
  return yield* wholePhotoOutputSteps(data, width, height, {...options, maxPixels: width * height}, rebuiltPhotoOutputMeasure);
}, {unified: true});

export function captureRunner(tools = CAPTURE_TOOLS_LEAN, backend = {}) {
  const measuredBackend = {...backend, exactSteps: backend.exactSteps ?? makeExactSteps(tools), answerer(coding, pixels, ran) {
    const provided = backend.answerer?.(coding, pixels, ran);
    if ((coding.photoBlockEffort ?? coding.effort ?? 3) < 4) return provided;
    return Promise.resolve(provided).then(answer => {
      const pending = new Set();
      return Object.assign(value => {
        if (value.photoOutput !== true) return answer?.(value) ?? null;
        const promise = Promise.resolve(value.await);
        pending.add(promise);
        promise.then(() => pending.delete(promise), () => pending.delete(promise));
        return promise;
      }, {options: answer?.options, async retire() {
        let failed = false, failure;
        try { await answer?.retire?.(); } catch (error) { failed = true; failure = error; }
        await Promise.allSettled(pending);
        if (failed) throw failure;
      }});
    });
  }};
  const wholeLow = backend.wholeLow ?? stillWholeLowCaptureSteps;
  const prepLow = backend.prepareWholeLow ?? prepareStillWholeLow;
  return capturePhotoRunner(tools, measuredBackend, async ({input, options, hooks, coding, photo, exact}) => {
    const asked = options.effort ?? 3, hasSnap = !!(options.fidelity && DECODER_SNAPSHOT in options.fidelity);
    const ownWholePhoto = hasSnap ? Object.assign((data, width, height, opts) => wholePhoto(data, width, height, {...opts, [DECODER_SNAPSHOT]: options.fidelity[DECODER_SNAPSHOT]}), {unified: true}) : wholePhoto;
    const look = asked >= MEASURED_EFFORT && coding.readingIntent !== undefined ? measuredLook(coding.readingIntent) : undefined;
    const activeLow = backend.enableWholeLow !== false ? wholeLow : null;
    if (activeLow && asked >= 3 && asked < MEASURED_EFFORT && coding.readingIntent !== undefined && !(input?.data && pagePicture(input.data, input.width, input.height, {effort: asked, quality: coding.readingIntent * 100}))) await prepLow(hooks.signal);
    const customPolicy = backend.lexer ? {...policy, lexer: backend.lexer} : policy;
    const lowLexer = asked >= 4 && asked < MEASURED_EFFORT ? backend.lexer ?? null : null;
    const onLexerEvaluated = asked >= 4 && asked <= 6 ? id => { if (typeof id === 'string' && id) resultFacts(options, {lexer: id}); } : undefined;
    coding = {...coding, photoSearch: search, wholePhoto: ownWholePhoto, ...(activeLow && {wholeLow: activeLow}),
      ...(lowLexer && {lexer: lowLexer}), ...(onLexerEvaluated && {onLexerEvaluated}), ...(look !== undefined && {readingLook: look})};
    if (asked < MEASURED_EFFORT)
      return runCaptureUsing(input, options, hooks, coding, photo);
    return runPhotoLadder({policy: customPolicy, input, options, hooks, coding, photo, exact,
      runCaptureUsing, finished});
  });
}
