// Ab exercises, counted with the phone's motion sensor: crunches and bicycle
// crunches with the phone flat on the chest, V-ups with it in both hands.
//
// Which way round you hold it does not matter. At the start, lying still, the
// app notes where gravity points; everything after is how far it has turned
// from there:
//
//   crunch, vup   up far enough, then back down: one
//   bike          the torso rolls to one side, then the other: right and left
//                 together are one
//
// The counter is pure logic (test/abs.test.mjs); the sensor itself is at the
// bottom.

// How far, in degrees, for "Wie weit" locker / normal / streng.
export const LEVELS = {
  crunch: { locker: 18, normal: 25, streng: 33 },
  bike: { locker: 10, normal: 15, streng: 22 },
  vup: { locker: 50, normal: 70, streng: 90 },
};
// Turned further than this is not the exercise: the phone was picked up.
const AWAY = { crunch: 100, bike: 75, vup: 181 };

const DEFAULTS = {
  tau: 120,          // ms of smoothing
  waitMs: null,      // time to get into place before the start is noted
  calibMs: 800,      // then: held still this long
  stillDeg: 5,
  backShare: 0.45,   // back down: below this share of the way
  shallowShare: 0.65,// this far up but not all the way: "not far enough"
  minRepMs: 600,     // quicker than this is a shake
  minSideMs: 250,
  retakeMs: 3000,    // before the first one, held still elsewhere: that is the start
  retakeDeg: 15,
  driftDeg: 8,       // lying a little differently: the start follows slowly
  idleMs: 6000,      // nothing new this long after some: done
};

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = v => {
  const n = Math.hypot(v[0], v[1], v[2]);
  return n > 0.001 ? [v[0] / n, v[1] / n, v[2] / n] : null;
};
const towards = (a, b, k) => unit([a[0] + k * (b[0] - a[0]), a[1] + k * (b[1] - a[1]), a[2] + k * (b[2] - a[2])]) || a;
const DEG = 180 / Math.PI;
const between = (a, b) => Math.acos(Math.max(-1, Math.min(1, dot(a, b)))) * DEG;

// Two directions square to `ref` and to each other, along the phone's own
// axes where possible: for a flat phone its short and long side.
function sideAxes(ref) {
  const axes = [[1, 0, 0], [0, 1, 0], [0, 0, 1]].sort((a, b) => Math.abs(dot(a, ref)) - Math.abs(dot(b, ref)));
  const square = (v, to) => v.map((x, i) => x - dot(v, to) * to[i]);
  const first = unit(square(axes[0], ref));
  const second = unit(square(square(axes[1], ref), first));
  return [first, second];
}

