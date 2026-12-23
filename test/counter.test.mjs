// node --test test/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createCounter, DEPTH } from '../js/counter.js';

const FPS = 30;
const DT = 1000 / FPS;
const REF = 0.2; // face size with straight arms, as a share of the frame

// A deterministic wobble so the traces are noisy but repeatable.
let seed = 1;
function noise(amount) {
  seed = (seed * 16807) % 2147483647;
  return ((seed / 2147483647) * 2 - 1) * amount;
}

// Builds a trace of heights d over time and plays it into a counter.
function run(counter, segments, { noisy = 0.02 } = {}) {
  let t = counter.clock ?? 0;
  const events = [];
  for (const seg of segments) {
    const frames = Math.round((seg.ms * FPS) / 1000);
    for (let i = 0; i < frames; i++) {
      const p = frames === 1 ? 1 : i / (frames - 1);
      let size = null, clipped = false;
      if (seg.d !== null) {
        const d = typeof seg.d === 'function' ? seg.d(p) : seg.d;
        size = (REF / d) * (1 + noise(noisy));
        // a frame can only show so much face: past that the box is cut off
        if (seg.frameMax && size > seg.frameMax) { size = seg.frameMax; clipped = true; }
      }
      for (const e of counter.update(t, size, clipped)) events.push({ ...e, t });
      t += DT;
    }
  }
  counter.clock = t;
  return events;
}

const hold = (d, ms) => ({ d, ms });
const lost = ms => ({ d: null, ms });
// One smooth repetition from 1 down to `low` and back, through `via` if given.
function rep(low, ms = 1600) {
  return { d: p => 1 - (1 - low) * Math.sin(Math.PI * p), ms };
}
function move(from, to, ms) {
  return { d: p => from + (to - from) * p, ms };
}
const calibrate = hold(1, 1200);
const types = evs => evs.map(e => e.type);

test('calibrates when you hold still with straight arms', () => {
  const c = createCounter();
  const ev = run(c, [calibrate]);
  assert.deepEqual(types(ev), ['calibrated']);
  assert.equal(c.state.phase, 'up');
});

test('does not calibrate while moving', () => {
  const c = createCounter();
  const ev = run(c, [{ d: p => 1 - 0.5 * Math.sin(Math.PI * 2 * p), ms: 3000 }], { noisy: 0 });
  assert.equal(ev.length, 0);
  assert.notEqual(c.state.phase, 'up');
});

test('ten full repetitions count ten', () => {
  const c = createCounter();
  run(c, [calibrate, ...Array(10).fill(rep(0.3))]);
  assert.equal(c.state.count, 10);
  assert.equal(c.state.rejected, 0);
});

test('fast repetitions still count', () => {
  const c = createCounter();
  run(c, [calibrate, ...Array(8).fill(rep(0.3, 700)), hold(1, 200)]);
  assert.equal(c.state.count, 8);
});

test('a half repetition is reported as too shallow and not counted', () => {
  const c = createCounter();
  const ev = run(c, [calibrate, rep(0.3), rep(0.6), rep(0.3)]);
  assert.equal(c.state.count, 2);
  assert.equal(c.state.rejected, 1);
  assert.ok(types(ev).includes('shallow'));
});

test('wobbling at the top counts nothing', () => {
  const c = createCounter();
  const ev = run(c, [calibrate]);
  ev.push(...run(c, [hold(1, 5000)], { noisy: 0.06 }));
  assert.equal(c.state.count, 0);
  assert.equal(c.state.rejected, 0);
  assert.deepEqual(types(ev), ['calibrated']);
});

test('not coming all the way up between two is reported', () => {
  const c = createCounter();
  const ev = run(c, [calibrate, move(1, 0.3, 700), move(0.3, 0.7, 500), move(0.7, 0.3, 500), move(0.3, 1, 700), hold(1, 300)]);
  assert.equal(c.state.count, 1);
  assert.equal(c.state.rejected, 1);
  assert.ok(types(ev).includes('notTop'));
});

test('face too close to be seen at the bottom still counts', () => {
  const c = createCounter();
  run(c, [calibrate, move(1, 0.5, 500), lost(400), move(0.5, 1, 600), hold(1, 300)]);
  assert.equal(c.state.count, 1);
});

