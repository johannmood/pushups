// Daily target, catching up and streak (js/store.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';

const box = new Map();
globalThis.localStorage = { getItem: k => box.get(k) ?? null, setItem: (k, v) => box.set(k, String(v)) };

const noon = d => new Date(2026, 11, d, 12).getTime(); // December 2026
let n = 0;
// days: { 10: 50, 11: 30 } push-ups per day of the month
async function phone(days, extra = {}) {
  const sets = Object.entries(days).filter(([, v]) => v).map(([d, v]) => ({ start: noon(Number(d)), end: noon(Number(d)), n: v, rejected: 0 }));
  box.set('pushups.v1', JSON.stringify({ sets, carryFrom: '2026-12-10', ...extra }));
  return import(`../js/store.js?${n++}`);
}

test('what is missing today comes on top tomorrow', async () => {
  const s = await phone({ 10: 30 });
  const st = s.stats(noon(11));
  assert.equal(st.goal, 70);
  assert.equal(st.base, 50);
  assert.equal(st.owed, 20);
});

test('it adds up, but never past twice the goal', async () => {
  const s = await phone({ 10: 30 });
  assert.equal(s.stats(noon(12)).goal, 100);
  assert.equal(s.stats(noon(20)).goal, 100);
});

test('paying part of it leaves the rest', async () => {
  const s = await phone({ 10: 30, 11: 60 });
  assert.equal(s.stats(noon(12)).goal, 60);
});

test('more than the target is not saved up', async () => {
  const s = await phone({ 10: 90, 11: 30 });
  assert.equal(s.stats(noon(11)).goal, 50);
  assert.equal(s.stats(noon(12)).goal, 70);
});

test('a short day made up the next day keeps the streak', async () => {
  const s = await phone({ 10: 50, 11: 50, 12: 30, 13: 70 });
  assert.equal(s.stats(noon(13)).streak, 4);
  assert.equal(s.stats(noon(14)).streak, 4);
  assert.equal(s.stats(noon(14)).goal, 50);
});

test('until then the streak waits', async () => {
  const s = await phone({ 10: 50, 11: 50, 12: 30, 13: 40 });
  assert.equal(s.stats(noon(13)).streak, 2); // yesterday can still be saved
  assert.equal(s.stats(noon(13)).days.at(-2).met, false);
});

test('not made up the next day: the streak is gone', async () => {
  const s = await phone({ 10: 50, 11: 50, 12: 30, 13: 60 });
  assert.equal(s.stats(noon(14)).streak, 0);
  assert.equal(s.stats(noon(14)).goal, 60);
});

test('a day with nothing at all can be saved with a double day', async () => {
  const s = await phone({ 10: 50, 12: 100 });
  assert.equal(s.stats(noon(11)).streak, 1);
  assert.equal(s.stats(noon(12)).streak, 3);
});

test('days before it came in are left alone', async () => {
  const s = await phone({ 1: 10, 8: 50, 9: 50 }, { carryFrom: '2026-12-10' });
  assert.equal(s.stats(noon(10)).goal, 50);
  assert.equal(s.stats(noon(10)).streak, 2);
});

test('a new phone owes nothing before its first push-up', async () => {
  const s = await phone({ 14: 50 });
  assert.equal(s.stats(noon(13)).goal, 50);
  assert.equal(s.stats(noon(14)).goal, 50);
  assert.equal((await phone({})).stats(noon(20)).goal, 50);
});

test('abs are not made up', async () => {
  const s = await phone({}, { sets: [{ start: noon(10), end: noon(10), n: 10, ex: 'vup' }] });
  assert.equal(s.stats(noon(11), 'crunch').goal, 50);
});

test('the day it came in is written down once', async () => {
  box.set('pushups.v1', JSON.stringify({ sets: [] }));
  const s = await import(`../js/store.js?${n++}`);
  assert.equal(JSON.parse(box.get('pushups.v1')).carryFrom, s.dayKey(Date.now()));
});
