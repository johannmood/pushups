// A made-up set for testing the screens without a camera: ?sim=reps, ?sim=dark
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
};

export function simulate(name, onFrame) {
  // ?sim=dark: the same set in a dim room, the screen should light up
  const dark = name === 'dark';
  const plan = PLANS[name] || PLANS.reps;
  let i = 0, segStart = performance.now(), from = 1;
  const id = setInterval(() => {
    const now = performance.now();
    let [kind, to, ms] = plan[i];
    while (now - segStart > ms && i < plan.length - 1) {
      segStart += ms;
      if (kind !== 'lost') from = kind === 'rep' ? 1 : to;
      i++;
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
