// Counts push-ups from one number per camera frame: how big your face looks
// to a phone lying under you. The face doubles in size when its distance
// halves, so ref / size is your height above the phone, as a fraction of
// your height with straight arms (calibrated at the start).
//
//   d = 1     arms straight (top)
//   d = 0.45  face at 45% of that height (deep enough, "normal")
//   d < 0.3   right above the phone
//
// Pure logic, no DOM: test/counter.test.mjs drives it with made-up traces.

export const DEPTH = { locker: 0.55, normal: 0.45, streng: 0.35 };

const DEFAULTS = {
  deep: DEPTH.normal, // must get at least this close
  top: 0.86,          // must come back at least this far up
  start: 0.78,        // below this a repetition has begun
  shallowMin: 0.7,    // a dip below this that never got deep is "too shallow"
  notTopMin: 0.62,    // rose past this, then went deep again: "not all the way up"
  highFrames: 3,      // ...for at least this many frames in a row (one jumpy frame is no rise)
  lostHighD: 0.65,    // face vanished above this on the way up: "top not seen"
  calibMs: 700,       // hold still this long with straight arms
  calibSpread: 0.06,  // how much the face size may wobble while holding (clean picture)
  calibGapMs: 300,    // a face missing this long while holding still is forgiven
  calibNoisy: 0.015,  // frame-to-frame jumps bigger than this: judge stillness by its drift
  calibDrift: 0.05,   // held still in a grainy picture: thirds of the hold agree this well
  lostCloseD: 0.6,    // face lost while this close: it is too close to see
  closeD: 0.2,        // what we assume then
  maxCloseMs: 4500,   // longer than that at the bottom: resting, not a rep
  lostFarMs: 1500,    // face lost on the way down (head turned): disarm
  idleMs: 6000,       // no face, or face far away, this long after reps: done
  farD: 1.5,          // further than this: kneeling or standing
  alpha: 0.55,        // smoothing of the face size
  // Until the first repetition counts, a wrong calibration (still walking to
  // your place, looking closely at the phone) is taken back:
  recalLostMs: 4000,  // face gone this long: calibrate anew when it is back
  recalStill: 0.1,    // "held still": the size stays within this share
  recalFarD: 1.18, recalFarMs: 2500,   // held still clearly above the "top"
  recalNearD: 0.84, recalNearMs: 5000, // held still clearly below it
};

function quantile(sorted, q) {
  const i = (sorted.length - 1) * q, lo = Math.floor(i), hi = Math.ceil(i);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (i - lo);
}

