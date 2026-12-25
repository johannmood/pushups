// Everything is kept on the phone, in this app's local storage.
// A set: { start, end, n, rejected, ex } with times in ms. ex is 'crunch',
// 'bike' or 'vup' for ab work; a set without it is push-ups (as all sets were
// before there were crunches). Goals, streaks and history are kept per group:
// 'push' and 'crunch', which is all the ab work together.
// The plan to 100 (js/plan.js): plan: [{ at, kind, targets, done }].

const KEY = 'pushups.v1';

const DEFAULTS = {
  sets: [], goal: 50, depth: 'normal', debug: false, plan: [],
  ex: 'push', goalCrunch: 50, crunchTop: 'normal',
};
const ABS = ['crunch', 'bike', 'vup'];
const groupOf = s => ABS.includes(s.ex) ? 'crunch' : 'push';

const pad = n => String(n).padStart(2, '0');
export function dayKey(time) {
  const d = new Date(time);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

let data = load();
// Catching up counts from the day it came in: what was missed before is left alone.
if (!data.carryFrom) { data.carryFrom = dayKey(Date.now()); save(); }

function load() {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY));
    if (raw && Array.isArray(raw.sets)) return { ...structuredClone(DEFAULTS), ...raw };
  } catch {}
  return structuredClone(DEFAULTS);
}

function save() {
  localStorage.setItem(KEY, JSON.stringify(data));
}

export function settings() {
  return {
    goal: data.goal, depth: data.depth, debug: data.debug,
    ex: data.ex, goalCrunch: data.goalCrunch, crunchTop: data.crunchTop,
  };
}

export function goalOf(ex) {
  return ex === 'crunch' ? data.goalCrunch : data.goal;
}

export function used(ex) {
  return data.sets.some(s => groupOf(s) === ex);
}

export function setSetting(key, value) {
  data[key] = value;
  save();
}

export function addSet(set) {
  data.sets.push(set);
  data.sets.sort((a, b) => a.start - b.start);
  save();
}

export function planSessions() {
  return data.plan || [];
}

// One session per start time: a training is saved after every set, and again
// when it is finished later.
export function savePlanSession(s) {
  data.plan = [...(data.plan || []).filter(p => p.at !== s.at), s].sort((a, b) => a.at - b.at);
  save();
}

// Push-ups and ab work of the last n days, today first (for the partner).
export function lastDays(n = 7, now = Date.now()) {
  const out = [];
  for (let j = 0; j < n; j++) out.push({ d: dayKey(addDays(now, -j)), p: 0, c: 0 });
  const byKey = new Map(out.map(o => [o.d, o]));
  for (const s of data.sets) {
    const o = byKey.get(dayKey(s.start));
    if (o) o[groupOf(s) === 'crunch' ? 'c' : 'p'] += s.n;
  }
  return out;
}

// The biggest push-up set up to the end of that day: what you could do in a row then.
export function bestSetUntil(time) {
  const end = new Date(time); end.setHours(23, 59, 59, 999);
  let best = 0;
  for (const s of data.sets) if (groupOf(s) === 'push' && s.start <= end.getTime()) best = Math.max(best, s.n);
  return best;
}

export function removeSet(start) {
  data.sets = data.sets.filter(s => s.start !== start);
  save();
}

function addDays(time, days) {
  const d = new Date(time);
  d.setHours(12, 0, 0, 0); // noon: safe across daylight saving changes
  d.setDate(d.getDate() + days);
  return d.getTime();
}

// Push-ups left over are made up: what was missing from a day's target comes on
// top of the next day's goal, and a target is never more than twice the goal.
// Counted from data.carryFrom, or from the first push-up if that is later.
function raisedTargets(byDay, goal, first, now) {
  const targets = new Map();
  if (!first) return targets;
  const from = first > data.carryFrom ? first : data.carryFrom;
  const last = dayKey(now);
  let owed = 0;
  for (let t = new Date(`${from}T12:00:00`).getTime(); dayKey(t) <= last; t = addDays(t, 1)) {
    const k = dayKey(t);
    targets.set(k, goal + owed);
    owed = Math.min(goal, Math.max(0, goal + owed - (byDay.get(k) || 0)));
  }
  return targets;
}

// goal is today's target, base the daily goal as set, owed the difference.
export function stats(now = Date.now(), ex = 'push') {
  const byDay = new Map();
  let bestSet = 0;
  const sets = data.sets.filter(s => groupOf(s) === ex);
  for (const s of sets) {
    const k = dayKey(s.start);
    byDay.set(k, (byDay.get(k) || 0) + s.n);
    bestSet = Math.max(bestSet, s.n);
  }
  const base = goalOf(ex);
  const todayKey = dayKey(now);
  const today = byDay.get(todayKey) || 0;
  const targets = ex === 'push' ? raisedTargets(byDay, base, sets[0] && dayKey(sets[0].start), now) : new Map();
  const at = j => dayKey(addDays(now, j));
  const goalOn = k => targets.get(k) ?? base;
  const met = j => (byDay.get(at(j)) || 0) >= goalOn(at(j));
  // A day counts when its target was reached, or made up the very next day.
  const counts = j => met(j) || (j < 0 && targets.has(at(j)) && met(j + 1));
  const goal = goalOn(todayKey);

  // Days in a row that count. Today counts once its target is reached; until
  // then the run is still alive, and a short yesterday can still be made up.
  let streak = 0;
  let i = met(0) ? 0 : -1;
  if (!met(0) && !met(-1) && targets.has(at(-1))) i = -2;
  while (counts(i)) { streak++; i--; }

  const days = [];
  for (let j = -13; j <= 0; j++) {
    const k = dayKey(addDays(now, j));
    days.push({ key: k, n: byDay.get(k) || 0, time: addDays(now, j), met: counts(j) });
  }
  const week = days.slice(-7).reduce((a, d) => a + d.n, 0);
  const bestDay = Math.max(0, ...byDay.values());
  const total = sets.reduce((a, s) => a + s.n, 0);
  const todaySets = sets.filter(s => dayKey(s.start) === todayKey).reverse();

  return { goal, base, owed: goal - base, today, streak, week, bestSet, bestDay, total, days, todaySets };
}

export function exportJSON() {
  return JSON.stringify({ app: 'pushups', version: 1, ...data }, null, 2);
}

// Merges a backup into what is here; a set that exists on both sides is kept once.
export function importJSON(text) {
  const raw = JSON.parse(text);
  if (!raw || !Array.isArray(raw.sets)) throw new Error('Keine Sicherung dieser App.');
  const seen = new Set(data.sets.map(s => s.start));
  let added = 0;
  for (const s of raw.sets) {
    if (typeof s.start === 'number' && typeof s.n === 'number' && !seen.has(s.start)) {
      data.sets.push({ start: s.start, end: s.end ?? s.start, n: s.n, rejected: s.rejected ?? 0, ...(ABS.includes(s.ex) ? { ex: s.ex } : {}) });
      seen.add(s.start);
      added++;
    }
  }
  data.sets.sort((a, b) => a.start - b.start);
  // on a new phone, days made up before the backup keep counting
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw.carryFrom) && raw.carryFrom < data.carryFrom) data.carryFrom = raw.carryFrom;
  if (Array.isArray(raw.plan)) {
    const had = new Set((data.plan || []).map(p => p.at));
    data.plan = [...(data.plan || []), ...raw.plan.filter(p => typeof p.at === 'number' && !had.has(p.at))].sort((a, b) => a.at - b.at);
  }
  save();
  return added;
}
