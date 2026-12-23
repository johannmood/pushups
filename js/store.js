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

let data = load();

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

const pad = n => String(n).padStart(2, '0');
export function dayKey(time) {
  const d = new Date(time);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function addDays(time, days) {
  const d = new Date(time);
  d.setHours(12, 0, 0, 0); // noon: safe across daylight saving changes
  d.setDate(d.getDate() + days);
  return d.getTime();
}

export function stats(now = Date.now(), ex = 'push') {
  const byDay = new Map();
  let bestSet = 0;
  const sets = data.sets.filter(s => groupOf(s) === ex);
  for (const s of sets) {
    const k = dayKey(s.start);
    byDay.set(k, (byDay.get(k) || 0) + s.n);
    bestSet = Math.max(bestSet, s.n);
  }
  const goal = goalOf(ex);
  const todayKey = dayKey(now);
  const today = byDay.get(todayKey) || 0;

  // Days in a row with the goal reached. Today counts once it is reached;
  // until then the run from yesterday is still alive.
  let streak = 0;
  let i = today >= goal ? 0 : -1;
  while ((byDay.get(dayKey(addDays(now, i))) || 0) >= goal) { streak++; i--; }

  const days = [];
  for (let j = -13; j <= 0; j++) {
    const k = dayKey(addDays(now, j));
    days.push({ key: k, n: byDay.get(k) || 0, time: addDays(now, j) });
  }
  const week = days.slice(-7).reduce((a, d) => a + d.n, 0);
  const bestDay = Math.max(0, ...byDay.values());
  const total = sets.reduce((a, s) => a + s.n, 0);
  const todaySets = sets.filter(s => dayKey(s.start) === todayKey).reverse();

  return { goal, today, streak, week, bestSet, bestDay, total, days, todaySets };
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
  if (Array.isArray(raw.plan)) {
    const had = new Set((data.plan || []).map(p => p.at));
    data.plan = [...(data.plan || []), ...raw.plan.filter(p => typeof p.at === 'number' && !had.has(p.at))].sort((a, b) => a.at - b.at);
  }
  save();
  return added;
}
