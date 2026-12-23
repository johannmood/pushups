// A made-up set for testing the screens without camera or sensor: ?sim=reps,
// ?sim=dark, ?sim=train. Ab buttons play a made-up movement with any ?sim.
// Plays face sizes at 30 frames a second into the same onFrame the camera uses.

const REF = 0.2;

const PLANS = {
  // calibrate, 4 good, 1 too shallow, 2 good, then stand up (ends the set)
  reps: [
    ['hold', 1, 1500],
    ['rep', 0.3, 1600], ['rep', 0.3, 1600], ['rep', 0.3, 1600], ['rep', 0.3, 1600],
    ['rep', 0.6, 1400],
    ['rep', 0.3, 1600], ['rep', 0.3, 1600],
    ['hold', 1, 800],
    ['lost', 0, 7000],
  ],
  // calibrate, then hold halfway down, for looking at the ring
  hold: [['hold', 1, 1500], ['move', 0.6, 600], ['hold', 0.6, 600000]],
  // over and over: hold, 14 reps, stand up; for a guided training (?sim=train&rest=3)
  train: [
    ['hold', 1, 1500], ...Array(14).fill(['rep', 0.3, 1100]), ['hold', 1, 800], ['lost', 0, 7500],
  ],
};
const LOOP = new Set(['train']);

// Ab work: gravity as the motion sensor would give it, 50 times a second.
// Lies still first, does eight, then lies there (which ends the set).
export function simulateAbs(kind, onSample, reps = 8) {
  const t0 = performance.now(), lead = 4500, one = 2000;
  const id = setInterval(() => {
    const now = performance.now(), t = now - t0 - lead;
    let pitch = 0, roll = 0;
    if (t > 0 && t < reps * one) {
      const p = (t % one) / one;
      if (kind === 'bike') { pitch = 22; roll = 30 * Math.sin(2 * Math.PI * p); }
      else pitch = (kind === 'vup' ? 120 : 40) * Math.sin(Math.PI * p);
    }
    const a = pitch * Math.PI / 180, b = roll * Math.PI / 180;
    onSample(now, 9.81 * Math.sin(b), 9.81 * Math.sin(a) * Math.cos(b), -9.81 * Math.cos(a) * Math.cos(b));
  }, 20);
  return () => clearInterval(id);
}

export function simulate(name, onFrame) {
  // ?sim=dark: the same set in a dim room, the screen should light up
  const dark = name === 'dark';
  const plan = PLANS[name] || PLANS.reps;
  let i = 0, segStart = performance.now(), from = 1;
  const id = setInterval(() => {
    const now = performance.now();
    let [kind, to, ms] = plan[i];
    while (now - segStart > ms && (i < plan.length - 1 || LOOP.has(name))) {
      segStart += ms;
      if (kind !== 'lost') from = kind === 'rep' ? 1 : to;
      i = (i + 1) % plan.length;
      [kind, to, ms] = plan[i];
    }
    const p = Math.min(1, (now - segStart) / ms);
    let d;
    if (kind === 'hold') d = to;
    else if (kind === 'move') d = from + (to - from) * p;
    else if (kind === 'rep') d = 1 - (1 - to) * Math.sin(Math.PI * p);
    else d = null;
    const wobble = 1 + (Math.random() * 2 - 1) * 0.015;
    const size = d == null ? null : (REF / d) * wobble;
    onFrame(now, { size, box: null, clipped: false, score: size == null ? 0 : 0.9, luma: dark ? 40 : 120 });
  }, 1000 / 30);
  return () => clearInterval(id);
}
