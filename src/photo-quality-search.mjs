// SPDX-License-Identifier: MIT
import {fault} from './fault.mjs';


export {photoTarget} from './photo-target.mjs';

export function meets(scores, target) {
  return target.ssimulacra2 === undefined || scores.ssimulacra2 >= target.ssimulacra2;
}
function margin(scores, target) {
  if (target.ssimulacra2 === undefined) return Infinity;
  const score = scores.ssimulacra2;
  if (!Number.isFinite(score)) throw fault('JXL_INPUT', 'score: finite number');
  return score - target.ssimulacra2;
}

export const PHOTO_RAISES = [0.15, 0.5, 1];
const RESCUE_FROM = 0.2, RESCUES = 2, RESCUE_PROBES = 2, DESCENTS = 4;
const FAR_FROM = 1, FAR_STEPS = 4, FAR_SECANTS = 2;
const farSettle = () => !((typeof __RAPIER_JXL_TEACH__ === 'undefined' || __RAPIER_JXL_TEACH__ === true) && globalThis.__RAPIER_JXL_FAR_SETTLE === false);
const SETTLES = [0.15, 0.5];

function searchStep(tried, pass, {low, high, aim, close, slope: initialSlope}) {
  const {q, m} = tried[tried.length - 1];
  if (pass && m < close) return {stop: true};
  const passes = tried.filter(t => t.m >= 0), fails = tried.filter(t => t.m < 0);
  const p = passes.length && passes.reduce((a, b) => b.q < a.q ? b : a), f = fails.length && fails.reduce((a, b) => b.q > a.q ? b : a);
  let next;
  if (p && f) {
    if (p.q - f.q < 0.02) return {stop: true};
    next = f.q + (aim - f.m) * (p.q - f.q) / (p.m - f.m);
    next = Math.min(p.q - 0.01, Math.max(f.q + 0.1, next));
  } else {
    const [a, b] = tried.length > 1 ? tried.slice(-2) : [null, null];
    const slope = a && b.q !== a.q ? Math.max(0.2, (b.m - a.m) / (b.q - a.q)) : (initialSlope ?? 0.8);
    const stepAim = !pass && initialSlope !== undefined ? Math.max(aim, 0.06) : aim;
    next = Math.max(low, Math.min(high, q + (stepAim - m) / slope));
    if (initialSlope !== undefined && !pass && next < q + 0.1 && q + 0.1 <= high) next = q + 0.1;
    if (next === q) return {stop: true};
  }
  return {next: Math.round(next * 100) / 100};
}

function marginDoubt(scores, target) {
  const d = scores.doubt;
  if (!d) return 0;
  let out = 0;
  if (target.ssimulacra2 !== undefined) out = Math.max(out, d.ssimulacra2 ?? 0);
  return out;
}

function undecided(tried, pass, options) {
  const doubtful = tried.map((t, i) => [t, i]).filter(([t]) => t.d > 0);
  if (!doubtful.length) return false;
  if (doubtful.some(([t]) => Math.abs(t.m) <= t.d)) return true;
  const key = r => r.stop ? 'stop' : String(r.next), base = key(searchStep(tried, pass, options)), last = tried.length - 1;
  for (let corner = 0; corner < 1 << Math.min(doubtful.length, 10); corner++) {
    const moved = tried.slice();
    doubtful.slice(0, 10).forEach(([t, i], k) => { moved[i] = {q: t.q, m: t.m + (corner >> k & 1 ? t.d : -t.d), d: t.d}; });
    if (key(searchStep(moved, moved[last].m >= 0 && pass, options)) !== base) return true;
  }
  return false;
}

