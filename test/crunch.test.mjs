// Crunches counted from the face, phone at the feet (js/crunch.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createCrunchCounter } from '../js/crunch.js';

const FPS = 30, DT = 1000 / FPS;
const TOP_Y = 0.3, SIZE = 0.12;

// A face path: list of [kind, ms, arg]
//   hold: at height h (1 = the top)            ['hold', ms, h]
//   crunch: top, down to h=0 and gone, back up  ['crunch', ms, peak?]
//   gone: no face                               ['gone', ms]
// Height h maps to a place in the picture: lower face, smaller face.
function frameAt(h, noise) {
  if (h == null) return { size: null, y: null };
  const y = TOP_Y + (1 - h) * 0.3 + noise * 0.006;
  const size = SIZE * (0.75 + 0.25 * h) * (1 + noise * 0.02);
  return { size, y };
}

function run(path, { opts, drop = 0, seed = 1 } = {}) {
  const c = createCrunchCounter(opts);
  const events = [];
  let t = 0, rnd = seed;
  const rand = () => ((rnd = (rnd * 16807) % 2147483647) / 2147483647) * 2 - 1;
  for (const [kind, ms, arg] of path) {
    for (let k = 0; k < ms; k += DT) {
      const p = k / ms;
      let h;
      if (kind === 'hold') h = arg;
      else if (kind === 'gone') h = null;
      else if (kind === 'crunch') {
        const peak = arg ?? 1;
        // from the top down, lie for a while (face hidden), back up to peak
        if (p < 0.3) h = 1 - p / 0.3;
        else if (p < 0.55) h = null;
        else h = peak * Math.min(1, (p - 0.55) / 0.35);
        if (h != null && h < 0.25) h = null; // hidden behind the knees
      } else if (kind === 'half') {
        // already down: part way up, back down
        h = Math.sin(Math.PI * p) * arg;
        if (h < 0.25) h = null;
      }
      const f = (rand() + 1) / 2 < drop ? { size: null, y: null } : frameAt(h, rand());
      for (const e of c.update(t, f.size, false, f.y)) events.push({ ...e, t });
      t += DT;
    }
  }
  return { c, events, types: events.map(e => e.type) };
}

const calib = ['hold', 1200, 1];

test('calibrates at the top, then counts each crunch', () => {
  const { c, types } = run([calib, ...Array(5).fill(['crunch', 1600])]);
  assert.equal(types[0], 'calibrated');
  assert.equal(c.state.count, 5);
  assert.equal(c.state.rejected, 0);
});

test('fast crunches still count', () => {
  const { c } = run([calib, ...Array(8).fill(['crunch', 1000])]);
  assert.equal(c.state.count, 8);
});

test('not high enough: not counted, said once', () => {
  const { c, types } = run([calib, ['crunch', 1600], ['crunch', 1600, 0.6], ['half', 900, 0.6], ['hold', 300, 0], ['crunch', 1600]]);
  // the 0.6 crunch ends low, then a half try, then a full one from the floor
  assert.equal(c.state.count, 2, types.join(','));
  assert.ok(c.state.rejected >= 1);
});

test('a face missing for a frame or two at the top is not a crunch', () => {
  const { c } = run([calib, ['hold', 4000, 1]], { drop: 0.15 });
  assert.equal(c.state.count, 0);
});

test('in a dim picture with missing frames, crunches still count', () => {
  const { c } = run([calib, ...Array(6).fill(['crunch', 1500])], { drop: 0.2, seed: 7 });
  assert.equal(c.state.count, 6);
});

test('stricter needs higher', () => {
  const path = [calib, ...Array(4).fill(['crunch', 1600, 0.8])];
  assert.equal(run(path, { opts: { top: 0.7 } }).c.state.count, 4);
  assert.equal(run(path, { opts: { top: 0.95 } }).c.state.count, 0);
});

test('lying down for a while after crunches ends the set', () => {
  const { types } = run([calib, ['crunch', 1600], ['crunch', 1600], ['hold', 500, 0], ['gone', 9000]]);
  assert.equal(types.at(-1), 'idle');
});

test('no idle before the first crunch', () => {
  const { types } = run([calib, ['gone', 12000]]);
  assert.ok(!types.includes('idle'));
});

test('calibration needs a still face', () => {
  const c = createCrunchCounter();
  for (let t = 0; t < 2000; t += DT) c.update(t, 0.12, false, 0.3 + 0.05 * Math.sin(t / 80));
  assert.notEqual(c.state.phase, 'up');
});
