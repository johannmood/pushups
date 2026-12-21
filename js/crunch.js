// Counts crunches from the front camera, the phone standing at your feet and
// facing you. Tested in test/crunch.test.mjs.
//
// Up, the camera sees your face high in the picture, turned towards it. Lying
// back, the face drops in the picture and mostly goes out of sight behind
// your knees and belly. So the count follows how high the face is:
//   h = 1 at the top (where you held still at the start), 0 low or gone.
// A crunch counts when you come up to the top after having been down. Coming
// up only part of the way and going back down is "nicht hoch genug".
//
// Calibration: sit up into the top of the crunch, face to the camera, hold
// still for a moment. That top is the reference.
//
// Losing the face is normal down low, but a dim picture can also drop a face
// for a frame or two at the top. So a lost face only counts as "down" when it
// stayed lost for a while, or when the face was already on its way down.

const DEFAULTS = {
  top: 0.85,         // h needed to count, set by how strict (TOP below)
  down: 0.4,         // below this you are down
  shallowMin: 0.45,  // a try that reached this but not the top is "nicht hoch genug"
  ySpan: 0.25,       // the face this much lower in the picture (share of its height): h = 0
  sizeLow: 0.6,      // the face this much smaller than at the top: h = 0
  graceMs: 150,      // a face missing for less than this is ignored
  lostDownMs: 400,   // missing this long: down, whatever came before
  seenLowH: 0.75,    // missing after h fell below this: down sooner (after graceMs)
  upFrames: 2,       // frames at the top in a row to count
  minDownMs: 200,    // down for at least this long
  calibMs: 700,
  calibY: 0.04,      // how much the face may move while calibrating (share of height)
  calibSize: 0.1,    // how much its size may change (share of size)
  idleMs: 8000,      // nothing happening this long after a crunch: the set is over
  alpha: 0.5,
};

export const TOP = { locker: 0.7, normal: 0.85, streng: 0.95 };

export function createCrunchCounter(opts = {}) {
  const o = { ...DEFAULTS, ...opts };
  const state = {
    phase: 'search', count: 0, rejected: 0, h: null, calibProgress: 0,
    ref: null, y0: null, top: o.top, d: null,
  };
  let calib = [];
  let lastSeen = -Infinity, lastH = null, downAt = 0, upRun = 0, peak = 0, activity = 0, idleSent = false;

  function heightOf(size, y) {
    const hy = 1 - (y - state.y0) / o.ySpan;
    const hs = (size / state.ref - o.sizeLow) / (1 - o.sizeLow);
    return Math.max(0, Math.min(1.2, Math.min(hy, hs)));
  }

  function update(t, size, clipped, y) {
    const out = [];
    const seen = size != null && y != null;

    if (state.phase === 'search' || state.phase === 'calib') {
      if (!seen) {
        if (t - lastSeen > o.graceMs) { calib = []; state.phase = 'search'; state.calibProgress = 0; }
        return out;
      }
      lastSeen = t;
      calib.push({ t, size, y });
      while (calib.length && t - calib[0].t > o.calibMs) calib.shift();
      const ys = calib.map(c => c.y), ss = calib.map(c => c.size);
      const meanS = ss.reduce((a, b) => a + b, 0) / ss.length;
      const steady = Math.max(...ys) - Math.min(...ys) < o.calibY &&
        (Math.max(...ss) - Math.min(...ss)) / meanS < o.calibSize;
      if (!steady) { calib = [{ t, size, y }]; }
      state.phase = 'calib';
      const span = t - calib[0].t;
      state.calibProgress = Math.min(1, span / o.calibMs);
      if (span >= o.calibMs * 0.95) {
        state.ref = meanS;
        state.y0 = ys.reduce((a, b) => a + b, 0) / ys.length;
        state.phase = 'up';
        state.h = 1;
        lastH = 1;
        activity = t;
        out.push({ type: 'calibrated' });
      }
      return out;
    }

    // after calibration
    let h;
    if (seen) {
      lastSeen = t;
      const raw = heightOf(size, y);
      h = state.h == null ? raw : state.h + o.alpha * (raw - state.h);
      lastH = h;
    } else {
      const gone = t - lastSeen;
      if (gone < o.graceMs) return out;  // a frame or two missing: wait
      const fellFirst = lastH != null && lastH < o.seenLowH;
      h = gone >= o.lostDownMs || fellFirst ? 0 : state.h;
    }
    state.h = h;

    if (state.phase === 'up') {
      if (h < o.down) {
        state.phase = 'down';
        downAt = t;
        peak = 0;
        upRun = 0;
        activity = t;
        out.push({ type: 'down' });
      }
    } else if (state.phase === 'down') {
      if (seen) peak = Math.max(peak, h);
      if (seen && h >= state.top) upRun++; else upRun = 0;
      if (upRun >= o.upFrames && t - downAt >= o.minDownMs) {
        state.count++;
        state.phase = 'up';
        activity = t;
        idleSent = false;
        out.push({ type: 'rep', count: state.count });
      } else if (peak >= o.shallowMin && h < o.down - 0.1) {
        state.rejected++;
        peak = 0;
        activity = t;
        idleSent = false;
        out.push({ type: 'shallow' });
      }
    }

    if ((state.count || state.rejected) && !idleSent && t - activity > o.idleMs) {
      idleSent = true;
      out.push({ type: 'idle' });
    }
    return out;
  }

  return { state, update };
}
