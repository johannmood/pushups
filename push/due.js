// When is a notification due, and what does it say? Plain script, shared by
// three places: the Apps Script that sends the pushes (push/Code.js), the
// service worker on the phone that shows them (sw.js, importScripts), and the
// tests (test/due.test.mjs).
//
// status, as the phone reports it after every change:
//   { day: 'YYYY-MM-DD', today: 20, goal: 50, streakBefore: 4,
//     crunch: { today: 10, goal: 50, streakBefore: 0 },
//     next: { goal: 80, streak: 4 }, later: { goal: 100, streak: 4 } }
//   streakBefore = days in a row up to the day before `day` with the goal met
//   today/goal/streakBefore are the push-ups; crunch only once ab work was done
//   next/later: the push-ups on the two days after `day` with nothing more
//   done (what is left over gets made up, so the goal rises)
// settings:
//   { remindOn: true, remind: '18:00', streakOn: true, streakAt: '21:00' }
// clock, in the phone's time zone:
//   { day: 'YYYY-MM-DD', yesterday: 'YYYY-MM-DD', minutes: 1083 }

var PUSH_WINDOW_MIN = 120; // a reminder missed by more than this is skipped

// Where things stand on clock.day, from a report that may be from an earlier day.
function pushupStanding(status, clock) {
  var goal = (status && status.goal) || 50;
  if (!status || !status.day) return { today: 0, goal: goal, streak: 0 };
  if (status.day === clock.day) {
    return { today: status.today || 0, goal: goal, streak: status.streakBefore || 0 };
  }
  if (status.next && status.later) {
    var ago = Math.round((Date.parse(clock.day) - Date.parse(status.day)) / 864e5);
    if (ago === 1) return { today: 0, goal: status.next.goal, streak: status.next.streak };
    if (ago >= 2) return { today: 0, goal: status.later.goal, streak: ago === 2 ? status.later.streak : 0 };
  }
  if (status.day === clock.yesterday) {
    var met = (status.today || 0) >= goal;
    return { today: 0, goal: goal, streak: met ? (status.streakBefore || 0) + 1 : 0 };
  }
  return { today: 0, goal: goal, streak: 0 };
}

function pushupMinutes(hhmm) {
  var m = /^(\d{1,2}):(\d{2})$/.exec(hhmm || '');
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}

// Both groups: [{ name, today, goal, streak }], abs only when done before.
function pushupAll(status, clock) {
  var all = [pushupStanding(status, clock)];
  all[0].name = 'Liegestütze';
  if (status && status.crunch) {
    var c = pushupStanding({
      day: status.day, today: status.crunch.today, goal: status.crunch.goal,
      streakBefore: status.crunch.streakBefore,
    }, clock);
    c.name = 'Bauchübungen';
    all.push(c);
  }
  return all;
}

function pushupOpen(all) {
  return all.filter(function (s) { return s.today < s.goal; });
}

// The kinds due now and not yet sent today: 'remind' and/or 'streak'.
// sent: { day: 'YYYY-MM-DD', kinds: ['remind'] }
function pushupDue(settings, status, sent, clock) {
  var open = pushupOpen(pushupAll(status, clock));
  if (!open.length) return [];
  var atRisk = open.some(function (s) { return s.streak >= 1; });
  var done = sent && sent.day === clock.day ? sent.kinds || [] : [];
  var due = [];
  function inWindow(at) {
    var m = pushupMinutes(at);
    return m != null && clock.minutes >= m && clock.minutes < m + PUSH_WINDOW_MIN;
  }
  if (settings.remindOn && inWindow(settings.remind) && done.indexOf('remind') < 0) due.push('remind');
  if (settings.streakOn && atRisk && inWindow(settings.streakAt) && done.indexOf('streak') < 0) due.push('streak');
  // both at once: the streak one says everything the reminder would
  if (due.length === 2) due = ['streak'];
  return due;
}

// The words on the phone. The push itself carries none (it is sent empty),
// so the phone picks the kind from its own numbers and the clock.
function pushupText(settings, status, clock) {
  var all = pushupAll(status, clock);
  if (all.length > 1) return pushupTextBoth(settings, all, clock);
  var s = all[0];
  var left = s.goal - s.today;
  if (left <= 0) return 'Ziel erreicht: ' + s.today + ' von ' + s.goal + ' heute.';
  var streakAt = pushupMinutes(settings && settings.streakAt);
  var streakTime = settings && settings.streakOn && streakAt != null && clock.minutes >= streakAt;
  if (s.streak >= 1 && streakTime) {
    return 'Deine Serie von ' + s.streak + (s.streak === 1 ? ' Tag' : ' Tagen') +
      ' reißt heute. Noch ' + left + ' bis ' + s.goal + '.';
  }
  if (s.today === 0) return 'Heute noch keine. Dein Ziel: ' + s.goal + '.';
  return 'Heute ' + s.today + ' von ' + s.goal + '. Noch ' + left + '.';
}

function pushupTextBoth(settings, all, clock) {
  var open = pushupOpen(all);
  if (!open.length) {
    return 'Ziele erreicht: ' + all.map(function (s) { return s.today + ' ' + s.name; }).join(', ') + ' heute.';
  }
  var parts = open.map(function (s) {
    return s.name + (s.today === 0 ? ' noch keine (Ziel ' + s.goal + ')' : ' noch ' + (s.goal - s.today));
  }).join(', ');
  var streakAt = pushupMinutes(settings && settings.streakAt);
  var streakTime = settings && settings.streakOn && streakAt != null && clock.minutes >= streakAt;
  var risk = open.filter(function (s) { return s.streak >= 1; });
  if (risk.length && streakTime) {
    var longest = Math.max.apply(null, risk.map(function (s) { return s.streak; }));
    return 'Deine Serie von ' + longest + (longest === 1 ? ' Tag' : ' Tagen') + ' reißt heute. Offen: ' + parts + '.';
  }
  return 'Heute offen: ' + parts + '.';
}
