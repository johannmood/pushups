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
  // over and over: hold, 14 reps, stand up; for a guided training (?sim=train&rest=3)
  train: [
    ['hold', 1, 1500], ...Array(14).fill(['rep', 0.3, 1100]), ['hold', 1, 800], ['lost', 0, 7500],
  ],
};
const LOOP = new Set(['train']);

// Crunches (?sim=crunch, phone at the feet): the face high in the picture at
// the top, lower and then gone when lying back. A list of [kind, ms, peak]:
// hold at the top, crunches (one only 0.6 high), then lying there.
const CRUNCH = [
  ['hold', 1500], ['crunch', 1600], ['crunch', 1600], ['crunch', 1600], ['half', 2600],
  ['crunch', 1600], ['crunch', 1600], ['gone', 12000],
];

function simulateCrunch(onFrame) {
  let i = 0, segStart = performance.now();
  const id = setInterval(() => {
    const now = performance.now();
    while (i < CRUNCH.length - 1 && now - segStart > CRUNCH[i][1]) { segStart += CRUNCH[i][1]; i++; }
    const [kind, ms] = CRUNCH[i];
    const p = Math.min(1, (now - segStart) / ms);
    let h = null;
    if (kind === 'hold') h = 1;
    else if (kind === 'crunch') {
      // down from the top, lying a moment, back up
      if (p < 0.3) h = 1 - p / 0.3;
      else if (p >= 0.55) h = Math.min(1, (p - 0.55) / 0.35);
    } else if (kind === 'half') {
      // down, only 0.6 of the way up and back down, then all the way up
      if (p < 0.2) h = 1 - p / 0.2;
      else if (p >= 0.3 && p < 0.5) h = 0.6 * Math.sin(Math.PI * (p - 0.3) / 0.2);
      else if (p >= 0.65) h = Math.min(1, (p - 0.65) / 0.25);
    }
    if (h != null && h < 0.25) h = null; // hidden behind the knees
    const w = (Math.random() * 2 - 1);
    const frame = h == null
      ? { size: null, y: null, box: null, clipped: false, score: 0, luma: 120 }
      : { size: 0.12 * (0.75 + 0.25 * h) * (1 + w * 0.02), y: 0.3 + (1 - h) * 0.3 + w * 0.005, box: null, clipped: false, score: 0.9, luma: 120 };
    onFrame(now, frame);
  }, 1000 / 30);
  return () => clearInterval(id);
}

export function simulate(name, onFrame) {
  if (name.startsWith('crunch')) return simulateCrunch(onFrame);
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