test('lying on the floor and getting up is not a repetition', () => {
  const c = createCounter();
  run(c, [calibrate, rep(0.3), move(1, 0.5, 500), lost(8000), move(0.5, 1.2, 800), hold(1.2, 500)]);
  assert.equal(c.state.count, 1);
});

test('head turned away mid repetition disarms until back at the top', () => {
  const c = createCounter();
  run(c, [calibrate, move(1, 0.7, 400), lost(2000), hold(1, 400), rep(0.3)]);
  assert.equal(c.state.count, 1);
});

test('standing up after the set ends it', () => {
  const c = createCounter();
  const ev = run(c, [calibrate, rep(0.3), rep(0.3), lost(7000)]);
  assert.equal(c.state.count, 2);
  assert.equal(types(ev).filter(x => x === 'idle').length, 1);
});

test('kneeling far above the phone also ends it', () => {
  const c = createCounter();
  const ev = run(c, [calibrate, rep(0.3), move(1, 2.2, 1000), hold(2.2, 7000)]);
  assert.ok(types(ev).includes('idle'));
});

test('no reps yet: waiting does not end the set', () => {
  const c = createCounter();
  const ev = run(c, [calibrate, lost(10000)]);
  assert.ok(!types(ev).includes('idle'));
});

test('depth settings: 0.5 counts on "locker", not on "normal"', () => {
  const loose = createCounter({ deep: DEPTH.locker });
  run(loose, [calibrate, rep(0.5), rep(0.5)], { noisy: 0.01 });
  assert.equal(loose.state.count, 2);
  const normal = createCounter({ deep: DEPTH.normal });
  run(normal, [calibrate, rep(0.5), rep(0.5)], { noisy: 0.01 });
  assert.equal(normal.state.count, 0);
  assert.equal(normal.state.rejected, 2);
});

test('calibrated a bit low: the top moves up and deep stays honest', () => {
  const c = createCounter();
  // Calibrated with arms bent to 85%, then really goes to 1.0 every time.
  // Heights below are relative to the true top; the counter sees them / 0.85.
  // A true 40% bottom must count once the top has caught up.
  const k = 1 / 0.85;
  run(c, [calibrate]);
  const before = c.state.ref;
  run(c, [...Array(6).fill({ d: p => k * (1 - 0.6 * Math.sin(Math.PI * p)), ms: 1600 })]);
  assert.ok(c.state.ref < before * 0.9, 'top moved up');
  assert.ok(c.state.count >= 5, `counted ${c.state.count} of 6`);
});

test('face cut off by the frame at the bottom counts as right above the phone', () => {
  // Size can not grow past 0.5 (face fills the frame), so measured height
  // would stop at 0.4. With "streng" (0.35) that must still count.
  const c = createCounter({ deep: DEPTH.streng });
  const cut = { ...rep(0.25), frameMax: 0.5 };
  run(c, [calibrate, cut, cut, cut]);
  assert.equal(c.state.count, 3);
  assert.equal(c.state.rejected, 0);
});

test('face touching the edge at the top is not taken for close', () => {
  const c = createCounter();
  run(c, [calibrate, { d: 1, ms: 3000, frameMax: 0.19 }]);
  assert.equal(c.state.count, 0);
  assert.equal(c.state.phase, 'up');
});

test('calibration forgives a dropped frame now and then (poor light)', () => {
  const c = createCounter();
  // 1.5 s at the top, every 5th frame without a face, noisier sizes
  const segs = [];
  for (let i = 0; i < 9; i++) segs.push(hold(1, 133), lost(34));
  const ev = run(c, segs, { noisy: 0.04 });
  assert.ok(types(ev).includes('calibrated'));
});

test('calibration still waits while you move', () => {
  const c = createCounter();
  run(c, [{ d: p => 1 - 0.4 * Math.sin(Math.PI * 3 * p), ms: 3000 }], { noisy: 0 });
  assert.notEqual(c.state.phase, 'up');
});

test('face out of sight at the top for a moment, then seen up there: counts', () => {
  const c = createCounter();
  run(c, [calibrate, move(1, 0.3, 700), move(0.3, 0.75, 500), lost(1200), hold(1, 400)]);
  assert.equal(c.state.count, 1);
});

