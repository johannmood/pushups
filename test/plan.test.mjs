// The plan to 100 in a row (js/plan.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { next, replay, met, targetsFor, restFor, GOAL } from '../js/plan.js';

const DAY = 864e5;
const t0 = new Date(2026, 11, 21, 18, 0).getTime(); // a Monday evening
const at = days => t0 + days * DAY;

const testS = (d, max) => ({ at: at(d), kind: 'test', done: [max] });
// a training done exactly as planned, last set `last` (default: its minimum)
function trainS(sessions, d, last, cut) {
  const n = next(sessions, at(d));
  assert.equal(n.kind, 'train', `day ${d} should be a training`);
  const done = n.targets.slice(0, 4);
  done.push(last ?? n.targets[4]);
  return { at: at(d), kind: 'train', targets: n.targets, done: cut ? done.slice(0, cut) : done };
}

test('starts with a test', () => {
  const n = next([], t0);
  assert.equal(n.kind, 'test');
  assert.equal(n.why, 'first');
  assert.equal(n.waitDays, 0);
});

test('after a test of 20: five sets below 20, a rest day before it', () => {
  const s = [testS(0, 20)];
  const n = next(s, at(1));
  assert.equal(n.kind, 'train');
  assert.equal(n.waitDays, 1, 'rest day after the test');
  assert.deepEqual(n.targets, [10, 12, 10, 10, 12]);
  assert.equal(n.rest, 90);
  assert.equal(next(s, at(2)).waitDays, 0);
});

test('targets met: the next training is harder', () => {
  const s = [testS(0, 20)];
  s.push(trainS(s, 2));
  const n = next(s, at(4));
  assert.ok(replay(s).est > 20);
  assert.ok(n.targets.reduce((a, b) => a + b) > 54);
});

test('targets missed: the same again, twice missed: easier', () => {
  const s = [testS(0, 30)];
  s.push(trainS(s, 2));
  const before = next(s, at(4));
  s.push({ ...trainS(s, 4), done: [before.targets[0], before.targets[1] - 3, 10, 10, 10] });
  const again = next(s, at(6));
  assert.deepEqual(again.targets, before.targets, 'same targets after one miss');
  assert.equal(again.repeat, true);
  s.push({ at: at(6), kind: 'train', targets: again.targets, done: [5, 5, 5, 5, 5] }); // all five, too few
  assert.ok(replay(s).est < replay(s.slice(0, 2)).est, 'easier after two misses');
});

test('a strong last set raises the estimate faster, at most 15 %', () => {
  const s = [testS(0, 40)];
  s.push(trainS(s, 2, 45));
  assert.equal(replay(s).est, 46);
  const t = [testS(0, 40)];
  t.push(trainS(t, 2));
  assert.equal(replay(t).est, 42);
});

test('a test after every 6 trainings, and after a long break', () => {
  const s = [testS(0, 20)];
  for (let i = 1; i <= 6; i++) s.push(trainS(s, i * 2));
  const n = next(s, at(14));
  assert.equal(n.kind, 'test');
  assert.equal(n.why, 'every');
  const b = [testS(0, 20)];
  assert.equal(next(b, at(16)).kind, 'test');
  assert.equal(next(b, at(16)).why, 'break');
});

test('missing ones that are not done count as missed', () => {
  assert.equal(met({ kind: 'train', targets: [5, 6, 5, 5, 6], done: [5, 6, 5, 5] }), false);
  assert.equal(met({ kind: 'train', targets: [5, 6, 5, 5, 6], done: [5, 6, 5, 5, 6] }), true);
});

test('small numbers still give at least one per set', () => {
  assert.deepEqual(targetsFor(1, 0), [1, 1, 1, 1, 1]);
  assert.equal(restFor(5), 60);
  assert.equal(restFor(60), 120);
});

test('following the plan from 20 reaches 100 in a sensible time', () => {
  // someone who meets every target and whose tests show the estimate
  const s = [testS(0, 20)];
  let d = 0;
  for (let k = 0; k < 200 && !replay(s).reached; k++) {
    d += 2;
    const n = next(s, at(d));
    if (n.kind === 'test') s.push(testS(d, Math.min(GOAL, Math.round(replay(s).est))));
    else s.push(trainS(s, d));
  }
  const weeks = d / 7;
  assert.ok(replay(s).reached);
  assert.ok(weeks > 6 && weeks < 20, `took ${weeks.toFixed(1)} weeks`);
  const last = s.filter(x => x.kind === 'train').at(-1);
  assert.ok(last.targets.reduce((a, b) => a + b) < 400, 'the hardest day stays under 400');
});

test('100 in a test is the goal', () => {
  const s = [testS(0, 100)];
  assert.equal(replay(s).reached, true);
});

test('more than planned in the sets: the next training is clearly bigger', () => {
  const s = [testS(0, 20)];
  const n = next(s, at(2));
  const done = n.targets.map((x, i) => (i < 4 ? x + 4 : x));
  s.push({ at: at(2), kind: 'train', targets: n.targets, done });
  const plain = [testS(0, 20)];
  plain.push(trainS(plain, 2));
  assert.ok(replay(s).est > replay(plain).est + 1);
  assert.ok(replay(s).est <= 24.0001, 'at most 20 % at once');
  assert.ok(next(s, at(4)).targets[0] > next(plain, at(4)).targets[0]);
});

test('a set bigger than the estimate shows what you can do in a row', () => {
  const s = [testS(0, 20)];
  const n = next(s, at(2));
  s.push({ at: at(2), kind: 'train', targets: n.targets, done: [28, 12, 10, 10, 12] });
  assert.equal(replay(s).est, 28);
  assert.equal(replay(s).best, 28);
});

test('broken off after two sets: finish it the same day', () => {
  const s = [testS(0, 20)];
  const n = next(s, at(2));
  s.push({ at: at(2), kind: 'train', targets: n.targets, done: [10, 12] });
  const again = next(s, at(2) + 36e5);
  assert.equal(again.kind, 'train');
  assert.equal(again.waitDays, 0);
  assert.equal(again.number, 1);
  assert.deepEqual(again.resume, { at: at(2), done: [10, 12] });
  assert.deepEqual(again.targets, n.targets);
});

test('broken off and not finished: it comes again, nothing gets easier or later', () => {
  const s = [testS(0, 20)];
  const n = next(s, at(2));
  s.push({ at: at(2), kind: 'train', targets: n.targets, done: [10, 12] });
  const tomorrow = next(s, at(3));
  assert.equal(tomorrow.resume, undefined);
  assert.equal(tomorrow.waitDays, 0);
  assert.deepEqual(tomorrow.targets, n.targets);
  assert.equal(replay(s).est, 20);
  assert.equal(replay(s).fails, 0);
});

test('zeros for sets that never happened are not a finished training', () => {
  const s = [testS(0, 20)];
  const n = next(s, at(2));
  s.push({ at: at(2), kind: 'train', targets: n.targets, done: [10, 12, 0, 0, 0] });
  assert.deepEqual(next(s, at(2)).resume.done, [10, 12]);
  assert.equal(next(s, at(2)).waitDays, 0);
});
