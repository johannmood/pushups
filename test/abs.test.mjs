// node --test test/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createAbsCounter } from '../js/abs.js';

const DT = 1000 / 60;
let seed = 7;
function noise(amount) {
  seed = (seed * 16807) % 2147483647;
  return ((seed / 2147483647) * 2 - 1) * amount;
}

// pitch: head-foot tilt (lifting the shoulders), roll: to the sides; degrees.
// turned: the phone lies a quarter turn on the chest (landscape).
function run(c, segments, { turned = false, noisy = 0.3 } = {}) {
  let t = c.clock ?? 0;
  const events = [];
  for (const seg of segments) {
    const frames = Math.round(seg.ms / DT);
    for (let i = 0; i < frames; i++) {
      const p = frames === 1 ? 1 : i / (frames - 1);
      const at = v => (typeof v === 'function' ? v(p) : v ?? 0);
      const pitch = at(seg.pitch) * Math.PI / 180, roll = at(seg.roll) * Math.PI / 180;
      let x = Math.sin(roll), y = Math.sin(pitch) * Math.cos(roll);
      const z = -Math.cos(pitch) * Math.cos(roll);
      if (turned) [x, y] = [-y, x];
      for (const e of c.update(t, x * 9.81 + noise(noisy), y * 9.81 + noise(noisy), z * 9.81 + noise(noisy))) events.push({ ...e, t });
      t += DT;
    }
  }
  c.clock = t;
  return events;
}

const lie = (ms = 3500) => ({ ms });
const up = (deg, ms = 1800) => ({ ms, pitch: p => deg * Math.sin(Math.PI * p) });
// right and left once, shoulders lifted
const pedal = (deg = 28, lift = 22, ms = 1800) => ({ ms, pitch: lift, roll: p => deg * Math.sin(2 * Math.PI * p) });
const types = evs => evs.map(e => e.type);

test('crunches: every full one counts, once', () => {
  const c = createAbsCounter({ kind: 'crunch' });
  const ev = run(c, [lie(), ...Array(10).fill(up(40))]);
  assert.equal(types(ev)[0], 'calibrated');
  assert.equal(c.state.count, 10);
  assert.equal(c.state.rejected, 0);
});

test('crunches: not far enough is said and not counted, stricter asks more', () => {
  const c = createAbsCounter({ kind: 'crunch' });
  run(c, [lie(), up(40), up(20), up(40)]);
  assert.equal(c.state.count, 2);
  assert.equal(c.state.rejected, 1);
  const strict = createAbsCounter({ kind: 'crunch', level: 'streng' });
  run(strict, [lie(), up(29), up(40)]);
  assert.equal(strict.state.count, 1);
});

test('crunches: small wobbles count nothing', () => {
  const c = createAbsCounter({ kind: 'crunch' });
  run(c, [lie(), ...Array(8).fill(up(10, 500))]);
  assert.equal(c.state.count, 0);
});

test('v-ups count with the big swing of the arms', () => {
  const c = createAbsCounter({ kind: 'vup' });
  run(c, [lie(5000), up(120, 2200), up(120, 2200), up(40, 1500), up(110, 2200)]);
  assert.equal(c.state.count, 3);
});

test('bicycle: right and left together are one, however the phone lies', () => {
  for (const turned of [false, true]) {
    const c = createAbsCounter({ kind: 'bike' });
    run(c, [lie(), ...Array(8).fill(pedal())], { turned });
    assert.equal(c.state.count, 8, `turned ${turned}`);
  }
});

test('bicycle: lifting and lowering the shoulders alone counts nothing', () => {
  const c = createAbsCounter({ kind: 'bike' });
  run(c, [lie(), up(35), up(35), up(35)]);
  assert.equal(c.state.count, 0);
});

test('six seconds without a new one ends the set, once; none yet: it waits', () => {
  const c = createAbsCounter({ kind: 'crunch' });
  const before = run(c, [lie(20000)]);
  assert.ok(!types(before).includes('idle'));
  const ev = run(c, [up(40), up(40), lie(9000)]);
  assert.equal(types(ev).filter(x => x === 'idle').length, 1);
});

test('picking the phone up to look at it counts nothing', () => {
  const c = createAbsCounter({ kind: 'crunch' });
  run(c, [lie(), up(40), { ms: 800, pitch: p => 120 * p }, lie(2000), { ms: 800, pitch: 120 }]);
  assert.equal(c.state.count, 1);
});

test('started while still looking at the phone: lying still sets it right', () => {
  const c = createAbsCounter({ kind: 'vup' });
  run(c, [{ ms: 4000, pitch: 60 }, lie(4000), up(120, 2200), up(120, 2200)]);
  assert.equal(c.state.count, 2);
});

test('a phone held upright does not set the start of a crunch', () => {
  const c = createAbsCounter({ kind: 'crunch' });
  run(c, [{ ms: 4000, pitch: 70 }]);
  assert.equal(c.state.calibrated, false);
  run(c, [lie(), up(40)]);
  assert.equal(c.state.count, 1);
});