function twoQualityStep(tried, {low, high, aim, close, slope: initialSlope}, T, best, nativeGap = null) {
  const packM = e => (e.scores.unifiedPackLook ?? e.scores.ssimulacra2) - T;
  const bothM = e => e.scores.ssimulacra2 - T;
  if (best && bothM({scores: best.scores}) < close) return {stop: true};
  const cert = tried.filter(e => e.certified && !e.scores.unifiedUpperBound);
  let natGap;
  if (cert.length) {
    const nearest = cert.reduce((a, b) => Math.abs(bothM(b)) < Math.abs(bothM(a)) ? b : a);
    natGap = Math.max(0, packM(nearest) - bothM(nearest));
  } else if (nativeGap !== null && Number.isFinite(nativeGap)) {
    natGap = Math.max(0, Math.min(0.25, nativeGap));
  } else {
    const est = T <= 86 ? 0.02 : T <= 90 ? 0.03 : 0.035;
    natGap = Math.min(est, Math.max(0, close - aim - 0.004));
  }
  const em = e => e.certified ? bothM(e) : packM(e) - natGap;
  const stepAim = best ? aim : Math.max(aim, Math.min(close * (cert.length ? 0.72 : 0.65), aim + (cert.length ? 0.025 : 0.02)));
  const maxCertFailQ = cert.reduce((m, e) => bothM(e) < 0 && e.q > m ? e.q : m, -Infinity);
  const minCertPassQ = cert.reduce((m, e) => bothM(e) >= 0 && e.q < m ? e.q : m, Infinity);
  const isPass = e => e.certified ? bothM(e) >= 0 : (e.q > maxCertFailQ && (e.q >= minCertPassQ || em(e) >= 0));
  const passes = tried.filter(isPass);
  const fails = tried.filter(e => !isPass(e));
  const p = passes.length ? passes.reduce((a, b) => b.q < a.q || (b.q === a.q && b.certified) ? b : a) : null;
  const fCandidates = p ? fails.filter(e => e.q < p.q) : fails;
  const f = fCandidates.length ? fCandidates.reduce((a, b) => b.q > a.q || (b.q === a.q && b.certified) ? b : a) : null;
  const secant = (qA, mA, qB, mB, targetAim) => {
    const dq = qB - qA, dm = mB - mA;
    if (Math.abs(dq) >= 1.0 && dm > 0.05 && T + mA < 99.2 && T + mB < 99.2 && T + targetAim < 99.2) {
      const pA = Math.log(100 - (T + mA)), pB = Math.log(100 - (T + mB)), pT = Math.log(100 - (T + targetAim));
      if (pA - pB > 1e-6) return qA + (pT - pA) * dq / (pB - pA);
    }
    return qA + (targetAim - mA) * dq / dm;
  };
  let next;
  if (p && f) {
    if (p.q - f.q < 0.02) return p.certified ? {stop: true} : {next: p.q};
    const mP = em(p), mF = em(f), s = (mP - mF) / (p.q - f.q);
    next = s > 0.1 ? secant(f.q, mF, p.q, mP, stepAim) : (f.q + p.q) / 2;
    const localStep = (anchor, mAnchor, side, isRight) => {
      let peer = null;
      for (const c of side) {
        if (c === anchor) continue;
        const d = isRight ? c.q - anchor.q : anchor.q - c.q;
        const minD = anchor.certified && c.certified ? 0.025 : 0.055;
        if (d < minD) continue;
        if (!peer || (anchor.certified && c.certified && !peer.certified)
          || ((c.certified === peer.certified || !anchor.certified) && d < Math.abs(peer.q - anchor.q))) peer = c;
      }
      if (!peer) return null;
      const locS = (em(peer) - mAnchor) / (peer.q - anchor.q);
      if (!(locS > 0.2 && locS <= 4.0)) return null;
      const cand = anchor.q + (stepAim - mAnchor) / locS;
      return cand > f.q && cand < p.q ? cand : null;
    };
    if (Math.abs(mF) > Math.max(0.5, Math.abs(mP) * 3)) {
      const loc = localStep(p, mP, passes, true);
      if (loc !== null) next = loc;
    } else if (Math.abs(mP) > Math.max(0.5, Math.abs(mF) * 3)) {
      const loc = localStep(f, mF, fails, false);
      if (loc !== null) next = loc;
    }
    if (!p.certified && mP < stepAim && s > 0.1) {
      next = Math.min(high, Math.min(p.q + 0.5, Math.max(p.q, next)));
    } else if (!p.certified && next >= p.q - 0.005) {
      next = p.q;
    } else {
      const minStep = mF >= -0.15 ? 0.01 : Math.min(0.1, Math.max(0.01, (p.q - f.q) * 0.2));
      next = Math.min(p.q - 0.01, Math.max(f.q + minStep, next));
    }
  } else {
    const ordered = tried.slice().sort((a, b) => a.q - b.q);
    const allFail = !p;
    const ref = allFail ? ordered[ordered.length - 1] : p;
    let other = null;
    if (ref.certified) {
      for (const cand of cert) {
        if (cand === ref) continue;
        const dCand = Math.abs(ref.q - cand.q), dCur = other ? Math.abs(ref.q - other.q) : 0;
        if (dCand >= 0.025 && (!other || dCand < dCur)) other = cand;
      }
    }
    if (!other) {
      for (const cand of ordered) {
        if (cand === ref) continue;
        const dCand = Math.abs(ref.q - cand.q), dCur = other ? Math.abs(ref.q - other.q) : 0;
        if (!other || (dCur < 0.055 && dCand > dCur) || (dCand >= 0.055 && (dCur < 0.055 || dCand < dCur))) other = cand;
      }
    }
    const mRef = em(ref);
    if (other && ref.q !== other.q) {
      let rawSlope = (mRef - em(other)) / (ref.q - other.q);
      if (allFail && ref.certified && !other.certified && ref.q - other.q > 0.15) {
        for (const c of cert) {
          if (c === ref || ref.q - c.q < 0.02 || ref.q - c.q >= ref.q - other.q) continue;
          const loc = (mRef - em(c)) / (ref.q - c.q);
          if (loc > 0.15 && loc < rawSlope) rawSlope = Math.max(0.35, loc);
        }
      }
      if (rawSlope > 0.15 && rawSlope <= 4.0) {
        if (allFail && ref.q - other.q >= 1.0 && mRef < -0.15) next = secant(other.q, em(other), ref.q, mRef, stepAim);
        else next = ref.q + (stepAim - mRef) / rawSlope;
      } else {
        const s = rawSlope > 4.0 ? 4.0 : !allFail && rawSlope > 0.02 ? 0.15 : Math.max(0.2, initialSlope ?? 0.8);
        next = ref.q + (stepAim - mRef) / s;
      }
    } else {
      next = ref.q + (stepAim - mRef) / Math.max(0.2, initialSlope ?? 0.8);
    }
    next = Math.max(low, Math.min(high, next));
    if (allFail) {
      const minUp = mRef > -0.15 ? 0.02 : 0.1;
      if (ref.q < high && next < ref.q + minUp) next = Math.min(high, ref.q + minUp);
    } else if (!ref.certified && mRef < stepAim) {
      next = Math.min(high, Math.min(ref.q + 0.5, Math.max(ref.q, next)));
    } else if (!ref.certified && next >= ref.q - 0.005) {
      next = ref.q;
    } else if (ref.q > low && next > ref.q - 0.01) {
      next = Math.max(low, ref.q - 0.01);
    }
  }
  const rounded = Math.max(low, Math.min(high, Math.round(next * 100) / 100));
  if (tried.some(e => e.q === rounded && e.certified)) {
    if (p && !p.certified && !best) return {next: p.q};
    if (p && f && p.q - f.q >= 0.02) {
      const mid = Math.round((f.q + p.q) * 50) / 100;
      if (mid > f.q && mid < p.q && !tried.some(e => e.q === mid && e.certified)) return {next: mid};
    }
    return {stop: true};
  }
  return {next: rounded};
}

