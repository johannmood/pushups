// The way to 100 push-ups in a row. Pure logic, no screen, no storage: the
// app keeps the list of sessions (store.js) and asks this file what comes
// next. Tested in test/plan.test.mjs.
//
// How it works:
// - A test: as many as you can in one set. That is the starting estimate of
//   what you can do in a row ("est").
// - A training: five sets. The first four have targets below est, the fifth
//   is as many as possible, with a minimum. Rest between sets.
// - All targets met: est grows 5 % (at least 1). A strong last set (80 % of
//   est or more, after four sets) shows est is too low: it grows faster, at
//   most 15 % at once.
// - Targets missed: the same training again. Missed twice in a row: est
//   drops 10 %.
// - A new test after every 6 trainings, after a break of more than 14 days,
//   and when est reaches 100. A test sets est to what it shows.
// - A rest day between two sessions: next one is due the day after tomorrow.
//
// A session as stored: { at, kind: 'test' | 'train', targets, done }
//   targets: four numbers and the minimum of the last set (train only)
//   done: what was counted in each set, in order (may be shorter if stopped)

export const GOAL = 100;
export const SETS = 5;
const EVERY = 6;          // trainings between tests
const BREAK_DAYS = 14;    // longer than this without a session: test again

// Three kinds of training day, in turn: the share of est for the four sets
// and the minimum of the last.
const DAYS = [
  [0.5, 0.6, 0.5, 0.5, 0.6],
  [0.55, 0.65, 0.55, 0.55, 0.65],
  [0.6, 0.7, 0.6, 0.55, 0.7],
];

const DAY_MS = 864e5;
function dayKey(time) {
  const d = new Date(time);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
function noon(time) { const d = new Date(time); d.setHours(12, 0, 0, 0); return d.getTime(); }
function addDays(time, n) { const d = new Date(noon(time)); d.setDate(d.getDate() + n); return d.getTime(); }
export function daysBetween(a, b) { return Math.round((noon(b) - noon(a)) / DAY_MS); }

export function restFor(est) {
  return est < 15 ? 60 : est < 40 ? 90 : 120;
}

export function targetsFor(est, day) {
  const f = DAYS[day % DAYS.length];
  return f.map(x => Math.max(1, Math.round(x * est)));
}

// Were all targets of a training met?
export function met(s) {
  if (s.kind !== 'train') return true;
  if (!s.done || s.done.length < SETS) return false;
  for (let i = 0; i < SETS - 1; i++) if (s.done[i] < s.targets[i]) return false;
  return s.done[SETS - 1] >= s.targets[SETS - 1];
}

// Everything that follows from the sessions so far.
export function replay(sessions) {
  // step: met trainings since the test; picks the kind of day, so a missed
  // training comes back exactly the same
  let est = null, fails = 0, sinceTest = 0, step = 0, best = 0, lastAt = null, tests = 0, trainings = 0;
  for (const s of sessions) {
    lastAt = s.at;
    best = Math.max(best, s.kind === 'test' ? (s.done?.[0] || 0) : (s.done?.[SETS - 1] || 0));
    if (s.kind === 'test') {
      tests++;
      est = Math.max(1, s.done?.[0] || 0);
      fails = 0;
      sinceTest = 0;
      step = 0;
      continue;
    }
    if (est == null) continue;
    trainings++;
    sinceTest++;
    if (met(s)) {
      fails = 0;
      step++;
      let next = Math.max(est * 1.05, est + 1);
      const last = s.done[SETS - 1];
      if (last >= 0.8 * est) next = Math.max(next, Math.min(last / 0.75, est * 1.15));
      est = next;
    } else {
      fails++;
      if (fails >= 2) { est = Math.max(1, est * 0.9); fails = 0; }
    }
  }
  return { est, fails, sinceTest, step, best, lastAt, tests, trainings, reached: best >= GOAL };
}

// What comes next, and when.
export function next(sessions, now = Date.now()) {
  const r = replay(sessions);
  const due = r.lastAt == null ? now : addDays(r.lastAt, 2);
  const wait = Math.max(0, daysBetween(now, due));
  const base = { ...r, dueDay: dayKey(due), waitDays: wait };
  let why = null;
  if (r.est == null) why = 'first';
  else if (r.sinceTest >= EVERY) why = 'every';
  else if (r.lastAt != null && daysBetween(r.lastAt, now) > BREAK_DAYS) why = 'break';
  else if (r.est >= GOAL) why = 'goal';
  if (why) return { ...base, kind: 'test', why, testIn: 0 };
  const day = r.step % DAYS.length;
  return {
    ...base,
    kind: 'train',
    number: r.trainings + 1,
    targets: targetsFor(r.est, day),
    rest: restFor(r.est),
    testIn: EVERY - r.sinceTest,
    repeat: r.fails > 0,
  };
}