test('face out of sight at the top, comes back on the way down: reported, not counted', () => {
  const c = createCounter();
  const ev = run(c, [calibrate, move(1, 0.3, 700), move(0.3, 0.75, 500), lost(900), move(0.75, 0.3, 500), move(0.3, 1, 700), hold(1, 300)]);
  assert.equal(c.state.count, 1);
  assert.equal(c.state.rejected, 1);
  assert.ok(types(ev).includes('topUnseen'));
});

test('grainy picture: holding still calibrates, and the set counts', () => {
  const c = createCounter();
  // +-14% jitter on every frame, as measured in a dark picture
  const ev = run(c, [hold(1, 1800), ...Array(6).fill(rep(0.3))], { noisy: 0.14 });
  assert.ok(types(ev).includes('calibrated'));
  assert.equal(c.state.count, 6);
});

test('grainy picture: lowering slowly does not calibrate', () => {
  const c = createCounter();
  const ev = run(c, [move(1, 0.55, 2500)], { noisy: 0.1 });
  assert.ok(!types(ev).includes('calibrated'));
});

test('face lost in poor light on the way up is not taken for too close', () => {
  const c = createCounter();
  const ev = run(c, [calibrate, move(1, 0.3, 700), move(0.3, 0.58, 350), lost(300), move(0.7, 1, 300), hold(1, 300)]);
  assert.equal(c.state.count, 1);
  assert.equal(c.state.rejected, 0, types(ev).join(' '));
});

test('one jumpy frame at the bottom is not "not all the way up"', () => {
  const c = createCounter();
  const ev = run(c, [calibrate, move(1, 0.35, 700), hold(0.35, 200), hold(0.72, 34), hold(0.35, 300), move(0.35, 1, 700), hold(1, 300)], { noisy: 0 });
  assert.equal(c.state.count, 1);
  assert.equal(c.state.rejected, 0, types(ev).join(' '));
});

test('face lost low at the bottom, then deep again: no "top not seen"', () => {
  const c = createCounter();
  const ev = run(c, [calibrate, move(1, 0.35, 700), hold(0.5, 100), lost(150), hold(0.38, 300), move(0.38, 1, 700), hold(1, 300)], { noisy: 0 });
  assert.equal(c.state.count, 1);
  assert.equal(c.state.rejected, 0, types(ev).join(' '));
});

// Walking away between two sets of a training, or looking at the phone while
// it calibrates, must not leave the count dead.
test('calibrated while still coming closer: holding at the real top fixes it', () => {
  const c = createCounter();
  // calibrated kneeling far away, then in position (twice as close), holding
  run(c, [calibrate, move(1, 0.5, 600), hold(0.5, 5600)]);
  run(c, [rep(0.15), rep(0.15), rep(0.15), hold(0.5, 300)]);
  assert.equal(c.state.count, 3);
});

test('calibrated leaning over the phone: holding at the real top fixes it', () => {
  const c = createCounter();
  run(c, [calibrate, move(1, 2, 600), hold(2, 3000)]);
  run(c, [{ d: p => 2 - 1.4 * Math.sin(Math.PI * p), ms: 1600 }, { d: p => 2 - 1.4 * Math.sin(Math.PI * p), ms: 1600 }, hold(2, 300)]);
  assert.equal(c.state.count, 2);
});

test('gone before the first repetition: calibrates anew on return', () => {
  const c = createCounter();
  run(c, [calibrate, lost(150000)]);
  assert.equal(c.state.phase, 'search');
  run(c, [hold(1.6, 1200), { d: p => 1.6 * (1 - 0.7 * Math.sin(Math.PI * p)), ms: 1600 }, hold(1.6, 300)]);
  assert.equal(c.state.count, 1);
});

test('a short pause at the bottom before the first repetition is kept', () => {
  const c = createCounter();
  run(c, [calibrate, move(1, 0.35, 700), hold(0.35, 3000), move(0.35, 1, 700), hold(1, 300)]);
  assert.equal(c.state.count, 1);
});

test('rejected tries alone do not end the set', () => {
  const c = createCounter();
  const ev = run(c, [calibrate, rep(0.6), rep(0.6), lost(9000)]);
  assert.ok(!types(ev).includes('idle'));
});