export function createCounter(opts = {}) {
  const o = { ...DEFAULTS, ...opts };

  // search: no face yet. calib: face held still. up/down/bottom: counting.
  // rest: something odd happened (long pause on the floor, head turned
  // away); nothing counts until you are back at the top.
  let phase = 'search';
  let calib = [];
  let calibProgress = 0;
  let ref = null;      // face size with straight arms
  let size = null;     // smoothed face size
  let d = null;        // current relative height
  let minD = 1, maxSince = 0, peakD = 1;
  let count = 0, rejected = 0;
  let lastSeen = null, lostSince = null, closeSince = null, farSince = null;
  let lostHigh = false; // at the bottom, then the face vanished on the way up
  let highRun = 0, roseHigh = false; // at the bottom: how long above notTopMin
  let recent = [];      // the last few raw sizes
  let path = [];        // the last few heights, to tell up from down
  let idleFired = false;
  let still = null;    // { s, t }: the size being held, and since when

  function restart() {
    phase = 'search'; calib = []; calibProgress = 0; ref = null; size = null; d = null;
    rejected = 0; lostSince = null; closeSince = null; farSince = null;
    recent = []; path = []; still = null; lostHigh = false; highRun = 0; roseHigh = false;
  }

  // Held still for long somewhere else than where "arms straight" was
  // measured, with nothing counted yet: then this is straight arms.
  function retake(t, ev) {
    if (!still || Math.abs(size / still.s - 1) > o.recalStill) { still = { s: size, t }; return; }
    const cur = ref / size;
    const need = cur > o.recalFarD ? o.recalFarMs : cur < o.recalNearD ? o.recalNearMs : Infinity;
    if (t - still.t < need) return;
    ref = size; d = 1; peakD = 1; minD = 1; phase = 'up'; rejected = 0;
    path = []; still = null; farSince = null; closeSince = null;
    lostHigh = false; highRun = 0; roseHigh = false;
    ev.push({ type: 'calibrated' });
  }

  function adaptRef() {
    // You were higher at the top than when we calibrated: move the top up,
    // half the way each time, so "deep" stays honest.
    if (peakD > 1.03 && peakD < 1.3) {
      const target = ref / peakD;
      ref = ref + (target - ref) / 2;
    }
  }

  function step(t, cur, ev) {
    d = cur;
    switch (phase) {
      case 'rest':
        if (d >= o.top) { phase = 'up'; peakD = d; }
        break;
      case 'up':
        if (d < o.start) { adaptRef(); phase = 'down'; minD = d; }
        else peakD = Math.max(peakD, d);
        break;
      case 'down':
        minD = Math.min(minD, d);
        if (d <= o.deep) {
          phase = 'bottom'; maxSince = d; highRun = 0; roseHigh = false; lostHigh = false;
          ev.push({ type: 'deep' });
        } else if (d >= o.top) {
          phase = 'up'; peakD = d;
          if (minD < o.shallowMin) { rejected++; ev.push({ type: 'shallow', rejected }); }
        }
        break;
      case 'bottom':
        highRun = d >= o.notTopMin ? highRun + 1 : 0;
        if (highRun >= o.highFrames) roseHigh = true;
        if (d <= o.deep) {
          // Down again without the top in between. If the face was out of
          // sight up there, say so: in poor light that is the usual reason.
          if (lostHigh) { rejected++; ev.push({ type: 'topUnseen', rejected }); }
          else if (roseHigh) { rejected++; ev.push({ type: 'notTop', rejected }); }
          maxSince = d; lostHigh = false; roseHigh = false; highRun = 0;
        } else {
          maxSince = Math.max(maxSince, d);
        }
        if (d >= o.top) {
          count++; phase = 'up'; peakD = d; lostHigh = false; roseHigh = false; highRun = 0;
          ev.push({ type: 'rep', count });
        }
        break;
    }
  }

  function checkIdle(t, ev) {
    if (idleFired || count === 0) return; // nothing done yet: wait for you
    const since = Math.min(lostSince ?? Infinity, farSince ?? Infinity);
    if (since !== Infinity && t - since >= o.idleMs) {
      idleFired = true;
      ev.push({ type: 'idle' });
    }
  }

  // The face was close and then got cut off by the frame's edge, or vanished:
  // too close to measure, so it is right above the phone.
  function atLens(t, ev) {
    if (phase === 'rest') return;
    closeSince = closeSince ?? t;
    if (t - closeSince > o.maxCloseMs) phase = 'rest';
    else step(t, o.closeD, ev);
  }

  // In a dark picture the face size jitters by several percent from frame to
  // frame even when you hold still. Then a hold is judged by whether it
  // drifts: the medians of its first, middle and last third must agree.
  // Grain jumps from frame to frame; a movement changes smoothly. So grain
  // is the typical jump between neighbouring frames, not the overall range.
  function grainy() {
    if (calib.length < 8) return false;
    const jumps = [];
    for (let i = 1; i < calib.length; i++) jumps.push(Math.abs(calib[i].s - calib[i - 1].s));
    const ss = calib.map(c => c.s).sort((a, b) => a - b);
    return quantile(jumps.sort((a, b) => a - b), 0.5) / quantile(ss, 0.5) >= o.calibNoisy;
  }

  function stillButGrainy() {
    if (calib.length < 15 || !grainy()) return false;
    const ss = calib.map(c => c.s).sort((a, b) => a - b);
    const mid = quantile(ss, 0.5);
    const n = calib.length, third = i => {
      const part = calib.slice(Math.floor((n * i) / 3), Math.floor((n * (i + 1)) / 3)).map(c => c.s).sort((a, b) => a - b);
      return quantile(part, 0.5);
    };
    const m = [third(0), third(1), third(2)];
    return (Math.max(...m) - Math.min(...m)) / mid < o.calibDrift;
  }

  // raw: face size this frame (any unit, as long as it is always the same),
  // or null when no face was found. clipped: the face box touches the frame's
  // edge, so raw is smaller than the face really is. Returns this frame's events.
  function update(t, raw, clipped = false) {
    const ev = [];

    if (phase === 'search' || phase === 'calib') {
      if (raw == null) {
        // a frame or two without the face is forgiven, a longer gap is not
        const lastT = calib.length ? calib[calib.length - 1].t : -Infinity;
        if (t - lastT > o.calibGapMs) { phase = 'search'; calib = []; calibProgress = 0; }
        return ev;
      }
      phase = 'calib';
      calib.push({ t, s: raw });
      while (calib.length > 1 && t - calib[0].t > o.calibMs) calib.shift();
      const ss = calib.map(c => c.s).sort((a, b) => a - b);
      // the odd frame at either end is left out: one bad frame does not spoil holding still
      const k = ss.length >= 8 ? 1 : 0;
      const spread = (ss[ss.length - 1 - k] - ss[k]) / ss[ss.length - 1 - k];
      const span = t - calib[0].t;
      const steady = spread <= o.calibSpread;
      if (!steady && calib.length >= 8 && !grainy()) {
        // moving, in a clean picture: start over from this frame
        calib = [{ t, s: raw }];
        calibProgress = 0;
        return ev;
      }
      // grainy: the window keeps sliding until the hold shows no drift
      const ready = steady || (span >= o.calibMs * 0.85 && stillButGrainy());
      calibProgress = Math.min(ready ? 1 : 0.9, span / (o.calibMs * 0.85));
      if (ready && calibProgress >= 1) {
        ref = quantile(ss, 0.5); size = ref; d = 1; peakD = 1;
        phase = 'up'; lastSeen = t;
        ev.push({ type: 'calibrated' });
      }
      return ev;
    }

    if (raw != null) {
      // the median of the last few sizes first: a single wild frame is dropped
      recent.push({ t, s: raw });
      while (recent.length > 3 || (recent.length && t - recent[0].t > 150)) recent.shift();
      const m = quantile(recent.map(r => r.s).sort((a, b) => a - b), 0.5);
      size = size == null ? m : size + o.alpha * (m - size);
      lastSeen = t; lostSince = null;
      const cur = ref / size;
      farSince = cur > o.farD ? (farSince ?? t) : null;
      if (clipped && cur <= o.lostCloseD) atLens(t, ev);
      else { closeSince = null; step(t, cur, ev); }
      path.push({ t, d });
      while (path.length > 1 && t - path[0].t > 200) path.shift();
      if (count === 0 && !clipped) retake(t, ev);
      else still = null;
    } else {
      still = null;
      lostSince = lostSince ?? t;
      // Lost while close and not on the way up: too close to see. Lost on
      // the way up is the picture's fault (poor light), not closeness.
      const rising = path.length > 1 && path[path.length - 1].d - path[0].d > 0.03;
      if (d != null && d <= o.lostCloseD && !(rising && closeSince == null)) atLens(t, ev);
      else if (phase === 'bottom') {
        // Deep enough was seen; the face left the picture. High up on the way
        // up, that is worth saying if the top is then missed. Either way wait
        // for it: seen at the top again, the repetition counts. Gone for good
        // (standing up), the set ends on its own after idleMs.
        if (d != null && d >= o.lostHighD) lostHigh = true;
      } else if (phase === 'down' && t - lostSince > o.lostFarMs) {
        phase = 'rest';
      }
    }

    if (count === 0 && lostSince != null && t - lostSince >= o.recalLostMs) restart();
    checkIdle(t, ev);
    return ev;
  }

  return {
    update,
    get state() {
      return { phase, d, count, rejected, calibProgress, ref, size, deep: o.deep, top: o.top, lostHigh };
    },
  };
}