export function* qualitySteps(imageAt, target, {start = 85, probes = 8, low = 20, high = 99.99, aim = 0.05, lastAim = aim, close = 0.12, slope, targetDoubt = null, initial = null, first = null, measureSteps = null, measurePairSteps = null, pairDelta = null, nativeGap = null, seen = null, settle = Infinity, noRaise = false} = {}) {
  const want = {ssimulacra2: target.ssimulacra2 !== undefined, butteraugli: false}, tried = [];
  const twoQuality = !((typeof __RAPIER_JXL_TEACH__ === 'undefined' || __RAPIER_JXL_TEACH__ === true) && globalThis.__RAPIER_JXL_TWO_QUALITY === false);
  const useTwo = twoQuality && typeof measurePairSteps === 'function' && target.ssimulacra2 !== undefined && probes >= 3 && !targetDoubt;
  const options = {low, high, aim, close, ...(slope !== undefined && {slope})};
  const targetBound = () => targetDoubt ? marginDoubt({doubt: targetDoubt}, target) : 0;
  const view = () => tried.map(t => ({q: t.q, m: margin(t.scores, target), d: (t.exact ? 0 : marginDoubt(t.scores, target)) + targetBound()}));
  let q = start, best = null, bestObserved = null, stopped = false, reads = 0;
  const hadInitial = !!initial;
  const read = measureSteps ?? function* (image, want) { return {scores: yield {measure: image, want}}; };
  const hitOf = (q, sc, out) => ({quality: q, scores: sc, ...(out && {output: out})});
  const remember = (quality, scores) => {
    if (!bestObserved || margin(scores, target) > margin(bestObserved, target))
      bestObserved = {quality, ...Object.fromEntries(Object.keys(target).map(key => [key, scores[key]]))};
  };
  const settleProbe = function* (idx) {
    const entry = tried[idx];
    if (!entry || entry.exact) return;
    const again = yield* read(yield* imageAt(entry.q), {...want, exact: true}, {quality: entry.q});
    tried[idx] = {q: entry.q, scores: again.scores, exact: true};
    seen?.set(entry.q, again);
    remember(entry.q, again.scores);
    if (best && best.quality === entry.q) {
      const out = again.output ?? best.output;
      best = meets(again.scores, target) ? hitOf(entry.q, again.scores, out) : null;
    }
  };
  const settleStep = function* (pass) {
    for (let k = tried.length - 1; k >= 0; k--) if (!tried[k].exact && undecided(view(), pass, options)) yield* settleProbe(k);
    if (targetBound() > 0 && undecided(view(), pass, options)) yield {exactTarget: true};
    for (let k = tried.length - 1; k >= 0; k--) if (!tried[k].exact && undecided(view(), pass, options)) yield* settleProbe(k);
  };
  const wantCert = useTwo ? {...want, twoQuality: true} : want;
  const recordCertified = (cq, scores) => {
    const idx = tried.findIndex(t => t.q === cq);
    const entry = {q: cq, scores, exact: !scores.doubt, certified: true};
    if (idx >= 0) tried[idx] = entry;
    else tried.push(entry);
  };
  for (let i = 0; i < probes; i++) {
    if (useTwo ? tried.some(t => t.q === q && t.certified) : tried.some(t => t.q === q)) { stopped = true; break; }
    options.aim = i === probes - 2 ? lastAim : aim;
    const known = !i && initial?.scores && initial.quality === q ? initial : null, kept = known ? null : seen?.get(q);
    if (useTwo && !i && !known && !kept) {
      const delta = pairDelta !== null ? pairDelta : Math.max(0.9, Math.min(2.95, Math.round((100 - q) * 30) / 100));
      let q2 = Math.round((q + delta) * 100) / 100;
      if (q2 > high || q2 < low) q2 = Math.round((q - delta) * 100) / 100;
      q2 = Math.max(low, Math.min(high, q2));
      if (Math.abs(q2 - q) >= 0.05 && !seen?.get(q2)) {
        let img1 = yield* imageAt(q), img2 = yield* imageAt(q2);
        reads++;
        const [obs1, obs2] = yield* measurePairSteps(img1, img2, wantCert, {qualities: [q, q2]});
        for (const [pq, obs, img] of [[q, obs1, img1], [q2, obs2, img2]]) {
          const cert = !obs.scores.unifiedPackageOnly;
          tried.push({q: pq, scores: obs.scores, exact: true, certified: cert});
          if (cert) {
            seen?.set(pq, obs);
            remember(pq, obs.scores);
            if (meets(obs.scores, target) && (!best || pq < best.quality)) best = hitOf(pq, obs.scores, obs.output);
          }
          if (pq === q && first && cert) Object.assign(first, {quality: pq, image: img, scores: obs.scores});
        }
        img1 = img2 = null;
        const step = twoQualityStep(tried, options, target.ssimulacra2, best, nativeGap);
        if (step.stop) { stopped = true; break; }
        q = step.next;
        continue;
      }
    }
    let image = known ? known.image : kept ? null : yield* imageAt(q);
    const early = i === probes - 1 && best && target.ssimulacra2 !== undefined && !targetDoubt && tried.every(t => t.exact);
    if (!known && !kept) reads++;
    let observed = known ?? kept ?? (yield* read(image, early ? {...wantCert, minScore: target.ssimulacra2} : wantCert, {quality: q}));
    if (!known && !kept && !(early && !meets(observed.scores, target))) seen?.set(q, observed);
    let scores = observed.scores, output = observed.output, pass = meets(scores, target);
    if (useTwo) recordCertified(q, scores);
    else tried.push({q, scores, exact: !scores.doubt});
    if (!useTwo && undecided(view(), pass, options)) {
      if (scores.doubt) {
        reads++;
        observed = yield* read(image ??= yield* imageAt(q), {...want, exact: true}, {quality: q});
        scores = observed.scores; output = observed.output; pass = meets(scores, target);
        tried[tried.length - 1] = {q, scores, exact: true};
        seen?.set(q, observed);
      }
      if (targetBound() > 0 && undecided(view(), pass, options)) { yield {exactTarget: true}; pass = meets(scores, target); }
      for (let k = tried.length - 2; k >= 0; k--) if (!tried[k].exact && undecided(view(), pass, options)) {
        reads++;
        const again = yield* read(yield* imageAt(tried[k].q), {...want, exact: true}, {quality: tried[k].q});
        tried[k] = {q: tried[k].q, scores: again.scores, exact: true};
        seen?.set(tried[k].q, again);
      }
    }
    if (!i && first) Object.assign(first, {quality: q, image: image ?? (yield* imageAt(q)), scores});
    remember(q, scores);
    if (pass && (!best || q < best.quality)) best = hitOf(q, scores, output);
    image = observed = output = initial = null;
    const step = useTwo ? twoQualityStep(tried, options, target.ssimulacra2, best, nativeGap) : searchStep(view(), pass, options);
    if (step.stop) { stopped = true; break; }
    q = step.next;
  }
  if (useTwo && !best) {
    const uncertPass = tried.filter(t => !t.certified && meets(t.scores, target)).reduce((a, b) => !a || b.q < a.q ? b : a, null);
    if (uncertPass) {
      reads++;
      const observed = yield* read(yield* imageAt(uncertPass.q), wantCert, {quality: uncertPass.q});
      seen?.set(uncertPass.q, observed);
      remember(uncertPass.q, observed.scores);
      recordCertified(uncertPass.q, observed.scores);
      if (meets(observed.scores, target)) best = hitOf(uncertPass.q, observed.scores, observed.output);
    }
  }
  let earlier = null;
  const settleBest = function* (lim) {
    const idx = tried.findIndex(t => t.q === best.quality);
    const bound = (idx >= 0 ? (tried[idx].exact ? 0 : marginDoubt(best.scores, target)) : marginDoubt(best.scores, target)) + targetBound();
    if (bound > 0 && Math.abs(margin(best.scores, target) - lim) <= bound) {
      if (idx >= 0) yield* settleProbe(idx);
      else { const again = yield* read(yield* imageAt(best.quality), {...want, exact: true}, {quality: best.quality}); best = meets(again.scores, target) ? hitOf(best.quality, again.scores, again.output ?? best.output) : null; }
      if (targetBound() > 0 && best && Math.abs(margin(best.scores, target) - lim) <= targetBound()) yield {exactTarget: true};
    }
  };
  if (!stopped && probes > RESCUE_PROBES && settle === Infinity && best && tried.some(t => !meets(t.scores, target) && t.q < best.quality)) yield* settleBest(RESCUE_FROM);
  if (!stopped && probes > RESCUE_PROBES && settle === Infinity && best && margin(best.scores, target) >= RESCUE_FROM && tried.some(t => !meets(t.scores, target) && t.q < best.quality)) {
    for (let k = 0; k < RESCUES; k++) {
      options.aim = aim;
      if (!useTwo) yield* settleStep(meets(tried[tried.length - 1].scores, target));
      const last = tried[tried.length - 1], step = useTwo ? twoQualityStep(tried, options, target.ssimulacra2, best, nativeGap) : searchStep(view(), meets(last.scores, target), options);
      if (step.stop || !(step.next < best.quality)) break;
      reads++;
      const observed = yield* read(yield* imageAt(step.next), {...wantCert, exact: true}, {quality: step.next});
      seen?.set(step.next, observed);
      remember(step.next, observed.scores);
      if (useTwo) recordCertified(step.next, observed.scores);
      else tried.push({q: step.next, scores: observed.scores, exact: true});
      if (!meets(observed.scores, target)) continue;
      earlier ??= best;
      best = hitOf(step.next, observed.scores, observed.output);
      if (margin(observed.scores, target) < options.close) break;
    }
  }
  if (!stopped && probes > RESCUE_PROBES && settle === Infinity && best && margin(best.scores, target) >= RESCUE_FROM && !tried.some(t => !meets(t.scores, target) && t.q < best.quality)) {
    for (let k = 0; k < DESCENTS; k++) {
      options.aim = aim;
      if (!useTwo) yield* settleStep(meets(tried[tried.length - 1].scores, target));
      const last = tried[tried.length - 1], step = useTwo ? twoQualityStep(tried, options, target.ssimulacra2, best, nativeGap) : searchStep(view(), meets(last.scores, target), options);
      if (step.stop || !(step.next < best.quality)) break;
      reads++;
      const observed = yield* read(yield* imageAt(step.next), {...wantCert, exact: true}, {quality: step.next});
      seen?.set(step.next, observed);
      remember(step.next, observed.scores);
      if (useTwo) recordCertified(step.next, observed.scores);
      else tried.push({q: step.next, scores: observed.scores, exact: true});
      if (!meets(observed.scores, target)) break;
      earlier ??= best;
      best = hitOf(step.next, observed.scores, observed.output);
      if (margin(observed.scores, target) < options.close) break;
    }
  }
  if (farSettle() && !stopped && settle === Infinity && best && best.scores.unifiedJod !== undefined && margin(best.scores, target) >= FAR_FROM) {
    let from = Math.max(-Infinity, ...tried.filter(t => !meets(t.scores, target) && t.q < best.quality).map(t => t.q));
    for (let k = 0; Number.isFinite(from) && k < FAR_STEPS && margin(best.scores, target) >= FAR_FROM; k++) {
      const q = Math.round((from + best.quality) * 50) / 100;
      if (!(q > from && q < best.quality)) break;
      reads++;
      const observed = yield* read(yield* imageAt(q), {...wantCert, exact: true, ...(target.ssimulacra2 !== undefined && {minScore: target.ssimulacra2})}, {quality: q});
      remember(q, observed.scores);
      if (useTwo) recordCertified(q, observed.scores);
      else tried.push({q, scores: observed.scores, exact: true});
      if (meets(observed.scores, target)) { seen?.set(q, observed); best = hitOf(q, observed.scores, observed.output); }
      else from = q;
    }
    for (let k = 0; Number.isFinite(from) && k < FAR_SECANTS && margin(best.scores, target) >= RESCUE_FROM; k++) {
      const miss = tried.filter(t => t.q === from).at(-1), lo = miss ? margin(miss.scores, target) : NaN, hi = margin(best.scores, target);
      if (!(hi > lo)) break;
      const q = Math.round(Math.min(best.quality - 0.05, Math.max(from + 0.05, from + (aim - lo) * (best.quality - from) / (hi - lo))) * 100) / 100;
      if (!(q > from && q < best.quality)) break;
      const observed = yield* read(yield* imageAt(q), {...want, exact: true, ...(target.ssimulacra2 !== undefined && {minScore: target.ssimulacra2})}, {quality: q});
      remember(q, observed.scores);
      tried.push({q, scores: observed.scores, exact: true});
      if (meets(observed.scores, target)) { seen?.set(q, observed); best = hitOf(q, observed.scores, observed.output); }
      else from = q;
    }
  }
  if ((typeof __RAPIER_JXL_TEACH__ === 'undefined' || __RAPIER_JXL_TEACH__ === true)) { const taught = (typeof globalThis.__RAPIER_JXL_TEACH === 'function' ? globalThis.__RAPIER_JXL_TEACH : null); if (taught) taught({decision: 'quality-search', target: target.ssimulacra2 ?? null, reads, hadInitial, probes: tried.map(t => [t.q, t.scores.ssimulacra2 ?? null])}); }
  if (best && Number.isFinite(settle)) yield* settleBest(settle);
  if (best && margin(best.scores, target) >= settle) {
    const start = Math.max(-Infinity, ...tried.filter(t => !meets(t.scores, target) && t.q < best.quality).map(t => t.q));
    for (const t of SETTLES) {
      const q = Math.round((start + (best.quality - start) * t) * 100) / 100;
      if (!(q > start && q < best.quality)) continue;
      const observed = yield* read(yield* imageAt(q), {...want, exact: true, ...(target.ssimulacra2 !== undefined && {minScore: target.ssimulacra2})}, {quality: q});
      remember(q, observed.scores);
      tried.push({q, scores: observed.scores, exact: true});
      if (meets(observed.scores, target)) { seen?.set(q, observed); best = hitOf(q, observed.scores, observed.output); break; }
    }
    let from = low, failed = false;
    for (const probe of tried) if (!meets(probe.scores, target) && probe.q >= from && probe.q < best.quality) {
      from = probe.q; failed = true;
    }
    while (margin(best.scores, target) >= settle) {
      const middle = Math.round((from + best.quality) * 50) / 100;
      const q = middle > from && middle < best.quality ? middle : failed ? NaN : from;
      if (!(q >= low && q < best.quality)) break;
      const observed = yield* read(yield* imageAt(q), {...want, exact: true, ...(target.ssimulacra2 !== undefined && {minScore: target.ssimulacra2})}, {quality: q});
      remember(q, observed.scores);
      if (meets(observed.scores, target)) { seen?.set(q, observed); best = hitOf(q, observed.scores, observed.output); }
      else { from = q; failed = true; }
    }
  }
  if (!best && noRaise) {
    const lowTop = Math.max(...tried.map(t => margin(t.scores, target) - (t.exact ? 0 : marginDoubt(t.scores, target))));
    for (let k = 0; k < tried.length; k++) {
      if (!tried[k].exact && margin(tried[k].scores, target) + marginDoubt(tried[k].scores, target) >= lowTop) yield* settleProbe(k);
    }
    if (best) return {...best, bestObserved, ...(earlier && {earlier})};
    const top = tried.reduce((a, b) => margin(b.scores, target) > margin(a.scores, target) ? b : a);
    return {quality: top.q, scores: top.scores, bestObserved};
  }
  if (!best) {
    let top = tried.reduce((a, b) => b.q > a.q ? b : a);
    let from = top.q;
    if (slope !== undefined) {
      const topIdx = tried.indexOf(top), bound = (top.exact ? 0 : marginDoubt(top.scores, target)) + targetBound();
      const climbAt = m => m > -1.0 ? Math.min(high, Math.round((from + Math.max(0.15, (0.05 - m) / slope)) * 100) / 100) : NaN;
      const mMid = margin(top.scores, target);
      if (bound > 0 && !Object.is(climbAt(mMid - bound), climbAt(mMid + bound))) {
        if (topIdx >= 0) { yield* settleProbe(topIdx); top = tried[topIdx]; }
        if (targetBound() > 0 && !Object.is(climbAt(margin(top.scores, target) - targetBound()), climbAt(margin(top.scores, target) + targetBound()))) yield {exactTarget: true};
      }
      if (!best) {
        const topM = margin(top.scores, target);
        if (topM > -1.0) {
          const q = climbAt(topM);
          if (q > from && q < high) {
            const observed = yield* read(yield* imageAt(q), {...want, exact: true}, {quality: q});
            remember(q, observed.scores);
            if (meets(observed.scores, target)) best = hitOf(q, observed.scores, observed.output);
            else from = q;
          }
        }
      }
    }
    if (!best) for (const t of PHOTO_RAISES) {
      const q = t < 1 ? Math.round((from + (high - from) * t) * 100) / 100 : high;
      if (t < 1 && !(q > from && q < high)) continue;
      const observed = yield* read(yield* imageAt(q), {...want, exact: true}, {quality: q});
      remember(q, observed.scores);
      if (t === 1 || meets(observed.scores, target)) { best = hitOf(q, observed.scores, observed.output); break; }
    }
  }
  return {...best, bestObserved, ...(earlier && {earlier})};
}