export function createAbsCounter({ kind, level = 'normal', ...opts }) {
  const o = { ...DEFAULTS, ...opts };
  const need = LEVELS[kind][level];
  const wait = o.waitMs ?? (kind === 'vup' ? 3000 : 1500);
  let g = null, lastT = null, t0 = null; // smoothed gravity direction
  let ref = null, sides = null;
  let still = null; // { v, t }: the direction being held, and since when
  let count = 0, rejected = 0, fill = 0;
  let up = false, leftAt = null, high = 0;
  let turns = [], axis = null; // bike: per side axis, which side and how often
  let progressAt = 0, idle = false;

  function take(v) {
    ref = v;
    sides = sideAxes(v);
    up = false; leftAt = null; high = 0; axis = null; rejected = 0;
    turns = [{ side: 0, flips: 0, at: -Infinity }, { side: 0, flips: 0, at: -Infinity }];
  }

  function upAndDown(t, angle, ev) {
    fill = angle / need;
    const back = need * o.backShare;
    if (angle > back) { leftAt ??= t; high = Math.max(high, angle); }
    if (!up && angle >= need) { up = true; progressAt = t; ev.push({ type: 'top' }); }
    if (angle > back) return;
    if (up && t - leftAt >= o.minRepMs) { count++; progressAt = t; ev.push({ type: 'rep', count }); }
    else if (!up && high >= need * o.shallowShare) { rejected++; ev.push({ type: 'shallow', rejected }); }
    up = false; leftAt = null; high = 0;
  }

  function sideToSide(t, ev) {
    const roll = sides.map(e => Math.asin(Math.max(-1, Math.min(1, dot(g, e)))) * DEG);
    roll.forEach((r, i) => {
      const a = turns[i];
      const side = r > need ? 1 : r < -need ? -1 : 0;
      if (!side || side === a.side || t - a.at < o.minSideMs) return;
      a.side = side; a.flips++; a.at = t;
      // lifting the shoulders only ever goes one way: the axis that swings both is the roll
      if (axis == null && a.flips >= 2) axis = i;
      if (axis == null || axis === i) progressAt = t;
    });
    fill = Math.abs(roll[axis ?? (Math.abs(roll[0]) > Math.abs(roll[1]) ? 0 : 1)]) / need;
    if (axis != null && Math.floor(turns[axis].flips / 2) > count) {
      count = Math.floor(turns[axis].flips / 2);
      ev.push({ type: 'rep', count });
    }
  }

  // gravity in the phone's own axes, any unit; t in ms. Returns the events.
  function update(t, x, y, z) {
    const ev = [];
    const now = unit([x, y, z]);
    if (!now) return ev;
    t0 ??= t;
    g = g ? towards(g, now, 1 - Math.exp(-(t - lastT) / o.tau)) : now;
    lastT = t;
    if (!still || between(g, still.v) > o.stillDeg) still = { v: g, t };
    const held = t - still.t;

    if (!ref) {
      // on the chest the phone lies flat; in the hands (V-up) it may be any way
      const flat = kind === 'vup' || Math.abs(g[2]) > 0.8;
      if (flat && held >= o.calibMs && t - t0 >= wait) { take(g); ev.push({ type: 'calibrated' }); }
      return ev;
    }
    const angle = between(g, ref);
    if (count === 0 && held >= o.retakeMs && angle > o.retakeDeg && (kind === 'vup' || Math.abs(g[2]) > 0.8)) {
      take(g);
      ev.push({ type: 'calibrated' });
      return ev;
    }
    if (angle < o.driftDeg && held > 500 && !up) ref = towards(ref, g, 0.01);
    if (angle > AWAY[kind]) { up = false; leftAt = null; high = 0; fill = 0; }
    else if (kind === 'bike') sideToSide(t, ev);
    else upAndDown(t, angle, ev);

    if (count > 0 && !idle && t - progressAt >= o.idleMs) { idle = true; ev.push({ type: 'idle' }); }
    return ev;
  }

  return {
    update,
    get state() { return { count, rejected, fill, calibrated: !!ref }; },
  };
}

// ---------- The sensor ----------

// iOS asks for it, and only from within a tap: call this first thing there.
export async function askMotion() {
  const E = window.DeviceMotionEvent;
  if (!E) throw new Error('Dieses Gerät hat keinen Bewegungssensor.');
  if (typeof E.requestPermission !== 'function') return;
  if (await E.requestPermission() !== 'granted') {
    throw new Error('Bewegungssensor nicht erlaubt. App schließen, neu öffnen und erlauben.');
  }
}

// Calls onSample(t, x, y, z) with gravity alone: the phone's own fusion has
// already worked out the part that is movement, which is taken off.
export function watchMotion(onSample) {
  const read = e => {
    const all = e.accelerationIncludingGravity;
    if (!all || all.x == null) return;
    const move = e.acceleration?.x != null ? e.acceleration : { x: 0, y: 0, z: 0 };
    onSample(performance.now(), all.x - move.x, all.y - move.y, all.z - move.z);
  };
  window.addEventListener('devicemotion', read);
  return () => window.removeEventListener('devicemotion', read);
}
