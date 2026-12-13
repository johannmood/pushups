// Everything is kept on the phone, in this app's local storage.
// A set: { start, end, n, rejected } with times in ms.

const KEY = 'pushups.v1';

const DEFAULTS = { sets: [], goal: 50, depth: 'normal', debug: false };

let data = load();

function load() {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY));
    if (raw && Array.isArray(raw.sets)) return { ...DEFAULTS, ...raw };
  } catch {}
  return structuredClone(DEFAULTS);
}

function save() {
  localStorage.setItem(KEY, JSON.stringify(data));
}

export function settings() {
  return { goal: data.goal, depth: data.depth, debug: data.debug };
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

export function stats(now = Date.now()) {
  const byDay = new Map();
  let bestSet = 0;
  for (const s of data.sets) {
    const k = dayKey(s.start);
    byDay.set(k, (byDay.get(k) || 0) + s.n);
    bestSet = Math.max(bestSet, s.n);
  }
  const goal = data.goal;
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
  const total = data.sets.reduce((a, s) => a + s.n, 0);
  const todaySets = data.sets.filter(s => dayKey(s.start) === todayKey).reverse();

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
      data.sets.push({ start: s.start, end: s.end ?? s.start, n: s.n, rejected: s.rejected ?? 0 });
      seen.add(s.start);
      added++;
    }
  }
  data.sets.sort((a, b) => a.start - b.start);
  save();
  return added;
}
