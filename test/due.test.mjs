// When reminders are due and what they say (push/due.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const ctx = {};
vm.createContext(ctx);
vm.runInContext(readFileSync(new URL('../push/due.js', import.meta.url), 'utf8'), ctx);
const due = (...a) => [...ctx.pushupDue(...a)];
const text = (...a) => ctx.pushupText(...a);

const settings = { remindOn: true, remind: '18:00', streakOn: true, streakAt: '21:00' };
const at = (hhmm, day = '2026-12-21') => {
  const [h, m] = hhmm.split(':').map(Number);
  return { day, yesterday: '2026-12-20', minutes: h * 60 + m };
};
const today = (n, streakBefore = 0) => ({ day: '2026-12-21', today: n, goal: 50, streakBefore });

test('reminder at its time when the goal is open', () => {
  assert.deepEqual(due(settings, today(20), null, at('17:45')), []);
  assert.deepEqual(due(settings, today(20), null, at('18:00')), ['remind']);
  assert.deepEqual(due(settings, today(20), null, at('18:14')), ['remind']);
});

test('no reminder once the goal is met', () => {
  assert.deepEqual(due(settings, today(50), null, at('18:00')), []);
});

test('each kind once a day', () => {
  const sent = { day: '2026-12-21', kinds: ['remind'] };
  assert.deepEqual(due(settings, today(20), sent, at('18:15')), []);
  assert.deepEqual(due(settings, today(20), { day: '2026-12-20', kinds: ['remind'] }, at('18:15')), ['remind']);
});

test('a reminder missed by more than two hours is skipped', () => {
  assert.deepEqual(due(settings, today(20), null, at('20:30')), []);
});

test('streak warning only with a streak to lose', () => {
  assert.deepEqual(due(settings, today(20, 0), { day: '2026-12-21', kinds: ['remind'] }, at('21:00')), []);
  assert.deepEqual(due(settings, today(20, 3), { day: '2026-12-21', kinds: ['remind'] }, at('21:00')), ['streak']);
});

test('last report from yesterday: today counts as 0, streak carries if yesterday was met', () => {
  const yesterdayMet = { day: '2026-12-20', today: 60, goal: 50, streakBefore: 2 };
  assert.deepEqual(due(settings, yesterdayMet, { day: '2026-12-21', kinds: ['remind'] }, at('21:00')), ['streak']);
  assert.match(text(settings, yesterdayMet, at('21:05')), /Serie von 3 Tagen reißt heute\. Noch 50 bis 50\./);
  const yesterdayMissed = { day: '2026-12-20', today: 10, goal: 50, streakBefore: 2 };
  assert.deepEqual(due(settings, yesterdayMissed, { day: '2026-12-21', kinds: ['remind'] }, at('21:00')), []);
});

test('switched off means nothing', () => {
  const off = { ...settings, remindOn: false, streakOn: false };
  assert.deepEqual(due(off, today(0, 5), null, at('18:00')), []);
  assert.deepEqual(due(off, today(0, 5), null, at('21:00')), []);
});

test('both due at once: one notification, the streak one', () => {
  const same = { ...settings, streakAt: '18:00' };
  assert.deepEqual(due(same, today(10, 4), null, at('18:00')), ['streak']);
});

test('texts', () => {
  assert.equal(text(settings, today(0), at('18:00')), 'Heute noch keine. Dein Ziel: 50.');
  assert.equal(text(settings, today(20), at('18:00')), 'Heute 20 von 50. Noch 30.');
  assert.equal(text(settings, today(20, 1), at('21:00')), 'Deine Serie von 1 Tag reißt heute. Noch 30 bis 50.');
  assert.equal(text(settings, today(55), at('21:00')), 'Ziel erreicht: 55 von 50 heute.');
});

// With crunches: both counted, the words name what is open.
const both = (push, crunch, pushStreak = 0, crunchStreak = 0) => ({
  day: '2026-12-21', today: push, goal: 50, streakBefore: pushStreak,
  crunch: { today: crunch, goal: 40, streakBefore: crunchStreak },
});

test('with crunches: a reminder while either goal is open', () => {
  assert.deepEqual(due(settings, both(50, 10), null, at('18:00')), ['remind']);
  assert.deepEqual(due(settings, both(50, 40), null, at('18:00')), []);
  assert.equal(text(settings, both(50, 10), at('18:00')), 'Heute offen: Bauchübungen noch 30.');
  assert.equal(text(settings, both(20, 0), at('18:00')), 'Heute offen: Liegestütze noch 30, Bauchübungen noch keine (Ziel 40).');
  assert.equal(text(settings, both(50, 40), at('18:00')), 'Ziele erreicht: 50 Liegestütze, 40 Bauchübungen heute.');
});

test('with crunches: a crunch streak at risk warns too', () => {
  assert.deepEqual(due(settings, both(50, 10, 0, 3), null, at('21:00')), ['streak']);
  assert.deepEqual(due(settings, both(50, 10, 5, 0), null, at('21:00')), []);
  assert.equal(text(settings, both(50, 10, 5, 3), at('21:05')), 'Deine Serie von 3 Tagen reißt heute. Offen: Bauchübungen noch 30.');
});

test('the next day asks for what was left over', () => {
  const status = { day: '2026-12-20', today: 30, goal: 50, streakBefore: 4, next: { goal: 70, streak: 4 }, later: { goal: 100, streak: 0 } };
  assert.equal(text(settings, status, at('18:00')), 'Heute noch keine. Dein Ziel: 70.');
  // the streak can still be saved, so it is still warned about
  assert.deepEqual(due(settings, status, null, at('21:00')), ['streak']);
});

test('two days without a report', () => {
  const status = { day: '2026-12-19', today: 50, goal: 50, streakBefore: 4, next: { goal: 50, streak: 5 }, later: { goal: 100, streak: 5 } };
  assert.equal(text(settings, status, at('21:00')), 'Deine Serie von 5 Tagen reißt heute. Noch 100 bis 100.');
  assert.equal(text(settings, status, at('21:00', '2026-12-25')), 'Heute noch keine. Dein Ziel: 100.');
});
