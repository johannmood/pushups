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
  calibMs: 700,       // hold still this long with straight arms
  calibSpread: 0.08,  // how much the face size may wobble while holding
  lostCloseD: 0.6,    // face lost while this close: it is too close to see
  closeD: 0.2,        // what we assume then
  maxCloseMs: 4500,   // longer than that at the bottom: resting, not a rep
  lostFarMs: 1500,    // face lost mid-rep (head turned): disarm
  idleMs: 6000,       // no face, or face far away, this long after reps: done
  farD: 1.5,          // further than this: kneeling or standing
  alpha: 0.55,        // smoothing of the face size
};

function median(xs) {
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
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
  let idleFired = false;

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
          phase = 'bottom'; maxSince = d;
          ev.push({ type: 'deep' });
        } else if (d >= o.top) {
          phase = 'up'; peakD = d;
          if (minD < o.shallowMin) { rejected++; ev.push({ type: 'shallow', rejected }); }
        }
        break;
      case 'bottom':
        if (d <= o.deep) {
          if (maxSince >= o.notTopMin) { rejected++; ev.push({ type: 'notTop', rejected }); }
          maxSince = d;
        } else {
          maxSince = Math.max(maxSince, d);
        }
        if (d >= o.top) {
          count++; phase = 'up'; peakD = d;
          ev.push({ type: 'rep', count });
        }
        break;
    }
  }

  function checkIdle(t, ev) {
    if (idleFired || count + rejected === 0) return;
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

  // raw: face size this frame (any unit, as long as it is always the same),
  // or null when no face was found. clipped: the face box touches the frame's
  // edge, so raw is smaller than the face really is. Returns this frame's events.
  function update(t, raw, clipped = false) {
    const ev = [];

    if (phase === 'search' || phase === 'calib') {
      if (raw == null) { phase = 'search'; calib = []; calibProgress = 0; return ev; }
      phase = 'calib';
      calib.push({ t, s: raw });
      while (calib.length > 1 && t - calib[0].t > o.calibMs) calib.shift();
      const ss = calib.map(c => c.s);
      const spread = (Math.max(...ss) - Math.min(...ss)) / Math.max(...ss);
      if (spread > o.calibSpread) {
        // moving: start over from this frame
        calib = [{ t, s: raw }];
        calibProgress = 0;
        return ev;
      }
      const span = t - calib[0].t;
      calibProgress = Math.min(1, span / (o.calibMs * 0.85));
      if (calibProgress >= 1) {
        ref = median(ss); size = ref; d = 1; peakD = 1;
        phase = 'up'; lastSeen = t;
        ev.push({ type: 'calibrated' });
      }
      return ev;
    }

    if (raw != null) {
      size = size == null ? raw : size + o.alpha * (raw - size);
      lastSeen = t; lostSince = null;
      const cur = ref / size;
      farSince = cur > o.farD ? (farSince ?? t) : null;
      if (clipped && cur <= o.lostCloseD) atLens(t, ev);
      else { closeSince = null; step(t, cur, ev); }
    } else {
      lostSince = lostSince ?? t;
      if (d != null && d <= o.lostCloseD) atLens(t, ev);
      else if ((phase === 'down' || phase === 'bottom') && t - lostSince > o.lostFarMs) {
        phase = 'rest';
      }
    }

    checkIdle(t, ev);
    return ev;
  }

  return {
    update,
    get state() {
      return { phase, d, count, rejected, calibProgress, ref, size, deep: o.deep, top: o.top };
    },
  };
}
